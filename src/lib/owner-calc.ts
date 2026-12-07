import { and, eq, isNull, sql } from 'drizzle-orm'
import type { PoolClient } from 'pg'
import type { TenantDb } from '@/db/tenant-context'
import {
  accountingOutbox,
  customerInvoiceItems,
  customerInvoices,
  ownerContracts,
  ownerDownPayments,
  ownerProgressBillings,
  ownerRetentionReleases,
  projectHandovers,
  projects,
  tenantProfiles,
  wbsItems,
} from '@/db/tenant/schema'
import { addMoney, mulMoneyPercent, normalizeMoney, subMoney, sumMoney, toNumber } from './decimal'
import { BusinessRuleError } from './mutate'
import { nextDocumentNumber } from './numbering'

export interface MilestoneInput {
  terminKe: number
  nama: string
  persenTagihan: string | number
  targetTanggal: string | Date
}

export function computeContractMilestones(
  nilaiKontrakAwal: string | number,
  milestones: MilestoneInput[],
): Array<{
  terminKe: number
  nama: string
  persenTagihan: string
  nilaiTagihan: string
  targetTanggal: Date
}> {
  if (milestones.length === 0) return []
  const totalPct = milestones.reduce((acc, m) => acc + toNumber(m.persenTagihan), 0)
  if (totalPct > 100.009) {
    throw new BusinessRuleError(
      `Total persentase milestone (${totalPct.toFixed(2)}%) tidak boleh melebihi 100%.`,
    )
  }

  return milestones.map((m) => ({
    terminKe: m.terminKe,
    nama: m.nama,
    persenTagihan: toNumber(m.persenTagihan).toFixed(4),
    nilaiTagihan: mulMoneyPercent(nilaiKontrakAwal, m.persenTagihan),
    targetTanggal: typeof m.targetTanggal === 'string' ? new Date(m.targetTanggal) : m.targetTanggal,
  }))
}

/**
 * Mengambil persentase progres fisik proyek dari WBS Fase 2 (weighted sum bobot × progres).
 */
export async function getProjectApprovedProgressPercent(
  tdb: TenantDb,
  projectId: string,
): Promise<number> {
  const wbsRows = await tdb
    .select({
      bobotPercent: wbsItems.bobotPercent,
      progresAktual: wbsItems.progresAktual,
    })
    .from(wbsItems)
    .where(eq(wbsItems.projectId, projectId))

  if (wbsRows.length === 0) return 0
  let weighted = 0
  let totalWeight = 0
  for (const w of wbsRows) {
    const b = toNumber(w.bobotPercent)
    const p = toNumber(w.progresAktual)
    weighted += (b * p) / 100
    totalWeight += b
  }
  if (totalWeight <= 0) return 0
  return Math.min(100, Number(((weighted / totalWeight) * 100).toFixed(4)))
}

/**
 * Menghitung nilai prestasi BAP periode ini dari progres kumulatif & nilai kontrak efektif.
 */
export function calculateOwnerBapProgress(params: {
  nilaiKontrakEfektif: string | number
  persenKumulatif: string | number
  nilaiPrestasiSebelumnya: string | number
}): {
  persenKumulatif: string
  nilaiPrestasiKumulatif: string
  nilaiPrestasiSebelumnya: string
  nilaiPrestasiPeriodeIni: string
} {
  const pct = toNumber(params.persenKumulatif)
  if (pct < 0 || pct > 100.0001) {
    throw new BusinessRuleError('Persentase progres kumulatif harus antara 0% dan 100%.')
  }
  const kumulatif = mulMoneyPercent(params.nilaiKontrakEfektif, pct)
  const sebelumnya = normalizeMoney(params.nilaiPrestasiSebelumnya)
  const periodeIni = subMoney(kumulatif, sebelumnya)
  if (toNumber(periodeIni) <= 0) {
    throw new BusinessRuleError(
      'Nilai prestasi kumulatif BAP harus lebih besar dari akumulasi BAP sebelumnya.',
    )
  }

  return {
    persenKumulatif: pct.toFixed(4),
    nilaiPrestasiKumulatif: kumulatif,
    nilaiPrestasiSebelumnya: sebelumnya,
    nilaiPrestasiPeriodeIni: periodeIni,
  }
}

export async function getOwnerDownPaymentBalance(
  tdb: TenantDb,
  contractId: string,
): Promise<{
  totalDiterima: string
  totalTerpakai: string
  saldoTersedia: string
}> {
  const dps = await tdb
    .select()
    .from(ownerDownPayments)
    .where(
      and(
        eq(ownerDownPayments.contractId, contractId),
        eq(ownerDownPayments.status, 'disetujui'),
      ),
    )

  const totalDiterima = sumMoney(dps.map((d) => d.nilaiUangMuka))
  const totalTerpakai = sumMoney(dps.map((d) => d.nilaiTerpakai))
  const saldo = subMoney(totalDiterima, totalTerpakai)
  return {
    totalDiterima,
    totalTerpakai,
    saldoTersedia: toNumber(saldo) < 0 ? '0.00' : saldo,
  }
}

