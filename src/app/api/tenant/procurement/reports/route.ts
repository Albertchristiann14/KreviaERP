import { NextRequest, NextResponse } from 'next/server'
import { desc, inArray, isNull } from 'drizzle-orm'
import * as XLSX from 'xlsx'
import { withTenant } from '@/db/tenant-context'
import {
  masterMaterials,
  masterVendors,
  materialIssueItems,
  materialIssues,
  projects,
  purchaseOrderItems,
  purchaseOrders,
  stockMovements,
  warehouses,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { subQty, toNumber } from '@/lib/decimal'
import { formatTanggal } from '@/lib/format'
import { getTenantAuthContext } from '@/lib/tenant-server'

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  try {
    await assertModuleAccess(tenant.id, 'purchase-procurement', session.userId, 'export')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const type = req.nextUrl.searchParams.get('type') ?? 'po_outstanding'
  const wb = XLSX.utils.book_new()
  let filename = 'laporan.xlsx'

  if (type === 'template_opening_balance') {
    const rows = [
      ['kode_gudang', 'kode_material', 'qty', 'satuan', 'harga_satuan', 'catatan'],
      ['GDG-PUSAT', 'MAT-SMN-50', 100, 'sak', 72000, 'Saldo awal contoh'],
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Template Saldo Awal')
    filename = 'template-saldo-awal-stok.xlsx'
  } else if (type === 'template_vendors') {
    const rows = [
      ['kode', 'nama', 'kategori', 'npwp', 'termin_hari', 'pic_nama', 'pic_telepon'],
      ['VND-001', 'PT Sumber Beton Jaya', 'Material', '01.234.567.8-001.000', 30, 'Budi', '08123456789'],
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Template Vendor')
    filename = 'template-vendor.xlsx'
  } else if (type === 'po_outstanding') {
    const rows = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
      const pos = await tdb
        .select()
        .from(purchaseOrders)
        .where(inArray(purchaseOrders.status, ['disetujui', 'dikirim', 'diterima_sebagian']))
        .orderBy(desc(purchaseOrders.createdAt))
      const vendors = await tdb.select().from(masterVendors)
      const vMap = new Map(vendors.map((v) => [v.id, v.nama]))
      const poItems =
        pos.length > 0
          ? await tdb.select().from(purchaseOrderItems).where(inArray(purchaseOrderItems.poId, pos.map((p) => p.id)))
          : []
      return pos.flatMap((po) =>
        poItems
          .filter((i) => i.poId === po.id && toNumber(subQty(i.qtyOrdered, i.qtyReceived)) > 0)
          .map((i) => [
            po.nomor,
            vMap.get(po.vendorId) ?? '-',
            formatTanggal(po.tanggalKirimJanji),
            i.uraian,
            i.satuan,
            toNumber(i.qtyOrdered),
            toNumber(i.qtyReceived),
            toNumber(subQty(i.qtyOrdered, i.qtyReceived)),
            toNumber(i.hargaSatuan),
          ])
      )
    })
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['No. PO', 'Vendor', 'Janji Kirim', 'Item', 'Satuan', 'Dipesan', 'Diterima', 'Sisa', 'Harga Satuan'],
        ...rows,
      ]),
      'PO Outstanding'
    )
    filename = 'laporan-po-outstanding.xlsx'
  } else if (type === 'material_usage') {
    const rows = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
      const issues = await tdb.select().from(materialIssues).orderBy(desc(materialIssues.createdAt))
      const projs = await tdb.select().from(projects)
      const pMap = new Map(projs.map((p) => [p.id, p.nama]))
      const items =
        issues.length > 0
          ? await tdb.select().from(materialIssueItems).where(inArray(materialIssueItems.issueId, issues.map((i) => i.id)))
          : []
      return issues.flatMap((iss) =>
        items
          .filter((i) => i.issueId === iss.id)
          .map((i) => [
            iss.nomor,
            formatTanggal(iss.tanggalKeluar),
            pMap.get(iss.projectId) ?? '-',
            i.uraian,
            i.satuan,
            toNumber(i.qty),
            toNumber(i.unitCost),
            toNumber(i.totalCost),
          ])
      )
    })
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['No. Pemakaian', 'Tanggal', 'Proyek', 'Material', 'Satuan', 'Qty', 'Harga Unit', 'Total Biaya'],
        ...rows,
      ]),
      'Pemakaian Material'
    )
    filename = 'laporan-pemakaian-material.xlsx'
  } else {
    // stock_valuation
    const rows = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
      const whs = await tdb.select().from(warehouses).where(isNull(warehouses.deletedAt))
      const mats = await tdb.select().from(masterMaterials).where(isNull(masterMaterials.deletedAt))
      const wMap = new Map(whs.map((w) => [w.id, w.nama]))
      const mMap = new Map(mats.map((m) => [m.id, m]))
      const moves = await tdb
        .select()
        .from(stockMovements)
        .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
      const seen = new Set<string>()
      const out: Array<Array<string | number>> = []
      for (const m of moves) {
        const k = `${m.warehouseId}:${m.materialId}`
        if (seen.has(k)) continue
        seen.add(k)
        const mat = mMap.get(m.materialId)
        out.push([
          wMap.get(m.warehouseId) ?? '-',
          mat?.kode ?? '-',
          mat?.nama ?? '-',
          mat?.baseUnit ?? '-',
          toNumber(m.balanceQtyAfter),
          toNumber(m.avgCostAfter),
          toNumber(m.balanceValueAfter),
        ])
      }
      return out
    })
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['Gudang', 'Kode Material', 'Nama Material', 'Satuan', 'Qty', 'Harga Rata-rata', 'Nilai Stok'],
        ...rows,
      ]),
      'Valuasi Stok'
    )
    filename = 'laporan-valuasi-stok.xlsx'
  }

  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  })
}
