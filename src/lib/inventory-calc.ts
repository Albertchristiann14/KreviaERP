import { and, asc, desc, eq, gt, sql } from 'drizzle-orm'
import type { PoolClient } from 'pg'
import type { TenantDb } from '@/db/tenant-context'
import {
  masterMaterials,
  stockFifoLayers,
  stockMovements,
  tenantNotifications,
  tenantRoles,
  tenantSettings,
  tenantUserRoles,
  warehouseMinStocks,
  warehouseUserAccess,
  warehouses,
} from '@/db/tenant/schema'
import {
  addMoney,
  addQty,
  divMoneyByQty,
  mulQty,
  mulQtyMoney,
  normalizeMoney,
  normalizeQty,
  subMoney,
  subQty,
  toNumber,
} from './decimal'
import { BusinessRuleError } from './mutate'
import { getProcurementConfig } from './vendor-calc'

export type ValuationMethod = 'average' | 'fifo'

export type StockMovementType =
  | 'saldo_awal'
  | 'grn'
  | 'retur_vendor'
  | 'pemakaian'
  | 'transfer_keluar'
  | 'transfer_masuk'
  | 'opname_plus'
  | 'opname_minus'
  | 'reversal'

export function convertToBaseUnit(input: {
  qtyInput: string | number
  unitInput: string
  baseUnit: string
  conversionUnit?: string | null
  conversionFactor?: string | number | null
}): { qtyBase: string; factorUsed: string } {
  const unit = input.unitInput.trim()
  const base = input.baseUnit.trim()
  if (!unit || unit.toLowerCase() === base.toLowerCase()) {
    return {
      qtyBase: normalizeQty(input.qtyInput),
      factorUsed: '1.0000',
    }
  }

  if (
    input.conversionUnit &&
    unit.toLowerCase() === input.conversionUnit.trim().toLowerCase() &&
    toNumber(input.conversionFactor ?? 0) > 0
  ) {
    const factor = normalizeQty(input.conversionFactor ?? '1')
    return {
      qtyBase: mulQty(input.qtyInput, factor),
      factorUsed: factor,
    }
  }

  throw new BusinessRuleError(
    `Satuan "${input.unitInput}" tidak cocok dengan satuan dasar (${base}) maupun konversi (${input.conversionUnit ?? '-'}).`
  )
}

export function calculateAverageInbound(input: {
  prevQty: string
  prevValue: string
  inQty: string
  inUnitCost: string
}): {
  totalCost: string
  nextQty: string
  nextValue: string
  nextAvgCost: string
} {
  const inQty = normalizeQty(input.inQty)
  const inCost = normalizeMoney(input.inUnitCost)
  const totalCost = mulQtyMoney(inQty, inCost)
  const nextQty = addQty(input.prevQty, inQty)
  const nextValue = addMoney(input.prevValue, totalCost)
  const nextAvgCost = toNumber(nextQty) > 0 ? divMoneyByQty(nextValue, nextQty) : inCost
  return { totalCost, nextQty, nextValue, nextAvgCost }
}

export function calculateAverageOutbound(input: {
  prevQty: string
  prevValue: string
  prevAvgCost: string
  outQty: string
  allowNegative: boolean
}): {
  totalCost: string
  unitCost: string
  nextQty: string
  nextValue: string
  nextAvgCost: string
} {
  const outQty = normalizeQty(input.outQty)
  const prevQtyNum = toNumber(input.prevQty)
  const outQtyNum = toNumber(outQty)

  if (!input.allowNegative && outQtyNum > prevQtyNum + 0.00001) {
    throw new BusinessRuleError(
      `Stok tidak mencukupi. Tersedia: ${prevQtyNum}, diminta: ${outQtyNum}.`
    )
  }

  const unitCost = normalizeMoney(input.prevAvgCost)
  const isExactDepletion = Math.abs(outQtyNum - prevQtyNum) <= 0.00001 && prevQtyNum > 0
  const totalCost = isExactDepletion
    ? normalizeMoney(input.prevValue)
    : mulQtyMoney(outQty, unitCost)

  const nextQty = subQty(input.prevQty, outQty)
  const nextValue = isExactDepletion ? '0.00' : subMoney(input.prevValue, totalCost)
  const nextAvgCost = toNumber(nextQty) > 0 ? divMoneyByQty(nextValue, nextQty) : '0.00'

  return { totalCost, unitCost, nextQty, nextValue, nextAvgCost }
}