export async function finalizeOwnerDpApproval(
  tdb: TenantDb,
  _client: PoolClient,
  dpId: string,
  actorId: string,
): Promise<void> {
  const [dp] = await tdb
    .select()
    .from(ownerDownPayments)
    .where(eq(ownerDownPayments.id, dpId))
    .limit(1)
  if (!dp) return

  await tdb
    .update(ownerDownPayments)
    .set({
      status: 'disetujui',
      lockedAt: new Date(),
      approvedAt: new Date(),
      approvedBy: actorId,
      updatedAt: new Date(),
      updatedBy: actorId,
    })
    .where(eq(ownerDownPayments.id, dp.id))

  // Pastikan idempotent: cek apakah outbox untuk dp ini sudah ada
  const [existingOutbox] = await tdb
    .select({ id: sql<string>`id` })
    .from(accountingOutbox)
    .where(
      and(
        eq(accountingOutbox.eventType, 'owner_dp_received'),
        eq(accountingOutbox.sourceDocId, dp.id),
      ),
    )
    .limit(1)

  if (!existingOutbox) {
    await tdb.insert(accountingOutbox).values({
      eventType: 'owner_dp_received',
      sourceDocType: 'owner_down_payment',
      sourceDocId: dp.id,
      sourceDocNumber: dp.nomor,
      payloadJson: {
        dpId: dp.id,
        projectId: dp.projectId,
        customerId: dp.customerId,
        nilaiUangMuka: dp.nilaiUangMuka,
        cashBankAccountId: dp.cashBankAccountId,
      },
      status: 'pending',
    })
  }
}

export interface OwnerBillingCalcInput {
  nilaiPrestasiKumulatif: string | number
  nilaiTagihanSebelumnya: string | number
  nilaiKontrakEfektif: string | number
  uangMukaPct: string | number
  retensiPct: string | number
  potonganLain?: string | number
  ppnRatePct: string | number
  pphRatePct: string | number
}

export interface OwnerBillingCalcResult {
  nilaiPrestasiKumulatif: string
  nilaiTagihanSebelumnya: string
  nilaiTagihanPeriodeIni: string
  potonganUangMuka: string
  potonganRetensi: string
  potonganLain: string
  dppPeriodeIni: string
  nilaiPpn: string
  nilaiPph: string
  jumlahHarusDibayar: string
}

/**
 * Rumus baku Faktur Termin Owner (Progress Billing):
 * Nilai Tagihan Periode Ini = Prestasi Kumulatif - Tagihan Sebelumnya
 * - Pemotongan Uang Muka (%)
 * - Retensi (%)
 * - Potongan Lain
 * = DPP Periode Ini
 * + PPN (dari tabel pajak)
 * - PPh Dipotong Owner (Pasal 4(2) dari tabel pajak)
 * = Jumlah Harus Dibayar Owner
 */
export function calculateOwnerProgressBilling(
  input: OwnerBillingCalcInput,
): OwnerBillingCalcResult {
  const kumulatif = normalizeMoney(input.nilaiPrestasiKumulatif)
  const sebelumnya = normalizeMoney(input.nilaiTagihanSebelumnya)
  const kontrakEfektif = normalizeMoney(input.nilaiKontrakEfektif)

  if (toNumber(kumulatif) > toNumber(kontrakEfektif) + 0.009) {
    throw new BusinessRuleError(
      `Akumulasi tagihan (${kumulatif}) tidak boleh melebihi nilai kontrak efektif (${kontrakEfektif}).`,
    )
  }

  const periodeIni = subMoney(kumulatif, sebelumnya)
  if (toNumber(periodeIni) <= 0) {
    throw new BusinessRuleError('Nilai tagihan periode ini harus lebih besar dari 0.')
  }

  const dp = mulMoneyPercent(periodeIni, input.uangMukaPct)
  const retensi = mulMoneyPercent(periodeIni, input.retensiPct)
  const lain = normalizeMoney(input.potonganLain ?? 0)
  const totalPot = sumMoney([dp, retensi, lain])
  const dppRaw = subMoney(periodeIni, totalPot)
  const dpp = toNumber(dppRaw) < 0 ? '0.00' : dppRaw

  const ppn = mulMoneyPercent(dpp, input.ppnRatePct)
  const pph = mulMoneyPercent(dpp, input.pphRatePct)
  const bayar = subMoney(addMoney(dpp, ppn), pph)

  return {
    nilaiPrestasiKumulatif: kumulatif,
    nilaiTagihanSebelumnya: sebelumnya,
    nilaiTagihanPeriodeIni: periodeIni,
    potonganUangMuka: dp,
    potonganRetensi: retensi,
    potonganLain: lain,
    dppPeriodeIni: dpp,
    nilaiPpn: ppn,
    nilaiPph: pph,
    jumlahHarusDibayar: toNumber(bayar) < 0 ? '0.00' : bayar,
  }
}

