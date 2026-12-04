import { describe, expect, it } from 'vitest'
import { calculateAhsp, calculateRabTotals } from '@/lib/rab-calc'

describe('calculateAhsp', () => {
  it('menghitung subtotal komponen dan total harga satuan secara fixed-point', () => {
    const res = calculateAhsp([
      {
        kategori: 'material',
        uraian: 'Semen Portland 50kg',
        satuan: 'zak',
        koefisien: '6.5000',
        hargaDasar: '72000.00',
      },
      {
        kategori: 'upah',
        uraian: 'Pekerja',
        satuan: 'OH',
        koefisien: '1.6500',
        hargaDasar: '135000.00',
      },
      {
        kategori: 'alat',
        uraian: 'Concrete Mixer',
        satuan: 'jam',
        koefisien: '0.2500',
        hargaDasar: '180000.00',
      },
    ])

    expect(res.components[0].subtotal).toBe('468000.00')
    expect(res.components[1].subtotal).toBe('222750.00')
    expect(res.components[2].subtotal).toBe('45000.00')
    expect(res.totalHarga).toBe('735750.00')
  })

  it('menghindari floating point drift pada koefisien desimal', () => {
    const res = calculateAhsp([
      {
        kategori: 'material',
        uraian: 'Pasir Beton',
        satuan: 'm3',
        koefisien: 0.1,
        hargaDasar: 100,
      },
      {
        kategori: 'material',
        uraian: 'Split',
        satuan: 'm3',
        koefisien: 0.2,
        hargaDasar: 100,
      },
    ])

    expect(res.totalHarga).toBe('30.00')
  })
})

describe('calculateRabTotals', () => {
  it('menghitung subtotal langsung, bobot %, overhead+profit, PPN, pembulatan, dan rekap kategori', () => {
    const result = calculateRabTotals(
      [
        {
          kode: 'I',
          uraian: 'PEKERJAAN PERSIAPAN',
          satuan: '-',
          kategoriBiaya: 'overhead',
          volume: 0,
          hargaSatuan: 0,
          isSectionHeader: true,
        },
        {
          kode: 'I.1',
          uraian: 'Pembersihan Lahan',
          satuan: 'm2',
          kategoriBiaya: 'upah',
          volume: '100.0000',
          hargaSatuan: '25000.00',
        },
        {
          kode: 'II.1',
          uraian: 'Beton K-300',
          satuan: 'm3',
          kategoriBiaya: 'material',
          volume: '10.0000',
          hargaSatuan: '1250000.00',
        },
      ],
      {
        overheadPercent: '10',
        profitPercent: '5',
        ppnPercent: '11',
        roundingMode: 'thousand',
      }
    )

    // 2,500,000 + 12,500,000 = 15,000,000
    expect(result.subtotalLangsung).toBe('15000000.00')
    // 15% dari 15,000,000 = 2,250,000
    expect(result.nilaiOverheadProfit).toBe('2250000.00')
    // PPN 11% dari 17,250,000 = 1,897,500 -> total 19,147,500 -> dibulatkan ribuan ke 19,148,000
    expect(result.nilaiPpn).toBe('1897500.00')
    expect(result.grandTotal).toBe('19148000.00')

    expect(result.items[0].jumlah).toBe('0.00')
    expect(result.items[1].bobotPercent).toBe('16.6667')
    expect(result.items[2].bobotPercent).toBe('83.3333')
    expect(result.byCategory.upah).toBe('2500000.00')
    expect(result.byCategory.material).toBe('12500000.00')
  })
})
