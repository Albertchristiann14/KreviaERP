export interface SafetyRateInput {
  totalManHours: number
  lostTimeInjuries: number
  recordableInjuries: number
  baseHours?: 200000 | 1000000
}

/**
 * Menghitung LTIFR dan TRIR (validasi dengan ahli K3 / regulasi).
 * Rumus: (Jumlah Kasus * Basis Jam Kerja) / Total Man-Hours
 */
export function calculateSafetyRates(input: SafetyRateInput): {
  ltifr: number
  trir: number
  baseHours: number
} {
  const baseHours = input.baseHours ?? 200000
  if (input.totalManHours <= 0) {
    return { ltifr: 0, trir: 0, baseHours }
  }
  const ltifr = Number(((input.lostTimeInjuries * baseHours) / input.totalManHours).toFixed(2))
  const trir = Number(((input.recordableInjuries * baseHours) / input.totalManHours).toFixed(2))
  return { ltifr, trir, baseHours }
}

export function evaluateWorkerSiteEligibility(
  worker: {
    sertifikatBerlakuSampai: Date | string | null
    induksiBerlakuSampai: Date | string | null
  },
  now: Date = new Date(),
): { eligible: boolean; reason: string | null } {
  if (worker.sertifikatBerlakuSampai) {
    const exp =
      typeof worker.sertifikatBerlakuSampai === 'string'
        ? new Date(worker.sertifikatBerlakuSampai)
        : worker.sertifikatBerlakuSampai
    if (exp < now) {
      return { eligible: false, reason: 'Sertifikat keahlian/SKK kedaluwarsa' }
    }
  }
  if (worker.induksiBerlakuSampai) {
    const exp =
      typeof worker.induksiBerlakuSampai === 'string'
        ? new Date(worker.induksiBerlakuSampai)
        : worker.induksiBerlakuSampai
    if (exp < now) {
      return { eligible: false, reason: 'Masa berlaku induksi keselamatan habis' }
    }
  }
  return { eligible: true, reason: null }
}
