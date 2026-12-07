import { describe, expect, it } from 'vitest'
import {
  calculateVendorInvoiceTotals,
  computeAgingBucket,
  evaluateThreeWayMatch,
} from '@/lib/ap-calc'
import { validateBalancedJournalLines } from '@/lib/finance-coa'
import { buildOutboxJournalLines } from '@/lib/outbox-consumer'
import { allocateOverheadByWeight, calculateRevenueRecognition } from '@/lib/revenue-calc'

describe('Validasi Jurnal Double-Entry & Outbox Mapping', () => {
  it('memvalidasi keseimbangan debit dan kredit', () => {
    expect(
      validateBalancedJournalLines([
        { debit: '1500000.00', kredit: '0.00' },
        { debit: '0.00', kredit: '1500000.00' },
      ]).balanced
    ).toBe(true)

    expect(
      validateBalancedJournalLines([
        { debit: '1500000.00', kredit: '0.00' },
        { debit: '0.00', kredit: '1499999.00' },
      ]).balanced
    ).toBe(false)
  })

  it('membuat baris jurnal otomatis untuk grn_posted, material_issue_posted, dan retur', () => {
    const mappings = new Map<string, string>([
      ['persediaan_material', 'acc-inv'],
      ['grni', 'acc-grni'],
      ['beban_material', 'acc-exp-mat'],
    ])

    const grnStock = buildOutboxJournalLines({
      eventType: 'grn_posted',
      mappings,
      projectId: 'p1',
      vendorId: 'v1',
      isDirectToProject: false,
      kategoriBiaya: 'material',
      amount: '5000000.00',
      deskripsi: 'GRN Stok',
    })
    expect(grnStock[0].accountId).toBe('acc-inv')
    expect(grnStock[0].debit).toBe('5000000.00')
    expect(grnStock[1].accountId).toBe('acc-grni')
    expect(grnStock[1].kredit).toBe('5000000.00')

    const issue = buildOutboxJournalLines({
      eventType: 'material_issue_posted',
      mappings,
      projectId: 'p1',
      vendorId: null,
      isDirectToProject: true,
      kategoriBiaya: 'material',
      amount: '1500000.00',
      deskripsi: 'Pemakaian',
    })
    expect(issue[0].accountId).toBe('acc-exp-mat')
    expect(issue[1].accountId).toBe('acc-inv')

    const ret = buildOutboxJournalLines({
      eventType: 'vendor_return_posted',
      mappings,
      projectId: 'p1',
      vendorId: 'v1',
      isDirectToProject: false,
      kategoriBiaya: 'material',
      amount: '250000.00',
      deskripsi: 'Retur',
    })
    expect(ret[0].accountId).toBe('acc-grni')
    expect(ret[1].accountId).toBe('acc-inv')
  })
})

describe('Three-Way Matching, Kalkulasi AP, & Aging', () => {
  it('mendeteksi cocok, dalam toleransi, dan butuh approval di luar toleransi', () => {
    const exact = evaluateThreeWayMatch({
      grnAmount: 10000000,
      invoiceQty: 10,
      grnQty: 10,
      invoiceAmount: 10000000,
      tolerancePercent: 2,
    })
    expect(exact.needsApproval).toBe(false)
    expect(exact.matchingStatus).toBe('cocok')

    const within = evaluateThreeWayMatch({
      grnAmount: 10000000,
      invoiceQty: 10,
      grnQty: 10,
      invoiceAmount: 10150000,
      tolerancePercent: 2,
    })
    expect(within.needsApproval).toBe(false)
    expect(within.matchingStatus).toBe('selisih_dalam_toleransi')

    const over = evaluateThreeWayMatch({
      grnAmount: 10000000,
      invoiceQty: 10,
      grnQty: 10,
      invoiceAmount: 10500000,
      tolerancePercent: 2,
    })
    expect(over.needsApproval).toBe(true)
    expect(over.matchingStatus).toBe('selisih_butuh_approval')
  })

  it('menghitung total invoice AP dengan PPN, PPh, uang muka, dan bucket aging', () => {
    const inv = calculateVendorInvoiceTotals({
      items: [{ qty: 10, hargaSatuan: 1000000 }],
      ppnPercent: 11,
      pphPercent: 2,
      uangMukaDipotong: 1000000,
    })
    // subtotal 10,000,000 + PPN 1,100,000 - PPh 200,000 - DP 1,000,000 = 9,900,000
    expect(inv.totalTagihan).toBe('9900000.00')

    const now = new Date('2026-12-15T00:00:00Z')
    expect(computeAgingBucket('2026-12-20T00:00:00Z', now)).toBe('belum_jatuh_tempo')
    expect(computeAgingBucket('2026-12-01T00:00:00Z', now)).toBe('0_30')
    expect(computeAgingBucket('2026-10-30T00:00:00Z', now)).toBe('31_60')
    expect(computeAgingBucket('2026-08-01T00:00:00Z', now)).toBe('gt_90')
  })
})

describe('Pengakuan Pendapatan PSAK 72 & Alokasi Overhead (Tanpa Selisih 1 Sen)', () => {
  it('menghitung pendapatan metode progres fisik dan cost-to-cost', () => {
    const m1 = calculateRevenueRecognition({
      metode: 'physical_progress',
      nilaiKontrak: '1000000000.00',
      physicalProgressPercent: '45.00',
      actualCost: '300000000.00',
      estimatedTotalCost: '800000000.00',
      previouslyRecognized: '200000000.00',
    })
    expect(m1.pendapatanKumulatif).toBe('450000000.00')
    expect(m1.pendapatanPeriodeIni).toBe('250000000.00')
    expect(m1.labaKotor).toBe('150000000.00')

    const m2 = calculateRevenueRecognition({
      metode: 'cost_to_cost',
      nilaiKontrak: '1000000000.00',
      physicalProgressPercent: '0',
      actualCost: '400000000.00',
      estimatedTotalCost: '800000000.00',
      previouslyRecognized: '0.00',
    })
    expect(m2.persenProgres).toBe('50.0000')
    expect(m2.pendapatanKumulatif).toBe('500000000.00')
  })

  it('membagi alokasi overhead tanpa kehilangan 1 sen pembulatan', () => {
    const allocs = allocateOverheadByWeight('10000000.00', [
      { id: 'p1', weight: 1 },
      { id: 'p2', weight: 1 },
      { id: 'p3', weight: 1 },
    ])
    const sum = allocs.reduce((s, a) => s + Number(a.amount), 0)
    expect(sum.toFixed(2)).toBe('10000000.00')
  })
})
