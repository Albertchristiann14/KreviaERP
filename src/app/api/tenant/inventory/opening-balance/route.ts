import { NextRequest } from 'next/server'
import { z } from 'zod'
import { recordAuditTrail } from '@/lib/audit-trail'
import { assertWarehouseAccess, recordStockMovement } from '@/lib/inventory-calc'
import { executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'

const openingBalanceSchema = z.object({
  warehouseId: z.string().uuid(),
  materialId: z.string().uuid(),
  qtyInput: z.coerce.number().positive('Kuantitas saldo awal harus > 0.'),
  unitInput: z.string().trim().optional(),
  unitCost: z.coerce.number().min(0, 'Harga satuan tidak boleh negatif.'),
  catatan: z.string().trim().max(300).optional().nullable(),
})

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'inventory',
    action: 'create',
    schema: openingBalanceSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      await assertWarehouseAccess(tdb, session.userId, input.warehouseId)

      const docNum = await nextDocumentNumber(client, {
        docType: 'saldo_awal',
        defaultPrefix: 'SAW',
      })

      const moved = await recordStockMovement(tdb, client, {
        warehouseId: input.warehouseId,
        materialId: input.materialId,
        movementType: 'saldo_awal',
        refDocType: 'opening_balance',
        refDocId: docNum,
        refDocNumber: docNum,
        direction: 'in',
        qtyInput: input.qtyInput,
        unitInput: input.unitInput,
        unitCostIn: input.unitCost,
        catatan: input.catatan ?? 'Saldo Awal Stok',
        actorId: session.userId,
      })

      await recordAuditTrail(tdb, {
        tableName: 'stock_movements',
        recordId: moved.movementId,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: null,
        newValues: {
          docNum,
          warehouseId: input.warehouseId,
          materialId: input.materialId,
          qtyBase: moved.qtyBase,
          totalCost: moved.totalCost,
        },
      })

      return { docNumber: docNum, movement: moved }
    },
  })
}
