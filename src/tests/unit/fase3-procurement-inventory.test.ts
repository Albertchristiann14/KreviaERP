import { describe, expect, it } from 'vitest'
import { evaluateBudgetLines } from '@/lib/budget-control'
import {
  calculateAverageInbound,
  calculateAverageOutbound,
  consumeFifoLayers,
  convertToBaseUnit,
} from '@/lib/inventory-calc'
import { calculatePoTotals, validateVendorForPo } from '@/lib/po-calc'
import { calculateVendorWeightedScore, computeLegalDocStatus } from '@/lib/vendor-calc'

describe('Konversi Satuan & Valuasi Persediaan (Average & FIFO)', () => {
  it('mengonversi satuan konversi ke satuan dasar dengan presisi tetap', () => {
    const res = convertToBaseUnit({
      qtyInput: 12.5,
      unitInput: 'sak',
      baseUnit: 'kg',
      conversionUnit: 'sak',
      conversionFactor: '50.0000',
    })
    expect(res.qtyBase).toBe('625.0000')
    expect(res.factorUsed).toBe('50.0000')
  })

  it('menghitung Average Cost pada penerimaan bertahap dan pengeluaran', () => {
    const in1 = calculateAverageInbound({
      prevQty: '0.0000',
      prevValue: '0.00',
      inQty: '10.0000',
      inUnitCost: '10000.00',
    })
    expect(in1.nextAvgCost).toBe('10000.00')

    const in2 = calculateAverageInbound({
      prevQty: in1.nextQty,
      prevValue: in1.nextValue,
      inQty: '10.0000',
      inUnitCost: '12000.00',
    })
    expect(in2.nextQty).toBe('20.0000')
    expect(in2.nextValue).toBe('220000.00')
    expect(in2.nextAvgCost).toBe('11000.00')

    const out1 = calculateAverageOutbound({
      prevQty: in2.nextQty,
      prevValue: in2.nextValue,
      prevAvgCost: in2.nextAvgCost,
      outQty: '5.0000',
      allowNegative: false,
    })
    expect(out1.totalCost).toBe('55000.00')
    expect(out1.nextQty).toBe('15.0000')
    expect(out1.nextValue).toBe('165000.00')

    expect(() =>
      calculateAverageOutbound({
        prevQty: '5.0000',
        prevValue: '55000.00',
        prevAvgCost: '11000.00',
        outQty: '6.0000',
        allowNegative: false,
      })
    ).toThrow()
  })

  it('mengonsumsi layer FIFO dari tertua ke terbaru secara akurat', () => {
    const res = consumeFifoLayers({
      layers: [
        { id: 'L1', qtyRemaining: '10.0000', unitCost: '10000.00' },
        { id: 'L2', qtyRemaining: '10.0000', unitCost: '15000.00' },
      ],
      outQty: '14.0000',
      allowNegative: false,
    })

    // 10 * 10000 + 4 * 15000 = 160000
    expect(res.totalCost).toBe('160000.00')
    expect(res.consumed[0].nextRemaining).toBe('0.0000')
    expect(res.consumed[1].nextRemaining).toBe('6.0000')
  })
})

describe('Budget Control, PO Totals, Vendor Validation & Scorecard', () => {
  it('menghitung committed, realisasi, sisa budget, dan memblokir saat melebihi budget', () => {
    const blocked = evaluateBudgetLines({
      hasApprovedRab: true,
      isNonProjectOverhead: false,
      allowNonProjectOverheadPr: true,
      budgetExceedPolicy: 'block',
      alertThresholdPercent: 90,
      lines: [
        {
          key: 'item:1',
          label: 'Semen',
          budget: '10000000.00',
          committed: '4000000.00',
          realisasi: '4500000.00',
          requested: '2000000.00',
        },
      ],
    })
    expect(blocked.allowed).toBe(false)
    expect(blocked.totalExceedAmount).toBe('500000.00')

    const noRab = evaluateBudgetLines({
      hasApprovedRab: false,
      isNonProjectOverhead: false,
      allowNonProjectOverheadPr: true,
      budgetExceedPolicy: 'block',
      alertThresholdPercent: 90,
      lines: [],
    })
    expect(noRab.allowed).toBe(false)
  })

  it('menghitung total PO dengan diskon, ongkos kirim, PPN, dan PPh', () => {
    const po = calculatePoTotals({
      items: [
        { qtyOrdered: 10, hargaSatuan: 100000 },
        { qtyOrdered: 5, hargaSatuan: 200000 },
      ],
      diskon: 100000,
      ongkosKirim: 50000,
      ppnPercent: 11,
      pphPercent: 2,
    })
    // subtotal = 2,000,000 -> after discount = 1,900,000 -> dpp = 1,950,000
    // ppn 11% = 214,500; pph 2% = 39,000 -> grandTotal = 2,125,500
    expect(po.subtotal).toBe('2000000.00')
    expect(po.dpp).toBe('1950000.00')
    expect(po.nilaiPpn).toBe('214500.00')
    expect(po.nilaiPph).toBe('39000.00')
    expect(po.grandTotal).toBe('2125500.00')
  })

  it('memblokir vendor blacklist atau legal doc kedaluwarsa saat policy=block', () => {
    expect(
      validateVendorForPo({
        vendorStatus: 'blacklist',
        hasExpiredLegalDoc: false,
        vendorBlockPolicy: 'block',
      }).allowed
    ).toBe(false)

    expect(
      validateVendorForPo({
        vendorStatus: 'aktif',
        hasExpiredLegalDoc: true,
        vendorBlockPolicy: 'warn',
      }).allowed
    ).toBe(true)

    expect(computeLegalDocStatus(new Date(Date.now() - 86400000)).status).toBe('kedaluwarsa')
    expect(
      calculateVendorWeightedScore({
        skorKualitas: 90,
        skorHarga: 80,
        skorKetepatan: 100,
        skorPelayanan: 80,
        bobotKualitas: 30,
        bobotHarga: 25,
        bobotKetepatan: 25,
        bobotPelayanan: 20,
      })
    ).toBe('88.00')
  })
})
