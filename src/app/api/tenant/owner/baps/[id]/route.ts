import { NextRequest, NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  approvalRequests,
  masterCustomers,
  ownerBapItems,
  ownerBaps,
  ownerContracts,
  projects,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { processApprovalAction, submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { getTenantAuthContext } from '@/lib/tenant-server'

const patchBapSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('submit') }),
  z.object({ action: z.literal('approve'), comment: z.string().trim().optional() }),
  z.object({ action: z.literal('reject'), comment: z.string().trim().min(3) }),
  z.object({
    action: z.literal('mark_signed'),
    ownerSignerName: z.string().trim().min(2),
  }),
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
        bap: ownerBaps,
        contractNomor: ownerContracts.nomor,
        projectNama: projects.nama,
        customerNama: masterCustomers.nama,
      })
      .from(ownerBaps)
      .leftJoin(ownerContracts, eq(ownerBaps.contractId, ownerContracts.id))
      .leftJoin(projects, eq(ownerBaps.projectId, projects.id))
      .leftJoin(masterCustomers, eq(ownerBaps.customerId, masterCustomers.id))
      .where(and(eq(ownerBaps.id, id), isNull(ownerBaps.deletedAt)))
      .limit(1)
    if (!row) return null

    const items = await tdb
      .select()
      .from(ownerBapItems)
      .where(eq(ownerBapItems.bapId, id))

    return {
      bap: {
        ...row.bap,
        contractNomor: row.contractNomor ?? '-',
        projectNama: row.projectNama ?? '-',
        customerNama: row.customerNama ?? '-',
      },
      items,
    }
  })

  if (!data) return NextResponse.json({ message: 'BAP tidak ditemukan.' }, { status: 404 })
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
    schema: patchBapSchema,
    rawBody,
    handler: async ({ session, input, tdb }) => {
      const [existing] = await tdb
        .select()
        .from(ownerBaps)
        .where(and(eq(ownerBaps.id, id), isNull(ownerBaps.deletedAt)))
        .limit(1)
      if (!existing) throw new BusinessRuleError('BAP tidak ditemukan.')

      if (input.action === 'mark_signed') {
        const [updated] = await tdb
          .update(ownerBaps)
          .set({
            ownerSignerName: input.ownerSignerName,
            signedByOwnerAt: new Date(),
            updatedAt: new Date(),
            updatedBy: session.userId,
          })
          .where(eq(ownerBaps.id, id))
          .returning()
        return { data: { bap: updated } }
      }

      if (input.action === 'submit') {
        const approval = await submitForApproval(tdb, {
          docType: 'OWNER_BAP',
          entityId: id,
          docNumber: existing.nomor,
          title: `BAP Owner ${existing.nomor} (${existing.periodeLabel})`,
          amount: existing.nilaiPrestasiPeriodeIni,
          actorId: session.userId,
          actorEmail: session.email,
        })
        const nextStatus = approval.status === 'disetujui' ? 'disetujui' : 'menunggu_approval'
        const [updated] = await tdb
          .update(ownerBaps)
          .set({
            status: nextStatus,
            lockedAt: nextStatus === 'disetujui' ? new Date() : null,
            approvedAt: nextStatus === 'disetujui' ? new Date() : null,
            approvedBy: nextStatus === 'disetujui' ? session.userId : null,
            updatedAt: new Date(),
          })
          .where(eq(ownerBaps.id, id))
          .returning()
        return { data: { bap: updated } }
      }

      if (existing.createdBy === session.userId) {
        throw new BusinessRuleError('Segregation of duties: pembuat BAP tidak boleh menyetujui sendiri.')
      }

      const [pendingReq] = await tdb
        .select()
        .from(approvalRequests)
        .where(
          and(
            eq(approvalRequests.docType, 'OWNER_BAP'),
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
          .update(ownerBaps)
          .set({
            status: nextStatus,
            lockedAt: nextStatus === 'disetujui' ? new Date() : null,
            approvedAt: nextStatus === 'disetujui' ? new Date() : null,
            approvedBy: nextStatus === 'disetujui' ? session.userId : null,
            updatedAt: new Date(),
          })
          .where(eq(ownerBaps.id, id))
      }

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: input.action === 'approve' ? 'APPROVE' : 'REJECT',
        tableName: 'owner_baps',
        recordId: id,
      })

      const [latest] = await tdb.select().from(ownerBaps).where(eq(ownerBaps.id, id)).limit(1)
      return { data: { bap: latest } }
    },
  })
}
