import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  approvalRequests,
  masterCustomers,
  ownerContracts,
  ownerRetentionReleases,
  projectHandovers,
  projects,
  tenantProfiles,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { processApprovalAction, submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { normalizeMoney, toNumber } from '@/lib/decimal'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { processOutboxQueue } from '@/lib/outbox-consumer'
import {
  finalizeOwnerRetentionRelease,
  finalizeProjectHandover,
  getOwnerRetentionBalance,
} from '@/lib/owner-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('retention_release'),
    contractId: z.string().uuid(),
    nilaiPencairan: z.coerce.number().positive(),
    catatan: z.string().trim().optional(),
    submitImmediately: z.boolean().default(false),
  }),
  z.object({
    kind: z.literal('handover'),
    contractId: z.string().uuid(),
    jenis: z.enum(['PHO', 'FHO']),
    tanggalSerahTerima: z.string().datetime().optional(),
    catatanPemeriksaan: z.string().trim().optional(),
    submitImmediately: z.boolean().default(false),
  }),
])

const patchSchema = z.object({
  kind: z.enum(['retention_release', 'handover']),
  id: z.string().uuid(),
  action: z.enum(['submit', 'approve', 'reject']),
  comment: z.string().trim().optional(),
})

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'termin-penagihan-owner', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const contracts = await tdb
      .select({
        contract: ownerContracts,
        projectNama: projects.nama,
        customerNama: masterCustomers.nama,
      })
      .from(ownerContracts)
      .leftJoin(projects, eq(ownerContracts.projectId, projects.id))
      .leftJoin(masterCustomers, eq(ownerContracts.customerId, masterCustomers.id))
      .where(
        and(
          inArray(ownerContracts.status, ['disetujui', 'berjalan', 'selesai']),
          isNull(ownerContracts.deletedAt),
        ),
      )

    const balances = []
    for (const c of contracts) {
      const bal = await getOwnerRetentionBalance(tdb, c.contract.id)
      balances.push({
        contractId: c.contract.id,
        contractNomor: c.contract.nomor,
        projectNama: c.projectNama ?? '-',
        customerNama: c.customerNama ?? '-',
        masaPemeliharaanHari: c.contract.masaPemeliharaanHari,
        ...bal,
      })
    }

    const releases = await tdb
      .select({
        release: ownerRetentionReleases,
        contractNomor: ownerContracts.nomor,
        customerNama: masterCustomers.nama,
      })
      .from(ownerRetentionReleases)
      .leftJoin(ownerContracts, eq(ownerRetentionReleases.contractId, ownerContracts.id))
      .leftJoin(masterCustomers, eq(ownerRetentionReleases.customerId, masterCustomers.id))
      .where(isNull(ownerRetentionReleases.deletedAt))
      .orderBy(desc(ownerRetentionReleases.createdAt))

    const handovers = await tdb
      .select({
        handover: projectHandovers,
        contractNomor: ownerContracts.nomor,
        projectNama: projects.nama,
      })
      .from(projectHandovers)
      .leftJoin(ownerContracts, eq(projectHandovers.contractId, ownerContracts.id))
      .leftJoin(projects, eq(projectHandovers.projectId, projects.id))
      .orderBy(desc(projectHandovers.createdAt))

    return {
      balances,
      releases: releases.map((r) => ({
        ...r.release,
        contractNomor: r.contractNomor ?? '-',
        customerNama: r.customerNama ?? '-',
      })),
      handovers: handovers.map((h) => ({
        ...h.handover,
        contractNomor: h.contractNomor ?? '-',
        projectNama: h.projectNama ?? '-',
      })),
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'termin-penagihan-owner',
    action: 'create',
    schema: createSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const [contract] = await tdb
        .select()
        .from(ownerContracts)
        .where(and(eq(ownerContracts.id, input.contractId), isNull(ownerContracts.deletedAt)))
        .limit(1)
      if (!contract) throw new BusinessRuleError('Kontrak owner tidak ditemukan.')

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)

      if (input.kind === 'retention_release') {
        const bal = await getOwnerRetentionBalance(tdb, contract.id)
        if (toNumber(input.nilaiPencairan) > toNumber(bal.saldoTersedia) + 0.009) {
          throw new BusinessRuleError(
            `Nilai penagihan retensi melebihi saldo retensi owner (${bal.saldoTersedia}).`,
          )
        }

        const tgl = new Date()
        const nomor = await nextDocumentNumber(client, {
          docType: 'owner_retention_release',
          defaultPrefix: 'RET-OWN',
          companyCode: profile?.companyCode ?? 'KRV',
          date: tgl,
        })

        const [created] = await tdb
          .insert(ownerRetentionReleases)
          .values({
            nomor,
            contractId: contract.id,
            projectId: contract.projectId,
            customerId: contract.customerId,
            tanggalTagih: tgl,
            tanggalJatuhTempo: new Date(tgl.getTime() + 14 * 86400000),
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
            docType: 'OWNER_RETENTION_RELEASE',
            entityId: created.id,
            docNumber: created.nomor,
            title: `Pencairan Retensi Owner ${created.nomor}`,
            amount: created.nilaiPencairan,
            actorId: session.userId,
            actorEmail: session.email,
          })
          finalStatus = approval.status === 'disetujui' ? 'disetujui' : 'menunggu_approval'
          if (finalStatus === 'disetujui') {
            await finalizeOwnerRetentionRelease(tdb, client, created.id, session.userId)
            await processOutboxQueue(tdb, client, {
              mode: 'pending',
              actor: { userId: session.userId, email: session.email },
            })
          } else {
            await tdb
              .update(ownerRetentionReleases)
              .set({ status: finalStatus })
              .where(eq(ownerRetentionReleases.id, created.id))
          }
        }
        return { statusCode: 201, data: { release: { ...created, status: finalStatus } } }
      }

      // handover PHO/FHO
      const tglHo = input.tanggalSerahTerima ? new Date(input.tanggalSerahTerima) : new Date()
      const nomor = await nextDocumentNumber(client, {
        docType: input.jenis === 'PHO' ? 'project_pho' : 'project_fho',
        defaultPrefix: input.jenis,
        companyCode: profile?.companyCode ?? 'KRV',
        date: tglHo,
      })

      const [created] = await tdb
        .insert(projectHandovers)
        .values({
          nomor,
          contractId: contract.id,
          projectId: contract.projectId,
          customerId: contract.customerId,
          jenis: input.jenis,
          tanggalSerahTerima: tglHo,
          catatanPemeriksaan: input.catatanPemeriksaan ?? null,
          status: 'draft',
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      let finalStatus = created.status
      if (input.submitImmediately) {
        const approval = await submitForApproval(tdb, {
          docType: 'PROJECT_HANDOVER',
          entityId: created.id,
          docNumber: created.nomor,
          title: `Serah Terima ${input.jenis} ${created.nomor}`,
          amount: contract.nilaiKontrakEfektif,
          actorId: session.userId,
          actorEmail: session.email,
        })
        finalStatus = approval.status === 'disetujui' ? 'disetujui' : 'menunggu_approval'
        if (finalStatus === 'disetujui') {
          await finalizeProjectHandover(tdb, created.id, session.userId)
        } else {
          await tdb
            .update(projectHandovers)
            .set({ status: finalStatus })
            .where(eq(projectHandovers.id, created.id))
        }
      }

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'INSERT',
        tableName: 'project_handovers',
        recordId: created.id,
        newValues: { nomor: created.nomor, jenis: input.jenis, status: finalStatus },
      })

      return { statusCode: 201, data: { handover: { ...created, status: finalStatus } } }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = (await req.json()) as { action?: string }
  const requiredAction =
    rawBody?.action === 'approve' || rawBody?.action === 'reject' ? 'approve' : 'edit'

  return executeTenantMutation({
    moduleSlug: 'termin-penagihan-owner',
    action: requiredAction,
    schema: patchSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const docType =
        input.kind === 'retention_release' ? 'OWNER_RETENTION_RELEASE' : 'PROJECT_HANDOVER'

      const [pendingReq] = await tdb
        .select()
        .from(approvalRequests)
        .where(
          and(
            eq(approvalRequests.docType, docType),
            eq(approvalRequests.entityId, input.id),
            eq(approvalRequests.status, 'menunggu'),
          ),
        )
        .limit(1)

      if (input.action === 'approve' || input.action === 'reject') {
        if (pendingReq) {
          const res = await processApprovalAction(tdb, {
            requestId: pendingReq.id,
            action: input.action === 'approve' ? 'setuju' : 'tolak',
            comment: input.comment,
            actorId: session.userId,
            actorEmail: session.email,
          })
          if (res.finalStatus === 'disetujui') {
            if (input.kind === 'retention_release') {
              await finalizeOwnerRetentionRelease(tdb, client, input.id, session.userId)
              await processOutboxQueue(tdb, client, {
                mode: 'pending',
                actor: { userId: session.userId, email: session.email },
              })
            } else {
              await finalizeProjectHandover(tdb, input.id, session.userId)
            }
          }
        } else if (input.action === 'approve') {
          if (input.kind === 'retention_release') {
            await finalizeOwnerRetentionRelease(tdb, client, input.id, session.userId)
            await processOutboxQueue(tdb, client, {
              mode: 'pending',
              actor: { userId: session.userId, email: session.email },
            })
          } else {
            await finalizeProjectHandover(tdb, input.id, session.userId)
          }
        }
      }

      return { data: { ok: true } }
    },
  })
}
