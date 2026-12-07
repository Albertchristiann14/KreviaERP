import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import type { PoolClient } from 'pg'
import type { TenantDb } from '@/db/tenant-context'
import {
  accountMappings,
  accountingOutbox,
  cashBankAccounts,
  customerInvoices,
  equipmentPeriodicCharges,
  goodsReceiptItems,
  goodsReceipts,
  journalEntries,
  masterMaterials,
  materialIssueItems,
  materialIssues,
  nonPoPurchases,
  ownerContracts,
  ownerDownPayments,
  ownerProgressBillings,
  ownerRetentionReleases,
  purchaseOrders,
  revenueRecognitions,
  stockOpnameItems,
  stockOpnames,
  subconPaymentCertificates,
  subconRetentionReleases,
  tenantNotifications,
  vendorInvoices,
  vendorReturnItems,
  vendorReturns,
} from '@/db/tenant/schema'
import { normalizeMoney, sumMoney, toNumber } from './decimal'
import { createAndPostJournal, type JournalLineInput } from './journal-engine'
import { BusinessRuleError } from './mutate'

export type OutboxMappingLookup = Map<string, string>

export function requireMappedAccount(mappings: OutboxMappingLookup, key: string): string {
  const accId = mappings.get(key)
  if (!accId) {
    throw new BusinessRuleError(
      `Pemetaan akun "${key}" belum diatur. Lengkapi di menu Finance > Pemetaan Akun.`
    )
  }
  return accId
}

export function categoryToExpenseKey(kategoriBiaya: string): string {
  const k = kategoriBiaya.toLowerCase()
  if (k === 'upah') return 'beban_upah'
  if (k === 'alat') return 'beban_alat'
  if (k === 'subkon') return 'beban_subkon'
  if (k === 'overhead') return 'beban_overhead'
  return 'beban_material'
}

export function buildOutboxJournalLines(params: {
  eventType: string
  mappings: OutboxMappingLookup
  projectId: string | null
  vendorId: string | null
  isDirectToProject: boolean
  kategoriBiaya: string
  amount: string
  deskripsi: string
}): JournalLineInput[] {
  const amt = normalizeMoney(params.amount)
  if (toNumber(amt) <= 0) return []

  const m = params.mappings
  const expenseKey = categoryToExpenseKey(params.kategoriBiaya)

  if (params.eventType === 'grn_posted') {
    const debitAcc = params.isDirectToProject
      ? requireMappedAccount(m, expenseKey)
      : requireMappedAccount(m, 'persediaan_material')
    const creditAcc = requireMappedAccount(m, 'grni')
    return [
      {
        accountId: debitAcc,
        projectId: params.projectId,
        vendorId: params.vendorId,
        debit: amt,
        kredit: '0.00',
        deskripsi: params.deskripsi,
      },
      {
        accountId: creditAcc,
        projectId: params.projectId,
        vendorId: params.vendorId,
        debit: '0.00',
        kredit: amt,
        deskripsi: params.deskripsi,
      },
    ]
  }

  if (params.eventType === 'grn_reversed' || params.eventType === 'vendor_return_posted') {
    const debitAcc = requireMappedAccount(m, 'grni')
    const creditAcc = params.isDirectToProject
      ? requireMappedAccount(m, expenseKey)
      : requireMappedAccount(m, 'persediaan_material')
    return [
      {
        accountId: debitAcc,
        projectId: params.projectId,
        vendorId: params.vendorId,
        debit: amt,
        kredit: '0.00',
        deskripsi: params.deskripsi,
      },
      {
        accountId: creditAcc,
        projectId: params.projectId,
        vendorId: params.vendorId,
        debit: '0.00',
        kredit: amt,
        deskripsi: params.deskripsi,
      },
    ]
  }

  if (params.eventType === 'material_issue_posted') {
    const debitAcc = requireMappedAccount(m, 'beban_material')
    const creditAcc = requireMappedAccount(m, 'persediaan_material')
    return [
      {
        accountId: debitAcc,
        projectId: params.projectId,
        debit: amt,
        kredit: '0.00',
        deskripsi: params.deskripsi,
      },
      {
        accountId: creditAcc,
        projectId: params.projectId,
        debit: '0.00',
        kredit: amt,
        deskripsi: params.deskripsi,
      },
    ]
  }

  if (params.eventType === 'non_po_posted') {
    const debitAcc = params.isDirectToProject
      ? requireMappedAccount(m, expenseKey)
      : requireMappedAccount(m, 'persediaan_material')
    const creditAcc = params.vendorId
      ? requireMappedAccount(m, 'hutang_usaha')
      : requireMappedAccount(m, 'kas_default')
    return [
      {
        accountId: debitAcc,
        projectId: params.projectId,
        vendorId: params.vendorId,
        debit: amt,
        kredit: '0.00',
        deskripsi: params.deskripsi,
      },
      {
        accountId: creditAcc,
        projectId: params.projectId,
        vendorId: params.vendorId,
        debit: '0.00',
        kredit: amt,
        deskripsi: params.deskripsi,
      },
    ]
  }

  throw new BusinessRuleError(`Tipe event outbox "${params.eventType}" belum dikenali.`)
}

