import { and, eq, inArray } from 'drizzle-orm'
import type { PoolClient } from 'pg'
import type { TenantDb } from '@/db/tenant-context'
import {
  accountingPeriods,
  chartOfAccounts,
  journalEntries,
  journalLines,
  tenantProfiles,
} from '@/db/tenant/schema'
import { recordAuditTrail } from './audit-trail'
import { normalizeMoney, toNumber } from './decimal'
import { validateBalancedJournalLines } from './finance-coa'
import { BusinessRuleError } from './mutate'
import { nextDocumentNumber } from './numbering'

export interface JournalLineInput {
  accountId: string
  projectId?: string | null
  branchId?: string | null
  departmentId?: string | null
  vendorId?: string | null
  customerId?: string | null
  debit: string | number
  kredit: string | number
  deskripsi?: string | null
}

export async function assertOpenAccountingPeriod(
  tdb: TenantDb,
  tanggal: Date
): Promise<string | null> {
  const tahun = tanggal.getUTCFullYear()
  const bulan = tanggal.getUTCMonth() + 1

  const [period] = await tdb
    .select()
    .from(accountingPeriods)
    .where(and(eq(accountingPeriods.tahun, tahun), eq(accountingPeriods.bulan, bulan)))
    .limit(1)

  if (period) {
    if (period.status === 'tertutup') {
      throw new BusinessRuleError(
        `Periode akuntansi ${period.nama} sudah ditutup. Posting ke periode tertutup ditolak.`
      )
    }
    return period.id
  }

  return null
}

export async function createAndPostJournal(
  tdb: TenantDb,
  client: PoolClient,
  input: {
    tanggal: Date
    sourceDocType: string
    sourceDocId: string
    sourceDocNumber: string
    journalType: 'manual' | 'otomatis' | 'reversal' | 'penutup' | 'berulang'
    deskripsi: string
    lines: JournalLineInput[]
    actorId: string
    actorEmail: string
    reversedJournalId?: string | null
    reversalReason?: string | null
    isAccrualAutoReverse?: boolean
    autoReverseDate?: Date | null
    postImmediately?: boolean
    isSample?: boolean
  }
) {
  if (input.lines.length < 2) {
    throw new BusinessRuleError('Jurnal minimal harus memiliki 2 baris (Debit dan Kredit).')
  }

  const check = validateBalancedJournalLines(input.lines)
  if (!check.balanced) {
    throw new BusinessRuleError(
      `Jurnal tidak seimbang (Total Debit: ${check.totalDebit}, Total Kredit: ${check.totalKredit}).`
    )
  }

  const accountIds = Array.from(new Set(input.lines.map((l) => l.accountId)))
  const accounts = await tdb
    .select()
    .from(chartOfAccounts)
    .where(inArray(chartOfAccounts.id, accountIds))
  const accMap = new Map(accounts.map((a) => [a.id, a]))

  for (const line of input.lines) {
    const acc = accMap.get(line.accountId)
    if (!acc || acc.deletedAt) {
      throw new BusinessRuleError('Akun COA pada baris jurnal tidak ditemukan.')
    }
    if (!acc.isActive) {
      throw new BusinessRuleError(`Akun ${acc.kode} (${acc.nama}) berstatus nonaktif.`)
    }
    if (acc.isHeader) {
      throw new BusinessRuleError(
        `Akun ${acc.kode} (${acc.nama}) adalah akun Header dan tidak boleh diposting.`
      )
    }
    const d = toNumber(line.debit)
    const k = toNumber(line.kredit)
    if (d < 0 || k < 0 || (d === 0 && k === 0)) {
      throw new BusinessRuleError('Setiap baris jurnal harus memiliki nilai Debit atau Kredit > 0.')
    }
  }

  const shouldPost = input.postImmediately !== false
  const periodId = shouldPost ? await assertOpenAccountingPeriod(tdb, input.tanggal) : null

  const [profile] = await tdb.select().from(tenantProfiles).limit(1)
  const nomor = await nextDocumentNumber(client, {
    docType: 'journal',
    defaultPrefix: 'JRN',
    companyCode: profile?.companyCode ?? 'KRV',
    date: input.tanggal,
  })

  const [draft] = await tdb
    .insert(journalEntries)
    .values({
      nomor,
      tanggal: input.tanggal,
      periodId,
      sourceDocType: input.sourceDocType,
      sourceDocId: input.sourceDocId,
      sourceDocNumber: input.sourceDocNumber,
      journalType: input.journalType,
      reversedJournalId: input.reversedJournalId ?? null,
      reversalReason: input.reversalReason ?? null,
      deskripsi: input.deskripsi,
      totalDebit: check.totalDebit,
      totalKredit: check.totalKredit,
      status: 'draft',
      isAccrualAutoReverse: Boolean(input.isAccrualAutoReverse),
      autoReverseDate: input.autoReverseDate ?? null,
      isSample: Boolean(input.isSample),
      createdBy: input.actorId,
      updatedBy: input.actorId,
    })
    .returning()

  await tdb.insert(journalLines).values(
    input.lines.map((l) => ({
      journalId: draft.id,
      accountId: l.accountId,
      projectId: l.projectId ?? null,
      branchId: l.branchId ?? null,
      departmentId: l.departmentId ?? null,
      vendorId: l.vendorId ?? null,
      customerId: l.customerId ?? null,
      debit: normalizeMoney(l.debit),
      kredit: normalizeMoney(l.kredit),
      deskripsi: l.deskripsi ?? input.deskripsi,
    }))
  )

  if (!shouldPost) {
    return draft
  }

  const [posted] = await tdb
    .update(journalEntries)
    .set({
      status: 'posted',
      postedAt: new Date(),
      postedBy: input.actorId,
      updatedAt: new Date(),
      updatedBy: input.actorId,
    })
    .where(eq(journalEntries.id, draft.id))
    .returning()

  await recordAuditTrail(tdb, {
    tableName: 'journal_entries',
    recordId: posted.id,
    action: 'INSERT',
    actorId: input.actorId,
    actorEmail: input.actorEmail,
    oldValues: null,
    newValues: posted as unknown as Record<string, unknown>,
  })

  return posted
}

