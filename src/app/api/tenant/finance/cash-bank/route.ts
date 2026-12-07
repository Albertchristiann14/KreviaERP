import { NextRequest, NextResponse } from 'next/server'
import { and, asc, desc, eq, isNull } from 'drizzle-orm'
import * as XLSX from 'xlsx'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  bankStatementLines,
  cashBankAccounts,
  cashBankTransactions,
  chartOfAccounts,
  journalEntries,
  journalLines,
  projects,
  tenantProfiles,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { addMoney, normalizeMoney, subMoney, toNumber } from '@/lib/decimal'
import { createAndPostJournal } from '@/lib/journal-engine'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const postCashBankSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create_account'),
    kode: z.string().trim().min(2),
    nama: z.string().trim().min(2),
    tipe: z.enum(['kas', 'bank', 'kas_kecil']).default('bank'),
    bankName: z.string().trim().optional().nullable(),
    accountNumber: z.string().trim().optional().nullable(),
    coaAccountId: z.string().uuid(),
    projectId: z.string().uuid().optional().nullable(),
  }),
  z.object({
    action: z.literal('create_tx'),
    tipe: z.enum(['masuk', 'keluar', 'transfer']),
    accountId: z.string().uuid(),
    toAccountId: z.string().uuid().optional().nullable(),
    counterCoaId: z.string().uuid().optional().nullable(),
    projectId: z.string().uuid().optional().nullable(),
    tanggal: z.string().min(1),
    nominal: z.coerce.number().positive(),
    deskripsi: z.string().trim().min(2),
  }),
  z.object({
    action: z.literal('import_statement'),
    cashBankAccountId: z.string().uuid(),
    rows: z
      .array(
        z.object({
          tanggal: z.string().min(1),
          referensi: z.string().optional().nullable(),
          deskripsi: z.string().min(1),
          debit: z.coerce.number().min(0).default(0),
          kredit: z.coerce.number().min(0).default(0),
        })
      )
      .min(1),
  }),
])

const patchCashBankSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('post_tx'), id: z.string().uuid() }),
  z.object({
    action: z.literal('match_statement'),
    statementId: z.string().uuid(),
    txId: z.string().uuid(),
  }),
])

