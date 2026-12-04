import { NextRequest } from 'next/server'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { budgetExceptions, tenantProfiles } from '@/db/tenant/schema'
import { submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { normalizeMoney } from '@/lib/decimal'
import { executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'

const budgetExceptionSchema = z.object({
  projectId: z.string().uuid(),
  rabItemId: z.string().uuid().optional().nullable(),
  kategoriBiaya: z.string().default('material'),
  refDocType: z.enum(['pr', 'po']).default('pr'),
  refDocId: z.string().min(1),
  nominalKelebihan: z.coerce.number().positive('Nominal kelebihan harus > 0.'),
  alasan: z.string().trim().min(5, 'Alasan pengecualian budget wajib diisi (minimal 5 karakter).'),
})

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'purchase-procurement',
    action: 'create',
    schema: budgetExceptionSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const nomor = await nextDocumentNumber(client, {
        docType: 'budget_exception',
        defaultPrefix: 'BEX',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const nominal = normalizeMoney(input.nominalKelebihan)

      const [created] = await tdb
        .insert(budgetExceptions)
        .values({
          nomor,
          projectId: input.projectId,
          rabItemId: input.rabItemId || null,
          kategoriBiaya: input.kategoriBiaya,
          refDocType: input.refDocType,
          refDocId: input.refDocId,
          nominalKelebihan: nominal,
          alasan: input.alasan,
          status: 'menunggu',
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      const appr = await submitForApproval(tdb, {
        docType: 'BUDGET_EXCEPTION',
        entityId: created.id,
        docNumber: nomor,
        title: `Pengecualian Budget ${nomor}: ${input.alasan.slice(0, 60)}`,
        amount: nominal,
        actorId: session.userId,
        actorEmail: session.email,
      })

      if (appr.status === 'disetujui') {
        await tdb
          .update(budgetExceptions)
          .set({ status: 'disetujui' })
          .where(eq(budgetExceptions.id, created.id))
      }

      await recordAuditTrail(tdb, {
        tableName: 'budget_exceptions',
        recordId: created.id,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: null,
        newValues: created as unknown as Record<string, unknown>,
      })

      return { item: created, approvalStatus: appr.status }
    },
  })
}
