import { mulMoneyPercent, normalizeMoney, subMoney, toNumber } from './decimal'

export type RevenueMethod = 'physical_progress' | 'cost_to_cost'

export interface RevenueCalculationResult {
  metode: RevenueMethod
  persenProgres: string
  pendapatanKumulatif: string
  pendapatanSebelumnya: string
  pendapatanPeriodeIni: string
  biayaAktual: string
  labaKotor: string
  marginPercent: number
}

/**
 * Perhitungan pengakuan pendapatan konstruksi (PSAK 72).
 * Perlu divalidasi akuntan / konsultan pajak perusahaan.
 */
export function calculateRevenueRecognition(input: {
  metode: RevenueMethod
  nilaiKontrak: string | number
  physicalProgressPercent: string | number
  actualCost: string | number
  estimatedTotalCost: string | number
  previouslyRecognized: string | number
}): RevenueCalculationResult {
  const kontrak = normalizeMoney(input.nilaiKontrak)
  const prevRec = normalizeMoney(input.previouslyRecognized)
  const actualCost = normalizeMoney(input.actualCost)

  let pctNum = 0
  if (input.metode === 'physical_progress') {
    pctNum = Math.max(0, Math.min(100, toNumber(input.physicalProgressPercent)))
  } else {
    const estCost = toNumber(input.estimatedTotalCost)
    pctNum = estCost > 0 ? Math.max(0, Math.min(100, (toNumber(actualCost) / estCost) * 100)) : 0
  }

  const pctStr = pctNum.toFixed(4)
  const kumulatif = mulMoneyPercent(kontrak, pctNum.toFixed(2))
  const periodeIniRaw = subMoney(kumulatif, prevRec)
  const periodeIni = toNumber(periodeIniRaw) > 0 ? periodeIniRaw : '0.00'
  const labaKotor = subMoney(kumulatif, actualCost)
  const kumNum = toNumber(kumulatif)
  const marginPercent = kumNum > 0 ? Number(((toNumber(labaKotor) / kumNum) * 100).toFixed(2)) : 0

  return {
    metode: input.metode,
    persenProgres: pctStr,
    pendapatanKumulatif: kumulatif,
    pendapatanSebelumnya: prevRec,
    pendapatanPeriodeIni: periodeIni,
    biayaAktual: actualCost,
    labaKotor,
    marginPercent,
  }
}

export function allocateOverheadByWeight(
  totalOverhead: string | number,
  projects: Array<{ id: string; weight: number }>
): Array<{ projectId: string; amount: string }> {
  const totalWeight = projects.reduce((s, p) => s + Math.max(0, p.weight), 0)
  const totalNum = toNumber(totalOverhead)
  if (totalWeight <= 0 || totalNum <= 0 || projects.length === 0) return []

  let allocatedSum = 0
  return projects.map((p, idx) => {
    if (idx === projects.length - 1) {
      return {
        projectId: p.id,
        amount: normalizeMoney(Math.max(0, totalNum - allocatedSum)),
      }
    }
    const share = Number(((totalNum * Math.max(0, p.weight)) / totalWeight).toFixed(2))
    allocatedSum += share
    return {
      projectId: p.id,
      amount: normalizeMoney(share),
    }
  })
}
