import { and, eq, sql } from 'drizzle-orm'
import type { PoolClient } from 'pg'
import type { TenantDb } from '@/db/tenant-context'
import {
  accountingOutbox,
  ownerDownPayments,
  wbsItems,
} from '@/db/tenant/schema'
import { mulMoneyPercent, normalizeMoney, subMoney, sumMoney, toNumber } from './decimal'
import { BusinessRuleError } from './mutate'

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