/**
 * Finalisasi Faktur Termin Owner saat disetujui (dengan row-lock kontrak untuk mencegah over-billing konkurensi):
 * 1. Lock kontrak (FOR UPDATE) & cek total tagihan tidak melebihi nilai kontrak efektif
 * 2. Buat customer_invoices di AR Fase 4
 * 3. Antrekan event 'owner_billing_approved' ke accounting_outbox
 */
export async function finalizeOwnerBillingApproval(
  tdb: TenantDb,
  client: PoolClient,
  billingId: string,
  actorId: string,
): Promise<void> {
  const [billing] = await tdb
    .select()
    .from(ownerProgressBillings)
    .where(eq(ownerProgressBillings.id, billingId))
    .limit(1)
  if (!billing || billing.customerInvoiceId) return

  // Lock baris kontrak agar dua user bersamaan tidak bisa menembus nilai kontrak efektif
  const locked = await client.query<{ id: string; nilai_kontrak_efektif: string }>(
    `SELECT id, nilai_kontrak_efektif FROM owner_contracts WHERE id = $1 FOR UPDATE`,
    [billing.contractId],
  )
  const contractRow = locked.rows[0]
  if (!contractRow) throw new BusinessRuleError('Kontrak owner tidak ditemukan.')

  const approvedBillings = await tdb
    .select({ nilaiTagihanPeriodeIni: ownerProgressBillings.nilaiTagihanPeriodeIni })
    .from(ownerProgressBillings)
    .where(
      and(
        eq(ownerProgressBillings.contractId, billing.contractId),
        eq(ownerProgressBillings.status, 'disetujui'),
        isNull(ownerProgressBillings.deletedAt),
      ),
    )
  const alreadyBilled = sumMoney(approvedBillings.map((b) => b.nilaiTagihanPeriodeIni))
  const nextTotal = addMoney(alreadyBilled, billing.nilaiTagihanPeriodeIni)
  if (toNumber(nextTotal) > toNumber(contractRow.nilai_kontrak_efektif) + 0.009) {
    throw new BusinessRuleError(
      `Akumulasi tagihan (${nextTotal}) melebihi nilai kontrak efektif (${contractRow.nilai_kontrak_efektif}).`,
    )
  }

  const [profile] = await tdb.select().from(tenantProfiles).limit(1)
  const invNomor = await nextDocumentNumber(client, {
    docType: 'customer_invoice',
    defaultPrefix: 'INV-AR',
    companyCode: profile?.companyCode ?? 'KRV',
    date: billing.tanggalFaktur,
  })

  const [createdAr] = await tdb
    .insert(customerInvoices)
    .values({
      nomor: invNomor,
      fakturPajakKeluaran: billing.fakturPajakNomor,
      customerId: billing.customerId,
      projectId: billing.projectId,
      tanggalInvoice: billing.tanggalFaktur,
      tanggalJatuhTempo: billing.tanggalJatuhTempo,
      ppnPercent: billing.ppnRatePct,
      subtotal: billing.dppPeriodeIni,
      nilaiPpn: billing.nilaiPpn,
      totalTagihan: billing.jumlahHarusDibayar,
      paidAmount: '0.00',
      sisaTagihan: billing.jumlahHarusDibayar,
      isRetentionOwner: false,
      status: 'posted',
      isSample: billing.isSample,
      createdBy: actorId,
    })
    .returning()

  await tdb.insert(customerInvoiceItems).values({
    invoiceId: createdAr.id,
    uraian: `Faktur Termin #${billing.terminKe} (${billing.nomor})`,
    satuan: 'ls',
    qty: '1.0000',
    hargaSatuan: billing.dppPeriodeIni,
    subtotal: billing.dppPeriodeIni,
  })

  await tdb
    .update(ownerProgressBillings)
    .set({
      customerInvoiceId: createdAr.id,
      status: 'disetujui',
      lockedAt: new Date(),
      approvedAt: new Date(),
      approvedBy: actorId,
      updatedAt: new Date(),
      updatedBy: actorId,
    })
    .where(eq(ownerProgressBillings.id, billing.id))

  await tdb.insert(accountingOutbox).values({
    eventType: 'owner_billing_approved',
    sourceDocType: 'owner_progress_billing',
    sourceDocId: billing.id,
    sourceDocNumber: billing.nomor,
    payloadJson: {
      billingId: billing.id,
      customerInvoiceId: createdAr.id,
      projectId: billing.projectId,
      customerId: billing.customerId,
    },
    status: 'pending',
  })
}