async function resolveOutboxEventJournalSpec(
  tdb: TenantDb,
  event: typeof accountingOutbox.$inferSelect,
  mappings: OutboxMappingLookup
): Promise<{ tanggal: Date; deskripsi: string; lines: JournalLineInput[] }> {
  if (event.eventType === 'grn_posted' || event.eventType === 'grn_reversed') {
    const [grn] = await tdb
      .select()
      .from(goodsReceipts)
      .where(eq(goodsReceipts.id, event.sourceDocId))
      .limit(1)
    if (!grn) throw new BusinessRuleError(`GRN ${event.sourceDocNumber} tidak ditemukan.`)

    const [po] = await tdb
      .select({ vendorId: purchaseOrders.vendorId })
      .from(purchaseOrders)
      .where(eq(purchaseOrders.id, grn.poId))
      .limit(1)

    const items = await tdb
      .select()
      .from(goodsReceiptItems)
      .where(eq(goodsReceiptItems.grnId, grn.id))

    const lines: JournalLineInput[] = []
    for (const item of items) {
      if (toNumber(item.subtotal) <= 0) continue
      let isStock = !grn.isDirectToProject
      if (isStock && item.materialId) {
        const [mat] = await tdb
          .select({ isStockItem: masterMaterials.isStockItem })
          .from(masterMaterials)
          .where(eq(masterMaterials.id, item.materialId))
          .limit(1)
        if (mat && !mat.isStockItem) isStock = false
      } else if (!item.materialId) {
        isStock = false
      }

      lines.push(
        ...buildOutboxJournalLines({
          eventType: event.eventType,
          mappings,
          projectId: grn.projectId,
          vendorId: po?.vendorId ?? null,
          isDirectToProject: !isStock,
          kategoriBiaya: item.kategoriBiaya,
          amount: item.subtotal,
          deskripsi: `${event.eventType === 'grn_reversed' ? 'Reversal ' : ''}GRN ${grn.nomor} — ${item.uraian}`,
        })
      )
    }

    return {
      tanggal: grn.tanggalTerima,
      deskripsi: `${event.eventType === 'grn_reversed' ? 'Reversal ' : 'Penerimaan '}GRN ${grn.nomor}`,
      lines,
    }
  }

  if (event.eventType === 'vendor_return_posted') {
    const [ret] = await tdb
      .select()
      .from(vendorReturns)
      .where(eq(vendorReturns.id, event.sourceDocId))
      .limit(1)
    if (!ret) throw new BusinessRuleError(`Retur ${event.sourceDocNumber} tidak ditemukan.`)

    const [grn] = await tdb
      .select({ isDirectToProject: goodsReceipts.isDirectToProject })
      .from(goodsReceipts)
      .where(eq(goodsReceipts.id, ret.grnId))
      .limit(1)
    const items = await tdb
      .select()
      .from(vendorReturnItems)
      .where(eq(vendorReturnItems.returnId, ret.id))

    const lines = items.flatMap((item) =>
      buildOutboxJournalLines({
        eventType: 'vendor_return_posted',
        mappings,
        projectId: ret.projectId,
        vendorId: ret.vendorId,
        isDirectToProject: Boolean(grn?.isDirectToProject),
        kategoriBiaya: item.kategoriBiaya,
        amount: item.subtotal,
        deskripsi: `Retur Vendor ${ret.nomor} — ${item.uraian}`,
      })
    )

    return {
      tanggal: ret.postedAt ?? ret.createdAt,
      deskripsi: `Retur ke Vendor ${ret.nomor}`,
      lines,
    }
  }

  if (event.eventType === 'material_issue_posted') {
    const [iss] = await tdb
      .select()
      .from(materialIssues)
      .where(eq(materialIssues.id, event.sourceDocId))
      .limit(1)
    if (!iss) throw new BusinessRuleError(`Pemakaian ${event.sourceDocNumber} tidak ditemukan.`)

    const items = await tdb
      .select()
      .from(materialIssueItems)
      .where(eq(materialIssueItems.issueId, iss.id))
    const total = sumMoney(items.map((i) => i.totalCost))

    const lines = buildOutboxJournalLines({
      eventType: 'material_issue_posted',
      mappings,
      projectId: iss.projectId,
      vendorId: null,
      isDirectToProject: true,
      kategoriBiaya: 'material',
      amount: total,
      deskripsi: `Pemakaian Material ${iss.nomor}`,
    })

    return {
      tanggal: iss.tanggalKeluar,
      deskripsi: `Pemakaian Material ${iss.nomor}`,
      lines,
    }
  }

  if (event.eventType === 'non_po_posted') {
    const [npo] = await tdb
      .select()
      .from(nonPoPurchases)
      .where(eq(nonPoPurchases.id, event.sourceDocId))
      .limit(1)
    if (!npo) throw new BusinessRuleError(`Non-PO ${event.sourceDocNumber} tidak ditemukan.`)

    const lines = buildOutboxJournalLines({
      eventType: 'non_po_posted',
      mappings,
      projectId: npo.projectId,
      vendorId: npo.vendorId,
      isDirectToProject: npo.isDirectToProject,
      kategoriBiaya: npo.kategoriBiaya,
      amount: npo.totalNominal,
      deskripsi: `Pembelian Non-PO ${npo.nomor}: ${npo.uraian}`,
    })

    return {
      tanggal: npo.postedAt ?? npo.createdAt,
      deskripsi: `Pembelian Non-PO ${npo.nomor}`,
      lines,
    }
  }

  if (event.eventType === 'opname_posted') {
    const [opn] = await tdb
      .select()
      .from(stockOpnames)
      .where(eq(stockOpnames.id, event.sourceDocId))
      .limit(1)
    if (!opn) throw new BusinessRuleError(`Stock Opname ${event.sourceDocNumber} tidak ditemukan.`)

    const items = await tdb
      .select()
      .from(stockOpnameItems)
      .where(eq(stockOpnameItems.opnameId, opn.id))

    const invAcc = requireMappedAccount(mappings, 'persediaan_material')
    const varAcc = requireMappedAccount(mappings, 'selisih_stok')
    const lines: JournalLineInput[] = []

    for (const item of items) {
      const val = toNumber(item.diffValue)
      if (Math.abs(val) <= 0.009) continue
      const absAmt = normalizeMoney(Math.abs(val))
      if (val > 0) {
        lines.push(
          { accountId: invAcc, debit: absAmt, kredit: '0.00', deskripsi: `Opname+ ${item.uraian}` },
          { accountId: varAcc, debit: '0.00', kredit: absAmt, deskripsi: `Opname+ ${item.uraian}` }
        )
      } else {
        lines.push(
          { accountId: varAcc, debit: absAmt, kredit: '0.00', deskripsi: `Opname- ${item.uraian}` },
          { accountId: invAcc, debit: '0.00', kredit: absAmt, deskripsi: `Opname- ${item.uraian}` }
        )
      }
    }

    return {
      tanggal: opn.postedAt ?? opn.tanggalOpname,
      deskripsi: `Penyesuaian Stock Opname ${opn.nomor}`,
      lines,
    }
  }

  if (event.eventType === 'subcon_termin_approved' || event.eventType === 'subcon_termin_reversed') {
    const [cert] = await tdb
      .select()
      .from(subconPaymentCertificates)
      .where(eq(subconPaymentCertificates.id, event.sourceDocId))
      .limit(1)
    if (!cert) {
      throw new BusinessRuleError(`Sertifikat Termin Subkon ${event.sourceDocNumber} tidak ditemukan.`)
    }

    const isRev = event.eventType === 'subcon_termin_reversed'
    const bebanSubkonAcc = requireMappedAccount(mappings, 'beban_subkon')
    const ppnMasukanAcc = requireMappedAccount(mappings, 'ppn_masukan')
    const dpVendorAcc = requireMappedAccount(mappings, 'uang_muka_vendor')
    const retensiSubkonAcc = requireMappedAccount(mappings, 'hutang_retensi_subkon')
    const hutangPphAcc = requireMappedAccount(mappings, 'hutang_pph')
    const hutangUsahaAcc = requireMappedAccount(mappings, 'hutang_usaha')

    const lines: JournalLineInput[] = []
    const pushLine = (accountId: string, debitVal: string, kreditVal: string, desc: string) => {
      const d = isRev ? kreditVal : debitVal
      const k = isRev ? debitVal : kreditVal
      if (toNumber(d) <= 0 && toNumber(k) <= 0) return
      lines.push({
        accountId,
        projectId: cert.projectId,
        vendorId: cert.vendorId,
        debit: normalizeMoney(d),
        kredit: normalizeMoney(k),
        deskripsi: desc,
      })
    }

    pushLine(
      bebanSubkonAcc,
      cert.nilaiPekerjaanPeriodeIni,
      '0.00',
      `${isRev ? 'Reversal ' : ''}Beban Subkon ${cert.nomor}`,
    )
    pushLine(
      ppnMasukanAcc,
      cert.nilaiPpn,
      '0.00',
      `${isRev ? 'Reversal ' : ''}PPN Masukan ${cert.nomor}`,
    )
    pushLine(
      dpVendorAcc,
      '0.00',
      cert.potonganUangMuka,
      `${isRev ? 'Reversal ' : ''}Potongan UM ${cert.nomor}`,
    )
    pushLine(
      retensiSubkonAcc,
      '0.00',
      cert.potonganRetensi,
      `${isRev ? 'Reversal ' : ''}Retensi Subkon ${cert.nomor}`,
    )
    const potonganLainTotal = sumMoney([cert.potonganDenda, cert.potonganMaterial, cert.potonganLain])
    pushLine(
      bebanSubkonAcc,
      '0.00',
      potonganLainTotal,
      `${isRev ? 'Reversal ' : ''}Potongan Denda/Material/Lain ${cert.nomor}`,
    )
    pushLine(
      hutangPphAcc,
      '0.00',
      cert.nilaiPph,
      `${isRev ? 'Reversal ' : ''}Hutang PPh ${cert.nomor}`,
    )
    pushLine(
      hutangUsahaAcc,
      '0.00',
      cert.nilaiDibayar,
      `${isRev ? 'Reversal ' : ''}Hutang Subkon ${cert.nomor}`,
    )

    return {
      tanggal: cert.tanggalSertifikat,
      deskripsi: `${isRev ? 'Reversal ' : ''}Termin Subkon ${cert.nomor}`,
      lines,
    }
  }

  if (event.eventType === 'subcon_retention_released') {
    const [rel] = await tdb
      .select()
      .from(subconRetentionReleases)
      .where(eq(subconRetentionReleases.id, event.sourceDocId))
      .limit(1)
    if (!rel) {
      throw new BusinessRuleError(`Pencairan Retensi Subkon ${event.sourceDocNumber} tidak ditemukan.`)
    }
    const retensiSubkonAcc = requireMappedAccount(mappings, 'hutang_retensi_subkon')
    const hutangUsahaAcc = requireMappedAccount(mappings, 'hutang_usaha')
    const amt = normalizeMoney(rel.nilaiPencairan)

    return {
      tanggal: rel.tanggalPencairan,
      deskripsi: `Pencairan Retensi Subkon ${rel.nomor}`,
      lines: [
        {
          accountId: retensiSubkonAcc,
          projectId: rel.projectId,
          vendorId: rel.vendorId,
          debit: amt,
          kredit: '0.00',
          deskripsi: `Pelepasan Retensi Subkon ${rel.nomor}`,
        },
        {
          accountId: hutangUsahaAcc,
          projectId: rel.projectId,
          vendorId: rel.vendorId,
          debit: '0.00',
          kredit: amt,
          deskripsi: `Hutang Pencairan Retensi ${rel.nomor}`,
        },
      ],
    }
  }

  if (event.eventType === 'owner_dp_received') {
    const [dp] = await tdb
      .select()
      .from(ownerDownPayments)
      .where(eq(ownerDownPayments.id, event.sourceDocId))
      .limit(1)
    if (!dp) {
      throw new BusinessRuleError(`Uang Muka Owner ${event.sourceDocNumber} tidak ditemukan.`)
    }
    let debitAcc = requireMappedAccount(mappings, 'kas_default')
    if (dp.cashBankAccountId) {
      const [cb] = await tdb
        .select()
        .from(cashBankAccounts)
        .where(eq(cashBankAccounts.id, dp.cashBankAccountId))
        .limit(1)
      if (cb?.coaAccountId) debitAcc = cb.coaAccountId
    }
    const creditAcc = requireMappedAccount(mappings, 'uang_muka_customer')
    const amt = normalizeMoney(dp.nilaiUangMuka)

    return {
      tanggal: dp.tanggalTerima,
      deskripsi: `Penerimaan Uang Muka Owner ${dp.nomor}`,
      lines: [
        {
          accountId: debitAcc,
          projectId: dp.projectId,
          debit: amt,
          kredit: '0.00',
          deskripsi: `Penerimaan Kas/Bank UM ${dp.nomor}`,
        },
        {
          accountId: creditAcc,
          projectId: dp.projectId,
          debit: '0.00',
          kredit: amt,
          deskripsi: `Uang Muka Diterima Owner ${dp.nomor}`,
        },
      ],
    }
  }

  if (event.eventType === 'owner_billing_approved') {
    const [b] = await tdb
      .select()
      .from(ownerProgressBillings)
      .where(eq(ownerProgressBillings.id, event.sourceDocId))
      .limit(1)
    if (!b) throw new BusinessRuleError(`Faktur Termin ${event.sourceDocNumber} tidak ditemukan.`)

    const [contract] = await tdb
      .select()
      .from(ownerContracts)
      .where(eq(ownerContracts.id, b.contractId))
      .limit(1)

    const piutangUsahaAcc = requireMappedAccount(mappings, 'piutang_usaha')
    const piutangRetensiAcc = requireMappedAccount(mappings, 'piutang_retensi')
    const umCustomerAcc = requireMappedAccount(mappings, 'uang_muka_customer')
    const ppnKeluaranAcc = requireMappedAccount(mappings, 'ppn_keluaran')
    const pendapatanAcc = requireMappedAccount(mappings, 'pendapatan_kontrak')
    const unbilledArAcc = mappings.get('piutang_belum_ditagih') ?? pendapatanAcc
    const piutangPphAcc = mappings.get('piutang_pph') ?? piutangUsahaAcc

    // Cegah double counting pendapatan dengan pengakuan pendapatan periodik PSAK 72 Fase 4
    let unbilledCreditAmt = '0.00'
    let directRevenueAmt = normalizeMoney(
      toNumber(b.nilaiTagihanPeriodeIni) - toNumber(b.potonganLain),
    )

    if (contract?.revenueModeRule === 'close_unbilled_ar') {
      const revs = await tdb
        .select({ pendapatanPeriodeIni: revenueRecognitions.pendapatanPeriodeIni })
        .from(revenueRecognitions)
        .where(
          and(
            eq(revenueRecognitions.projectId, b.projectId),
            inArray(revenueRecognitions.status, ['disetujui', 'posted']),
          ),
        )
      const totalRecognized = sumMoney(revs.map((r) => r.pendapatanPeriodeIni))
      if (toNumber(totalRecognized) > 0) {
        unbilledCreditAmt =
          toNumber(directRevenueAmt) <= toNumber(totalRecognized)
            ? directRevenueAmt
            : totalRecognized
        directRevenueAmt = normalizeMoney(toNumber(directRevenueAmt) - toNumber(unbilledCreditAmt))
      }
    }

    const lines: JournalLineInput[] = []
    const addDebit = (accountId: string, amount: string, desc: string) => {
      if (toNumber(amount) <= 0) return
      lines.push({
        accountId,
        projectId: b.projectId,
        debit: normalizeMoney(amount),
        kredit: '0.00',
        deskripsi: desc,
      })
    }
    const addCredit = (accountId: string, amount: string, desc: string) => {
      if (toNumber(amount) <= 0) return
      lines.push({
        accountId,
        projectId: b.projectId,
        debit: '0.00',
        kredit: normalizeMoney(amount),
        deskripsi: desc,
      })
    }

    addDebit(piutangUsahaAcc, b.jumlahHarusDibayar, `Piutang Termin ${b.nomor}`)
    addDebit(piutangRetensiAcc, b.potonganRetensi, `Piutang Retensi ${b.nomor}`)
    addDebit(umCustomerAcc, b.potonganUangMuka, `Potongan UM Owner ${b.nomor}`)
    addDebit(piutangPphAcc, b.nilaiPph, `Bukti Potong PPh Owner ${b.nomor}`)

    addCredit(unbilledArAcc, unbilledCreditAmt, `Penutupan Aset Kontrak / Unbilled AR ${b.nomor}`)
    addCredit(pendapatanAcc, directRevenueAmt, `Pendapatan Termin ${b.nomor}`)
    addCredit(ppnKeluaranAcc, b.nilaiPpn, `PPN Keluaran ${b.nomor}`)

    return {
      tanggal: b.tanggalFaktur,
      deskripsi: `Faktur Termin Owner ${b.nomor}`,
      lines,
    }
  }

  if (event.eventType === 'owner_retention_released') {
    const [rel] = await tdb
      .select()
      .from(ownerRetentionReleases)
      .where(eq(ownerRetentionReleases.id, event.sourceDocId))
      .limit(1)
    if (!rel) throw new BusinessRuleError(`Pencairan Retensi Owner ${event.sourceDocNumber} tidak ditemukan.`)

    const piutangUsahaAcc = requireMappedAccount(mappings, 'piutang_usaha')
    const piutangRetensiAcc = requireMappedAccount(mappings, 'piutang_retensi')
    const amt = normalizeMoney(rel.nilaiPencairan)

    return {
      tanggal: rel.tanggalTagih,
      deskripsi: `Penagihan Retensi Owner ${rel.nomor}`,
      lines: [
        {
          accountId: piutangUsahaAcc,
          projectId: rel.projectId,
          debit: amt,
          kredit: '0.00',
          deskripsi: `Piutang Retensi Jatuh Tempo ${rel.nomor}`,
        },
        {
          accountId: piutangRetensiAcc,
          projectId: rel.projectId,
          debit: '0.00',
          kredit: amt,
          deskripsi: `Pelepasan Piutang Retensi ${rel.nomor}`,
        },
      ],
    }
  }

  if (event.eventType === 'equipment_charge_posted') {
    const [chg] = await tdb
      .select()
      .from(equipmentPeriodicCharges)
      .where(eq(equipmentPeriodicCharges.id, event.sourceDocId))
      .limit(1)
    if (!chg) {
      throw new BusinessRuleError(`Pembebanan alat ${event.sourceDocNumber} tidak ditemukan.`)
    }

    const bebanAlatAcc = requireMappedAccount(mappings, 'beban_alat')
    const alokasiAlatAcc =
      mappings.get('alokasi_alat_internal') ?? requireMappedAccount(mappings, 'beban_overhead')
    const amt = normalizeMoney(chg.totalBiaya)

    return {
      tanggal: chg.postedAt ?? chg.periodeSelesai,
      deskripsi: `Pembebanan Biaya Alat Periodik ${chg.nomor}`,
      lines: [
        {
          accountId: bebanAlatAcc,
          projectId: chg.projectId,
          debit: amt,
          kredit: '0.00',
          deskripsi: `Beban Alat ${chg.nomor} (${chg.totalJamKerja} HM)`,
        },
        {
          accountId: alokasiAlatAcc,
          projectId: chg.projectId,
          debit: '0.00',
          kredit: amt,
          deskripsi: `Alokasi / Pendapatan Internal Alat ${chg.nomor}`,
        },
      ],
    }
  }

  throw new BusinessRuleError(`Event outbox "${event.eventType}" tidak didukung.`)
}

