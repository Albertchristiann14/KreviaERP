import { and, eq, inArray, isNull, ne } from 'drizzle-orm'
import type { TenantDb } from '@/db/tenant-context'
import {
  budgetExceptions,
  projectCostEntries,
  rabDocuments,
  rabItems,
  subconContractItems,
  subconContracts,
} from '@/db/tenant/schema'
import { evaluateBudgetLines, type BudgetLineEvaluation, type BudgetLineInput } from './budget-control'
import { addMoney, mulQtyMoney, normalizeMoney, normalizeQty, toNumber } from './decimal'
import { getProcurementConfig } from './vendor-calc'

export interface SubconContractItemInput {
  rabItemId?: string | null
  wbsItemId?: string | null
  kode?: string
  uraian: string
  satuan: string
  volumeAwal: string | number
  hargaSatuan: string | number
  sortOrder?: number
}

export interface ComputedSubconItem extends SubconContractItemInput {
  volumeAwalStr: string
  hargaSatuanStr: string
  subtotalAwalStr: string
}

/**
 * Menghitung subtotal tiap item pekerjaan dan total nilai kontrak awal
 * menggunakan aritmatika fixed-point (NUMERIC(20,2)).
 */
export function calculateSubconContractTotals(items: SubconContractItemInput[]): {
  items: ComputedSubconItem[]
  nilaiKontrakAwal: string
} {
  let total = '0.00'
  const computed: ComputedSubconItem[] = items.map((item, idx) => {
    const subtotal = mulQtyMoney(item.volumeAwal, item.hargaSatuan)
    total = addMoney(total, subtotal)
    return {
      ...item,
      sortOrder: item.sortOrder ?? idx,
      volumeAwalStr: normalizeQty(item.volumeAwal),
      hargaSatuanStr: normalizeMoney(item.hargaSatuan),
      subtotalAwalStr: subtotal,
    }
  })

  return {
    items: computed,
    nilaiKontrakAwal: total,
  }
}

/**
 * Nilai kontrak efektif selalu berasal dari nilai kontrak awal + total addendum disetujui.
 */
export function calculateEffectiveContractValue(
  nilaiKontrakAwal: string | number,
  totalAddendum: string | number,
): string {
  return addMoney(normalizeMoney(nilaiKontrakAwal), normalizeMoney(totalAddendum))
}

export type GuaranteeAlertStatus = 'ok' | 'expiring_soon' | 'expired'

export function classifyGuaranteeAlert(
  berlakuSampai: Date | string,
  status: string,
  now: Date = new Date(),
  warnDays = 30,
): { alert: GuaranteeAlertStatus; daysRemaining: number } {
  const expiry = typeof berlakuSampai === 'string' ? new Date(berlakuSampai) : berlakuSampai
  const diffMs = expiry.getTime() - now.getTime()
  const daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24))
  if (status !== 'aktif') {
    return { alert: 'ok', daysRemaining }
  }
  if (daysRemaining < 0) {
    return { alert: 'expired', daysRemaining }
  }
  if (daysRemaining <= warnDays) {
    return { alert: 'expiring_soon', daysRemaining }
  }
  return { alert: 'ok', daysRemaining }
}

/**
 * Evaluasi Budget Control untuk Kontrak Subkon terhadap item RAB proyek yang disetujui.
 * Menghitung budget item RAB, committed kontrak subkon lain yang disetujui/berjalan,
 * dan realisasi project_cost_entries kategori subkon.
 */
