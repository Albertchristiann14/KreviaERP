import { NextRequest, NextResponse } from 'next/server'
import { desc, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  goodsReceiptItems,
  goodsReceipts,
  masterVendors,
  purchaseOrders,
  tenantProfiles,
  vendorReturnItems,
  vendorReturns,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { emitAccountingOutbox, recordProjectCostEntry } from '@/lib/cost-ledger'
import { mulQtyMoney, normalizeQty, sumMoney } from '@/lib/decimal'
import { assertWarehouseAccess, recordStockMovement } from '@/lib/inventory-calc'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createReturnSchema = z.object({
  grnId: z.string().uuid(),
  alasan: z.string().trim().min(5, 'Alasan retur wajib diisi.'),
  items: z
    .array(
      z.object({
        grnItemId: z.string().uuid(),
        qty: z.coerce.number().positive(),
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
    const rows = await tdb.select().from(vendorReturns).orderBy(desc(vendorReturns.createdAt)).limit(50)
    const vendors = await tdb.select().from(masterVendors)
    const vendorMap = new Map(vendors.map((v) => [v.id, v]))

    const postedGrns = await tdb
      .select()
      .from(goodsReceipts)
      .where(eq(goodsReceipts.status, 'posted'))
      .orderBy(desc(goodsReceipts.createdAt))
      .limit(30)
    const grnIds = postedGrns.map((g) => g.id)
    const grnItems =
      grnIds.length > 0
        ? await tdb.select().from(goodsReceiptItems).where(inArray(goodsReceiptItems.grnId, grnIds))
        : []

    return {
      items: rows.map((r) => ({ ...r, vendorName: vendorMap.get(r.vendorId)?.nama ?? '-' })),
      postedGrns: postedGrns.map((g) => ({
        ...g,
        lines: grnItems.filter((i) => i.grnId === g.id),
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
    schema: createReturnSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const [grn] = await tdb
        .select()
        .from(goodsReceipts)
        .where(eq(goodsReceipts.id, input.grnId))
        .limit(1)
      if (!grn || grn.status !== 'posted') {
        throw new BusinessRuleError('Retur hanya dapat dibuat dari GRN yang sudah diposting.')
      }
      if (grn.warehouseId) {
        await assertWarehouseAccess(tdb, session.userId, grn.warehouseId)
      }

      const [po] = await tdb
        .select()
        .from(purchaseOrders)
        .where(eq(purchaseOrders.id, grn.poId))
        .limit(1)
      if (!po) throw new BusinessRuleError('PO asal tidak ditemukan.')

      const grnItems = await tdb
        .select()
        .from(goodsReceiptItems)
        .where(eq(goodsReceiptItems.grnId, grn.id))

      const lines = input.items.map((reqIt) => {
        const gi = grnItems.find((g) => g.id === reqIt.grnItemId)
        if (!gi) throw new BusinessRuleError('Item GRN tidak ditemukan.')
        if (reqIt.qty > Number(gi.qtyReceived)) {
          throw new BusinessRuleError(`Qty retur melebihi qty diterima untuk ${gi.uraian}.`)
        }
        const qty = normalizeQty(reqIt.qty)
        const subtotal = mulQtyMoney(qty, gi.hargaSatuan)
        return { gi, qty, subtotal }
      })

      const totalNilai = sumMoney(lines.map((l) => l.subtotal))
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const nomor = await nextDocumentNumber(client, {
        docType: 'retur_vendor',
        defaultPrefix: 'RTV',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [created] = await tdb
        .insert(vendorReturns)
        .values({
          nomor,
          grnId: grn.id,
          vendorId: po.vendorId,
          warehouseId: grn.warehouseId,
          projectId: grn.projectId,
          alasan: input.alasan,
          totalNilai,
          status: 'posted',
          postedAt: new Date(),
          createdBy: session.userId,
        })
        .returning()

      await tdb.insert(vendorReturnItems).values(
        lines.map((l) => ({
          returnId: created.id,
          grnItemId: l.gi.id,
          materialId: l.gi.materialId,
          rabItemId: l.gi.rabItemId,
          kategoriBiaya: l.gi.kategoriBiaya,
          uraian: l.gi.uraian,
          satuan: l.gi.satuan,
          qty: l.qty,
          hargaSatuan: l.gi.hargaSatuan,
          subtotal: l.subtotal,
        }))
      )

      if (grn.warehouseId) {
        for (const l of lines) {
          if (!l.gi.materialId) continue
          await recordStockMovement(tdb, client, {
            warehouseId: grn.warehouseId,
            materialId: l.gi.materialId,
            movementType: 'retur_vendor',
            refDocType: 'vendor_return',
            refDocId: created.id,
            refDocNumber: nomor,
            direction: 'out',
            qtyInput: l.qty,
            unitInput: l.gi.satuan,
            catatan: `Retur ke vendor: ${input.alasan}`,
            actorId: session.userId,
          })
        }
      }

      if (grn.isDirectToProject && grn.projectId) {
        for (const l of lines) {
          await recordProjectCostEntry(tdb, {
            projectId: grn.projectId,
            rabItemId: l.gi.rabItemId,
            kategoriBiaya: l.gi.kategoriBiaya,
            sourceType: 'retur',
            sourceId: created.id,
            sourceNumber: nomor,
            jumlah: `-${l.subtotal}`,
            catatan: `Retur vendor: ${input.alasan}`,
            actorId: session.userId,
          })
        }
      }

      await emitAccountingOutbox(tdb, {
        eventType: 'vendor_return_posted',
        sourceDocType: 'vendor_return',
        sourceDocId: created.id,
        sourceDocNumber: nomor,
        payload: { vendorId: po.vendorId, totalNilai },
      })

      await recordAuditTrail(tdb, {
        tableName: 'vendor_returns',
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
