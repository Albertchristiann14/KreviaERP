import { NextRequest, NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  accountingOutbox,
  approvalRequests,
  masterVendors,
  projectCostEntries,
  projects,
  subconContracts,
  subconOpnames,
  subconPaymentCertificates,
  tenantProfiles,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { processApprovalAction, submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { processOutboxQueue } from '@/lib/outbox-consumer'
import { finalizeSubconTerminApproval } from '@/lib/subcon-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'

const patchCertSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('submit') }),
  z.object({ action: z.literal('approve'), comment: z.string().trim().optional() }),
  z.object({
    action: z.literal('reject'),
    comment: z.string().trim().min(3, 'Alasan penolakan minimal 3 karakter.'),
  }),
  z.object({
    action: z.literal('reverse'),
    reason: z.string().trim().min(5, 'Alasan pembalikan termin wajib diisi.'),
  }),
])

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'subkontraktor-opname', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const { id } = await context.params
  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [row] = await tdb
      .select({
        cert: subconPaymentCertificates,
        contractNomor: subconContracts.nomor,
        contractJudul: subconContracts.judul,
        projectNama: projects.nama,
        vendorNama: masterVendors.nama,
        opnameNomor: subconOpnames.nomor,
      })
      .from(subconPaymentCertificates)
      .leftJoin(subconContracts, eq(subconPaymentCertificates.contractId, subconContracts.id))
      .leftJoin(projects, eq(subconPaymentCertificates.projectId, projects.id))
      .leftJoin(masterVendors, eq(subconPaymentCertificates.vendorId, masterVendors.id))
      .leftJoin(subconOpnames, eq(subconPaymentCertificates.opnameId, subconOpnames.id))
      .where(and(eq(subconPaymentCertificates.id, id), isNull(subconPaymentCertificates.deletedAt)))
      .limit(1)
    if (!row) return null
    return {
      ...row.cert,
      contractNomor: row.contractNomor ?? '-',
      contractJudul: row.contractJudul ?? '-',
      projectNama: row.projectNama ?? '-',
      vendorNama: row.vendorNama ?? '-',
      opnameNomor: row.opnameNomor ?? '-',
    }
  })

  if (!data) return NextResponse.json({ message: 'Termin tidak ditemukan.' }, { status: 404 })
  return NextResponse.json({ certificate: data })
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
    schema: patchCertSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const [existing] = await tdb
        .select()
        .from(subconPaymentCertificates)
        .where(
          and(eq(subconPaymentCertificates.id, id), isNull(subconPaymentCertificates.deletedAt)),
        )
        .limit(1)
      if (!existing) throw new BusinessRuleError('Sertifikat pembayaran tidak ditemukan.')

      if (input.action === 'submit') {
        if (!['draft', 'ditolak'].includes(existing.status)) {
          throw new BusinessRuleError('Hanya termin draft/ditolak yang dapat diajukan.')
        }
        const approval = await submitForApproval(tdb, {
          docType: 'SUBCON_TERMIN',
          entityId: id,
          docNumber: existing.nomor,
          title: `Termin Subkon ${existing.nomor}`,
          amount: existing.nilaiDibayar,
          actorId: session.userId,
          actorEmail: session.email,
        })
        const nextStatus = approval.status === 'disetujui' ? 'disetujui' : 'menunggu_approval'
        if (nextStatus === 'disetujui') {
          await finalizeSubconTerminApproval(tdb, client, id, session.userId)
          await processOutboxQueue(tdb, client, {
            mode: 'pending',
            actor: { userId: session.userId, email: session.email },
          })
        } else {
          await tdb
            .update(subconPaymentCertificates)
            .set({ status: nextStatus, updatedAt: new Date(), updatedBy: session.userId })
            .where(eq(subconPaymentCertificates.id, id))
        }

        await recordAuditTrail(tdb, {
          actorId: session.userId,
          actorEmail: session.email,
          action: 'SUBMIT',
          tableName: 'subcon_payment_certificates',
          recordId: id,
          newValues: { nomor: existing.nomor, status: nextStatus },
        })
        const [latest] = await tdb
          .select()
          .from(subconPaymentCertificates)
          .where(eq(subconPaymentCertificates.id, id))
          .limit(1)
        return { data: { certificate: latest } }
      }

      if (input.action === 'approve' || input.action === 'reject') {
        if (existing.status !== 'menunggu_approval') {
          throw new BusinessRuleError('Termin tidak dalam status menunggu approval.')
        }
        if (existing.createdBy === session.userId) {
          throw new BusinessRuleError(
            'Segregation of duties: pembuat termin tidak boleh menyetujui/menolak terminnya sendiri.',
          )
        }
        const [pendingReq] = await tdb
          .select()
          .from(approvalRequests)
          .where(
            and(
              eq(approvalRequests.docType, 'SUBCON_TERMIN'),
              eq(approvalRequests.entityId, id),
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
            await finalizeSubconTerminApproval(tdb, client, id, session.userId)
            await processOutboxQueue(tdb, client, {
              mode: 'pending',
              actor: { userId: session.userId, email: session.email },
            })
          }
        } else if (input.action === 'approve') {
          await finalizeSubconTerminApproval(tdb, client, id, session.userId)
          await processOutboxQueue(tdb, client, {
            mode: 'pending',
            actor: { userId: session.userId, email: session.email },
          })
        } else {
          await tdb
            .update(subconPaymentCertificates)
            .set({ status: 'ditolak', updatedAt: new Date(), updatedBy: session.userId })
            .where(eq(subconPaymentCertificates.id, id))
        }

        const [latest] = await tdb
          .select()
          .from(subconPaymentCertificates)
          .where(eq(subconPaymentCertificates.id, id))
          .limit(1)

        await recordAuditTrail(tdb, {
          actorId: session.userId,
          actorEmail: session.email,
          action: input.action === 'approve' ? 'APPROVE' : 'REJECT',
          tableName: 'subcon_payment_certificates',
          recordId: id,
          newValues: { nomor: existing.nomor, status: latest?.status ?? null },
        })
        return { data: { certificate: latest } }
      }

      // reverse
      if (existing.status !== 'disetujui' || existing.isReversal) {
        throw new BusinessRuleError('Hanya termin disetujui (non-reversal) yang dapat dibalik.')
      }

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const revNomor = await nextDocumentNumber(client, {
        docType: 'subcon_termin',
        defaultPrefix: 'TRM-SUB',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [rev] = await tdb
        .insert(subconPaymentCertificates)
        .values({
          nomor: revNomor,
          contractId: existing.contractId,
          projectId: existing.projectId,
          vendorId: existing.vendorId,
          opnameId: existing.opnameId,
          terminKe: existing.terminKe,
          tanggalSertifikat: new Date(),
          tanggalJatuhTempo: new Date(),
          nilaiPekerjaanKumulatif: existing.nilaiPekerjaanSebelumnya,
          nilaiPekerjaanSebelumnya: existing.nilaiPekerjaanKumulatif,
          nilaiPekerjaanPeriodeIni: (-Number(existing.nilaiPekerjaanPeriodeIni)).toFixed(2),
          potonganUangMuka: (-Number(existing.potonganUangMuka)).toFixed(2),
          potonganRetensi: (-Number(existing.potonganRetensi)).toFixed(2),
          potonganDenda: (-Number(existing.potonganDenda)).toFixed(2),
          potonganMaterial: (-Number(existing.potonganMaterial)).toFixed(2),
          potonganLain: (-Number(existing.potonganLain)).toFixed(2),
          dppPeriodeIni: (-Number(existing.dppPeriodeIni)).toFixed(2),
          ppnRatePct: existing.ppnRatePct,
          nilaiPpn: (-Number(existing.nilaiPpn)).toFixed(2),
          pphRatePct: existing.pphRatePct,
          nilaiPph: (-Number(existing.nilaiPph)).toFixed(2),
          nilaiDibayar: (-Number(existing.nilaiDibayar)).toFixed(2),
          status: 'disetujui',
          lockedAt: new Date(),
          approvedAt: new Date(),
          approvedBy: session.userId,
          isReversal: true,
          reversedCertificateId: existing.id,
          reversalReason: input.reason,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      await tdb.insert(projectCostEntries).values({
        projectId: existing.projectId,
        kategoriBiaya: 'subkon',
        sourceType: 'subcon_termin_reversal',
        sourceId: rev.id,
        sourceNumber: rev.nomor,
        tanggal: new Date(),
        jumlah: (-Number(existing.nilaiPekerjaanPeriodeIni)).toFixed(2),
        catatan: `Reversal ${existing.nomor}: ${input.reason}`,
        createdBy: session.userId,
      })

      await tdb.insert(accountingOutbox).values({
        eventType: 'subcon_termin_reversed',
        sourceDocType: 'subcon_payment_certificate',
        sourceDocId: existing.id,
        sourceDocNumber: rev.nomor,
        payloadJson: { reversedCertificateId: existing.id, reason: input.reason },
        status: 'pending',
      })

      await processOutboxQueue(tdb, client, {
        mode: 'pending',
        actor: { userId: session.userId, email: session.email },
      })

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'INSERT',
        tableName: 'subcon_payment_certificates',
        recordId: rev.id,
        newValues: { nomor: rev.nomor, reversedCertificateId: id, reason: input.reason },
      })

      return { data: { certificate: rev } }
    },
  })
}
