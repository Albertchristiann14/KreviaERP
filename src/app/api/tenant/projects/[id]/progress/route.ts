import { eq } from 'drizzle-orm'
import { NextRequest } from 'next/server'
import { z } from 'zod'
import { projectProgressEntries, wbsItems } from '@/db/tenant/schema'
import { submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { normalizeQty } from '@/lib/decimal'
import { executeTenantMutation } from '@/lib/mutate'

const createProgressSchema = z.object({
  wbsItemId: z.string().uuid(),
  periodeLabel: z.string().min(2),
  tanggalPeriode: z.string().min(4),
  progresRencana: z.union([z.string(), z.number()]),
  progresAktual: z.union([z.string(), z.number()]),
  catatan: z.string().optional(),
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
    schema: createProgressSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      const [wbs] = await tdb
        .select()
        .from(wbsItems)
        .where(eq(wbsItems.id, input.wbsItemId))
        .limit(1)
      if (!wbs) throw new Error('Item WBS tidak ditemukan.')

      const [created] = await tdb
        .insert(projectProgressEntries)
        .values({
          projectId,
          wbsItemId: input.wbsItemId,
          periodeLabel: input.periodeLabel.trim(),
          tanggalPeriode: new Date(input.tanggalPeriode),
          progresRencana: normalizeQty(input.progresRencana),
          progresAktual: normalizeQty(input.progresAktual),
          status: 'diajukan',
          catatan: input.catatan?.trim() || null,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      const approvalRes = await submitForApproval(tdb, {
        docType: 'PROGRES_WBS',
        entityId: created.id,
        docNumber: `${wbs.kodeWbs} · ${input.periodeLabel}`,
        title: `Progres fisik ${wbs.nama}`,
        amount: '0.00',
        actorId: session.userId,
        actorEmail: session.email,
      })

      if (approvalRes.status === 'disetujui') {
        await tdb
          .update(projectProgressEntries)
          .set({ status: 'disetujui' })
          .where(eq(projectProgressEntries.id, created.id))
        await tdb
          .update(wbsItems)
          .set({ progresAktual: normalizeQty(input.progresAktual), updatedAt: new Date() })
          .where(eq(wbsItems.id, input.wbsItemId))
      }

      await recordAuditTrail(tdb, {
        tableName: 'project_progress_entries',
        recordId: created.id,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        newValues: created as unknown as Record<string, unknown>,
      })

      return { entry: created, status: approvalRes.status }
    },
  })
}

const approveProgressSchema = z.object({
  entryId: z.string().uuid(),
  decision: z.enum(['disetujui', 'ditolak']),
})

export async function PATCH(request: NextRequest) {
  const rawBody = await request.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'project-management',
    action: 'approve',
    schema: approveProgressSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      const [entry] = await tdb
        .select()
        .from(projectProgressEntries)
        .where(eq(projectProgressEntries.id, input.entryId))
        .limit(1)
      if (!entry) throw new Error('Data progres tidak ditemukan.')

      const [updated] = await tdb
        .update(projectProgressEntries)
        .set({ status: input.decision, updatedAt: new Date(), updatedBy: session.userId })
        .where(eq(projectProgressEntries.id, entry.id))
        .returning()

      if (input.decision === 'disetujui') {
        await tdb
          .update(wbsItems)
          .set({ progresAktual: entry.progresAktual, updatedAt: new Date() })
          .where(eq(wbsItems.id, entry.wbsItemId))
      }

      await recordAuditTrail(tdb, {
        tableName: 'project_progress_entries',
        recordId: entry.id,
        action: input.decision === 'disetujui' ? 'APPROVE' : 'REJECT',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: { status: entry.status },
        newValues: { status: input.decision },
      })

      return { entry: updated }
    },
  })
}
