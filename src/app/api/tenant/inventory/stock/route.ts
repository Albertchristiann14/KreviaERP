import { NextRequest, NextResponse } from 'next/server'
import { and, asc, desc, eq, gte, isNull, lte } from 'drizzle-orm'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import * as XLSX from 'xlsx'
import { withTenant } from '@/db/tenant-context'
import {
  masterMaterials,
  stockMovements,
  tenantProfiles,
  tenantRoles,
  tenantUserRoles,
  warehouseMinStocks,
  warehouseUserAccess,
  warehouses,
  type PrintConfig,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { addMoney, toNumber } from '@/lib/decimal'
import { formatRupiah, formatTanggal } from '@/lib/format'
import { getInventoryValuationMethod } from '@/lib/inventory-calc'
import { addPageNumbers, drawCompanyLetterhead } from '@/lib/pdf-export'
import { getTenantAuthContext } from '@/lib/tenant-server'

const DEFAULT_PRINT: PrintConfig = {
  preset: 'ringkas',
  showCode: true,
  showUnit: true,
  showVolume: true,
  showUnitPrice: true,
  showAnalysisBreakdown: false,
  showTerbilang: false,
  showPageNumbers: true,
  showLetterhead: true,
  signersOrder: ['Admin Gudang', 'Kepala Logistik'],
}

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  const sp = req.nextUrl.searchParams
  const format = sp.get('format') // 'xlsx' | 'pdf' | null

  try {
    await assertModuleAccess(tenant.id, 'inventory', session.userId, format ? 'export' : 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const warehouseId = sp.get('warehouseId') || ''
  const materialId = sp.get('materialId') || ''
  const dateFrom = sp.get('from') || ''
  const dateTo = sp.get('to') || ''

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const userRoles = await tdb
      .select({ kode: tenantRoles.kode })
      .from(tenantUserRoles)
      .innerJoin(tenantRoles, eq(tenantUserRoles.roleId, tenantRoles.id))
      .where(eq(tenantUserRoles.userId, session.userId))

    const isPrivileged = userRoles.some(
      (r) => r.kode === 'super_admin' || r.kode === 'admin' || r.kode === 'auditor'
    )

    const allWh = await tdb
      .select()
      .from(warehouses)
      .where(isNull(warehouses.deletedAt))
      .orderBy(asc(warehouses.kode))

    const whAccess = await tdb.select().from(warehouseUserAccess)
    const allowedWh = allWh.filter((w) => {
      if (isPrivileged) return true
      const rows = whAccess.filter((a) => a.warehouseId === w.id)
      return rows.length === 0 || rows.some((a) => a.userId === session.userId)
    })
    const allowedWhIds = new Set(allowedWh.map((w) => w.id))

    const materials = await tdb
      .select()
      .from(masterMaterials)
      .where(isNull(masterMaterials.deletedAt))
      .orderBy(asc(masterMaterials.kode))

    const minOverrides = await tdb.select().from(warehouseMinStocks)
    const valuation = await getInventoryValuationMethod(tdb)

    const allMovements = await tdb
      .select()
      .from(stockMovements)
      .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))

    // Hitung saldo terbaru per (warehouseId, materialId) dari ledger immutable
    const latestMap = new Map<string, (typeof allMovements)[number]>()
    for (const m of allMovements) {
      if (!allowedWhIds.has(m.warehouseId)) continue
      const key = `${m.warehouseId}:${m.materialId}`
      if (!latestMap.has(key)) {
        latestMap.set(key, m)
      }
    }

    const whMap = new Map(allowedWh.map((w) => [w.id, w]))
    const matMap = new Map(materials.map((m) => [m.id, m]))

    const balances: Array<{
      warehouseId: string
      warehouseCode: string
      warehouseName: string
      materialId: string
      materialCode: string
      materialName: string
      baseUnit: string
      conversionUnit: string | null
      conversionFactor: string
      qty: string
      value: string
      avgCost: string
      minStock: string
      isLowStock: boolean
    }> = []

    let totalInventoryValue = '0.00'
    const valueByWarehouse = new Map<string, string>()

    for (const latest of latestMap.values()) {
      const wh = whMap.get(latest.warehouseId)
      const mat = matMap.get(latest.materialId)
      if (!wh || !mat) continue
      if (warehouseId && wh.id !== warehouseId) continue
      if (materialId && mat.id !== materialId) continue

      const override = minOverrides.find(
        (o) => o.warehouseId === wh.id && o.materialId === mat.id
      )
      const minStock = override?.minStock ?? mat.minStock
      const qtyNum = toNumber(latest.balanceQtyAfter)
      const isLowStock = toNumber(minStock) > 0 && qtyNum <= toNumber(minStock)

      balances.push({
        warehouseId: wh.id,
        warehouseCode: wh.kode,
        warehouseName: wh.nama,
        materialId: mat.id,
        materialCode: mat.kode,
        materialName: mat.nama,
        baseUnit: mat.baseUnit,
        conversionUnit: mat.conversionUnit,
        conversionFactor: mat.conversionFactor,
        qty: latest.balanceQtyAfter,
        value: latest.balanceValueAfter,
        avgCost: latest.avgCostAfter,
        minStock,
        isLowStock,
      })

      totalInventoryValue = addMoney(totalInventoryValue, latest.balanceValueAfter)
      valueByWarehouse.set(
        wh.nama,
        addMoney(valueByWarehouse.get(wh.nama) ?? '0.00', latest.balanceValueAfter)
      )
    }

    // Filter Kartu Stok
    const moveConditions = []
    if (warehouseId) moveConditions.push(eq(stockMovements.warehouseId, warehouseId))
    if (materialId) moveConditions.push(eq(stockMovements.materialId, materialId))
    if (dateFrom) moveConditions.push(gte(stockMovements.createdAt, new Date(dateFrom)))
    if (dateTo) {
      const end = new Date(dateTo)
      end.setHours(23, 59, 59, 999)
      moveConditions.push(lte(stockMovements.createdAt, end))
    }

    const filteredMovementsRaw =
      moveConditions.length > 0
        ? await tdb
            .select()
            .from(stockMovements)
            .where(and(...moveConditions))
            .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
            .limit(200)
        : allMovements.slice(0, 200)

    const movements = filteredMovementsRaw
      .filter((m) => allowedWhIds.has(m.warehouseId))
      .map((m) => ({
        ...m,
        warehouseName: whMap.get(m.warehouseId)?.nama ?? '-',
        materialCode: matMap.get(m.materialId)?.kode ?? '-',
        materialName: matMap.get(m.materialId)?.nama ?? '-',
        baseUnit: matMap.get(m.materialId)?.baseUnit ?? '-',
      }))

    const [profileRow] = await tdb.select().from(tenantProfiles).limit(1)

    return {
      valuation,
      kpis: {
        totalSku: materials.filter((m) => m.isStockItem).length,
        totalInventoryValue: toNumber(totalInventoryValue),
        lowStockCount: balances.filter((b) => b.isLowStock).length,
        totalMovements: allMovements.length,
      },
      valueByWarehouse: Array.from(valueByWarehouse.entries()).map(([name, val]) => ({
        name,
        nilai: toNumber(val),
      })),
      balances,
      movements,
      warehouses: allowedWh,
      materials,
      profile: profileRow
        ? {
            companyName: profileRow.companyName,
            companyCode: profileRow.companyCode,
            npwp: profileRow.npwp,
            address: profileRow.address,
            phone: profileRow.phone,
            email: profileRow.email,
            printConfig: { ...DEFAULT_PRINT, ...profileRow.printConfig },
          }
        : {
            companyName: tenant.slug.toUpperCase(),
            companyCode: 'KRV',
            npwp: null,
            address: null,
            phone: null,
            email: null,
            printConfig: DEFAULT_PRINT,
          },
    }
  })

  if (format === 'xlsx') {
    const wb = XLSX.utils.book_new()
    const rows: Array<Array<string | number>> = [
      ['Tanggal', 'Gudang', 'Kode Material', 'Nama Material', 'Tipe Mutasi', 'No. Referensi', 'Qty Input', 'Satuan', 'Qty Dasar', 'Harga Satuan', 'Total Nilai', 'Saldo Qty', 'Saldo Nilai'],
      ...data.movements.map((m) => [
        formatTanggal(m.createdAt),
        m.warehouseName,
        m.materialCode,
        m.materialName,
        m.movementType,
        m.refDocNumber,
        toNumber(m.qtyInput),
        m.unitInput,
        toNumber(m.qtyBase),
        toNumber(m.unitCost),
        toNumber(m.totalCost),
        toNumber(m.balanceQtyAfter),
        toNumber(m.balanceValueAfter),
      ]),
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Kartu Stok')
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="kartu-stok.xlsx"',
      },
    })
  }

  if (format === 'pdf') {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
    let y = drawCompanyLetterhead(doc, data.profile)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.setTextColor(11, 31, 75)
    doc.text('KARTU STOK & MUTASI PERSEDIAAN', 14, y)
    y += 5

    autoTable(doc, {
      startY: y,
      head: [['Tanggal', 'Gudang', 'Material', 'Tipe', 'Referensi', 'Qty Dasar', 'Harga/Unit', 'Total', 'Saldo Qty', 'Saldo Nilai']],
      body: data.movements.map((m) => [
        formatTanggal(m.createdAt),
        m.warehouseName,
        `${m.materialCode} ${m.materialName}`,
        m.movementType,
        m.refDocNumber,
        `${toNumber(m.qtyBase)} ${m.baseUnit}`,
        formatRupiah(toNumber(m.unitCost)),
        formatRupiah(toNumber(m.totalCost)),
        `${toNumber(m.balanceQtyAfter)} ${m.baseUnit}`,
        formatRupiah(toNumber(m.balanceValueAfter)),
      ]),
      theme: 'grid',
      headStyles: { fillColor: [11, 31, 75], textColor: [255, 255, 255], fontSize: 7.5 },
      styles: { fontSize: 7, cellPadding: 1.8 },
      margin: { left: 14, right: 14, bottom: 16 },
    })

    if (data.profile.printConfig.showPageNumbers) {
      addPageNumbers(doc)
    }

    const buf = doc.output('arraybuffer')
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline; filename="kartu-stok.pdf"',
      },
    })
  }

  return NextResponse.json(data)
}
