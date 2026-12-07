import { NextRequest, NextResponse } from 'next/server'
import { and, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  accountMappings,
  accountingOutbox,
  accountingPeriods,
  chartOfAccounts,
  journalEntries,
  journalLines,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { addMoney, normalizeMoney, subMoney, toNumber } from '@/lib/decimal'
import { createAndPostJournal, type JournalLineInput } from '@/lib/journal-engine'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { getTenantAuthContext } from '@/lib/tenant-server'

const closeSchema = z.object({
  action: z.enum(['close_year']),
  tahun: z.coerce.number().int().min(2020).max(2099),
})

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  try {
    await assertModuleAccess(tenant.id, 'finance', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const checklist = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [{ pendingOutbox }] = await tdb
      .select({ pendingOutbox: sql<number>`count(*)::int` })
      .from(accountingOutbox)
      .where(inArray(accountingOutbox.status, ['pending', 'failed']))

    const [{ draftJournals }] = await tdb
      .select({ draftJournals: sql<number>`count(*)::int` })
      .from(journalEntries)
      .where(inArray(journalEntries.status, ['draft', 'diajukan']))

    return {
      outboxClean: pendingOutbox === 0,
      pendingOutbox,
      journalsClean: draftJournals === 0,
      draftJournals,
    }
  })

  return NextResponse.json(checklist)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'finance',
    action: 'create',
    schema: closeSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const start = new Date(Date.UTC(input.tahun, 0, 1, 0, 0, 0))
      const end = new Date(Date.UTC(input.tahun, 11, 31, 23, 59, 59, 999))

      const mRows = await tdb.select().from(accountMappings)
      const retainedAccId = mRows.find((r) => r.mappingKey === 'laba_ditahan')?.accountId
      if (!retainedAccId) {
        throw new BusinessRuleError('Pemetaan akun "laba_ditahan" belum diatur.')
      }

      const accounts = await tdb.select().from(chartOfAccounts).where(isNull(chartOfAccounts.deletedAt))
      const accMap = new Map(accounts.map((a) => [a.id, a]))

      const entries = await tdb
        .select()
        .from(journalEntries)
        .where(
          and(
            eq(journalEntries.status, 'posted'),
            gte(journalEntries.tanggal, start),
            lte(journalEntries.tanggal, end)
          )
        )
      const entryIds = new Set(entries.map((e) => e.id))
      const allLines = await tdb.select().from(journalLines)

      const nominalBalances = new Map<string, string>()
      for (const l of allLines) {
        if (!entryIds.has(l.journalId)) continue
        const acc = accMap.get(l.accountId)
        if (!acc || !['pendapatan', 'beban_pokok', 'beban_usaha'].includes(acc.kategori)) continue
        const prev = nominalBalances.get(l.accountId) ?? '0.00'
        nominalBalances.set(l.accountId, addMoney(prev, subMoney(l.debit, l.kredit)))
      }

      const closingLines: JournalLineInput[] = []
      let netIncomeToRetained = 0

      for (const [accId, netDebitMinusCredit] of nominalBalances.entries()) {
        const val = toNumber(netDebitMinusCredit)
        if (Math.abs(val) <= 0.009) continue
        if (val > 0) {
          // Saldo debit (beban) -> ditutup dengan kredit
          closingLines.push({
            accountId: accId,
            debit: '0.00',
            kredit: normalizeMoney(val),
            deskripsi: `Penutupan Tahun ${input.tahun}`,
          })
          netIncomeToRetained -= val
        } else {
          // Saldo kredit (pendapatan) -> ditutup dengan debit
          closingLines.push({
            accountId: accId,
            debit: normalizeMoney(Math.abs(val)),
            kredit: '0.00',
            deskripsi: `Penutupan Tahun ${input.tahun}`,
          })
          netIncomeToRetained += Math.abs(val)
        }
      }

      if (closingLines.length > 0 && Math.abs(netIncomeToRetained) > 0.009) {
        closingLines.push({
          accountId: retainedAccId,
          debit: netIncomeToRetained < 0 ? normalizeMoney(Math.abs(netIncomeToRetained)) : '0.00',
          kredit: netIncomeToRetained > 0 ? normalizeMoney(netIncomeToRetained) : '0.00',
          deskripsi: `Laba/Rugi Bersih Tahun ${input.tahun} ke Laba Ditahan`,
        })

        const journal = await createAndPostJournal(tdb, client, {
          tanggal: end,
          sourceDocType: 'year_end_close',
          sourceDocId: String(input.tahun),
          sourceDocNumber: `CLOSE-${input.tahun}`,
          journalType: 'penutup',
          deskripsi: `Jurnal Penutup Akhir Tahun ${input.tahun}`,
          lines: closingLines,
          actorId: session.userId,
          actorEmail: session.email,
        })

        await tdb
          .update(accountingPeriods)
          .set({ status: 'tertutup', closedAt: new Date(), closedBy: session.userId })
          .where(eq(accountingPeriods.tahun, input.tahun))

        return { ok: true, closingJournal: journal }
      }

      return { ok: true, closingJournal: null }
    },
  })
}