export async function processSingleOutboxEvent(
  tdb: TenantDb,
  client: PoolClient,
  eventId: string,
  actor: { userId: string; email: string }
): Promise<{ status: 'processed' | 'skipped' | 'failed'; journalId?: string; error?: string }> {
  // Row-level lock FOR UPDATE mencegah 2 worker memproses event yang sama secara paralel
  const locked = await client.query<{ id: string; status: string; journal_id: string | null }>(
    `SELECT id, status, journal_id FROM accounting_outbox WHERE id = $1 FOR UPDATE`,
    [eventId]
  )
  if (locked.rows.length === 0) return { status: 'skipped' }
  if (locked.rows[0].status === 'processed' || locked.rows[0].journal_id) {
    return { status: 'skipped', journalId: locked.rows[0].journal_id ?? undefined }
  }

  const [event] = await tdb
    .select()
    .from(accountingOutbox)
    .where(eq(accountingOutbox.id, eventId))
    .limit(1)

  // Cek idempotensi di tabel journal_entries
  const sourceTypeKey = `outbox:${event.eventType}`
  const [existingJournal] = await tdb
    .select({ id: journalEntries.id })
    .from(journalEntries)
    .where(
      and(
        eq(journalEntries.sourceDocType, sourceTypeKey),
        eq(journalEntries.sourceDocId, event.id)
      )
    )
    .limit(1)

  if (existingJournal) {
    await tdb
      .update(accountingOutbox)
      .set({ status: 'processed', journalId: existingJournal.id, processedAt: new Date(), errorMessage: null })
      .where(eq(accountingOutbox.id, event.id))
    return { status: 'skipped', journalId: existingJournal.id }
  }

  const mappingRows = await tdb.select().from(accountMappings)
  const mappings: OutboxMappingLookup = new Map()
  for (const r of mappingRows) {
    if (r.accountId) mappings.set(r.mappingKey, r.accountId)
  }

  await client.query('SAVEPOINT sp_outbox_event')
  try {
    const spec = await resolveOutboxEventJournalSpec(tdb, event, mappings)
    if (spec.lines.length === 0) {
      await tdb
        .update(accountingOutbox)
        .set({ status: 'processed', processedAt: new Date(), errorMessage: null })
        .where(eq(accountingOutbox.id, event.id))
      await client.query('RELEASE SAVEPOINT sp_outbox_event')
      return { status: 'processed' }
    }

    const journal = await createAndPostJournal(tdb, client, {
      tanggal: spec.tanggal,
      sourceDocType: sourceTypeKey,
      sourceDocId: event.id,
      sourceDocNumber: event.sourceDocNumber,
      journalType: 'otomatis',
      deskripsi: spec.deskripsi,
      lines: spec.lines,
      actorId: actor.userId,
      actorEmail: actor.email,
    })

    await tdb
      .update(accountingOutbox)
      .set({
        status: 'processed',
        journalId: journal.id,
        errorMessage: null,
        processedAt: new Date(),
      })
      .where(eq(accountingOutbox.id, event.id))

    if (event.eventType === 'subcon_termin_approved') {
      await tdb
        .update(subconPaymentCertificates)
        .set({ journalId: journal.id })
        .where(eq(subconPaymentCertificates.id, event.sourceDocId))
      const payload = (event.payloadJson ?? {}) as { vendorInvoiceId?: string }
      if (payload.vendorInvoiceId) {
        await tdb
          .update(vendorInvoices)
          .set({ journalId: journal.id })
          .where(eq(vendorInvoices.id, payload.vendorInvoiceId))
      }
    } else if (event.eventType === 'subcon_retention_released') {
      await tdb
        .update(subconRetentionReleases)
        .set({ journalId: journal.id })
        .where(eq(subconRetentionReleases.id, event.sourceDocId))
      const payload = (event.payloadJson ?? {}) as { vendorInvoiceId?: string }
      if (payload.vendorInvoiceId) {
        await tdb
          .update(vendorInvoices)
          .set({ journalId: journal.id })
          .where(eq(vendorInvoices.id, payload.vendorInvoiceId))
      }
    } else if (event.eventType === 'owner_dp_received') {
      await tdb
        .update(ownerDownPayments)
        .set({ journalId: journal.id })
        .where(eq(ownerDownPayments.id, event.sourceDocId))
    } else if (event.eventType === 'owner_billing_approved') {
      await tdb
        .update(ownerProgressBillings)
        .set({ journalId: journal.id })
        .where(eq(ownerProgressBillings.id, event.sourceDocId))
      const payload = (event.payloadJson ?? {}) as { customerInvoiceId?: string }
      if (payload.customerInvoiceId) {
        await tdb
          .update(customerInvoices)
          .set({ journalId: journal.id })
          .where(eq(customerInvoices.id, payload.customerInvoiceId))
      }
    } else if (event.eventType === 'owner_retention_released') {
      await tdb
        .update(ownerRetentionReleases)
        .set({ journalId: journal.id })
        .where(eq(ownerRetentionReleases.id, event.sourceDocId))
      const payload = (event.payloadJson ?? {}) as { customerInvoiceId?: string }
      if (payload.customerInvoiceId) {
        await tdb
          .update(customerInvoices)
          .set({ journalId: journal.id })
          .where(eq(customerInvoices.id, payload.customerInvoiceId))
      }
    }

    await client.query('RELEASE SAVEPOINT sp_outbox_event')
    return { status: 'processed', journalId: journal.id }
  } catch (err) {
    await client.query('ROLLBACK TO SAVEPOINT sp_outbox_event')
    const msg = err instanceof Error ? err.message : 'Gagal membuat jurnal otomatis.'

    await tdb
      .update(accountingOutbox)
      .set({
        status: 'failed',
        errorMessage: msg,
        retryCount: sql`${accountingOutbox.retryCount} + 1`,
      })
      .where(eq(accountingOutbox.id, event.id))

    await tdb.insert(tenantNotifications).values({
      judul: `Gagal Jurnal Outbox: ${event.sourceDocNumber}`,
      pesan: msg,
      tautan: '/module/finance/jurnal-posting',
    })

    return { status: 'failed', error: msg }
  }
}

export async function processOutboxQueue(
  tdb: TenantDb,
  client: PoolClient,
  options: {
    mode: 'pending' | 'failed' | 'all'
    actor: { userId: string; email: string }
  }
): Promise<{ processed: number; failed: number; skipped: number }> {
  const statuses =
    options.mode === 'pending'
      ? ['pending']
      : options.mode === 'failed'
        ? ['failed']
        : ['pending', 'failed']

  const events = await tdb
    .select({ id: accountingOutbox.id })
    .from(accountingOutbox)
    .where(inArray(accountingOutbox.status, statuses))
    .orderBy(asc(accountingOutbox.createdAt))
    .limit(100)

  let processed = 0
  let failed = 0
  let skipped = 0

  for (const ev of events) {
    const res = await processSingleOutboxEvent(tdb, client, ev.id, options.actor)
    if (res.status === 'processed') processed += 1
    else if (res.status === 'failed') failed += 1
    else skipped += 1
  }

  return { processed, failed, skipped }
}
