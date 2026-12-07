import { and, eq, inArray, isNull, ne } from 'drizzle-orm'
import type { PoolClient } from 'pg'
import type { TenantDb } from '@/db/tenant-context'
import {
  accountingOutbox,
  budgetExceptions,
  projectCostEntries,
  rabDocuments,
  rabItems,
  subconContractItems,
  subconContracts,
  subconPaymentCertificates,
  subconRetentionReleases,
  tenantProfiles,
  vendorInvoices,
} from '@/db/tenant/schema'
import { evaluateBudgetLines, type BudgetLineEvaluation, type BudgetLineInput } from './budget-control'
import {
  addMoney,
  mulMoneyPercent,
  mulQtyMoney,
  normalizeMoney,
  normalizeQty,
  subMoney,
  sumMoney,
  toNumber,
} from './decimal'
import { BusinessRuleError } from './mutate'
import { nextDocumentNumber } from './numbering'
import { getProcurementConfig } from './vendor-calc'

export interface SubconContractItemInput {
  rabItemId?: string | null
  wbsItemId?: string | null
  kode?: string
  uraian: string
  satuan: string
  volumeAwal: string | number
  hargaSatuan: string | number
  sortOrder?: number
}

export interface ComputedSubconItem extends SubconContractItemInput {
  volumeAwalStr: string
  hargaSatuanStr: string
  subtotalAwalStr: string
}

/**
 * Menghitung subtotal tiap item pekerjaan dan total nilai kontrak awal
 * menggunakan aritmatika fixed-point (NUMERIC(20,2)).
 */
export function calculateSubconContractTotals(items: SubconContractItemInput[]): {
  items: ComputedSubconItem[]
  nilaiKontrakAwal: string
} {
  let total = '0.00'
  const computed: ComputedSubconItem[] = items.map((item, idx) => {
    const subtotal = mulQtyMoney(item.volumeAwal, item.hargaSatuan)
    total = addMoney(total, subtotal)
    return {
      ...item,
      sortOrder: item.sortOrder ?? idx,
      volumeAwalStr: normalizeQty(item.volumeAwal),
      hargaSatuanStr: normalizeMoney(item.hargaSatuan),
      subtotalAwalStr: subtotal,
    }
  })

  return {
    items: computed,
    nilaiKontrakAwal: total,
  }
}

/**
 * Nilai kontrak efektif selalu berasal dari nilai kontrak awal + total addendum disetujui.
 */
export function calculateEffectiveContractValue(
  nilaiKontrakAwal: string | number,
  totalAddendum: string | number,
): string {
  return addMoney(normalizeMoney(nilaiKontrakAwal), normalizeMoney(totalAddendum))
}

export type GuaranteeAlertStatus = 'ok' | 'expiring_soon' | 'expired'

export function classifyGuaranteeAlert(
  berlakuSampai: Date | string,
  status: string,
  now: Date = new Date(),
  warnDays = 30,
): { alert: GuaranteeAlertStatus; daysRemaining: number } {
  const expiry = typeof berlakuSampai === 'string' ? new Date(berlakuSampai) : berlakuSampai
  const diffMs = expiry.getTime() - now.getTime()
  const daysRemaining = Math.ceil(diffMs / (1000 * 60 * 60 * 24))
  if (status !== 'aktif') {
    return { alert: 'ok', daysRemaining }
  }
  if (daysRemaining < 0) {
    return { alert: 'expired', daysRemaining }
  }
  if (daysRemaining <= warnDays) {
    return { alert: 'expiring_soon', daysRemaining }
  }
  return { alert: 'ok', daysRemaining }
}

/**
 * Evaluasi Budget Control untuk Kontrak Subkon terhadap item RAB proyek yang disetujui.
 * Menghitung budget item RAB, committed kontrak subkon lain yang disetujui/berjalan,
 * dan realisasi project_cost_entries kategori subkon.
 */
