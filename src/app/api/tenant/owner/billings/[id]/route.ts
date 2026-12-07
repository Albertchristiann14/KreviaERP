import { NextRequest } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { approvalRequests, ownerProgressBillings } from '@/db/tenant/schema'
import { processApprovalAction, submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { processOutboxQueue } from '@/lib/outbox-consumer'
import { finalizeOwnerBillingApproval } from '@/lib/owner-calc'

const patchBillingSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('submit') }),
  z.object({ action: z.literal('approve'), comment: z.string().trim().optional() }),
  z.object({ action: z.literal('reject'), comment: z.string().trim().min(3) }),
])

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
    schema: patchBillingSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const [existing] = await tdb
        .select()
        .from(ownerProgressBillings)
        .where(and(eq(ownerProgressBillings.id, id), isNull(ownerProgressBillings.deletedAt)))
        .limit(1)
      if (!existing) throw new BusinessRuleError('Faktur termin tidak ditemukan.')

      if (input.action === 'submit') {
        const approval = await submitForApproval(tdb, {
          docType: 'OWNER_BILLING',
          entityId: id,
          docNumber: existing.nomor,
          title: `Faktur Termin Owner ${existing.nomor}`,
          amount: existing.jumlahHarusDibayar,
          actorId: session.userId,
          actorEmail: session.email,
        })
        const nextStatus = approval.status === 'disetujui' ? 'disetujui' : 'menunggu_approval'
        if (nextStatus === 'disetujui') {
          await finalizeOwnerBillingApproval(tdb, client, id, session.userId)
          await processOutboxQueue(tdb, client, {
            mode: 'pending',
            actor: { userId: session.userId, email: session.email },
          })
        } else {
          await tdb
            .update(ownerProgressBillings)
            .set({ status: nextStatus, updatedAt: new Date() })
            .where(eq(ownerProgressBillings.id, id))
        }
        return { data: { status: nextStatus } }
      }

      if (existing.createdBy === session.userId) {
        throw new BusinessRuleError('Segregation of duties: pembuat termin tidak boleh menyetujui sendiri.')
      }

      const [pendingReq] = await tdb
        .select()
        .from(approvalRequests)
        .where(
          and(
            eq(approvalRequests.docType, 'OWNER_BILLING'),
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
          await finalizeOwnerBillingApproval(tdb, client, id, session.userId)
          await processOutboxQueue(tdb, client, {
            mode: 'pending',
            actor: { userId: session.userId, email: session.email },
          })
        }
      } else if (input.action === 'approve') {
        await finalizeOwnerBillingApproval(tdb, client, id, session.userId)
        await processOutboxQueue(tdb, client, {
          mode: 'pending',
          actor: { userId: session.userId, email: session.email },
        })
      } else {
        await tdb
          .update(ownerProgressBillings)
          .set({ status: 'ditolak', updatedAt: new Date() })
          .where(eq(ownerProgressBillings.id, id))
      }

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: input.action === 'approve' ? 'APPROVE' : 'REJECT',
        tableName: 'owner_progress_billings',
        recordId: id,
      })

      return { data: { ok: true } }
    },
  })
}