export async function postExistingDraftJournal(
  tdb: TenantDb,
  input: {
    journalId: string
    actorId: string
    actorEmail: string
  }
) {
  const [journal] = await tdb
    .select()
    .from(journalEntries)
    .where(eq(journalEntries.id, input.journalId))
    .limit(1)
  if (!journal) throw new BusinessRuleError('Jurnal tidak ditemukan.')
  if (journal.status !== 'draft' && journal.status !== 'diajukan') {
    throw new BusinessRuleError(`Jurnal berstatus "${journal.status}" tidak dapat diposting.`)
  }

  const periodId = await assertOpenAccountingPeriod(tdb, journal.tanggal)
  const [posted] = await tdb
    .update(journalEntries)
    .set({
      periodId,
      status: 'posted',
      postedAt: new Date(),
      postedBy: input.actorId,
      updatedAt: new Date(),
      updatedBy: input.actorId,
    })
    .where(eq(journalEntries.id, journal.id))
    .returning()

  await recordAuditTrail(tdb, {
    tableName: 'journal_entries',
    recordId: posted.id,
    action: 'UPDATE',
    actorId: input.actorId,
    actorEmail: input.actorEmail,
    oldValues: { status: journal.status },
    newValues: { status: 'posted' },
  })

  return posted
}

export async function reverseJournalEntry(
  tdb: TenantDb,
  client: PoolClient,
  input: {
    journalId: string
    reason: string
    tanggal?: Date
    actorId: string
    actorEmail: string
  }
) {
  if (!input.reason.trim()) {
    throw new BusinessRuleError('Alasan jurnal pembalik (reversal) wajib diisi.')
  }

  const [original] = await tdb
    .select()
    .from(journalEntries)
    .where(eq(journalEntries.id, input.journalId))
    .limit(1)
  if (!original) throw new BusinessRuleError('Jurnal asal tidak ditemukan.')
  if (original.status !== 'posted') {
    throw new BusinessRuleError('Hanya jurnal berstatus posted yang dapat di-reverse.')
  }

  const lines = await tdb
    .select()
    .from(journalLines)
    .where(eq(journalLines.journalId, original.id))

  const reversal = await createAndPostJournal(tdb, client, {
    tanggal: input.tanggal ?? new Date(),
    sourceDocType: 'journal_reversal',
    sourceDocId: original.id,
    sourceDocNumber: original.nomor,
    journalType: 'reversal',
    deskripsi: `Pembalik ${original.nomor}: ${input.reason}`,
    reversedJournalId: original.id,
    reversalReason: input.reason,
    lines: lines.map((l) => ({
      accountId: l.accountId,
      projectId: l.projectId,
      branchId: l.branchId,
      departmentId: l.departmentId,
      vendorId: l.vendorId,
      customerId: l.customerId,
      debit: l.kredit,
      kredit: l.debit,
      deskripsi: `Pembalik: ${l.deskripsi ?? original.deskripsi}`,
    })),
    actorId: input.actorId,
    actorEmail: input.actorEmail,
  })

  await tdb
    .update(journalEntries)
    .set({
      status: 'reversed',
      reversalReason: input.reason,
      updatedAt: new Date(),
      updatedBy: input.actorId,
    })
    .where(eq(journalEntries.id, original.id))

  await recordAuditTrail(tdb, {
    tableName: 'journal_entries',
    recordId: original.id,
    action: 'UPDATE',
    actorId: input.actorId,
    actorEmail: input.actorEmail,
    oldValues: { status: 'posted' },
    newValues: { status: 'reversed', reversalJournalId: reversal.id, reason: input.reason },
  })

  return reversal
}