export async function evaluateSubconContractBudget(
  tdb: TenantDb,
  params: {
    projectId: string
    contractId?: string | null
    items: Array<{ rabItemId?: string | null; uraian: string; subtotal: string }>
  },
): Promise<{
  allowed: boolean
  blockedReason: string | null
  hasWarning: boolean
  totalExceedAmount: string
  evaluations: BudgetLineEvaluation[]
}> {
  const config = await getProcurementConfig(tdb)

  const approvedRabs = await tdb
    .select()
    .from(rabDocuments)
    .where(and(eq(rabDocuments.projectId, params.projectId), inArray(rabDocuments.status, ['disetujui', 'aktif'])))

  const hasApprovedRab = approvedRabs.length > 0
  if (!hasApprovedRab) {
    return evaluateBudgetLines({
      hasApprovedRab: false,
      isNonProjectOverhead: false,
      allowNonProjectOverheadPr: false,
      budgetExceedPolicy: config.budgetExceedPolicy === 'warn' ? 'warn' : 'block',
      alertThresholdPercent: toNumber(config.budgetAlertThresholdPercent),
      lines: [],
    })
  }

  const rabIds = approvedRabs.map((r) => r.id)
  const rabRows = await tdb
    .select()
    .from(rabItems)
    .where(inArray(rabItems.rabId, rabIds))
  const rabMap = new Map(rabRows.map((r) => [r.id, r]))

  // Hitung total committed dari kontrak subkon lain yang sudah disetujui/berjalan/selesai
  const activeContracts = await tdb
    .select({ id: subconContracts.id })
    .from(subconContracts)
    .where(
      and(
        eq(subconContracts.projectId, params.projectId),
        inArray(subconContracts.status, ['disetujui', 'berjalan', 'selesai']),
        isNull(subconContracts.deletedAt),
        params.contractId ? ne(subconContracts.id, params.contractId) : undefined,
      ),
    )

  const committedByRab = new Map<string, string>()
  if (activeContracts.length > 0) {
    const activeIds = activeContracts.map((c) => c.id)
    const committedItems = await tdb
      .select()
      .from(subconContractItems)
      .where(inArray(subconContractItems.contractId, activeIds))

    for (const ci of committedItems) {
      if (!ci.rabItemId) continue
      committedByRab.set(ci.rabItemId, addMoney(committedByRab.get(ci.rabItemId) ?? '0.00', ci.subtotalEfektif))
    }
  }

  // Realisasi dari project_cost_entries
  const costEntries = await tdb
    .select()
    .from(projectCostEntries)
    .where(eq(projectCostEntries.projectId, params.projectId))
  const realizedByRab = new Map<string, string>()
  for (const ce of costEntries) {
    if (!ce.rabItemId) continue
    realizedByRab.set(ce.rabItemId, addMoney(realizedByRab.get(ce.rabItemId) ?? '0.00', ce.jumlah))
  }

  // Group requested per rabItemId
  const requestedByRab = new Map<string, { label: string; amount: string }>()
  for (const item of params.items) {
    if (!item.rabItemId) continue
    const rab = rabMap.get(item.rabItemId)
    if (!rab) continue
    const prev = requestedByRab.get(item.rabItemId)
    requestedByRab.set(item.rabItemId, {
      label: `${rab.kode} - ${rab.uraian}`,
      amount: addMoney(prev?.amount ?? '0.00', item.subtotal),
    })
  }

  const lines: BudgetLineInput[] = []
  for (const [rabItemId, req] of requestedByRab.entries()) {
    const rab = rabMap.get(rabItemId)
    if (!rab) continue
    lines.push({
      key: rabItemId,
      label: req.label,
      budget: rab.jumlah,
      committed: committedByRab.get(rabItemId) ?? '0.00',
      realisasi: realizedByRab.get(rabItemId) ?? '0.00',
      requested: req.amount,
    })
  }

  // Cek pengecualian budget yang sudah disetujui
  let approvedExceptionTotal = '0.00'
  if (params.contractId) {
    const approvedExceptions = await tdb
      .select()
      .from(budgetExceptions)
      .where(
        and(
          eq(budgetExceptions.refDocType, 'subcon_contract'),
          eq(budgetExceptions.refDocId, params.contractId),
          eq(budgetExceptions.status, 'disetujui'),
        ),
      )
    for (const ex of approvedExceptions) {
      approvedExceptionTotal = addMoney(approvedExceptionTotal, ex.nominalKelebihan)
    }
  }

  return evaluateBudgetLines({
    hasApprovedRab: true,
    isNonProjectOverhead: false,
    allowNonProjectOverheadPr: false,
    budgetExceedPolicy: config.budgetExceedPolicy === 'warn' ? 'warn' : 'block',
    alertThresholdPercent: toNumber(config.budgetAlertThresholdPercent),
    approvedExceptionTotal,
    lines,
  })
}

