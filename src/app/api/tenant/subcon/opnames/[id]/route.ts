import { NextRequest, NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  approvalRequests,
  masterVendors,
  projects,
  subconContractItems,
  subconContracts,
  subconOpnameItems,
  subconOpnames,
  tenantProfiles,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { processApprovalAction, submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const patchOpnameSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('verify_sm') }),
  z.object({ action: z.literal('submit') }),
  z.object({ action: z.literal('approve'), comment: z.string().trim().optional() }),
  z.object({
    action: z.literal('reject'),
    comment: z.string().trim().min(3, 'Alasan penolakan minimal 3 karakter.'),
  }),
  z.object({
    action: z.literal('reverse'),
    reason: z.string().trim().min(5, 'Alasan pembalikan opname wajib diisi.'),
  }),
])

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }
  try {
    await assertModuleAccess(tenant.id, 'subkontraktor-opname', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const { id } = await context.params
  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [row] = await tdb
      .select({
        opname: subconOpnames,
        contractNomor: subconContracts.nomor,
        contractJudul: subconContracts.judul,
        projectNama: projects.nama,
        vendorNama: masterVendors.nama,
      })
      .from(subconOpnames)
      .leftJoin(subconContracts, eq(subconOpnames.contractId, subconContracts.id))
      .leftJoin(projects, eq(subconOpnames.projectId, projects.id))
      .leftJoin(masterVendors, eq(subconContracts.vendorId, masterVendors.id))
      .where(and(eq(subconOpnames.id, id), isNull(subconOpnames.deletedAt)))
      .limit(1)
    if (!row) return null

    const items = await tdb
      .select({
        item: subconOpnameItems,
        kode: subconContractItems.kode,
        uraian: subconContractItems.uraian,
        satuan: subconContractItems.satuan,
      })
      .from(subconOpnameItems)
      .leftJoin(subconContractItems, eq(subconOpnameItems.contractItemId, subconContractItems.id))
      .where(eq(subconOpnameItems.opnameId, id))

    return {
      opname: {
        ...row.opname,
        contractNomor: row.contractNomor ?? '-',
        contractJudul: row.contractJudul ?? '-',
        projectNama: row.projectNama ?? '-',
        vendorNama: row.vendorNama ?? '-',
      },
      items: items.map((i) => ({
        ...i.item,
        kode: i.kode ?? '',
        uraian: i.uraian ?? '-',
        satuan: i.satuan ?? 'ls',
      })),
    }
  })

  if (!data) {
    return NextResponse.json({ message: 'Opname tidak ditemukan.' }, { status: 404 })
  }
  return NextResponse.json(data)
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  const rawBody = (await req.json()) as { action?: string }
  const requiredAction =
    rawBody?.action === 'approve' || rawBody?.action === 'reject' ? 'approve' : 'edit'

  return executeTenantMutation({
    moduleSlug: 'subkontraktor-opname',
    action: requiredAction,
    schema: patchOpnameSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const [existing] = await tdb
        .select()
        .from(subconOpnames)
        .where(and(eq(subconOpnames.id, id), isNull(subconOpnames.deletedAt)))
        .limit(1)
      if (!existing) throw new BusinessRuleError('Opname tidak ditemukan.')

      if (input.action === 'verify_sm') {
        if (existing.status !== 'draft') {
          throw new BusinessRuleError('Hanya opname draft yang dapat diverifikasi Site Manager.')
        }
        if (existing.createdBy === session.userId) {
          throw new BusinessRuleError(
            'Segregation of duties: pembuat opname tidak boleh memverifikasi opnamenya sendiri.',
          )
        }
        const [updated] = await tdb
          .update(subconOpnames)
          .set({
            status: 'diverifikasi_sm',
            verifiedBy: session.userId,
            verifiedAt: new Date(),
            updatedAt: new Date(),
            updatedBy: session.userId,
          })
          .where(eq(subconOpnames.id, id))
          .returning()

        await recordAuditTrail(tdb, {
          actorId: session.userId,
          actorEmail: session.email,
          action: 'VERIFY',
          tableName: 'subcon_opnames',
          recordId: id,
          newValues: { nomor: existing.nomor, status: 'diverifikasi_sm' },
        })
        return { data: { opname: updated } }
      }

      if (input.action === 'submit') {
        if (!['draft', 'diverifikasi_sm', 'ditolak'].includes(existing.status)) {
          throw new BusinessRuleError('Status opname tidak valid untuk diajukan.')
        }
        const approval = await submitForApproval(tdb, {
          docType: 'SUBCON_OPNAME',
          entityId: id,
          docNumber: existing.nomor,
          title: `Opname Subkon ${existing.nomor} (${existing.periodeLabel})`,
          amount: existing.nilaiPeriodeIni,
          actorId: session.userId,
          actorEmail: session.email,
        })
        const nextStatus = approval.status === 'disetujui' ? 'disetujui' : 'menunggu_approval'
        const [updated] = await tdb
          .update(subconOpnames)
          .set({
            status: nextStatus,
            lockedAt: nextStatus === 'disetujui' ? new Date() : null,
            approvedAt: nextStatus === 'disetujui' ? new Date() : null,
            approvedBy: nextStatus === 'disetujui' ? session.userId : null,
            updatedAt: new Date(),
            updatedBy: session.userId,
          })
          .where(eq(subconOpnames.id, id))
          .returning()

        await recordAuditTrail(tdb, {
          actorId: session.userId,
          actorEmail: session.email,
          action: 'SUBMIT',
          tableName: 'subcon_opnames',
          recordId: id,
          newValues: { nomor: existing.nomor, status: nextStatus },
        })
        return { data: { opname: updated } }
      }

      if (input.action === 'approve' || input.action === 'reject') {
        if (existing.status !== 'menunggu_approval') {
          throw new BusinessRuleError('Opname tidak dalam status menunggu approval.')
        }
        if (existing.createdBy === session.userId) {
          throw new BusinessRuleError(
            'Segregation of duties: pembuat opname tidak boleh menyetujui/menolak opnamenya sendiri.',
          )
        }
        const [pendingReq] = await tdb
          .select()
          .from(approvalRequests)
          .where(
            and(
              eq(approvalRequests.docType, 'SUBCON_OPNAME'),
              eq(approvalRequests.entityId, id),
              eq(approvalRequests.status, 'menunggu'),
            ),
          )
          .limit(1)

        if (pendingReq) {
          await processApprovalAction(tdb, {
            requestId: pendingReq.id,
            action: input.action === 'approve' ? 'setuju' : 'tolak',
            comment: input.comment,
            actorId: session.userId,
            actorEmail: session.email,
          })
        } else {
          const nextStatus = input.action === 'approve' ? 'disetujui' : 'ditolak'
          await tdb
            .update(subconOpnames)
            .set({
              status: nextStatus,
              lockedAt: nextStatus === 'disetujui' ? new Date() : null,
              approvedAt: nextStatus === 'disetujui' ? new Date() : null,
              approvedBy: nextStatus === 'disetujui' ? session.userId : null,
              updatedAt: new Date(),
              updatedBy: session.userId,
            })
            .where(eq(subconOpnames.id, id))
        }

        const [latest] = await tdb
          .select()
          .from(subconOpnames)
          .where(eq(subconOpnames.id, id))
          .limit(1)

        await recordAuditTrail(tdb, {
          actorId: session.userId,
          actorEmail: session.email,
          action: input.action === 'approve' ? 'APPROVE' : 'REJECT',
          tableName: 'subcon_opnames',
          recordId: id,
          newValues: { nomor: existing.nomor, status: latest?.status ?? null },
        })
        return { data: { opname: latest } }
      }

      // reverse
      if (existing.status !== 'disetujui' || existing.isReversal) {
        throw new BusinessRuleError('Hanya opname disetujui (non-reversal) yang dapat dibalik.')
      }

      const items = await tdb
        .select()
        .from(subconOpnameItems)
        .where(eq(subconOpnameItems.opnameId, id))

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const revNomor = await nextDocumentNumber(client, {
        docType: 'subcon_opname',
        defaultPrefix: 'OPN',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [rev] = await tdb
        .insert(subconOpnames)
        .values({
          nomor: revNomor,
          contractId: existing.contractId,
          projectId: existing.projectId,
          periodeLabel: `Reversal ${existing.periodeLabel}`,
          tanggalOpname: new Date(),
          nilaiKumulatif: existing.nilaiSebelumnya,
          nilaiSebelumnya: existing.nilaiKumulatif,
          nilaiPeriodeIni: (-Number(existing.nilaiPeriodeIni)).toFixed(2),
          persenKumulatif: existing.persenKumulatif,
          status: 'disetujui',
          lockedAt: new Date(),
          approvedAt: new Date(),
          approvedBy: session.userId,
          isReversal: true,
          reversedOpnameId: existing.id,
          reversalReason: input.reason,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      await tdb.insert(subconOpnameItems).values(
        items.map((it) => ({
          opnameId: rev.id,
          contractItemId: it.contractItemId,
          volumeKontrakEfektif: it.volumeKontrakEfektif,
          volumeLalu: it.volumeKumulatif,
          volumePeriodeIni: (-Number(it.volumePeriodeIni)).toFixed(4),
          volumeKumulatif: it.volumeLalu,
          persenKumulatif: it.persenKumulatif,
          hargaSatuan: it.hargaSatuan,
          nilaiKumulatif: (Number(it.nilaiKumulatif) - Number(it.nilaiPeriodeIni)).toFixed(2),
          nilaiPeriodeIni: (-Number(it.nilaiPeriodeIni)).toFixed(2),
        })),
      )

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'INSERT',
        tableName: 'subcon_opnames',
        recordId: rev.id,
        newValues: { nomor: rev.nomor, reversedOpnameId: id, reason: input.reason },
      })

      return { data: { opname: rev } }
    },
  })
}
