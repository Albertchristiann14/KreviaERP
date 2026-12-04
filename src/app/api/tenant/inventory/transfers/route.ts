import { NextRequest, NextResponse } from 'next/server'
import { desc, eq, inArray, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  masterMaterials,
  stockTransferItems,
  stockTransfers,
  tenantProfiles,
  warehouses,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { normalizeQty } from '@/lib/decimal'
import { assertWarehouseAccess, recordStockMovement } from '@/lib/inventory-calc'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createTransferSchema = z.object({
  fromWarehouseId: z.string().uuid(),
  toWarehouseId: z.string().uuid(),
  catatan: z.string().trim().max(300).optional().nullable(),
  items: z
    .array(
      z.object({
        materialId: z.string().uuid(),
        qtySent: z.coerce.number().positive(),
      })
    )
    .min(1),
})

const receiveTransferSchema = z.object({
  id: z.string().uuid(),
  items: z
    .array(
      z.object({
        itemId: z.string().uuid(),
        qtyReceived: z.coerce.number().min(0),
        discrepancyNote: z.string().trim().max(200).optional().nullable(),
      })
    )
    .min(1),
})

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'inventory', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const rows = await tdb.select().from(stockTransfers).orderBy(desc(stockTransfers.createdAt)).limit(50)
    const ids = rows.map((r) => r.id)
    const items =
      ids.length > 0
        ? await tdb.select().from(stockTransferItems).where(inArray(stockTransferItems.transferId, ids))
        : []
    const whs = await tdb.select().from(warehouses).where(isNull(warehouses.deletedAt))
    const whMap = new Map(whs.map((w) => [w.id, w]))

    return {
      items: rows.map((t) => ({
        ...t,
        fromWarehouseName: whMap.get(t.fromWarehouseId)?.nama ?? '-',
        toWarehouseName: whMap.get(t.toWarehouseId)?.nama ?? '-',
        lines: items.filter((i) => i.transferId === t.id),
      })),
    }
  })
  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'inventory',
    action: 'create',
    schema: createTransferSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      if (input.fromWarehouseId === input.toWarehouseId) {
        throw new BusinessRuleError('Gudang asal dan tujuan tidak boleh sama.')
      }
      await assertWarehouseAccess(tdb, session.userId, input.fromWarehouseId)

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const nomor = await nextDocumentNumber(client, {
        docType: 'transfer_stok',
        defaultPrefix: 'TRF',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [created] = await tdb
        .insert(stockTransfers)
        .values({
          nomor,
          fromWarehouseId: input.fromWarehouseId,
          toWarehouseId: input.toWarehouseId,
          status: 'dikirim',
          catatan: input.catatan || null,
          shippedAt: new Date(),
          createdBy: session.userId,
        })
        .returning()

      for (const reqItem of input.items) {
        const [mat] = await tdb
          .select()
          .from(masterMaterials)
          .where(eq(masterMaterials.id, reqItem.materialId))
          .limit(1)
        if (!mat) throw new BusinessRuleError('Material tidak ditemukan.')

        const moved = await recordStockMovement(tdb, client, {
          warehouseId: input.fromWarehouseId,
          materialId: reqItem.materialId,
          movementType: 'transfer_keluar',
          refDocType: 'stock_transfer',
          refDocId: created.id,
          refDocNumber: nomor,
          direction: 'out',
          qtyInput: reqItem.qtySent,
          unitInput: mat.baseUnit,
          catatan: input.catatan ?? 'Transfer keluar gudang',
          actorId: session.userId,
        })

        await tdb.insert(stockTransferItems).values({
          transferId: created.id,
          materialId: reqItem.materialId,
          uraian: mat.nama,
          satuan: mat.baseUnit,
          qtySent: normalizeQty(reqItem.qtySent),
          qtyReceived: '0.0000',
          unitCost: moved.unitCost,
        })
      }

      await recordAuditTrail(tdb, {
        tableName: 'stock_transfers',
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

export async function PATCH(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'inventory',
    action: 'edit',
    schema: receiveTransferSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const [transfer] = await tdb
        .select()
        .from(stockTransfers)
        .where(eq(stockTransfers.id, input.id))
        .limit(1)
      if (!transfer || transfer.status !== 'dikirim') {
        throw new BusinessRuleError('Transfer tidak ditemukan atau sudah diterima.')
      }
      await assertWarehouseAccess(tdb, session.userId, transfer.toWarehouseId)

      const items = await tdb
        .select()
        .from(stockTransferItems)
        .where(eq(stockTransferItems.transferId, transfer.id))

      for (const reqLine of input.items) {
        const line = items.find((i) => i.id === reqLine.itemId)
        if (!line) continue

        await tdb
          .update(stockTransferItems)
          .set({
            qtyReceived: normalizeQty(reqLine.qtyReceived),
            discrepancyNote: reqLine.discrepancyNote || null,
          })
          .where(eq(stockTransferItems.id, line.id))

        if (reqLine.qtyReceived > 0) {
          await recordStockMovement(tdb, client, {
            warehouseId: transfer.toWarehouseId,
            materialId: line.materialId,
            movementType: 'transfer_masuk',
            refDocType: 'stock_transfer',
            refDocId: transfer.id,
            refDocNumber: transfer.nomor,
            direction: 'in',
            qtyInput: reqLine.qtyReceived,
            unitInput: line.satuan,
            unitCostIn: line.unitCost,
            catatan: reqLine.discrepancyNote
              ? `Transfer masuk (selisih: ${reqLine.discrepancyNote})`
              : 'Transfer masuk gudang',
            actorId: session.userId,
          })
        }
      }

      const [updated] = await tdb
        .update(stockTransfers)
        .set({ status: 'diterima', receivedAt: new Date() })
        .where(eq(stockTransfers.id, transfer.id))
        .returning()

      return { item: updated }
    },
  })
}