export interface OpnameLineInput {
  contractItemId: string
  uraian: string
  volumeKontrakEfektif: string | number
  volumeLalu: string | number
  volumePeriodeIni: string | number
  hargaSatuan: string | number
}

export interface ComputedOpnameLine {
  contractItemId: string
  volumeKontrakEfektif: string
  volumeLalu: string
  volumePeriodeIni: string
  volumeKumulatif: string
  persenKumulatif: string
  hargaSatuan: string
  nilaiKumulatif: string
  nilaiPeriodeIni: string
}

/**
 * Menghitung & memvalidasi item opname subkon:
 * volume kumulatif tidak boleh melebihi volume kontrak efektif (+ toleransi).
 */
export function calculateOpnameItems(
  items: OpnameLineInput[],
  tolerancePct = 0,
): {
  items: ComputedOpnameLine[]
  nilaiKumulatif: string
  nilaiSebelumnya: string
  nilaiPeriodeIni: string
} {
  let nilaiKumulatif = '0.00'
  let nilaiSebelumnya = '0.00'
  let nilaiPeriodeIni = '0.00'

  const computed: ComputedOpnameLine[] = items.map((item) => {
    const volKontrak = toNumber(item.volumeKontrakEfektif)
    const volLalu = toNumber(item.volumeLalu)
    const volPeriode = toNumber(item.volumePeriodeIni)
    if (volPeriode < 0) {
      throw new BusinessRuleError(`Volume periode ini untuk "${item.uraian}" tidak boleh negatif.`)
    }
    const volKum = volLalu + volPeriode
    const maxAllowed = volKontrak * (1 + tolerancePct / 100)
    if (volKum > maxAllowed + 0.0001) {
      throw new BusinessRuleError(
        `Volume kumulatif "${item.uraian}" (${volKum.toFixed(4)}) melebihi volume kontrak efektif (${volKontrak.toFixed(4)}).`,
      )
    }

    const pctKum = volKontrak > 0 ? Math.min(100, (volKum / volKontrak) * 100) : 0
    const nilKum = mulQtyMoney(volKum, item.hargaSatuan)
    const nilLalu = mulQtyMoney(volLalu, item.hargaSatuan)
    const nilPeriode = subMoney(nilKum, nilLalu)

    nilaiKumulatif = addMoney(nilaiKumulatif, nilKum)
    nilaiSebelumnya = addMoney(nilaiSebelumnya, nilLalu)
    nilaiPeriodeIni = addMoney(nilaiPeriodeIni, nilPeriode)

    return {
      contractItemId: item.contractItemId,
      volumeKontrakEfektif: normalizeQty(volKontrak),
      volumeLalu: normalizeQty(volLalu),
      volumePeriodeIni: normalizeQty(volPeriode),
      volumeKumulatif: normalizeQty(volKum),
      persenKumulatif: pctKum.toFixed(4),
      hargaSatuan: normalizeMoney(item.hargaSatuan),
      nilaiKumulatif: nilKum,
      nilaiPeriodeIni: nilPeriode,
    }
  })

  return { items: computed, nilaiKumulatif, nilaiSebelumnya, nilaiPeriodeIni }
}

export interface SubconCertCalcInput {
  nilaiPekerjaanKumulatif: string | number
  nilaiPekerjaanSebelumnya: string | number
  nilaiKontrakEfektif: string | number
  uangMukaPct: string | number
  retensiPct: string | number
  potonganDenda?: string | number
  potonganMaterial?: string | number
  potonganLain?: string | number
  ppnRatePct: string | number
  pphRatePct: string | number
}

export interface SubconCertCalcResult {
  nilaiPekerjaanKumulatif: string
  nilaiPekerjaanSebelumnya: string
  nilaiPekerjaanPeriodeIni: string
  potonganUangMuka: string
  potonganRetensi: string
  potonganDenda: string
  potonganMaterial: string
  potonganLain: string
  dppPeriodeIni: string
  nilaiPpn: string
  nilaiPph: string
  nilaiDibayar: string
}

