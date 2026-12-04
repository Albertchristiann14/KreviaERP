import { asc, eq } from 'drizzle-orm'
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { wbsItems } from '@/db/tenant/schema'
import { recordAuditTrail } from '@/lib/audit-trail'
import { normalizeQty } from '@/lib/decimal'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { checkWbsWeightLimit } from '@/lib/project-calc'

const createWbsSchema = z.object({
  parentId: z.string().uuid().nullable().optional(),
  kodeWbs: z.string().min(1),
  nama: z.string().min(2),
  bobotPercent: z.union([z.string(), z.number()]),
  tanggalMulaiRencana: z.string().min(4),
  tanggalSelesaiRencana: z.string().min(4),
  dependensiId: z.string().uuid().nullable().optional(),
  picUserId: z.string().uuid().nullable().optional(),
})

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id: projectId } = await context.params
  const rawBody = await request.json().catch(() => null)

  return executeTenantMutation({
    moduleSlug: 'project-management',
    action: 'edit',
    schema: createWbsSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      const existing = await tdb
        .select()
        .from(wbsItems)
        .where(eq(wbsItems.projectId, projectId))
        .orderBy(asc(wbsItems.urutan))

      const parentId = input.parentId ?? null
      const check = checkWbsWeightLimit(existing, parentId, input.bobotPercent)
      if (!check.ok) {
        throw new BusinessRuleError(
          `Total bobot melebihi 100% (saat ini ${check.currentSum}%, akan menjadi ${check.nextSum}%).`,
        )
      }

      const start = new Date(input.tanggalMulaiRencana)
      const end = new Date(input.tanggalSelesaiRencana)

      const [created] = await tdb
        .insert(wbsItems)
        .values({
          projectId,
          parentId,
          kodeWbs: input.kodeWbs.trim(),
          nama: input.nama.trim(),
          bobotPercent: normalizeQty(input.bobotPercent),
          tanggalMulaiRencana: start,
          tanggalSelesaiRencana: end,
          baselineMulai: start,
          baselineSelesai: end,
          dependensiId: input.dependensiId ?? null,
          picUserId: input.picUserId ?? null,
          urutan: existing.length + 1,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      await recordAuditTrail(tdb, {
        tableName: 'wbs_items',
        recordId: created.id,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        newValues: created as unknown as Record<string, unknown>,
      })

      return { item: created }
    },
  })
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id: projectId } = await context.params
  const wbsId = request.nextUrl.searchParams.get('wbsId')

  return executeTenantMutation({
    moduleSlug: 'project-management',
    action: 'delete',
    schema: z.object({ wbsId: z.string().uuid() }),
    rawBody: { wbsId },
    handler: async ({ tdb, session, input }) => {
      await tdb.delete(wbsItems).where(eq(wbsItems.id, input.wbsId))
      await recordAuditTrail(tdb, {
        tableName: 'wbs_items',
        recordId: input.wbsId,
        action: 'DELETE',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: { projectId, wbsId: input.wbsId },
      })
      return { ok: true }
    },
  })
}