async function postCashBankTxJournal(
  tdb: Parameters<typeof createAndPostJournal>[0],
  client: Parameters<typeof createAndPostJournal>[1],
  txId: string,
  actor: { userId: string; email: string }
) {
  const [tx] = await tdb
    .select()
    .from(cashBankTransactions)
    .where(eq(cashBankTransactions.id, txId))
    .limit(1)
  if (!tx) throw new BusinessRuleError('Transaksi kas/bank tidak ditemukan.')
  if (tx.journalId) throw new BusinessRuleError('Transaksi sudah diposting.')

  const [srcAcc] = await tdb
    .select()
    .from(cashBankAccounts)
    .where(eq(cashBankAccounts.id, tx.accountId))
    .limit(1)
  if (!srcAcc) throw new BusinessRuleError('Rekening sumber tidak ditemukan.')

  let debitCoaId = ''
  let creditCoaId = ''

  if (tx.tipe === 'transfer') {
    if (!tx.toAccountId) throw new BusinessRuleError('Rekening tujuan transfer wajib diisi.')
    const [dstAcc] = await tdb
      .select()
      .from(cashBankAccounts)
      .where(eq(cashBankAccounts.id, tx.toAccountId))
      .limit(1)
    if (!dstAcc) throw new BusinessRuleError('Rekening tujuan tidak ditemukan.')
    debitCoaId = dstAcc.coaAccountId
    creditCoaId = srcAcc.coaAccountId
  } else if (tx.tipe === 'masuk') {
    if (!tx.counterCoaId) throw new BusinessRuleError('Akun lawan wajib dipilih.')
    debitCoaId = srcAcc.coaAccountId
    creditCoaId = tx.counterCoaId
  } else {
    if (!tx.counterCoaId) throw new BusinessRuleError('Akun lawan/beban wajib dipilih.')
    debitCoaId = tx.counterCoaId
    creditCoaId = srcAcc.coaAccountId
  }

  const journal = await createAndPostJournal(tdb, client, {
    tanggal: tx.tanggal,
    sourceDocType: 'cash_bank_tx',
    sourceDocId: tx.id,
    sourceDocNumber: tx.nomor,
    journalType: 'otomatis',
    deskripsi: `${tx.tipe.toUpperCase()} ${tx.nomor}: ${tx.deskripsi}`,
    lines: [
      { accountId: debitCoaId, projectId: tx.projectId, debit: tx.nominal, kredit: '0.00' },
      { accountId: creditCoaId, projectId: tx.projectId, debit: '0.00', kredit: tx.nominal },
    ],
    actorId: actor.userId,
    actorEmail: actor.email,
  })

  await tdb
    .update(cashBankTransactions)
    .set({ status: 'posted', journalId: journal.id })
    .where(eq(cashBankTransactions.id, tx.id))

  return journal
}

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  try {
    await assertModuleAccess(tenant.id, 'finance', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  if (req.nextUrl.searchParams.get('format') === 'template_mutasi') {
    const wb = XLSX.utils.book_new()
    const rows = [
      ['tanggal', 'referensi', 'deskripsi', 'debit', 'kredit'],
      ['2026-12-01', 'TRF-001', 'Pembayaran ke vendor', 15000000, 0],
      ['2026-12-02', 'IN-002', 'Penerimaan termin owner', 0, 100000000],
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Mutasi Bank')
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="template-mutasi-bank.xlsx"',
      },
    })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const accounts = await tdb
      .select()
      .from(cashBankAccounts)
      .where(isNull(cashBankAccounts.deletedAt))
      .orderBy(asc(cashBankAccounts.kode))

    const postedJournals = await tdb
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(eq(journalEntries.status, 'posted'))
    const postedIds = new Set(postedJournals.map((j) => j.id))
    const jLines = await tdb.select().from(journalLines)

    const coaBalanceMap = new Map<string, string>()
    for (const l of jLines) {
      if (!postedIds.has(l.journalId)) continue
      const prev = coaBalanceMap.get(l.accountId) ?? '0.00'
      coaBalanceMap.set(l.accountId, subMoney(addMoney(prev, l.debit), l.kredit))
    }

    const txs = await tdb
      .select()
      .from(cashBankTransactions)
      .orderBy(desc(cashBankTransactions.tanggal))
      .limit(100)

    const statements = await tdb
      .select()
      .from(bankStatementLines)
      .orderBy(desc(bankStatementLines.tanggal))
      .limit(100)

    const coa = await tdb
      .select()
      .from(chartOfAccounts)
      .where(and(eq(chartOfAccounts.isHeader, false), eq(chartOfAccounts.isActive, true), isNull(chartOfAccounts.deletedAt)))
      .orderBy(asc(chartOfAccounts.kode))
    const projs = await tdb.select({ id: projects.id, kode: projects.kode, nama: projects.nama }).from(projects)

    const accMap = new Map(accounts.map((a) => [a.id, a]))

    return {
      accounts: accounts.map((a) => ({
        ...a,
        bookBalance: toNumber(coaBalanceMap.get(a.coaAccountId) ?? '0.00'),
      })),
      transactions: txs.map((t) => ({
        ...t,
        accountName: accMap.get(t.accountId)?.nama ?? '-',
      })),
      statements,
      coa,
      projects: projs,
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'finance',
    action: 'create',
    schema: postCashBankSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      if (input.action === 'create_account') {
        const [created] = await tdb
          .insert(cashBankAccounts)
          .values({
            kode: input.kode.toUpperCase(),
            nama: input.nama,
            tipe: input.tipe,
            bankName: input.bankName || null,
            accountNumber: input.accountNumber || null,
            coaAccountId: input.coaAccountId,
            projectId: input.projectId || null,
            createdBy: session.userId,
          })
          .returning()

        await recordAuditTrail(tdb, {
          tableName: 'cash_bank_accounts',
          recordId: created.id,
          action: 'INSERT',
          actorId: session.userId,
          actorEmail: session.email,
          oldValues: null,
          newValues: created as unknown as Record<string, unknown>,
        })
        return { item: created }
      }

      if (input.action === 'import_statement') {
        const bookTxs = await tdb
          .select()
          .from(cashBankTransactions)
          .where(eq(cashBankTransactions.accountId, input.cashBankAccountId))

        let matchedCount = 0
        for (const row of input.rows) {
          const amt = row.debit > 0 ? row.debit : row.kredit
          const match = bookTxs.find(
            (tx) => Math.abs(toNumber(tx.nominal) - amt) <= 1
          )
          if (match) matchedCount += 1

          await tdb.insert(bankStatementLines).values({
            cashBankAccountId: input.cashBankAccountId,
            tanggal: new Date(row.tanggal),
            referensi: row.referensi || null,
            deskripsi: row.deskripsi,
            debit: normalizeMoney(row.debit),
            kredit: normalizeMoney(row.kredit),
            matchedTxId: match?.id ?? null,
            isReconciled: Boolean(match),
          })
        }
        return { imported: input.rows.length, autoMatched: matchedCount }
      }

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const nomor = await nextDocumentNumber(client, {
        docType: 'cash_bank_tx',
        defaultPrefix: 'CBX',
        companyCode: profile?.companyCode ?? 'KRV',
      })
      const nominal = normalizeMoney(input.nominal)

      const [created] = await tdb
        .insert(cashBankTransactions)
        .values({
          nomor,
          tipe: input.tipe,
          accountId: input.accountId,
          toAccountId: input.tipe === 'transfer' ? input.toAccountId || null : null,
          counterCoaId: input.tipe === 'transfer' ? null : input.counterCoaId || null,
          projectId: input.projectId || null,
          tanggal: new Date(input.tanggal),
          nominal,
          deskripsi: input.deskripsi,
          status: 'diajukan',
          createdBy: session.userId,
        })
        .returning()

      const appr = await submitForApproval(tdb, {
        docType: 'CASH_BANK_TX',
        entityId: created.id,
        docNumber: nomor,
        title: `Kas/Bank ${nomor}: ${input.deskripsi}`,
        amount: nominal,
        actorId: session.userId,
        actorEmail: session.email,
      })

      if (appr.status === 'disetujui') {
        await postCashBankTxJournal(tdb, client, created.id, {
          userId: session.userId,
          email: session.email,
        })
      }

      return { item: created, approvalStatus: appr.status }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'finance',
    action: 'edit',
    schema: patchCashBankSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      if (input.action === 'post_tx') {
        const journal = await postCashBankTxJournal(tdb, client, input.id, {
          userId: session.userId,
          email: session.email,
        })
        return { journal }
      }

      await tdb
        .update(bankStatementLines)
        .set({ matchedTxId: input.txId, isReconciled: true })
        .where(eq(bankStatementLines.id, input.statementId))
      return { ok: true }
    },
  })
}