/**
 * Rumus baku Sertifikat Pembayaran (Termin Subkon):
 * Nilai Periode Ini = Kumulatif - Sebelumnya
 * - Pemotongan Uang Muka (proporsional %)
 * - Retensi (%)
 * - Potongan Lain (denda, free issue material, kasbon)
 * = DPP Periode Ini
 * + PPN (dari tabel pajak)
 * - PPh Dipotong (dari tabel pajak)
 * = Nilai Dibayar Periode Ini
 */
export function calculateSubconPaymentCertificate(
  input: SubconCertCalcInput,
): SubconCertCalcResult {
  const kumulatif = normalizeMoney(input.nilaiPekerjaanKumulatif)
  const sebelumnya = normalizeMoney(input.nilaiPekerjaanSebelumnya)
  const kontrakEfektif = normalizeMoney(input.nilaiKontrakEfektif)

  if (toNumber(kumulatif) > toNumber(kontrakEfektif) + 0.009) {
    throw new BusinessRuleError(
      `Nilai kumulatif (${kumulatif}) melebihi nilai kontrak efektif (${kontrakEfektif}).`,
    )
  }
  const periodeIni = subMoney(kumulatif, sebelumnya)
  if (toNumber(periodeIni) <= 0) {
    throw new BusinessRuleError('Nilai pekerjaan periode ini harus lebih besar dari 0.')
  }

  const dp = mulMoneyPercent(periodeIni, input.uangMukaPct)
  const retensi = mulMoneyPercent(periodeIni, input.retensiPct)
  const denda = normalizeMoney(input.potonganDenda ?? 0)
  const material = normalizeMoney(input.potonganMaterial ?? 0)
  const lain = normalizeMoney(input.potonganLain ?? 0)
  const totalPotongan = sumMoney([dp, retensi, denda, material, lain])

  const dppRaw = subMoney(periodeIni, totalPotongan)
  const dpp = toNumber(dppRaw) < 0 ? '0.00' : dppRaw

  const ppn = mulMoneyPercent(dpp, input.ppnRatePct)
  const pph = mulMoneyPercent(dpp, input.pphRatePct)
  const dibayar = subMoney(addMoney(dpp, ppn), pph)

  return {
    nilaiPekerjaanKumulatif: kumulatif,
    nilaiPekerjaanSebelumnya: sebelumnya,
    nilaiPekerjaanPeriodeIni: periodeIni,
    potonganUangMuka: dp,
    potonganRetensi: retensi,
    potonganDenda: denda,
    potonganMaterial: material,
    potonganLain: lain,
    dppPeriodeIni: dpp,
    nilaiPpn: ppn,
    nilaiPph: pph,
    nilaiDibayar: toNumber(dibayar) < 0 ? '0.00' : dibayar,
  }
}

/**
 * Saat Termin Subkon disetujui:
 * 1. Membuat tagihan hutang subkon di AP (vendor_invoices) jika belum ada
 * 2. Mencatat project_cost_entries kategori 'subkon'
 * 3. Mengantrekan event 'subcon_termin_approved' ke accounting_outbox (idempotent)
 */
