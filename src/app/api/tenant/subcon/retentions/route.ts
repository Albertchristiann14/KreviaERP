import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  approvalRequests,
  contractGuarantees,
  masterVendors,
  projects,
  subconContracts,
  subconRetentionReleases,
  tenantProfiles,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { processApprovalAction, submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { normalizeMoney, toNumber } from '@/lib/decimal'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { processOutboxQueue } from '@/lib/outbox-consumer'
import { finalizeSubconRetentionRelease, getSubconRetentionBalance } from '@/lib/subcon-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createReleaseSchema = z.object({
  contractId: z.string().uuid('Kontrak subkon wajib dipilih.'),
  nilaiPencairan: z.coerce.number().positive('Nilai pencairan harus > 0.'),
  tanggalPencairan: z.string().datetime().optional(),
  tanggalJatuhTempo: z.string().datetime().optional(),
  catatan: z.string().trim().optional(),
  submitImmediately: z.boolean().default(false),
})

const patchReleaseSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('submit'), id: z.string().uuid() }),
  z.object({ action: z.literal('approve'), id: z.string().uuid(), comment: z.string().trim().optional() }),
  z.object({
    action: z.literal('reject'),
    id: z.string().uuid(),
    comment: z.string().trim().min(3),
  }),
])

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'subkontraktor-opname', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const contracts = await tdb
      .select({
        contract: subconContracts,
        projectNama: projects.nama,
        vendorNama: masterVendors.nama,
      })
      .from(subconContracts)
      .leftJoin(projects, eq(subconContracts.projectId, projects.id))
      .leftJoin(masterVendors, eq(subconContracts.vendorId, masterVendors.id))
      .where(
        and(
          inArray(subconContracts.status, ['disetujui', 'berjalan', 'selesai']),
          isNull(subconContracts.deletedAt),
        ),
      )

    const balances = []
    for (const c of contracts) {
      const bal = await getSubconRetentionBalance(tdb, c.contract.id)
      const maintenanceGuarantee = await tdb
        .select()
        .from(contractGuarantees)
        .where(
          and(
            eq(contractGuarantees.contractType, 'subcon'),
            eq(contractGuarantees.contractId, c.contract.id),
            eq(contractGuarantees.jenis, 'pemeliharaan'),
          ),
        )
        .limit(1)

      const scheduledDate = new Date(
        c.contract.tanggalSelesai.getTime() + c.contract.masaPemeliharaanHari * 86400000,
      )

      balances.push({
        contractId: c.contract.id,
        contractNomor: c.contract.nomor,
        contractJudul: c.contract.judul,
        projectNama: c.projectNama ?? '-',
        vendorNama: c.vendorNama ?? '-',
        retensiPct: c.contract.retensiPct,
        masaPemeliharaanHari: c.contract.masaPemeliharaanHari,
        jadwalPencairan: scheduledDate.toISOString(),
        hasMaintenanceGuarantee: maintenanceGuarantee.length > 0,
        ...bal,
      })
    }

    const releases = await tdb
      .select({
        release: subconRetentionReleases,
        contractNomor: subconContracts.nomor,
        vendorNama: masterVendors.nama,
      })
      .from(subconRetentionReleases)
      .leftJoin(subconContracts, eq(subconRetentionReleases.contractId, subconContracts.id))
      .leftJoin(masterVendors, eq(subconRetentionReleases.vendorId, masterVendors.id))
      .where(isNull(subconRetentionReleases.deletedAt))
      .orderBy(desc(subconRetentionReleases.createdAt))

    return {
      balances,
      releases: releases.map((r) => ({
        ...r.release,
        contractNomor: r.contractNomor ?? '-',
        vendorNama: r.vendorNama ?? '-',
      })),
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'subkontraktor-opname',
    action: 'create',
    schema: createReleaseSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const [contract] = await tdb
        .select()
        .from(subconContracts)
        .where(and(eq(subconContracts.id, input.contractId), isNull(subconContracts.deletedAt)))
        .limit(1)
      if (!contract) throw new BusinessRuleError('Kontrak subkon tidak ditemukan.')

      const bal = await getSubconRetentionBalance(tdb, contract.id)
      if (toNumber(input.nilaiPencairan) > toNumber(bal.saldoTersedia) + 0.009) {
        throw new BusinessRuleError(
          `Nilai pencairan (${normalizeMoney(input.nilaiPencairan)}) melebihi saldo retensi tersedia (${bal.saldoTersedia}).`,
        )
      }

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const tgl = input.tanggalPencairan ? new Date(input.tanggalPencairan) : new Date()
      const jatuhTempo = input.tanggalJatuhTempo
        ? new Date(input.tanggalJatuhTempo)
        : new Date(tgl.getTime() + 14 * 86400000)

      const nomor = await nextDocumentNumber(client, {
        docType: 'subcon_retention_release',
        defaultPrefix: 'RET-SUB',
        companyCode: profile?.companyCode ?? 'KRV',
        date: tgl,
      })

      const [created] = await tdb
        .insert(subconRetentionReleases)
        .values({
          nomor,
          contractId: contract.id,
          projectId: contract.projectId,
          vendorId: contract.vendorId,
          tanggalPencairan: tgl,
          tanggalJatuhTempo: jatuhTempo,
          nilaiPencairan: normalizeMoney(input.nilaiPencairan),
          catatan: input.catatan ?? null,
          status: 'draft',
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      let finalStatus = created.status
      if (input.submitImmediately) {
        const approval = await submitForApproval(tdb, {
          docType: 'SUBCON_RETENTION_RELEASE',
          entityId: created.id,
          docNumber: created.nomor,
          title: `Pencairan Retensi Subkon ${created.nomor}`,
          amount: created.nilaiPencairan,
          actorId: session.userId,
          actorEmail: session.email,
        })
        finalStatus = approval.status === 'disetujui' ? 'disetujui' : 'menunggu_approval'
        if (finalStatus === 'disetujui') {
          await finalizeSubconRetentionRelease(tdb, client, created.id, session.userId)
          await processOutboxQueue(tdb, client, {
            mode: 'pending',
            actor: { userId: session.userId, email: session.email },
          })
        } else {
          await tdb
            .update(subconRetentionReleases)
            .set({ status: finalStatus, updatedAt: new Date() })
            .where(eq(subconRetentionReleases.id, created.id))
        }
      }

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'INSERT',
        tableName: 'subcon_retention_releases',
        recordId: created.id,
        newValues: { nomor: created.nomor, nilaiPencairan: created.nilaiPencairan, status: finalStatus },
      })

      return { statusCode: 201, data: { release: { ...created, status: finalStatus } } }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = (await req.json()) as { action?: string }
  const requiredAction =
    rawBody?.action === 'approve' || rawBody?.action === 'reject' ? 'approve' : 'edit'

  return executeTenantMutation({
    moduleSlug: 'subkontraktor-opname',
    action: requiredAction,
    schema: patchReleaseSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const [existing] = await tdb
        .select()
        .from(subconRetentionReleases)
        .where(
          and(eq(subconRetentionReleases.id, input.id), isNull(subconRetentionReleases.deletedAt)),
        )
        .limit(1)
      if (!existing) throw new BusinessRuleError('Dokumen pencairan retensi tidak ditemukan.')

      if (input.action === 'submit') {
        if (!['draft', 'ditolak'].includes(existing.status)) {
          throw new BusinessRuleError('Status pencairan retensi tidak valid untuk diajukan.')
        }
        const approval = await submitForApproval(tdb, {
          docType: 'SUBCON_RETENTION_RELEASE',
          entityId: existing.id,
          docNumber: existing.nomor,
          title: `Pencairan Retensi Subkon ${existing.nomor}`,
          amount: existing.nilaiPencairan,
          actorId: session.userId,
          actorEmail: session.email,
        })
        const nextStatus = approval.status === 'disetujui' ? 'disetujui' : 'menunggu_approval'
        if (nextStatus === 'disetujui') {
          await finalizeSubconRetentionRelease(tdb, client, existing.id, session.userId)
          await processOutboxQueue(tdb, client, {
            mode: 'pending',
            actor: { userId: session.userId, email: session.email },
          })
        } else {
          await tdb
            .update(subconRetentionReleases)
            .set({ status: nextStatus, updatedAt: new Date() })
            .where(eq(subconRetentionReleases.id, existing.id))
        }
        return { data: { status: nextStatus } }
      }

      if (existing.status !== 'menunggu_approval') {
        throw new BusinessRuleError('Dokumen tidak dalam status menunggu approval.')
      }
      if (existing.createdBy === session.userId) {
        throw new BusinessRuleError('Segregation of duties: pembuat tidak boleh menyetujui sendiri.')
      }

      const [pendingReq] = await tdb
        .select()
        .from(approvalRequests)
        .where(
          and(
            eq(approvalRequests.docType, 'SUBCON_RETENTION_RELEASE'),
            eq(approvalRequests.entityId, existing.id),
            eq(approvalRequests.status, 'menunggu'),
          ),
        )
        .limit(1)

      if (pendingReq) {
        const res = await processApprovalAction(tdb, {
          requestId: pendingReq.id,
          action: input.action === 'approve' ? 'setuju' : 'tolak',
          comment: input.comment,
          actorId: session.userId,
          actorEmail: session.email,
        })
        if (res.finalStatus === 'disetujui') {
          await finalizeSubconRetentionRelease(tdb, client, existing.id, session.userId)
          await processOutboxQueue(tdb, client, {
            mode: 'pending',
            actor: { userId: session.userId, email: session.email },
          })
        }
      } else if (input.action === 'approve') {
        await finalizeSubconRetentionRelease(tdb, client, existing.id, session.userId)
        await processOutboxQueue(tdb, client, {
          mode: 'pending',
          actor: { userId: session.userId, email: session.email },
        })
      } else {
        await tdb
          .update(subconRetentionReleases)
          .set({ status: 'ditolak', updatedAt: new Date() })
          .where(eq(subconRetentionReleases.id, existing.id))
      }

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: input.action === 'approve' ? 'APPROVE' : 'REJECT',
        tableName: 'subcon_retention_releases',
        recordId: existing.id,
      })

      return { data: { ok: true } }
    },
  })
}
