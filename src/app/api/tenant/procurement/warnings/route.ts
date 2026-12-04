import { NextResponse } from 'next/server'
import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import { withTenant } from '@/db/tenant-context'
import {
  masterMaterials,
  masterVendors,
  purchaseOrders,
  purchaseRequests,
  stockMovements,
  stockOpnameItems,
  stockOpnames,
  vendorLegalDocs,
  warehouseMinStocks,
  warehouses,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { toNumber } from '@/lib/decimal'
import { getTenantAuthContext } from '@/lib/tenant-server'
import { computeLegalDocStatus } from '@/lib/vendor-calc'

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  try {
    await assertModuleAccess(tenant.id, 'purchase-procurement', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const now = new Date()
    const warnings: Array<{
      category: string
      severity: 'high' | 'medium'
      title: string
      detail: string
      link: string
    }> = []

    const waitingPrs = await tdb
      .select()
      .from(purchaseRequests)
      .where(eq(purchaseRequests.status, 'diajukan'))
    for (const pr of waitingPrs) {
      warnings.push({
        category: 'Approval PR',
        severity: 'medium',
        title: `PR menunggu persetujuan: ${pr.nomor}`,
        detail: `Total estimasi Rp ${toNumber(pr.totalEstimasi).toLocaleString('id-ID')}`,
        link: '/module/workflow-approval/pusat-persetujuan',
      })
    }

    const activePos = await tdb
      .select()
      .from(purchaseOrders)
      .where(inArray(purchaseOrders.status, ['diajukan', 'disetujui', 'dikirim', 'diterima_sebagian']))
    for (const po of activePos) {
      if (po.status === 'diajukan') {
        warnings.push({
          category: 'Approval PO',
          severity: 'medium',
          title: `PO menunggu persetujuan: ${po.nomor}`,
          detail: `Nilai Rp ${toNumber(po.grandTotal).toLocaleString('id-ID')}`,
          link: '/module/workflow-approval/pusat-persetujuan',
        })
      } else if (po.tanggalKirimJanji < now) {
        warnings.push({
          category: 'PO Terlambat',
          severity: 'high',
          title: `PO melewati janji kirim: ${po.nomor}`,
          detail: `Janji kirim: ${po.tanggalKirimJanji.toISOString().slice(0, 10)}`,
          link: '/module/purchase-procurement/purchase-order',
        })
      }
    }

    // Cek dokumen legal vendor
    const vendors = await tdb
      .select()
      .from(masterVendors)
      .where(isNull(masterVendors.deletedAt))
    const vendorMap = new Map(vendors.map((v) => [v.id, v]))
    const docs = await tdb.select().from(vendorLegalDocs)
    for (const d of docs) {
      const st = computeLegalDocStatus(d.expiresAt, now)
      if (st.status === 'kedaluwarsa' || st.status === 'segera_berakhir') {
        const vName = vendorMap.get(d.vendorId)?.nama ?? 'Vendor'
        warnings.push({
          category: 'Legal Vendor',
          severity: st.status === 'kedaluwarsa' ? 'high' : 'medium',
          title: `${d.docType} ${vName} ${st.status === 'kedaluwarsa' ? 'kedaluwarsa' : `berakhir ${st.daysRemaining} hari lagi`}`,
          detail: `No: ${d.docNumber}`,
          link: '/module/vendor-management-system',
        })
      }
    }

    // Cek stok menipis
    const whs = await tdb.select().from(warehouses).where(isNull(warehouses.deletedAt))
    const mats = await tdb.select().from(masterMaterials).where(isNull(masterMaterials.deletedAt))
    const whMap = new Map(whs.map((w) => [w.id, w]))
    const matMap = new Map(mats.map((m) => [m.id, m]))
    const minOverrides = await tdb.select().from(warehouseMinStocks)
    const moves = await tdb
      .select()
      .from(stockMovements)
      .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))

    const seen = new Set<string>()
    for (const m of moves) {
      const key = `${m.warehouseId}:${m.materialId}`
      if (seen.has(key)) continue
      seen.add(key)
      const mat = matMap.get(m.materialId)
      const wh = whMap.get(m.warehouseId)
      if (!mat || !wh) continue
      const ov = minOverrides.find((o) => o.warehouseId === wh.id && o.materialId === mat.id)
      const minVal = toNumber(ov?.minStock ?? mat.minStock)
      const curVal = toNumber(m.balanceQtyAfter)
      if (minVal > 0 && curVal <= minVal) {
        warnings.push({
          category: 'Stok Menipis',
          severity: curVal <= 0 ? 'high' : 'medium',
          title: `Stok menipis: ${mat.nama} (${wh.nama})`,
          detail: `Sisa ${curVal} ${mat.baseUnit} (min ${minVal} ${mat.baseUnit})`,
          link: '/module/inventory/stok-kartu-stok',
        })
      }
    }

    // Cek opname selisih besar
    const recentOpnames = await tdb
      .select()
      .from(stockOpnames)
      .orderBy(desc(stockOpnames.createdAt))
      .limit(10)
    if (recentOpnames.length > 0) {
      const opItems = await tdb
        .select()
        .from(stockOpnameItems)
        .where(inArray(stockOpnameItems.opnameId, recentOpnames.map((o) => o.id)))
      for (const op of recentOpnames) {
        const lines = opItems.filter((i) => i.opnameId === op.id)
        const bigDiff = lines.some(
          (l) => toNumber(l.systemQty) > 0 && Math.abs(toNumber(l.diffQty)) / toNumber(l.systemQty) >= 0.1
        )
        if (bigDiff) {
          warnings.push({
            category: 'Selisih Opname',
            severity: 'high',
            title: `Selisih opname >= 10%: ${op.nomor}`,
            detail: `Status: ${op.status}`,
            link: '/module/inventory/stock-opname',
          })
        }
      }
    }

    return { warnings }
  })

  return NextResponse.json(data)
}