export async function finalizeSubconTerminApproval(
  tdb: TenantDb,
  client: PoolClient,
  certId: string,
  actorId: string,
): Promise<void> {
  const [cert] = await tdb
    .select()
    .from(subconPaymentCertificates)
    .where(eq(subconPaymentCertificates.id, certId))
    .limit(1)
  if (!cert || cert.vendorInvoiceId) return

  const [profile] = await tdb.select().from(tenantProfiles).limit(1)
  const invNomor = await nextDocumentNumber(client, {
    docType: 'vendor_invoice',
    defaultPrefix: 'INV',
    companyCode: profile?.companyCode ?? 'KRV',
    date: cert.tanggalSertifikat,
  })

  const [createdInv] = await tdb
    .insert(vendorInvoices)
    .values({
      nomor: invNomor,
      vendorInvoiceNumber: cert.nomor,
      vendorId: cert.vendorId,
      projectId: cert.projectId,
      tanggalInvoice: cert.tanggalSertifikat,
      tanggalJatuhTempo: cert.tanggalJatuhTempo,
      ppnPercent: cert.ppnRatePct,
      pphPercent: cert.pphRatePct,
      subtotal: cert.dppPeriodeIni,
      nilaiPpn: cert.nilaiPpn,
      nilaiPph: cert.nilaiPph,
      uangMukaDipotong: cert.potonganUangMuka,
      totalTagihan: cert.nilaiDibayar,
      paidAmount: '0.00',
      sisaTagihan: cert.nilaiDibayar,
      matchingStatus: 'cocok',
      isRetentionSubkon: false,
      status: 'disetujui',
      isSample: cert.isSample,
      createdBy: actorId,
      updatedBy: actorId,
    })
    .returning()

  await tdb
    .update(subconPaymentCertificates)
    .set({
      vendorInvoiceId: createdInv.id,
      status: 'disetujui',
      lockedAt: new Date(),
      approvedAt: new Date(),
      approvedBy: actorId,
      updatedAt: new Date(),
      updatedBy: actorId,
    })
    .where(eq(subconPaymentCertificates.id, cert.id))

  await tdb.insert(projectCostEntries).values({
    projectId: cert.projectId,
    kategoriBiaya: 'subkon',
    sourceType: 'subcon_termin',
    sourceId: cert.id,
    sourceNumber: cert.nomor,
    tanggal: cert.tanggalSertifikat,
    jumlah: cert.nilaiPekerjaanPeriodeIni,
    catatan: `Termin Subkon #${cert.terminKe} (${cert.nomor})`,
    createdBy: actorId,
  })

  await tdb.insert(accountingOutbox).values({
    eventType: 'subcon_termin_approved',
    sourceDocType: 'subcon_payment_certificate',
    sourceDocId: cert.id,
    sourceDocNumber: cert.nomor,
    payloadJson: {
      certificateId: cert.id,
      vendorInvoiceId: createdInv.id,
      projectId: cert.projectId,
      vendorId: cert.vendorId,
      nilaiPekerjaanPeriodeIni: cert.nilaiPekerjaanPeriodeIni,
      potonganUangMuka: cert.potonganUangMuka,
      potonganRetensi: cert.potonganRetensi,
      potonganDenda: cert.potonganDenda,
      potonganMaterial: cert.potonganMaterial,
      potonganLain: cert.potonganLain,
      nilaiPpn: cert.nilaiPpn,
      nilaiPph: cert.nilaiPph,
      nilaiDibayar: cert.nilaiDibayar,
    },
    status: 'pending',
  })
}

/**
 * Menghitung denda keterlambatan subkon otomatis berdasarkan
 * hari keterlambatan × (% denda per hari) × nilai kontrak efektif,
 * dibatasi maksimal (% denda max) × nilai kontrak efektif.
 */
export function calculateSubconDelayPenalty(params: {
  nilaiKontrakEfektif: string | number
  tanggalRencanaSelesai: Date | string
  tanggalRealisasi: Date | string
  dendaPerHariPct: string | number
  dendaMaxPct: string | number
}): {
  hariTerlambat: number
  dendaOtomatis: string
  dendaMaksimal: string
} {
  const rencana =
    typeof params.tanggalRencanaSelesai === 'string'
      ? new Date(params.tanggalRencanaSelesai)
      : params.tanggalRencanaSelesai
  const realisasi =
    typeof params.tanggalRealisasi === 'string'
      ? new Date(params.tanggalRealisasi)
      : params.tanggalRealisasi

  const diffMs = realisasi.getTime() - rencana.getTime()
  const hariTerlambat = diffMs > 0 ? Math.ceil(diffMs / (1000 * 60 * 60 * 24)) : 0
  if (hariTerlambat === 0) {
    return {
      hariTerlambat: 0,
      dendaOtomatis: '0.00',
      dendaMaksimal: mulMoneyPercent(params.nilaiKontrakEfektif, params.dendaMaxPct),
    }
  }

  const perHari = mulMoneyPercent(params.nilaiKontrakEfektif, params.dendaPerHariPct)
  const rawTotal = normalizeMoney(toNumber(perHari) * hariTerlambat)
  const dendaMaksimal = mulMoneyPercent(params.nilaiKontrakEfektif, params.dendaMaxPct)
  const dendaOtomatis =
    toNumber(rawTotal) > toNumber(dendaMaksimal) ? dendaMaksimal : rawTotal

  return { hariTerlambat, dendaOtomatis, dendaMaksimal }
}