export interface FifoLayerLike {
  id: string
  qtyRemaining: string
  unitCost: string
}

export function consumeFifoLayers(input: {
  layers: FifoLayerLike[]
  outQty: string
  allowNegative: boolean
}): {
  totalCost: string
  unitCostEffective: string
  consumed: Array<{ id: string; qtyTaken: string; nextRemaining: string; costTaken: string }>
} {
  let remainingToTake = toNumber(input.outQty)
  const totalAvailable = input.layers.reduce((sum, l) => sum + toNumber(l.qtyRemaining), 0)

  if (!input.allowNegative && remainingToTake > totalAvailable + 0.00001) {
    throw new BusinessRuleError(
      `Stok FIFO tidak mencukupi. Tersedia: ${totalAvailable}, diminta: ${remainingToTake}.`
    )
  }

  const consumed: Array<{
    id: string
    qtyTaken: string
    nextRemaining: string
    costTaken: string
  }> = []
  let totalCost = '0.00'

  for (const layer of input.layers) {
    if (remainingToTake <= 0.00001) break
    const avail = toNumber(layer.qtyRemaining)
    if (avail <= 0.00001) continue

    const takeNum = Math.min(avail, remainingToTake)
    const qtyTaken = normalizeQty(takeNum)
    const nextRemaining = normalizeQty(avail - takeNum)
    const costTaken = mulQtyMoney(qtyTaken, layer.unitCost)

    consumed.push({
      id: layer.id,
      qtyTaken,
      nextRemaining,
      costTaken,
    })
    totalCost = addMoney(totalCost, costTaken)
    remainingToTake -= takeNum
  }

  const unitCostEffective =
    toNumber(input.outQty) > 0 ? divMoneyByQty(totalCost, input.outQty) : '0.00'

  return { totalCost, unitCostEffective, consumed }
}

export async function getInventoryValuationMethod(tdb: TenantDb): Promise<{
  method: ValuationMethod
  isLocked: boolean
}> {
  const [setting] = await tdb
    .select()
    .from(tenantSettings)
    .where(eq(tenantSettings.key, 'inventory_valuation_method'))
    .limit(1)

  const [{ movementCount }] = await tdb
    .select({ movementCount: sql<number>`count(*)::int` })
    .from(stockMovements)

  const method: ValuationMethod = setting?.value === 'fifo' ? 'fifo' : 'average'
  return {
    method,
    isLocked: movementCount > 0,
  }
}

export async function assertWarehouseAccess(
  tdb: TenantDb,
  userId: string,
  warehouseId: string
): Promise<void> {
  const userRoles = await tdb
    .select({ kode: tenantRoles.kode })
    .from(tenantUserRoles)
    .innerJoin(tenantRoles, eq(tenantUserRoles.roleId, tenantRoles.id))
    .where(eq(tenantUserRoles.userId, userId))

  const roleCodes = new Set(userRoles.map((r) => r.kode))
  if (roleCodes.has('super_admin') || roleCodes.has('admin') || roleCodes.has('auditor')) {
    return
  }

  const assignedRows = await tdb
    .select()
    .from(warehouseUserAccess)
    .where(eq(warehouseUserAccess.warehouseId, warehouseId))

  // Jika gudang punya daftar akses khusus, wajib terdaftar
  if (assignedRows.length > 0) {
    const allowed = assignedRows.some((r) => r.userId === userId)
    if (!allowed) {
      throw new BusinessRuleError('Anda tidak memiliki izin akses ke gudang ini.')
    }
  }
}

