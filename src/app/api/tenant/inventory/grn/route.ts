import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  goodsReceiptItems,
  goodsReceipts,
  masterMaterials,
  masterVendors,
  projects,
  purchaseOrderItems,
  purchaseOrders,
  tenantNotifications,
  tenantProfiles,
  warehouses,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { emitAccountingOutbox, recordProjectCostEntry } from '@/lib/cost-ledger'
import { addQty, mulQtyMoney, normalizeQty, subQty, toNumber } from '@/lib/decimal'
import { assertWarehouseAccess, recordStockMovement } from '@/lib/inventory-calc'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'
import { getProcurementConfig } from '@/lib/vendor-calc'

const createGrnSchema = z.object({
  poId: z.string().uuid(),
  warehouseId: z.string().uuid().optional().nullable(),
  suratJalanNomor: z.string().trim().min(1, 'Nomor surat jalan vendor wajib diisi.'),
  tanggalTerima: z.string().optional(),
  catatan: z.string().trim().max(500).optional().nullable(),
  items: z
    .array(
      z.object({
        poItemId: z.string().uuid(),
        qtyReceived: z.coerce.number().min(0),
        qtyRejected: z.coerce.number().min(0).default(0),
        rejectReason: z.string().trim().max(200).optional().nullable(),
      })
    )
    .min(1),
})

const patchGrnSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('post'),
    id: z.string().uuid(),
  }),
  z.object({
    action: z.literal('reverse'),
    id: z.string().uuid(),
    reason: z.string().trim().min(5, 'Alasan reversal GRN wajib diisi.'),
  }),
])

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }
  try {
    await assertModuleAccess(tenant.id, 'inventory', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const rows = await tdb.select().from(goodsReceipts).orderBy(desc(goodsReceipts.createdAt)).limit(50)
    const grnIds = rows.map((r) => r.id)
    const items =
      grnIds.length > 0
        ? await tdb.select().from(goodsReceiptItems).where(inArray(goodsReceiptItems.grnId, grnIds))
        : []

    const eligiblePos = await tdb
      .select()
      .from(purchaseOrders)
      .where(inArray(purchaseOrders.status, ['disetujui', 'dikirim', 'diterima_sebagian']))
      .orderBy(desc(purchaseOrders.createdAt))

    const poIds = eligiblePos.map((p) => p.id)
    const poItems =
      poIds.length > 0
        ? await tdb.select().from(purchaseOrderItems).where(inArray(purchaseOrderItems.poId, poIds))
        : []

    const vendors = await tdb.select().from(masterVendors)
    const whs = await tdb.select().from(warehouses).where(isNull(warehouses.deletedAt))
    const projs = await tdb.select({ id: projects.id, kode: projects.kode, nama: projects.nama }).from(projects)

    const vendorMap = new Map(vendors.map((v) => [v.id, v]))
    const whMap = new Map(whs.map((w) => [w.id, w]))
    const projMap = new Map(projs.map((p) => [p.id, p]))

    return {
      items: rows.map((g) => ({
        ...g,
        warehouseName: g.warehouseId ? whMap.get(g.warehouseId)?.nama ?? '-' : 'Direct Proyek',
        projectName: g.projectId ? projMap.get(g.projectId)?.nama ?? '-' : '-',
        lines: items.filter((i) => i.grnId === g.id),
      })),
      eligiblePos: eligiblePos.map((p) => ({
        ...p,
        vendorName: vendorMap.get(p.vendorId)?.nama ?? '-',
        lines: poItems.filter((i) => i.poId === p.id),
      })),
      warehouses: whs,
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'inventory',
    action: 'create',
    schema: createGrnSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const [po] = await tdb
        .select()
        .from(purchaseOrders)
        .where(eq(purchaseOrders.id, input.poId))
        .limit(1)
      if (!po) throw new BusinessRuleError('PO tidak ditemukan.')
      if (!['disetujui', 'dikirim', 'diterima_sebagian'].includes(po.status)) {
        throw new BusinessRuleError(`PO berstatus "${po.status}" tidak dapat dibuatkan GRN.`)
      }

      const warehouseId = po.isDirectToProject ? null : input.warehouseId || po.warehouseId
      if (!po.isDirectToProject && !warehouseId) {
        throw new BusinessRuleError('Gudang penerimaan wajib dipilih untuk item stok.')
      }
      if (warehouseId) {
        await assertWarehouseAccess(tdb, session.userId, warehouseId)
      }

      const poItems = await tdb
        .select()
        .from(purchaseOrderItems)
        .where(eq(purchaseOrderItems.poId, po.id))

      const procCfg = await getProcurementConfig(tdb)
      const toleranceFactor = 1 + toNumber(procCfg.grnTolerancePercent) / 100

      const grnLines: Array<{
        poItemId: string
        materialId: string | null
        rabItemId: string | null
        kategoriBiaya: string
        uraian: string
        satuan: string
        qtyReceived: string
        qtyRejected: string
        rejectReason: string | null
        hargaSatuan: string
        subtotal: string
      }> = []

      for (const reqLine of input.items) {
        const poItem = poItems.find((i) => i.id === reqLine.poItemId)
        if (!poItem) throw new BusinessRuleError('Item PO tidak ditemukan.')

        const ordered = toNumber(poItem.qtyOrdered)
        const alreadyReceived = toNumber(poItem.qtyReceived)
        const maxAllowed = ordered * toleranceFactor - alreadyReceived

        if (reqLine.qtyReceived > maxAllowed + 0.0001) {
          throw new BusinessRuleError(
            `Qty diterima (${reqLine.qtyReceived}) untuk "${poItem.uraian}" melebihi sisa PO & toleransi (${maxAllowed.toFixed(4)}).`
          )
        }

        const qtyRec = normalizeQty(reqLine.qtyReceived)
        const subtotal = mulQtyMoney(qtyRec, poItem.hargaSatuan)

        grnLines.push({
          poItemId: poItem.id,
          materialId: poItem.materialId,
          rabItemId: poItem.rabItemId,
          kategoriBiaya: poItem.kategoriBiaya,
          uraian: poItem.uraian,
          satuan: poItem.satuan,
          qtyReceived: qtyRec,
          qtyRejected: normalizeQty(reqLine.qtyRejected),
          rejectReason: reqLine.rejectReason || null,
          hargaSatuan: poItem.hargaSatuan,
          subtotal,
        })
      }

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const nomor = await nextDocumentNumber(client, {
        docType: 'grn',
        defaultPrefix: 'GRN',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [created] = await tdb
        .insert(goodsReceipts)
        .values({
          nomor,
          poId: po.id,
          warehouseId,
          projectId: po.projectId,
          isDirectToProject: po.isDirectToProject,
          suratJalanNomor: input.suratJalanNomor,
          tanggalTerima: input.tanggalTerima ? new Date(input.tanggalTerima) : new Date(),
          status: 'draft',
          catatan: input.catatan || null,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      await tdb.insert(goodsReceiptItems).values(
        grnLines.map((l) => ({
          grnId: created.id,
          ...l,
        }))
      )

      await recordAuditTrail(tdb, {
        tableName: 'goods_receipts',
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
    schema: patchGrnSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      // Row-level lock FOR UPDATE mencegah double-posting GRN bersamaan
      const locked = await client.query<{ id: string; status: string }>(
        `SELECT id, status FROM goods_receipts WHERE id = $1 FOR UPDATE`,
        [input.id]
      )
      if (locked.rows.length === 0) {
        throw new BusinessRuleError('GRN tidak ditemukan.')
      }

      const [grn] = await tdb
        .select()
        .from(goodsReceipts)
        .where(eq(goodsReceipts.id, input.id))
        .limit(1)

      if (input.action === 'post') {
        if (grn.status !== 'draft') {
          throw new BusinessRuleError(
            `GRN ${grn.nomor} sudah berstatus "${grn.status}" dan tidak dapat diposting ulang.`
          )
        }
        if (grn.warehouseId) {
          await assertWarehouseAccess(tdb, session.userId, grn.warehouseId)
        }

        const grnItems = await tdb
          .select()
          .from(goodsReceiptItems)
          .where(eq(goodsReceiptItems.grnId, grn.id))

        const [po] = await tdb
          .select()
          .from(purchaseOrders)
          .where(eq(purchaseOrders.id, grn.poId))
          .limit(1)
        const poItems = await tdb
          .select()
          .from(purchaseOrderItems)
          .where(eq(purchaseOrderItems.poId, grn.poId))

        const procCfg = await getProcurementConfig(tdb)
        const toleranceFactor = 1 + toNumber(procCfg.grnTolerancePercent) / 100

        for (const item of grnItems) {
          const poItem = poItems.find((p) => p.id === item.poItemId)
          if (!poItem) continue

          const maxAllowed =
            toNumber(poItem.qtyOrdered) * toleranceFactor - toNumber(poItem.qtyReceived)
          if (toNumber(item.qtyReceived) > maxAllowed + 0.0001) {
            throw new BusinessRuleError(
              `Qty terima "${item.uraian}" melebihi sisa PO saat posting.`
            )
          }

          if (toNumber(item.qtyReceived) > 0) {
            // Update qty_received pada PO item
            const nextReceived = addQty(poItem.qtyReceived, item.qtyReceived)
            await tdb
              .update(purchaseOrderItems)
              .set({ qtyReceived: nextReceived })
              .where(eq(purchaseOrderItems.id, poItem.id))

            // Masuk stok gudang bila bukan direct-to-project dan material bertipe stok
            let isStockEntered = false
            if (!grn.isDirectToProject && grn.warehouseId && item.materialId) {
              const [mat] = await tdb
                .select({ isStockItem: masterMaterials.isStockItem })
                .from(masterMaterials)
                .where(eq(masterMaterials.id, item.materialId))
                .limit(1)
              if (mat?.isStockItem) {
                isStockEntered = true
                await recordStockMovement(tdb, client, {
                  warehouseId: grn.warehouseId,
                  materialId: item.materialId,
                  movementType: 'grn',
                  refDocType: 'grn',
                  refDocId: grn.id,
                  refDocNumber: grn.nomor,
                  direction: 'in',
                  qtyInput: item.qtyReceived,
                  unitInput: item.satuan,
                  unitCostIn: item.hargaSatuan,
                  catatan: `Penerimaan PO ${po?.nomor ?? ''}`,
                  actorId: session.userId,
                })
              }
            }

            if (!isStockEntered && grn.projectId) {
              await recordProjectCostEntry(tdb, {
                projectId: grn.projectId,
                rabItemId: item.rabItemId,
                kategoriBiaya: item.kategoriBiaya,
                sourceType: 'grn',
                sourceId: grn.id,
                sourceNumber: grn.nomor,
                jumlah: item.subtotal,
                tanggal: grn.tanggalTerima,
                catatan: `GRN Direct ${grn.nomor} (${item.uraian})`,
                actorId: session.userId,
              })
            }
          }
        }

        // Hitung ulang status PO
        const updatedPoItems = await tdb
          .select()
          .from(purchaseOrderItems)
          .where(eq(purchaseOrderItems.poId, grn.poId))
        const allFull = updatedPoItems.every(
          (i) => toNumber(i.qtyReceived) >= toNumber(i.qtyOrdered) - 0.0001
        )
        const nextPoStatus = allFull ? 'diterima_penuh' : 'diterima_sebagian'

        await tdb
          .update(purchaseOrders)
          .set({ status: nextPoStatus, updatedAt: new Date() })
          .where(eq(purchaseOrders.id, grn.poId))

        if (po && grn.tanggalTerima > po.tanggalKirimJanji) {
          await tdb.insert(tenantNotifications).values({
            judul: `Penerimaan terlambat: ${po.nomor}`,
            pesan: `GRN ${grn.nomor} diterima melewati tanggal janji kirim.`,
            tautan: '/module/inventory/penerimaan-barang',
          })
        }

        const [posted] = await tdb
          .update(goodsReceipts)
          .set({
            status: 'posted',
            postedAt: new Date(),
            postedBy: session.userId,
            version: sql`${goodsReceipts.version} + 1`,
            updatedAt: new Date(),
          })
          .where(eq(goodsReceipts.id, grn.id))
          .returning()

        await emitAccountingOutbox(tdb, {
          eventType: 'grn_posted',
          sourceDocType: 'goods_receipt',
          sourceDocId: grn.id,
          sourceDocNumber: grn.nomor,
          payload: {
            poId: grn.poId,
            projectId: grn.projectId,
            isDirectToProject: grn.isDirectToProject,
            itemsCount: grnItems.length,
          },
        })

        await recordAuditTrail(tdb, {
          tableName: 'goods_receipts',
          recordId: grn.id,
          action: 'UPDATE',
          actorId: session.userId,
          actorEmail: session.email,
          oldValues: { status: 'draft' },
          newValues: { status: 'posted', nextPoStatus },
        })

        return { item: posted }
      }

      // REVERSAL
      if (grn.status !== 'posted') {
        throw new BusinessRuleError('Hanya GRN berstatus posted yang dapat di-reverse.')
      }

      const grnItems = await tdb
        .select()
        .from(goodsReceiptItems)
        .where(eq(goodsReceiptItems.grnId, grn.id))

      for (const item of grnItems) {
        if (toNumber(item.qtyReceived) <= 0) continue

        const [poItem] = await tdb
          .select()
          .from(purchaseOrderItems)
          .where(eq(purchaseOrderItems.id, item.poItemId))
          .limit(1)
        if (poItem) {
          const revertedQty = subQty(poItem.qtyReceived, item.qtyReceived)
          await tdb
            .update(purchaseOrderItems)
            .set({ qtyReceived: toNumber(revertedQty) < 0 ? '0.0000' : revertedQty })
            .where(eq(purchaseOrderItems.id, poItem.id))
        }

        let isStockReverted = false
        if (!grn.isDirectToProject && grn.warehouseId && item.materialId) {
          const [mat] = await tdb
            .select({ isStockItem: masterMaterials.isStockItem })
            .from(masterMaterials)
            .where(eq(masterMaterials.id, item.materialId))
            .limit(1)
          if (mat?.isStockItem) {
            isStockReverted = true
            await recordStockMovement(tdb, client, {
              warehouseId: grn.warehouseId,
              materialId: item.materialId,
              movementType: 'reversal',
              refDocType: 'grn_reversal',
              refDocId: grn.id,
              refDocNumber: `${grn.nomor}-REV`,
              direction: 'out',
              qtyInput: item.qtyReceived,
              unitInput: item.satuan,
              catatan: `Reversal GRN: ${input.reason}`,
              actorId: session.userId,
            })
          }
        }

        if (!isStockReverted && grn.projectId) {
          await recordProjectCostEntry(tdb, {
            projectId: grn.projectId,
            rabItemId: item.rabItemId,
            kategoriBiaya: item.kategoriBiaya,
            sourceType: 'grn_reversal',
            sourceId: grn.id,
            sourceNumber: `${grn.nomor}-REV`,
            jumlah: `-${item.subtotal}`,
            catatan: `Reversal GRN Direct: ${input.reason}`,
            actorId: session.userId,
          })
        }
      }

      const [reversed] = await tdb
        .update(goodsReceipts)
        .set({
          status: 'reversed',
          reversalReason: input.reason,
          version: sql`${goodsReceipts.version} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(goodsReceipts.id, grn.id))
        .returning()

      await emitAccountingOutbox(tdb, {
        eventType: 'grn_reversed',
        sourceDocType: 'goods_receipt',
        sourceDocId: grn.id,
        sourceDocNumber: grn.nomor,
        payload: { reason: input.reason },
      })

      await recordAuditTrail(tdb, {
        tableName: 'goods_receipts',
        recordId: grn.id,
        action: 'UPDATE',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: { status: 'posted' },
        newValues: { status: 'reversed', reversalReason: input.reason },
      })

      return { item: reversed }
    },
  })
}
