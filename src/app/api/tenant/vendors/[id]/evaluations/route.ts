import { NextRequest } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { masterVendors, vendorEvaluations } from '@/db/tenant/schema'
import { recordAuditTrail } from '@/lib/audit-trail'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { calculateVendorWeightedScore, getProcurementConfig } from '@/lib/vendor-calc'

const createEvaluationSchema = z.object({
  periodeLabel: z.string().trim().min(2, 'Periode wajib diisi.'),
  poNumber: z.string().trim().max(80).optional().nullable(),
  skorKualitas: z.coerce.number().min(0).max(100),
  skorHarga: z.coerce.number().min(0).max(100),
  skorKetepatan: z.coerce.number().min(0).max(100),
  skorPelayanan: z.coerce.number().min(0).max(100),
  catatan: z.string().trim().max(500).optional().nullable(),
})

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params
  const rawBody = await req.json().catch(() => null)

  return executeTenantMutation({
    moduleSlug: 'vendor-management-system',
    action: 'create',
    schema: createEvaluationSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      const [vendor] = await tdb
        .select()
        .from(masterVendors)
        .where(and(eq(masterVendors.id, id), isNull(masterVendors.deletedAt)))
        .limit(1)
      if (!vendor) {
        throw new BusinessRuleError('Vendor tidak ditemukan.')
      }

      const cfg = await getProcurementConfig(tdb)
      const w = cfg.vendorScoreWeights

      const skorTotal = calculateVendorWeightedScore({
        skorKualitas: input.skorKualitas,
        skorHarga: input.skorHarga,
        skorKetepatan: input.skorKetepatan,
        skorPelayanan: input.skorPelayanan,
        bobotKualitas: w.kualitas,
        bobotHarga: w.harga,
        bobotKetepatan: w.ketepatan,
        bobotPelayanan: w.pelayanan,
      })

      const [created] = await tdb
        .insert(vendorEvaluations)
        .values({
          vendorId: id,
          poNumber: input.poNumber || null,
          periodeLabel: input.periodeLabel,
          skorKualitas: input.skorKualitas.toFixed(2),
          skorHarga: input.skorHarga.toFixed(2),
          skorKetepatan: input.skorKetepatan.toFixed(2),
          skorPelayanan: input.skorPelayanan.toFixed(2),
          bobotKualitas: w.kualitas.toFixed(2),
          bobotHarga: w.harga.toFixed(2),
          bobotKetepatan: w.ketepatan.toFixed(2),
          bobotPelayanan: w.pelayanan.toFixed(2),
          skorTotal,
          catatan: input.catatan || null,
          evaluatedBy: session.userId,
          evaluatedByEmail: session.email,
        })
        .returning()

      await recordAuditTrail(tdb, {
        tableName: 'vendor_evaluations',
        recordId: created.id,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: null,
        newValues: created as unknown as Record<string, unknown>,
      })

      return { item: created }
    },
  })
}