export async function getOwnerRetentionBalance(
  tdb: TenantDb,
  contractId: string,
): Promise<{
  totalDipotong: string
  totalDicairkan: string
  saldoTersedia: string
}> {
  const billings = await tdb
    .select({ potonganRetensi: ownerProgressBillings.potonganRetensi })
    .from(ownerProgressBillings)
    .where(
      and(
        eq(ownerProgressBillings.contractId, contractId),
        eq(ownerProgressBillings.status, 'disetujui'),
        isNull(ownerProgressBillings.deletedAt),
      ),
    )

  const releases = await tdb
    .select({ nilaiPencairan: ownerRetentionReleases.nilaiPencairan })
    .from(ownerRetentionReleases)
    .where(
      and(
        eq(ownerRetentionReleases.contractId, contractId),
        eq(ownerRetentionReleases.status, 'disetujui'),
        isNull(ownerRetentionReleases.deletedAt),
      ),
    )

  const totalDipotong = sumMoney(billings.map((b) => b.potonganRetensi))
  const totalDicairkan = sumMoney(releases.map((r) => r.nilaiPencairan))
  const saldo = subMoney(totalDipotong, totalDicairkan)
  return {
    totalDipotong,
    totalDicairkan,
    saldoTersedia: toNumber(saldo) < 0 ? '0.00' : saldo,
  }
}

export async function finalizeOwnerRetentionRelease(
  tdb: TenantDb,
  client: PoolClient,
  releaseId: string,
  actorId: string,
): Promise<void> {
  const [rel] = await tdb
    .select()
    .from(ownerRetentionReleases)
    .where(eq(ownerRetentionReleases.id, releaseId))
    .limit(1)
  if (!rel || rel.customerInvoiceId) return

  const [profile] = await tdb.select().from(tenantProfiles).limit(1)
  const invNomor = await nextDocumentNumber(client, {
    docType: 'customer_invoice',
    defaultPrefix: 'INV-AR',
    companyCode: profile?.companyCode ?? 'KRV',
    date: rel.tanggalTagih,
  })

  const [createdAr] = await tdb
    .insert(customerInvoices)
    .values({
      nomor: invNomor,
      customerId: rel.customerId,
      projectId: rel.projectId,
      tanggalInvoice: rel.tanggalTagih,
      tanggalJatuhTempo: rel.tanggalJatuhTempo,
      ppnPercent: '0.0000',
      subtotal: rel.nilaiPencairan,
      nilaiPpn: '0.00',
      totalTagihan: rel.nilaiPencairan,
      paidAmount: '0.00',
      sisaTagihan: rel.nilaiPencairan,
      isRetentionOwner: true,
      status: 'posted',
      isSample: rel.isSample,
      createdBy: actorId,
    })
    .returning()

  await tdb
    .update(ownerRetentionReleases)
    .set({
      customerInvoiceId: createdAr.id,
      status: 'disetujui',
      lockedAt: new Date(),
      approvedAt: new Date(),
      approvedBy: actorId,
      updatedAt: new Date(),
      updatedBy: actorId,
    })
    .where(eq(ownerRetentionReleases.id, rel.id))

  await tdb.insert(accountingOutbox).values({
    eventType: 'owner_retention_released',
    sourceDocType: 'owner_retention_release',
    sourceDocId: rel.id,
    sourceDocNumber: rel.nomor,
    payloadJson: { releaseId: rel.id, customerInvoiceId: createdAr.id },
    status: 'pending',
  })
}

export async function finalizeProjectHandover(
  tdb: TenantDb,
  handoverId: string,
  actorId: string,
): Promise<void> {
  const [ho] = await tdb
    .select()
    .from(projectHandovers)
    .where(eq(projectHandovers.id, handoverId))
    .limit(1)
  if (!ho) return

  const [contract] = await tdb
    .select()
    .from(ownerContracts)
    .where(eq(ownerContracts.id, ho.contractId))
    .limit(1)

  const retentionDate =
    ho.jenis === 'PHO' && contract
      ? new Date(ho.tanggalSerahTerima.getTime() + contract.masaPemeliharaanHari * 86400000)
      : ho.tanggalSerahTerima

  await tdb
    .update(projectHandovers)
    .set({
      status: 'disetujui',
      tanggalRetensiCair: retentionDate,
      lockedAt: new Date(),
      approvedAt: new Date(),
      approvedBy: actorId,
      updatedAt: new Date(),
      updatedBy: actorId,
    })
    .where(eq(projectHandovers.id, ho.id))

  await tdb
    .update(projects)
    .set({
      status: ho.jenis === 'FHO' ? 'selesai' : 'pemeliharaan',
      updatedAt: new Date(),
      updatedBy: actorId,
    })
    .where(eq(projects.id, ho.projectId))
}