export async function recordStockMovement(
  tdb: TenantDb,
  client: PoolClient,
  input: {
    warehouseId: string
    materialId: string
    movementType: StockMovementType
    refDocType: string
    refDocId: string
    refDocNumber: string
    direction: 'in' | 'out'
    qtyInput: string | number
    unitInput?: string
    unitCostIn?: string | number
    catatan?: string | null
    actorId: string
  }
): Promise<{
  movementId: string
  qtyBase: string
  unitCost: string
  totalCost: string
  balanceQtyAfter: string
  balanceValueAfter: string
}> {
  // Serialisasi mutasi per (gudang, barang) dalam transaksi
  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
    `${input.warehouseId}:${input.materialId}`,
  ])

  const [material] = await tdb
    .select()
    .from(masterMaterials)
    .where(eq(masterMaterials.id, input.materialId))
    .limit(1)
  if (!material) {
    throw new BusinessRuleError('Barang/material tidak ditemukan.')
  }
  if (!material.isStockItem) {
    throw new BusinessRuleError(`Material "${material.nama}" adalah item non-stok (konsumsi langsung).`)
  }

  const [warehouse] = await tdb
    .select()
    .from(warehouses)
    .where(eq(warehouses.id, input.warehouseId))
    .limit(1)
  if (!warehouse || warehouse.deletedAt) {
    throw new BusinessRuleError('Gudang tidak ditemukan.')
  }

  const unitInput = input.unitInput?.trim() || material.baseUnit
  const { qtyBase: positiveQtyBase, factorUsed } = convertToBaseUnit({
    qtyInput: input.qtyInput,
    unitInput,
    baseUnit: material.baseUnit,
    conversionUnit: material.conversionUnit,
    conversionFactor: material.conversionFactor,
  })

  if (toNumber(positiveQtyBase) <= 0) {
    throw new BusinessRuleError('Kuantitas mutasi stok harus lebih besar dari 0.')
  }

  const { method } = await getInventoryValuationMethod(tdb)
  const procCfg = await getProcurementConfig(tdb)

  const [latest] = await tdb
    .select()
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.warehouseId, input.warehouseId),
        eq(stockMovements.materialId, input.materialId)
      )
    )
    .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
    .limit(1)

  const prevQty = latest?.balanceQtyAfter ?? '0.0000'
  const prevValue = latest?.balanceValueAfter ?? '0.00'
  const prevAvgCost = latest?.avgCostAfter ?? '0.00'

  if (input.direction === 'in') {
    const rawUnitCost = normalizeMoney(input.unitCostIn ?? material.refPrice)
    // Jika input dalam satuan konversi, unitCostIn adalah harga per unitInput -> konversi ke harga per baseUnit
    const baseUnitCost =
      toNumber(factorUsed) > 1
        ? divMoneyByQty(rawUnitCost, factorUsed)
        : rawUnitCost

    const calc = calculateAverageInbound({
      prevQty,
      prevValue,
      inQty: positiveQtyBase,
      inUnitCost: baseUnitCost,
    })

    const [created] = await tdb
      .insert(stockMovements)
      .values({
        warehouseId: input.warehouseId,
        materialId: input.materialId,
        movementType: input.movementType,
        refDocType: input.refDocType,
        refDocId: input.refDocId,
        refDocNumber: input.refDocNumber,
        qtyInput: normalizeQty(input.qtyInput),
        unitInput,
        conversionFactorUsed: factorUsed,
        qtyBase: positiveQtyBase,
        unitCost: baseUnitCost,
        totalCost: calc.totalCost,
        balanceQtyAfter: calc.nextQty,
        balanceValueAfter: calc.nextValue,
        avgCostAfter: calc.nextAvgCost,
        catatan: input.catatan ?? null,
        createdBy: input.actorId,
      })
      .returning()

    await tdb.insert(stockFifoLayers).values({
      warehouseId: input.warehouseId,
      materialId: input.materialId,
      movementId: created.id,
      qtyInitial: positiveQtyBase,
      qtyRemaining: positiveQtyBase,
      unitCost: baseUnitCost,
    })

    return {
      movementId: created.id,
      qtyBase: positiveQtyBase,
      unitCost: baseUnitCost,
      totalCost: calc.totalCost,
      balanceQtyAfter: calc.nextQty,
      balanceValueAfter: calc.nextValue,
    }
  }

  // OUTBOUND
  let outUnitCost = '0.00'
  let outTotalCost = '0.00'
  let nextQty = '0.0000'
  let nextValue = '0.00'
  let nextAvgCost = '0.00'

  if (method === 'fifo') {
    const openLayers = await tdb
      .select()
      .from(stockFifoLayers)
      .where(
        and(
          eq(stockFifoLayers.warehouseId, input.warehouseId),
          eq(stockFifoLayers.materialId, input.materialId),
          gt(stockFifoLayers.qtyRemaining, '0')
        )
      )
      .orderBy(asc(stockFifoLayers.receivedAt), asc(stockFifoLayers.id))

    const fifo = consumeFifoLayers({
      layers: openLayers.map((l) => ({
        id: l.id,
        qtyRemaining: l.qtyRemaining,
        unitCost: l.unitCost,
      })),
      outQty: positiveQtyBase,
      allowNegative: procCfg.allowNegativeStock,
    })

    for (const c of fifo.consumed) {
      await tdb
        .update(stockFifoLayers)
        .set({ qtyRemaining: c.nextRemaining })
        .where(eq(stockFifoLayers.id, c.id))
    }

    outUnitCost = fifo.unitCostEffective
    outTotalCost = fifo.totalCost
    nextQty = subQty(prevQty, positiveQtyBase)
    nextValue = subMoney(prevValue, outTotalCost)
    nextAvgCost = toNumber(nextQty) > 0 ? divMoneyByQty(nextValue, nextQty) : '0.00'
  } else {
    const avg = calculateAverageOutbound({
      prevQty,
      prevValue,
      prevAvgCost,
      outQty: positiveQtyBase,
      allowNegative: procCfg.allowNegativeStock,
    })
    outUnitCost = avg.unitCost
    outTotalCost = avg.totalCost
    nextQty = avg.nextQty
    nextValue = avg.nextValue
    nextAvgCost = avg.nextAvgCost
  }

  const signedQtyBase = `-${positiveQtyBase}`
  const [created] = await tdb
    .insert(stockMovements)
    .values({
      warehouseId: input.warehouseId,
      materialId: input.materialId,
      movementType: input.movementType,
      refDocType: input.refDocType,
      refDocId: input.refDocId,
      refDocNumber: input.refDocNumber,
      qtyInput: normalizeQty(input.qtyInput),
      unitInput,
      conversionFactorUsed: factorUsed,
      qtyBase: signedQtyBase,
      unitCost: outUnitCost,
      totalCost: outTotalCost,
      balanceQtyAfter: nextQty,
      balanceValueAfter: nextValue,
      avgCostAfter: nextAvgCost,
      catatan: input.catatan ?? null,
      createdBy: input.actorId,
    })
    .returning()

  // Cek reorder / stok minimum per gudang atau master
  const [whMin] = await tdb
    .select()
    .from(warehouseMinStocks)
    .where(
      and(
        eq(warehouseMinStocks.warehouseId, input.warehouseId),
        eq(warehouseMinStocks.materialId, input.materialId)
      )
    )
    .limit(1)
  const threshold = toNumber(whMin?.minStock ?? material.minStock)
  if (threshold > 0 && toNumber(nextQty) <= threshold) {
    await tdb.insert(tenantNotifications).values({
      judul: `Stok menipis: ${material.nama}`,
      pesan: `Gudang ${warehouse.nama}: sisa ${toNumber(nextQty)} ${material.baseUnit} (min ${threshold} ${material.baseUnit}).`,
      tautan: '/module/inventory/stok-kartu-stok',
    })
  }

  return {
    movementId: created.id,
    qtyBase: signedQtyBase,
    unitCost: outUnitCost,
    totalCost: outTotalCost,
    balanceQtyAfter: nextQty,
    balanceValueAfter: nextValue,
  }
}
