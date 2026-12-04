import { and, eq, sql } from 'drizzle-orm'
import type { TenantDb } from '@/db/tenant-context'
import {
  budgetExceptions,
  rabDocuments,
  rabItems,
  tenantNotifications,
} from '@/db/tenant/schema'
import { addMoney, subMoney, toNumber } from './decimal'
import { getProcurementConfig } from './vendor-calc'

export interface BudgetLineInput {
  key: string
  label: string
  budget: string
  committed: string
  realisasi: string
  requested: string
}

export interface BudgetLineEvaluation {
  key: string
  label: string
  budget: string
  committed: string
  realisasi: string
  requested: string
  sisaSebelum: string
  sisaSetelah: string
  exceedAmount: string
  usedPercent: number
  isNearLimit: boolean
  isExceeded: boolean
}

export function evaluateBudgetLines(params: {
  hasApprovedRab: boolean
  isNonProjectOverhead: boolean
  allowNonProjectOverheadPr: boolean
  budgetExceedPolicy: 'block' | 'warn'
  alertThresholdPercent: number
  approvedExceptionTotal?: string
  lines: BudgetLineInput[]
}): {
  allowed: boolean
  blockedReason: string | null
  hasWarning: boolean
  totalExceedAmount: string
  evaluations: BudgetLineEvaluation[]
} {
  if (!params.hasApprovedRab) {
    if (params.isNonProjectOverhead && params.allowNonProjectOverheadPr) {
      return {
        allowed: true,
        blockedReason: null,
        hasWarning: false,
        totalExceedAmount: '0.00',
        evaluations: [],
      }
    }
    return {
      allowed: false,
      blockedReason:
        'Proyek belum memiliki RAB yang disetujui. PR/PO diblokir (kecuali overhead non-proyek yang diizinkan).',
      hasWarning: false,
      totalExceedAmount: '0.00',
      evaluations: [],
    }
  }

  let totalExceed = '0.00'
  let hasWarning = false

  const evaluations: BudgetLineEvaluation[] = params.lines.map((line) => {
    const usedBefore = addMoney(line.committed, line.realisasi)
    const sisaSebelum = subMoney(line.budget, usedBefore)
    const usedAfter = addMoney(usedBefore, line.requested)
    const sisaSetelah = subMoney(line.budget, usedAfter)
    const budgetNum = toNumber(line.budget)
    const usedAfterNum = toNumber(usedAfter)
    const isExceeded = usedAfterNum > budgetNum + 0.009
    const exceedAmount = isExceeded ? subMoney(usedAfter, line.budget) : '0.00'
    const usedPercent = budgetNum > 0 ? Number(((usedAfterNum / budgetNum) * 100).toFixed(2)) : 100
    const isNearLimit = usedPercent >= params.alertThresholdPercent

    if (isExceeded) {
      totalExceed = addMoney(totalExceed, exceedAmount)
    }
    if (isNearLimit || isExceeded) {
      hasWarning = true
    }

    return {
      ...line,
      sisaSebelum,
      sisaSetelah,
      exceedAmount,
      usedPercent,
      isNearLimit,
      isExceeded,
    }
  })

  const approvedExc = toNumber(params.approvedExceptionTotal ?? '0.00')
  const uncoveredExceed = Math.max(0, toNumber(totalExceed) - approvedExc)

  if (uncoveredExceed > 0.009 && params.budgetExceedPolicy === 'block') {
    return {
      allowed: false,
      blockedReason: `Melebihi sisa budget RAB sebesar Rp ${uncoveredExceed.toLocaleString('id-ID')}. Ajukan Permohonan Pengecualian Budget untuk melanjutkan.`,
      hasWarning: true,
      totalExceedAmount: totalExceed,
      evaluations,
    }
  }

  return {
    allowed: true,
    blockedReason: null,
    hasWarning,
    totalExceedAmount: totalExceed,
    evaluations,
  }
}

async function queryCommittedByRabItem(
  tdb: TenantDb,
  projectId: string
): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  try {
    const res = await tdb.execute<{ rab_item_id: string | null; kategori_biaya: string; committed: string }>(sql`
      SELECT poi.rab_item_id, poi.kategori_biaya,
             COALESCE(SUM(GREATEST(0, poi.qty_ordered - poi.qty_received) * poi.harga_satuan), 0)::numeric(20,2)::text AS committed
      FROM purchase_order_items poi
      INNER JOIN purchase_orders po ON po.id = poi.po_id
      WHERE po.project_id = ${projectId}
        AND po.status IN ('disetujui', 'dikirim', 'diterima_sebagian')
      GROUP BY poi.rab_item_id, poi.kategori_biaya
    `)
    for (const row of res.rows) {
      const key = row.rab_item_id ? `item:${row.rab_item_id}` : `cat:${row.kategori_biaya}`
      map.set(key, addMoney(map.get(key) ?? '0.00', row.committed))
    }
  } catch {
    // Tabel purchase_orders dibuat di Tahap 4
  }
  return map
}

