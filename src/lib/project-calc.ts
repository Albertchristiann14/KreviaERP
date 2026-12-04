import { toNumber } from './decimal'

export interface WbsNodeLike {
  id: string
  parentId: string | null
  bobotPercent: string | number
  progresAktual: string | number
}

/**
 * Validasi bahwa jumlah bobot anak pada satu induk (atau root) tidak melebihi 100%.
 */
export function checkWbsWeightLimit(
  allItems: WbsNodeLike[],
  parentId: string | null,
  candidateWeight: string | number,
  excludeId?: string,
): { ok: boolean; currentSum: number; nextSum: number } {
  const siblings = allItems.filter(
    (item) => item.parentId === parentId && item.id !== excludeId,
  )
  const currentSum = siblings.reduce((sum, s) => sum + toNumber(s.bobotPercent), 0)
  const nextSum = Number((currentSum + toNumber(candidateWeight)).toFixed(4))
  return {
    ok: nextSum <= 100.0001,
    currentSum: Number(currentSum.toFixed(4)),
    nextSum,
  }
}

/**
 * Validasi kelengkapan bobot WBS: setiap level yang punya item harus berjumlah tepat 100%.
 */
export function validateWbsTreeWeights(allItems: WbsNodeLike[]): {
  valid: boolean
  errors: string[]
} {
  if (allItems.length === 0) {
    return { valid: false, errors: ['Belum ada item WBS pada proyek ini.'] }
  }

  const errors: string[] = []
  const parentIds = new Set<string | null>([null])
  for (const item of allItems) {
    const hasChildren = allItems.some((other) => other.parentId === item.id)
    if (hasChildren) parentIds.add(item.id)
  }

  for (const pid of parentIds) {
    const children = allItems.filter((i) => i.parentId === pid)
    if (children.length === 0) continue
    const total = children.reduce((sum, c) => sum + toNumber(c.bobotPercent), 0)
    if (Math.abs(total - 100) > 0.01) {
      errors.push(
        pid === null
          ? `Total bobot WBS level utama harus 100% (saat ini ${total.toFixed(2)}%).`
          : `Total bobot sub-item WBS (${pid}) harus 100% (saat ini ${total.toFixed(2)}%).`,
      )
    }
  }

  return { valid: errors.length === 0, errors }
}

/**
 * Menghitung progres aktual induk secara rekursif dari bobot anak,
 * serta mengembalikan progres fisik total proyek (0–100).
 */
export function calculateProjectProgress(allItems: WbsNodeLike[]): {
  overallProgress: number
  progressById: Map<string, number>
} {
  const progressById = new Map<string, number>()

  function resolveNode(id: string): number {
    if (progressById.has(id)) return progressById.get(id)!
    const children = allItems.filter((i) => i.parentId === id)
    if (children.length === 0) {
      const self = allItems.find((i) => i.id === id)
      const val = self ? toNumber(self.progresAktual) : 0
      progressById.set(id, val)
      return val
    }

    const totalWeight = children.reduce((s, c) => s + toNumber(c.bobotPercent), 0)
    const weightedSum = children.reduce(
      (s, c) => s + (resolveNode(c.id) * toNumber(c.bobotPercent)) / (totalWeight || 100),
      0,
    )
    const rounded = Number(weightedSum.toFixed(2))
    progressById.set(id, rounded)
    return rounded
  }

  const roots = allItems.filter((i) => i.parentId === null)
  if (roots.length === 0) {
    return { overallProgress: 0, progressById }
  }

  let overall = 0
  for (const root of roots) {
    const p = resolveNode(root.id)
    overall += (p * toNumber(root.bobotPercent)) / 100
  }

  return {
    overallProgress: Number(Math.min(100, overall).toFixed(2)),
    progressById,
  }
}

export interface ProgressEntryLike {
  periodeLabel: string
  tanggalPeriode: Date | string
  progresRencana: string | number
  progresAktual: string | number
  status: string
}

export function buildSCurveSeries(entries: ProgressEntryLike[]): Array<{
  periode: string
  rencana: number
  aktual: number
}> {
  const sorted = [...entries]
    .filter((e) => e.status === 'disetujui')
    .sort((a, b) => new Date(a.tanggalPeriode).getTime() - new Date(b.tanggalPeriode).getTime())

  const byPeriod = new Map<string, { rencana: number; aktual: number }>()
  for (const e of sorted) {
    const prev = byPeriod.get(e.periodeLabel) ?? { rencana: 0, aktual: 0 }
    byPeriod.set(e.periodeLabel, {
      rencana: prev.rencana + toNumber(e.progresRencana),
      aktual: prev.aktual + toNumber(e.progresAktual),
    })
  }

  let cumRencana = 0
  let cumAktual = 0
  const series: Array<{ periode: string; rencana: number; aktual: number }> = []

  for (const [periode, vals] of byPeriod.entries()) {
    cumRencana = Math.min(100, Number((cumRencana + vals.rencana).toFixed(2)))
    cumAktual = Math.min(100, Number((cumAktual + vals.aktual).toFixed(2)))
    series.push({ periode, rencana: cumRencana, aktual: cumAktual })
  }

  return series
}

export function computeMilestoneStatus(
  targetTanggal: Date | string,
  aktualTanggal: Date | string | null,
  now = new Date(),
): 'rencana' | 'tercapai' | 'terlambat' {
  if (aktualTanggal) return 'tercapai'
  const target = typeof targetTanggal === 'string' ? new Date(targetTanggal) : targetTanggal
  return target.getTime() < now.getTime() ? 'terlambat' : 'rencana'
}