/**
 * Menghitung saldo retensi subkon:
 * Saldo = Total Retensi Dipotong (termin disetujui) - Total Retensi Dicairkan (release disetujui)
 */
export async function getSubconRetentionBalance(
  tdb: TenantDb,
  contractId: string,
): Promise<{
  totalDipotong: string
  totalDicairkan: string
  saldoTersedia: string
}> {
  const certs = await tdb
    .select({ potonganRetensi: subconPaymentCertificates.potonganRetensi })
    .from(subconPaymentCertificates)
    .where(
      and(
        eq(subconPaymentCertificates.contractId, contractId),
        eq(subconPaymentCertificates.status, 'disetujui'),
        isNull(subconPaymentCertificates.deletedAt),
      ),
    )

  const releases = await tdb
    .select({ nilaiPencairan: subconRetentionReleases.nilaiPencairan })
    .from(subconRetentionReleases)
    .where(
      and(
        eq(subconRetentionReleases.contractId, contractId),
        eq(subconRetentionReleases.status, 'disetujui'),
        isNull(subconRetentionReleases.deletedAt),
      ),
    )

  const totalDipotong = sumMoney(certs.map((c) => c.potonganRetensi))
  const totalDicairkan = sumMoney(releases.map((r) => r.nilaiPencairan))
  const saldoTersedia = subMoney(totalDipotong, totalDicairkan)

  return {
    totalDipotong,
    totalDicairkan,
    saldoTersedia: toNumber(saldoTersedia) < 0 ? '0.00' : saldoTersedia,
  }
}

/**
 * Finalisasi Pencairan Retensi Subkon saat disetujui:
 * 1. Membuat tagihan AP (vendor_invoices, isRetentionSubkon: true)
 * 2. Mengantrekan event 'subcon_retention_released' ke accounting_outbox
 */
export async function finalizeSubconRetentionRelease(
  tdb: TenantDb,
  client: PoolClient,
  releaseId: string,
  actorId: string,
): Promise<void> {
  const [rel] = await tdb
    .select()
    .from(subconRetentionReleases)
    .where(eq(subconRetentionReleases.id, releaseId))
    .limit(1)
  if (!rel || rel.vendorInvoiceId) return

  const [profile] = await tdb.select().from(tenantProfiles).limit(1)
  const invNomor = await nextDocumentNumber(client, {
    docType: 'vendor_invoice',
    defaultPrefix: 'INV',
    companyCode: profile?.companyCode ?? 'KRV',
    date: rel.tanggalPencairan,
  })

  const [createdInv] = await tdb
    .insert(vendorInvoices)
    .values({
      nomor: invNomor,
      vendorInvoiceNumber: rel.nomor,
      vendorId: rel.vendorId,
      projectId: rel.projectId,
      tanggalInvoice: rel.tanggalPencairan,
      tanggalJatuhTempo: rel.tanggalJatuhTempo,
      ppnPercent: '0.0000',
      pphPercent: '0.0000',
      subtotal: rel.nilaiPencairan,
      nilaiPpn: '0.00',
      nilaiPph: '0.00',
      uangMukaDipotong: '0.00',
      totalTagihan: rel.nilaiPencairan,
      paidAmount: '0.00',
      sisaTagihan: rel.nilaiPencairan,
      matchingStatus: 'cocok',
      isRetentionSubkon: true,
      status: 'disetujui',
      isSample: rel.isSample,
      createdBy: actorId,
      updatedBy: actorId,
    })
    .returning()

  await tdb
    .update(subconRetentionReleases)
    .set({
      vendorInvoiceId: createdInv.id,
      status: 'disetujui',
      lockedAt: new Date(),
      approvedAt: new Date(),
      approvedBy: actorId,
      updatedAt: new Date(),
      updatedBy: actorId,
    })
    .where(eq(subconRetentionReleases.id, rel.id))

  await tdb.insert(accountingOutbox).values({
    eventType: 'subcon_retention_released',
    sourceDocType: 'subcon_retention_release',
    sourceDocId: rel.id,
    sourceDocNumber: rel.nomor,
    payloadJson: {
      releaseId: rel.id,
      vendorInvoiceId: createdInv.id,
      projectId: rel.projectId,
      vendorId: rel.vendorId,
      nilaiPencairan: rel.nilaiPencairan,
    },
    status: 'pending',
  })
}

