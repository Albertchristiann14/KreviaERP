import { eq } from 'drizzle-orm'
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { projectMilestones } from '@/db/tenant/schema'
import { executeTenantMutation } from '@/lib/mutate'

const createMilestoneSchema = z.object({
  nama: z.string().min(2),
  targetTanggal: z.string().min(4),
})

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id: projectId } = await context.params
  const rawBody = await request.json().catch(() => null)

  return executeTenantMutation({
    moduleSlug: 'project-management',
    action: 'create',
    schema: createMilestoneSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      const [created] = await tdb
        .insert(projectMilestones)
        .values({
          projectId,
          nama: input.nama.trim(),
          targetTanggal: new Date(input.targetTanggal),
          status: 'rencana',
          createdBy: session.userId,
        })
        .returning()
      return { milestone: created }
    },
  })
}

export async function PATCH(request: NextRequest) {
  const rawBody = await request.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'project-management',
    action: 'edit',
    schema: z.object({ milestoneId: z.string().uuid() }),
    rawBody,
    handler: async ({ tdb, input }) => {
      const [updated] = await tdb
        .update(projectMilestones)
        .set({ aktualTanggal: new Date(), status: 'tercapai' })
        .where(eq(projectMilestones.id, input.milestoneId))
        .returning()
      return { milestone: updated }
    },
  })
}