export async function evaluateSubconContractBudget(
  tdb: TenantDb,
  params: {
    projectId: string
    contractId?: string | null
    items: Array<{ rabItemId?: string | null; uraian: string; subtotal: string }>
  },
): Promise<{
  allowed: boolean
  blockedReason: string | null
  hasWarning: boolean
  totalExceedAmount: string
  evaluations: BudgetLineEvaluation[]
}> {
  const config = await getProcurementConfig(tdb)

  const approvedRabs = await tdb
    .select()
    .from(rabDocuments)
    .where(and(eq(rabDocuments.projectId, params.projectId), inArray(rabDocuments.status, ['disetujui', 'aktif'])))

  const hasApprovedRab = approvedRabs.length > 0
  if (!hasApprovedRab) {
    return evaluateBudgetLines({
      hasApprovedRab: false,
      isNonProjectOverhead: false,
      allowNonProjectOverheadPr: false,
      budgetExceedPolicy: config.budgetExceedPolicy === 'warn' ? 'warn' : 'block',
      alertThresholdPercent: toNumber(config.budgetAlertThresholdPercent),
      lines: [],
    })
  }

  const rabIds = approvedRabs.map((r) => r.id)
  const rabRows = await tdb
    .select()
    .from(rabItems)
    .where(inArray(rabItems.rabId, rabIds))
  const rabMap = new Map(rabRows.map((r) => [r.id, r]))

  // Hitung total committed dari kontrak subkon lain yang sudah disetujui/berjalan/selesai
  const activeContracts = await tdb
    .select({ id: subconContracts.id })
    .from(subconContracts)
    .where(
      and(
        eq(subconContracts.projectId, params.projectId),
        inArray(subconContracts.status, ['disetujui', 'berjalan', 'selesai']),
        isNull(subconContracts.deletedAt),
        params.contractId ? ne(subconContracts.id, params.contractId) : undefined,
      ),
    )

  const committedByRab = new Map<string, string>()
  if (activeContracts.length > 0) {
    const activeIds = activeContracts.map((c) => c.id)
    const committedItems = await tdb
      .select()
      .from(subconContractItems)
      .where(inArray(subconContractItems.contractId, activeIds))

    for (const ci of committedItems) {
      if (!ci.rabItemId) continue
      committedByRab.set(ci.rabItemId, addMoney(committedByRab.get(ci.rabItemId) ?? '0.00', ci.subtotalEfektif))
    }
  }

  // Realisasi dari project_cost_entries
  const costEntries = await tdb
    .select()
    .from(projectCostEntries)
    .where(eq(projectCostEntries.projectId, params.projectId))
  const realizedByRab = new Map<string, string>()
  for (const ce of costEntries) {
    if (!ce.rabItemId) continue
    realizedByRab.set(ce.rabItemId, addMoney(realizedByRab.get(ce.rabItemId) ?? '0.00', ce.jumlah))
  }

  // Group requested per rabItemId
  const requestedByRab = new Map<string, { label: string; amount: string }>()
  for (const item of params.items) {
    if (!item.rabItemId) continue
    const rab = rabMap.get(item.rabItemId)
    if (!rab) continue
    const prev = requestedByRab.get(item.rabItemId)
    requestedByRab.set(item.rabItemId, {
      label: `${rab.kode} - ${rab.uraian}`,
      amount: addMoney(prev?.amount ?? '0.00', item.subtotal),
    })
  }

  const lines: BudgetLineInput[] = []
  for (const [rabItemId, req] of requestedByRab.entries()) {
    const rab = rabMap.get(rabItemId)
    if (!rab) continue
    lines.push({
      key: rabItemId,
      label: req.label,
      budget: rab.jumlah,
      committed: committedByRab.get(rabItemId) ?? '0.00',
      realisasi: realizedByRab.get(rabItemId) ?? '0.00',
      requested: req.amount,
    })
  }

  // Cek pengecualian budget yang sudah disetujui
  let approvedExceptionTotal = '0.00'
  if (params.contractId) {
    const approvedExceptions = await tdb
      .select()
      .from(budgetExceptions)
      .where(
        and(
          eq(budgetExceptions.refDocType, 'subcon_contract'),
          eq(budgetExceptions.refDocId, params.contractId),
          eq(budgetExceptions.status, 'disetujui'),
        ),
      )
    for (const ex of approvedExceptions) {
      approvedExceptionTotal = addMoney(approvedExceptionTotal, ex.nominalKelebihan)
    }
  }

  return evaluateBudgetLines({
    hasApprovedRab: true,
    isNonProjectOverhead: false,
    allowNonProjectOverheadPr: false,
    budgetExceedPolicy: config.budgetExceedPolicy === 'warn' ? 'warn' : 'block',
    alertThresholdPercent: toNumber(config.budgetAlertThresholdPercent),
    approvedExceptionTotal,
    lines,
  })
}
