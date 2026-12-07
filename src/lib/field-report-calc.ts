import { toNumber } from './decimal'

export interface DailyLaborSummaryInput {
  jumlah: number
  jamKerja: string | number
  jamLembur: string | number
}

export function computeDailyLaborTotals(labors: DailyLaborSummaryInput[]): {
  totalPekerja: number
  totalManHours: string
} {
  let totalPekerja = 0
  let manHours = 0
  for (const l of labors) {
    totalPekerja += l.jumlah
    manHours += l.jumlah * (toNumber(l.jamKerja) + toNumber(l.jamLembur))
  }
  return {
    totalPekerja,
    totalManHours: manHours.toFixed(2),
  }
}

export interface DailyReportForWeekly {
  tanggalStr: string
  totalPekerja: number
  jamKerjaEfektif: string | number
  cuacaPagi: string
  cuacaSiang: string
  cuacaSore: string
  kendala: string | null
  kendalaCuaca: string | null
}

/**
 * Rekap otomatis laporan mingguan dari kumpulan laporan harian dalam rentang minggu.
 */
export function aggregateWeeklyReportFromDaily(rows: DailyReportForWeekly[]): {
  totalHariDilaporkan: number
  totalPekerjaHari: number
  totalJamEfektif: string
  hariTerhambatCuaca: number
  ringkasanKendala: string
} {
  let totalPekerjaHari = 0
  let totalJam = 0
  let hariTerhambatCuaca = 0
  const kendalaParts: string[] = []

  for (const r of rows) {
    totalPekerjaHari += r.totalPekerja
    totalJam += toNumber(r.jamKerjaEfektif)
    const isRain =
      r.cuacaPagi === 'hujan_lebat' ||
      r.cuacaSiang === 'hujan_lebat' ||
      r.cuacaSore === 'hujan_lebat' ||
      Boolean(r.kendalaCuaca)
    if (isRain) hariTerhambatCuaca += 1
    if (r.kendala) kendalaParts.push(`[${r.tanggalStr}] ${r.kendala}`)
  }

  return {
    totalHariDilaporkan: rows.length,
    totalPekerjaHari,
    totalJamEfektif: totalJam.toFixed(2),
    hariTerhambatCuaca,
    ringkasanKendala: kendalaParts.join(' | '),
  }
}
