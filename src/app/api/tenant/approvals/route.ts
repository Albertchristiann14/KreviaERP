import { asc, desc, eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  approvalActions,
  approvalDelegations,
  approvalFlows,
  approvalFlowSteps,
  approvalRequests,
  tenantRoles,
  tenantUsers,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { processApprovalAction } from '@/lib/approval'
import { executeTenantMutation } from '@/lib/mutate'
import { getTenantAuthContext } from '@/lib/tenant-server'

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  try {
    await assertModuleAccess(tenant.id, 'workflow-approval', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [requests, actions, flows, steps, delegations, roles, users] = await Promise.all([
      tdb.select().from(approvalRequests).orderBy(desc(approvalRequests.requestedAt)).limit(50),
      tdb.select().from(approvalActions).orderBy(desc(approvalActions.actedAt)).limit(100),
      tdb.select().from(approvalFlows).orderBy(asc(approvalFlows.docType)),
      tdb.select().from(approvalFlowSteps).orderBy(asc(approvalFlowSteps.stepOrder)),
      tdb.select().from(approvalDelegations).orderBy(desc(approvalDelegations.createdAt)),
      tdb.select({ id: tenantRoles.id, kode: tenantRoles.kode, nama: tenantRoles.nama }).from(tenantRoles),
      tdb.select({ id: tenantUsers.id, nama: tenantUsers.nama, email: tenantUsers.email }).from(tenantUsers),
    ])
    return { requests, actions, flows, steps, delegations, roles, users }
  })

  return NextResponse.json(data)
}

const approvalMutationSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('act'),
    requestId: z.string().uuid(),
    action: z.enum(['setuju', 'tolak', 'kembalikan']),
    comment: z.string().optional(),
  }),
  z.object({
    kind: z.literal('save_flow'),
    docType: z.string().min(2),
    nama: z.string().min(2),
    isActive: z.boolean().default(true),
    steps: z.array(
      z.object({
        stepOrder: z.number().int().min(1),
        approverType: z.enum(['role', 'user']),
        roleId: z.number().int().nullable().optional(),
        userId: z.string().uuid().nullable().optional(),
        minAmount: z.string().default('0.00'),
        maxAmount: z.string().nullable().optional(),
      }),
    ),
  }),
  z.object({
    kind: z.literal('create_delegation'),
    delegateId: z.string().uuid(),
    startDate: z.string().min(4),
    endDate: z.string().min(4),
  }),
  z.object({
    kind: z.literal('toggle_delegation'),
    id: z.string().uuid(),
    isActive: z.boolean(),
  }),
])

export async function POST(request: NextRequest) {
  const rawBody = (await request.json().catch(() => null)) as { kind?: string } | null
  const action = rawBody?.kind === 'act' ? 'approve' : 'edit'

  return executeTenantMutation({
    moduleSlug: 'workflow-approval',
    action,
    schema: approvalMutationSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      if (input.kind === 'act') {
        const res = await processApprovalAction(tdb, {
          requestId: input.requestId,
          actorId: session.userId,
          actorEmail: session.email,
          action: input.action,
          comment: input.comment,
        })
        return res
      }

      if (input.kind === 'save_flow') {
        const [existing] = await tdb
          .select()
          .from(approvalFlows)
          .where(eq(approvalFlows.docType, input.docType))
          .limit(1)

        let flowId: string
        if (existing) {
          await tdb
            .update(approvalFlows)
            .set({ nama: input.nama.trim(), isActive: input.isActive, updatedAt: new Date() })
            .where(eq(approvalFlows.id, existing.id))
          flowId = existing.id
          await tdb.delete(approvalFlowSteps).where(eq(approvalFlowSteps.flowId, flowId))
        } else {
          const [created] = await tdb
            .insert(approvalFlows)
            .values({
              docType: input.docType.trim().toUpperCase(),
              nama: input.nama.trim(),
              isActive: input.isActive,
            })
            .returning()
          flowId = created.id
        }

        if (input.steps.length > 0) {
          await tdb.insert(approvalFlowSteps).values(
            input.steps.map((s) => ({
              flowId,
              stepOrder: s.stepOrder,
              approverType: s.approverType,
              roleId: s.approverType === 'role' ? (s.roleId ?? null) : null,
              userId: s.approverType === 'user' ? (s.userId ?? null) : null,
              minAmount: s.minAmount || '0.00',
              maxAmount: s.maxAmount || null,
            })),
          )
        }
        return { ok: true, flowId }
      }

      if (input.kind === 'create_delegation') {
        const [created] = await tdb
          .insert(approvalDelegations)
          .values({
            delegatorId: session.userId,
            delegateId: input.delegateId,
            startDate: new Date(input.startDate),
            endDate: new Date(input.endDate),
            isActive: true,
          })
          .returning()
        return { delegation: created }
      }

      await tdb
        .update(approvalDelegations)
        .set({ isActive: input.isActive })
        .where(eq(approvalDelegations.id, input.id))
      return { ok: true }
    },
  })
}