async function queryRealisasiByRabItem(
  tdb: TenantDb,
  projectId: string
): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  try {
    const res = await tdb.execute<{ rab_item_id: string | null; kategori_biaya: string; total: string }>(sql`
      SELECT rab_item_id, kategori_biaya, COALESCE(SUM(jumlah), 0)::numeric(20,2)::text AS total
      FROM project_cost_entries
      WHERE project_id = ${projectId}
      GROUP BY rab_item_id, kategori_biaya
    `)
    for (const row of res.rows) {
      const key = row.rab_item_id ? `item:${row.rab_item_id}` : `cat:${row.kategori_biaya}`
      map.set(key, addMoney(map.get(key) ?? '0.00', row.total))
    }
  } catch {
    // Tabel project_cost_entries dibuat di Tahap 6
  }
  return map
}

export async function checkProjectBudgetForLines(
  tdb: TenantDb,
  input: {
    projectId: string | null
    isNonProjectOverhead: boolean
    refDocId?: string
    lines: Array<{
      rabItemId?: string | null
      kategoriBiaya: string
      subtotal: string
    }>
    emitAlerts?: boolean
  }
) {
  const cfg = await getProcurementConfig(tdb)

  if (!input.projectId) {
    return evaluateBudgetLines({
      hasApprovedRab: false,
      isNonProjectOverhead: input.isNonProjectOverhead,
      allowNonProjectOverheadPr: cfg.allowNonProjectOverheadPr,
      budgetExceedPolicy: cfg.budgetExceedPolicy,
      alertThresholdPercent: toNumber(cfg.budgetAlertThresholdPercent),
      lines: [],
    })
  }

  const [activeRab] = await tdb
    .select()
    .from(rabDocuments)
    .where(
      and(
        eq(rabDocuments.projectId, input.projectId),
        eq(rabDocuments.isActiveBudget, true),
        eq(rabDocuments.status, 'disetujui')
      )
    )
    .limit(1)

  if (!activeRab) {
    return evaluateBudgetLines({
      hasApprovedRab: false,
      isNonProjectOverhead: input.isNonProjectOverhead,
      allowNonProjectOverheadPr: cfg.allowNonProjectOverheadPr,
      budgetExceedPolicy: cfg.budgetExceedPolicy,
      alertThresholdPercent: toNumber(cfg.budgetAlertThresholdPercent),
      lines: [],
    })
  }

  const rItems = await tdb.select().from(rabItems).where(eq(rabItems.rabId, activeRab.id))
  const committedMap = await queryCommittedByRabItem(tdb, input.projectId)
  const realisasiMap = await queryRealisasiByRabItem(tdb, input.projectId)

  // Agregasi permintaan per key (item:<id> atau cat:<kategori>)
  const requestedByKey = new Map<string, { label: string; budget: string; requested: string }>()
  for (const l of input.lines) {
    if (l.rabItemId) {
      const rItem = rItems.find((r) => r.id === l.rabItemId)
      const key = `item:${l.rabItemId}`
      const prev = requestedByKey.get(key)
      requestedByKey.set(key, {
        label: rItem ? `${rItem.kode} ${rItem.uraian}` : `Item RAB`,
        budget: rItem?.jumlah ?? '0.00',
        requested: addMoney(prev?.requested ?? '0.00', l.subtotal),
      })
    } else {
      const key = `cat:${l.kategoriBiaya}`
      const catBudget = rItems
        .filter((r) => !r.isSectionHeader && r.kategoriBiaya === l.kategoriBiaya)
        .reduce((acc, r) => addMoney(acc, r.jumlah), '0.00')
      const prev = requestedByKey.get(key)
      requestedByKey.set(key, {
        label: `Kategori ${l.kategoriBiaya.toUpperCase()}`,
        budget: catBudget,
        requested: addMoney(prev?.requested ?? '0.00', l.subtotal),
      })
    }
  }

  let approvedExceptionTotal = '0.00'
  if (input.refDocId) {
    const excs = await tdb
      .select()
      .from(budgetExceptions)
      .where(
        and(
          eq(budgetExceptions.refDocId, input.refDocId),
          eq(budgetExceptions.status, 'disetujui')
        )
      )
    for (const ex of excs) {
      approvedExceptionTotal = addMoney(approvedExceptionTotal, ex.nominalKelebihan)
    }
  }

  const lines: BudgetLineInput[] = Array.from(requestedByKey.entries()).map(([key, v]) => ({
    key,
    label: v.label,
    budget: v.budget,
    committed: committedMap.get(key) ?? '0.00',
    realisasi: realisasiMap.get(key) ?? '0.00',
    requested: v.requested,
  }))

  const evalRes = evaluateBudgetLines({
    hasApprovedRab: true,
    isNonProjectOverhead: input.isNonProjectOverhead,
    allowNonProjectOverheadPr: cfg.allowNonProjectOverheadPr,
    budgetExceedPolicy: cfg.budgetExceedPolicy,
    alertThresholdPercent: toNumber(cfg.budgetAlertThresholdPercent),
    approvedExceptionTotal,
    lines,
  })

  if (input.emitAlerts && evalRes.hasWarning) {
    const critical = evalRes.evaluations.filter((e) => e.isExceeded || e.isNearLimit)
    if (critical.length > 0) {
      await tdb.insert(tenantNotifications).values({
        judul: `Peringatan Budget Proyek (${critical[0].usedPercent}%)`,
        pesan: `${critical[0].label} mencapai ${critical[0].usedPercent}% dari budget RAB.`,
        tautan: '/module/purchase-procurement',
      })
    }
  }

  return evalRes
}
