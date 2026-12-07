export interface HourMeterValidationResult {
  valid: boolean
  reason?: string
  jamKerja: number
  anomaliHm: boolean
}

/**
 * Validasi pembacaan Hour Meter (HM) alat berat:
 * - HM akhir >= HM awal
 * - HM awal tidak boleh mundur di bawah HM terakhir tercatat
 * - Tandai anomali jika lonjakan jam kerja > maxJumpPerShift (default 24 jam per shift)
 */
export function validateHourMeterReading(params: {
  prevRecordedHm: number
  hmAwal: number
  hmAkhir: number
  maxJumpPerShift?: number
}): HourMeterValidationResult {
  const maxJump = params.maxJumpPerShift ?? 24
  if (params.hmAkhir < params.hmAwal) {
    return {
      valid: false,
      reason: `HM akhir (${params.hmAkhir}) tidak boleh lebih kecil dari HM awal (${params.hmAwal}).`,
      jamKerja: 0,
      anomaliHm: false,
    }
  }
  if (params.hmAwal < params.prevRecordedHm) {
    return {
      valid: false,
      reason: `HM awal (${params.hmAwal}) tidak boleh mundur di bawah HM tercatat terakhir (${params.prevRecordedHm}).`,
      jamKerja: 0,
      anomaliHm: false,
    }
  }

  const jamKerja = Number((params.hmAkhir - params.hmAwal).toFixed(2))
  const anomaliHm = jamKerja > maxJump
  return {
    valid: true,
    jamKerja,
    anomaliHm,
  }
}

export interface FuelEfficiencyResult {
  deltaHm: number
  literPerHm: number
  isAnomali: boolean
}

/**
 * Hitung konsumsi BBM (liter per Hour Meter) dibandingkan pengisian sebelumnya.
 */
export function calculateFuelEfficiency(params: {
  liter: number
  currentHm: number
  prevFuelHm: number
  thresholdLiterPerHm: number
}): FuelEfficiencyResult {
  const deltaHm = Math.max(0, Number((params.currentHm - params.prevFuelHm).toFixed(2)))
  const literPerHm = deltaHm > 0 ? Number((params.liter / deltaHm).toFixed(2)) : 0
  const isAnomali =
    params.thresholdLiterPerHm > 0 && literPerHm > params.thresholdLiterPerHm

  return {
    deltaHm,
    literPerHm,
    isAnomali,
  }
}

export interface ServiceDueResult {
  nextServiceHm: number
  remainingHm: number
  isDue: boolean
  isWarning: boolean
}

/**
 * Evaluasi jatuh tempo servis berkala berdasarkan interval HM.
 */
export function evaluateServiceDue(params: {
  currentHm: number
  lastServiceHm: number
  serviceIntervalHm: number
  warningThresholdHm?: number
}): ServiceDueResult {
  const interval = params.serviceIntervalHm > 0 ? params.serviceIntervalHm : 250
  const warningThreshold = params.warningThresholdHm ?? 25
  const nextServiceHm = Number((params.lastServiceHm + interval).toFixed(2))
  const remainingHm = Number((nextServiceHm - params.currentHm).toFixed(2))
  const isDue = remainingHm <= 0
  const isWarning = !isDue && remainingHm <= warningThreshold

  return {
    nextServiceHm,
    remainingHm,
    isDue,
    isWarning,
  }
}
