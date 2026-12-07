import { describe, expect, it } from 'vitest'
import {
  calculateFuelEfficiency,
  evaluateServiceDue,
  validateHourMeterReading,
} from '@/lib/equipment-calc'
import { calculateSafetyRates, evaluateWorkerSiteEligibility } from '@/lib/hse-calc'
import { evaluateMaterialTestPass, evaluateQcInspectionResult } from '@/lib/qc-calc'

describe('Fase 6: Operasional Lapangan, QC, K3, & Alat Berat', () => {
  it('mengevaluasi hasil inspeksi QC otomatis (kritis vs non-kritis)', () => {
    expect(
      evaluateQcInspectionResult([
        { isKritis: true, hasil: 'lulus' },
        { isKritis: false, hasil: 'tidak_lulus' },
      ])
    ).toBe('diterima_bersyarat')

    expect(
      evaluateQcInspectionResult([
        { isKritis: true, hasil: 'tidak_lulus' },
        { isKritis: false, hasil: 'lulus' },
      ])
    ).toBe('ditolak')

    expect(evaluateMaterialTestPass('32.5', '30.0')).toBe('lulus')
    expect(evaluateMaterialTestPass('24.0', '30.0')).toBe('gagal')
  })

  it('menghitung LTIFR/TRIR dan kelayakan sertifikat pekerja K3', () => {
    const rates = calculateSafetyRates({
      totalManHours: 50000,
      lostTimeInjuries: 1,
      recordableInjuries: 2,
      baseHours: 200000,
    })
    expect(rates.ltifr).toBe(4)
    expect(rates.trir).toBe(8)

    const now = new Date('2026-06-01T00:00:00Z')
    expect(
      evaluateWorkerSiteEligibility(
        { sertifikatBerlakuSampai: '2026-05-01T00:00:00Z', induksiBerlakuSampai: null },
        now
      ).eligible
    ).toBe(false)
    expect(
      evaluateWorkerSiteEligibility(
        { sertifikatBerlakuSampai: '2026-12-01T00:00:00Z', induksiBerlakuSampai: null },
        now
      ).eligible
    ).toBe(true)
  })

  it('memvalidasi Hour Meter alat berat (tidak boleh mundur & deteksi lonjakan)', () => {
    const backward = validateHourMeterReading({
      prevRecordedHm: 1200,
      hmAwal: 1190,
      hmAkhir: 1205,
    })
    expect(backward.valid).toBe(false)

    const anomaly = validateHourMeterReading({
      prevRecordedHm: 1200,
      hmAwal: 1200,
      hmAkhir: 1230,
    })
    expect(anomaly.valid).toBe(true)
    expect(anomaly.jamKerja).toBe(30)
    expect(anomaly.anomaliHm).toBe(true)
  })

  it('menghitung efisiensi BBM L/HM dan jatuh tempo servis berkala', () => {
    const fuel = calculateFuelEfficiency({
      liter: 120,
      currentHm: 1205,
      prevFuelHm: 1200,
      thresholdLiterPerHm: 18,
    })
    expect(fuel.literPerHm).toBe(24)
    expect(fuel.isAnomali).toBe(true)

    const svcDue = evaluateServiceDue({
      currentHm: 1260,
      lastServiceHm: 1000,
      serviceIntervalHm: 250,
    })
    expect(svcDue.nextServiceHm).toBe(1250)
    expect(svcDue.isDue).toBe(true)
  })
})
