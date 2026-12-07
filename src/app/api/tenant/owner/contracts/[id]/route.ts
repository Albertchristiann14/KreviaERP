import { NextRequest, NextResponse } from 'next/server'
import { and, asc, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  approvalRequests,
  contractGuarantees,
  masterCustomers,
  ownerContractMilestones,
  ownerContracts,
  projects,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { processApprovalAction, submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { classifyGuaranteeAlert } from '@/lib/subcon-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'

const patchOwnerContractSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('submit') }),
  z.object({ action: z.literal('approve'), comment: z.string().trim().optional() }),
  z.object({ action: z.literal('reject'), comment: z.string().trim().min(3) }),
  z.object({ action: z.literal('activate') }),
])

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'termin-penagihan-owner', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const { id } = await context.params
  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [row] = await tdb
      .select({
        contract: ownerContracts,
        projectNama: projects.nama,
        projectKode: projects.kode,
        customerNama: masterCustomers.nama,
      })
      .from(ownerContracts)
      .leftJoin(projects, eq(ownerContracts.projectId, projects.id))
      .leftJoin(masterCustomers, eq(ownerContracts.customerId, masterCustomers.id))
      .where(and(eq(ownerContracts.id, id), isNull(ownerContracts.deletedAt)))
      .limit(1)
    if (!row) return null

    const milestones = await tdb
      .select()
      .from(ownerContractMilestones)
      .where(eq(ownerContractMilestones.contractId, id))
      .orderBy(asc(ownerContractMilestones.terminKe))

    const guarantees = await tdb
      .select()
      .from(contractGuarantees)
      .where(
        and(eq(contractGuarantees.contractType, 'owner'), eq(contractGuarantees.contractId, id)),
      )

    const now = new Date()
    return {
      contract: {
        ...row.contract,
        projectNama: row.projectNama ?? '-',
        projectKode: row.projectKode ?? '-',
        customerNama: row.customerNama ?? '-',
      },
      milestones,
      guarantees: guarantees.map((g) => ({
        ...g,
        ...classifyGuaranteeAlert(g.berlakuSampai, g.status, now),
      })),
    }
  })

  if (!data) return NextResponse.json({ message: 'Kontrak owner tidak ditemukan.' }, { status: 404 })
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
    moduleSlug: 'termin-penagihan-owner',
    action: requiredAction,
    schema: patchOwnerContractSchema,
    rawBody,
    handler: async ({ session, input, tdb }) => {
      const [existing] = await tdb
        .select()
        .from(ownerContracts)
        .where(and(eq(ownerContracts.id, id), isNull(ownerContracts.deletedAt)))
        .limit(1)
      if (!existing) throw new BusinessRuleError('Kontrak owner tidak ditemukan.')

      if (input.action === 'submit') {
        if (!['draft', 'ditolak'].includes(existing.status)) {
          throw new BusinessRuleError('Hanya kontrak draft/ditolak yang dapat diajukan.')
        }
        const approval = await submitForApproval(tdb, {
          docType: 'OWNER_CONTRACT',
          entityId: id,
          docNumber: existing.nomor,
          title: `Kontrak Owner ${existing.nomor}`,
          amount: existing.nilaiKontrakEfektif,
          actorId: session.userId,
          actorEmail: session.email,
        })
        const nextStatus = approval.status === 'disetujui' ? 'disetujui' : 'menunggu_approval'
        const [updated] = await tdb
          .update(ownerContracts)
          .set({
            status: nextStatus,
            lockedAt: nextStatus === 'disetujui' ? new Date() : null,
            approvedAt: nextStatus === 'disetujui' ? new Date() : null,
            approvedBy: nextStatus === 'disetujui' ? session.userId : null,
            updatedAt: new Date(),
          })
          .where(eq(ownerContracts.id, id))
          .returning()
        return { data: { contract: updated } }
      }

      if (input.action === 'approve' || input.action === 'reject') {
        if (existing.status !== 'menunggu_approval') {
          throw new BusinessRuleError('Kontrak tidak dalam status menunggu approval.')
        }
        if (existing.createdBy === session.userId) {
          throw new BusinessRuleError('Segregation of duties: pembuat tidak boleh menyetujui sendiri.')
        }
        const [pendingReq] = await tdb
          .select()
          .from(approvalRequests)
          .where(
            and(
              eq(approvalRequests.docType, 'OWNER_CONTRACT'),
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
            .update(ownerContracts)
            .set({
              status: nextStatus,
              lockedAt: nextStatus === 'disetujui' ? new Date() : null,
              approvedAt: nextStatus === 'disetujui' ? new Date() : null,
              approvedBy: nextStatus === 'disetujui' ? session.userId : null,
              updatedAt: new Date(),
            })
            .where(eq(ownerContracts.id, id))
        }

        await recordAuditTrail(tdb, {
          actorId: session.userId,
          actorEmail: session.email,
          action: input.action === 'approve' ? 'APPROVE' : 'REJECT',
          tableName: 'owner_contracts',
          recordId: id,
        })
        const [latest] = await tdb
          .select()
          .from(ownerContracts)
          .where(eq(ownerContracts.id, id))
          .limit(1)
        return { data: { contract: latest } }
      }

      // activate
      if (existing.status !== 'disetujui') {
        throw new BusinessRuleError('Hanya kontrak disetujui yang dapat diaktifkan.')
      }
      const [updated] = await tdb
        .update(ownerContracts)
        .set({ status: 'berjalan', updatedAt: new Date(), updatedBy: session.userId })
        .where(eq(ownerContracts.id, id))
        .returning()
      return { data: { contract: updated } }
    },
  })
}
