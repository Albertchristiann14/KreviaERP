import { NextRequest } from 'next/server'
import { isNull } from 'drizzle-orm'
import { z } from 'zod'
import { masterMaterials, warehouses } from '@/db/tenant/schema'
import { recordAuditTrail } from '@/lib/audit-trail'
import { recordStockMovement } from '@/lib/inventory-calc'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'

const importOpeningSchema = z.object({
  rows: z
    .array(
      z.object({
        kodeGudang: z.string().trim().min(1),
        kodeMaterial: z.string().trim().min(1),
        qty: z.coerce.number().positive(),
        satuan: z.string().trim().optional(),
        hargaSatuan: z.coerce.number().min(0),
        catatan: z.string().trim().optional(),
      })
    )
    .min(1),
})

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'inventory',
    action: 'create',
    schema: importOpeningSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const whList = await tdb.select().from(warehouses).where(isNull(warehouses.deletedAt))
      const matList = await tdb.select().from(masterMaterials).where(isNull(masterMaterials.deletedAt))
      const whByCode = new Map(whList.map((w) => [w.kode.toUpperCase(), w]))
      const matByCode = new Map(matList.map((m) => [m.kode.toUpperCase(), m]))

      const docNum = await nextDocumentNumber(client, {
        docType: 'saldo_awal',
        defaultPrefix: 'SAW',
      })

      let importedCount = 0
      for (const row of input.rows) {
        const wh = whByCode.get(row.kodeGudang.toUpperCase())
        const mat = matByCode.get(row.kodeMaterial.toUpperCase())
        if (!wh) throw new BusinessRuleError(`Kode gudang "${row.kodeGudang}" tidak ditemukan.`)
        if (!mat) throw new BusinessRuleError(`Kode material "${row.kodeMaterial}" tidak ditemukan.`)

        await recordStockMovement(tdb, client, {
          warehouseId: wh.id,
          materialId: mat.id,
          movementType: 'saldo_awal',
          refDocType: 'opening_balance',
          refDocId: docNum,
          refDocNumber: docNum,
          direction: 'in',
          qtyInput: row.qty,
          unitInput: row.satuan || mat.baseUnit,
          unitCostIn: row.hargaSatuan,
          catatan: row.catatan ?? 'Impor Saldo Awal Excel',
          actorId: session.userId,
        })
        importedCount += 1
      }

      await recordAuditTrail(tdb, {
        tableName: 'stock_movements',
        recordId: docNum,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: null,
        newValues: { docNum, importedCount },
      })

      return { docNumber: docNum, importedCount }
    },
  })
}
