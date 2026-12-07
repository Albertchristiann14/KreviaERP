import { describe, expect, it } from 'vitest'
import { calculateOwnerProgressBilling } from '@/lib/owner-calc'
import {
  calculateEffectiveContractValue,
  calculateOpnameItems,
  calculateSubconDelayPenalty,
  calculateSubconPaymentCertificate,
} from '@/lib/subcon-calc'
import { evaluateVoImpact } from '@/lib/vo-calc'

describe('Fase 5 — Perhitungan Kontrak, Opname, Termin, Denda & VO', () => {
  it('menghitung sertifikat pembayaran subkon (uang muka, retensi, potongan, PPN, PPh) secara presisi', () => {
    const res = calculateSubconPaymentCertificate({
      nilaiPekerjaanKumulatif: '250000000.00',
      nilaiPekerjaanSebelumnya: '100000000.00',
      nilaiKontrakEfektif: '500000000.00',
      uangMukaPct: 10,
      retensiPct: 5,
      potonganDenda: '2000000.00',
      potonganMaterial: '3000000.00',
      potonganLain: '0.00',
      ppnRatePct: 11,
      pphRatePct: 2,
    })

    // Periode ini = 150.000.000
    // DP 10% = 15.000.000, Retensi 5% = 7.500.000, Denda+Mat = 5.000.000 => Total pot = 27.500.000
    // DPP = 122.500.000
    // PPN 11% = 13.475.000, PPh 2% = 2.450.000
    // Nilai Dibayar = 122.500.000 + 13.475.000 - 2.450.000 = 133.525.000
    expect(res.nilaiPekerjaanPeriodeIni).toBe('150000000.00')
    expect(res.potonganUangMuka).toBe('15000000.00')
    expect(res.potonganRetensi).toBe('7500000.00')
    expect(res.dppPeriodeIni).toBe('122500000.00')
    expect(res.nilaiPpn).toBe('13475000.00')
    expect(res.nilaiPph).toBe('2450000.00')
    expect(res.nilaiDibayar).toBe('133525000.00')
  })

  it('menolak opname subkon jika volume kumulatif melebihi volume kontrak efektif', () => {
    expect(() =>
      calculateOpnameItems([
        {
          contractItemId: 'item-1',
          uraian: 'Pekerjaan Beton',
          volumeKontrakEfektif: '100.0000',
          volumeLalu: '80.0000',
          volumePeriodeIni: '25.0000',
          hargaSatuan: '1000000.00',
        },
      ]),
    ).toThrow(/melebihi volume kontrak efektif/i)
  })

  it('menghitung faktur termin owner & menolak jika akumulasi melebihi kontrak efektif', () => {
    const ok = calculateOwnerProgressBilling({
      nilaiPrestasiKumulatif: '400000000.00',
      nilaiTagihanSebelumnya: '200000000.00',
      nilaiKontrakEfektif: '1000000000.00',
      uangMukaPct: 15,
      retensiPct: 5,
      ppnRatePct: 11,
      pphRatePct: 2.65,
    })

    // Periode ini = 200.000.000; DP 15% = 30jt; Retensi 5% = 10jt => DPP = 160.000.000
    // PPN 11% = 17.600.000; PPh 2.65% = 4.240.000; Harus dibayar = 173.360.000
    expect(ok.dppPeriodeIni).toBe('160000000.00')
    expect(ok.nilaiPpn).toBe('17600000.00')
    expect(ok.nilaiPph).toBe('4240000.00')
    expect(ok.jumlahHarusDibayar).toBe('173360000.00')

    expect(() =>
      calculateOwnerProgressBilling({
        nilaiPrestasiKumulatif: '1050000000.00',
        nilaiTagihanSebelumnya: '900000000.00',
        nilaiKontrakEfektif: '1000000000.00',
        uangMukaPct: 15,
        retensiPct: 5,
        ppnRatePct: 11,
        pphRatePct: 2.65,
      }),
    ).toThrow(/melebihi nilai kontrak efektif/i)
  })

  it('menghitung denda keterlambatan dengan batas maksimal persentase kontrak', () => {
    const res = calculateSubconDelayPenalty({
      nilaiKontrakEfektif: '100000000.00',
      tanggalRencanaSelesai: new Date('2026-06-01T00:00:00Z'),
      tanggalRealisasi: new Date('2026-08-10T00:00:00Z'), // 70 hari terlambat
      dendaPerHariPct: 0.1, // 100rb/hari => 7jt mentah, tapi cap 5% = 5jt
      dendaMaxPct: 5,
    })
    expect(res.hariTerlambat).toBe(70)
    expect(res.dendaMaksimal).toBe('5000000.00')
    expect(res.dendaOtomatis).toBe('5000000.00')
  })

  it('menghitung nilai kontrak efektif setelah addendum berturut-turut', () => {
    const after1 = calculateEffectiveContractValue('1000000000.00', '150000000.00')
    expect(after1).toBe('1150000000.00')
    const after2 = calculateEffectiveContractValue(after1, '-50000000.00')
    expect(after2).toBe('1100000000.00')
  })

  it('mengevaluasi dampak VO (tambah & kurang) terhadap nilai owner, biaya RAB, dan margin', () => {
    const impact = evaluateVoImpact([
      {
        jenisPerubahan: 'tambah',
        uraian: 'Tambah Kanopi Baja',
        satuan: 'ls',
        volumePerubahan: 1,
        hargaSatuanOwner: '80000000.00',
        hargaSatuanBiaya: '60000000.00',
      },
      {
        jenisPerubahan: 'kurang',
        uraian: 'Kurang Pagar Sementara',
        satuan: 'ls',
        volumePerubahan: 1,
        hargaSatuanOwner: '20000000.00',
        hargaSatuanBiaya: '15000000.00',
      },
    ])

    expect(impact.deltaNilaiOwner).toBe('60000000.00')
    expect(impact.deltaBiayaRab).toBe('45000000.00')
    expect(impact.deltaMargin).toBe('15000000.00')
  })
})
