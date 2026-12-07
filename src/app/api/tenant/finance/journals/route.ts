import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, gte, ilike, inArray, isNull, lte, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  chartOfAccounts,
  journalEntries,
  journalLines,
  masterCustomers,
  masterVendors,
  projects,
  recurringJournals,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { submitForApproval } from '@/lib/approval'
import { normalizeMoney } from '@/lib/decimal'
import {
  createAndPostJournal,
  postExistingDraftJournal,
  reverseJournalEntry,
} from '@/lib/journal-engine'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { getTenantAuthContext } from '@/lib/tenant-server'

const journalLineSchema = z.object({
  accountId: z.string().uuid(),
  projectId: z.string().uuid().optional().nullable(),
  vendorId: z.string().uuid().optional().nullable(),
  customerId: z.string().uuid().optional().nullable(),
  debit: z.coerce.number().min(0).default(0),
  kredit: z.coerce.number().min(0).default(0),
  deskripsi: z.string().trim().max(300).optional().nullable(),
})

const postJournalSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create_manual'),
    tanggal: z.string().min(1),
    deskripsi: z.string().trim().min(3, 'Deskripsi jurnal wajib diisi.'),
    submitMode: z.enum(['draft', 'approve', 'post']).default('post'),
    isAccrualAutoReverse: z.boolean().default(false),
    autoReverseDate: z.string().optional().nullable(),
    lines: z.array(journalLineSchema).min(2),
  }),
  z.object({
    action: z.literal('save_recurring'),
    nama: z.string().trim().min(2),
    nextRunDate: z.string().min(1),
    lines: z.array(journalLineSchema).min(2),
  }),
  z.object({
    action: z.literal('run_recurring'),
    recurringId: z.string().uuid(),
    tanggal: z.string().optional(),
  }),
])

const patchJournalSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('post'), id: z.string().uuid() }),
  z.object({
    action: z.literal('reverse'),
    id: z.string().uuid(),
    reason: z.string().trim().min(5, 'Alasan jurnal pembalik wajib diisi.'),
    tanggal: z.string().optional(),
  }),
])

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  try {
    await assertModuleAccess(tenant.id, 'finance', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const sp = req.nextUrl.searchParams
  const q = sp.get('q')?.trim() ?? ''
  const status = sp.get('status')?.trim() ?? ''
  const from = sp.get('from') ?? ''
  const to = sp.get('to') ?? ''
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1)
  const pageSize = 20

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const conds = []
    if (q) conds.push(or(ilike(journalEntries.nomor, `%${q}%`), ilike(journalEntries.deskripsi, `%${q}%`))!)
    if (status) conds.push(eq(journalEntries.status, status))
    if (from) conds.push(gte(journalEntries.tanggal, new Date(from)))
    if (to) {
      const end = new Date(to)
      end.setHours(23, 59, 59, 999)
      conds.push(lte(journalEntries.tanggal, end))
    }
    const whereClause = conds.length > 0 ? and(...conds) : undefined

    const [{ total }] = await tdb
      .select({ total: sql<number>`count(*)::int` })
      .from(journalEntries)
      .where(whereClause)

    const rows = await tdb
      .select()
      .from(journalEntries)
      .where(whereClause)
      .orderBy(desc(journalEntries.tanggal), desc(journalEntries.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize)

    const ids = rows.map((r) => r.id)
    const lines =
      ids.length > 0
        ? await tdb.select().from(journalLines).where(inArray(journalLines.journalId, ids))
        : []

    const coa = await tdb
      .select()
      .from(chartOfAccounts)
      .where(and(eq(chartOfAccounts.isHeader, false), eq(chartOfAccounts.isActive, true), isNull(chartOfAccounts.deletedAt)))
    const projs = await tdb.select({ id: projects.id, kode: projects.kode, nama: projects.nama }).from(projects)
    const vendors = await tdb.select({ id: masterVendors.id, nama: masterVendors.nama }).from(masterVendors)
    const customers = await tdb.select({ id: masterCustomers.id, nama: masterCustomers.nama }).from(masterCustomers)
    const recurring = await tdb.select().from(recurringJournals).orderBy(desc(recurringJournals.createdAt))

    const coaMap = new Map(coa.map((c) => [c.id, c]))
    const projMap = new Map(projs.map((p) => [p.id, p]))

    return {
      items: rows.map((j) => ({
        ...j,
        lines: lines
          .filter((l) => l.journalId === j.id)
          .map((l) => ({
            ...l,
            accountCode: coaMap.get(l.accountId)?.kode ?? '-',
            accountName: coaMap.get(l.accountId)?.nama ?? '-',
            projectCode: l.projectId ? projMap.get(l.projectId)?.kode ?? null : null,
          })),
      })),
      pagination: { page, totalPages: Math.max(1, Math.ceil(total / pageSize)), total },
      accounts: coa,
      projects: projs,
      vendors,
      customers,
      recurring,
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'finance',
    action: 'create',
    schema: postJournalSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      if (input.action === 'save_recurring') {
        const [created] = await tdb
          .insert(recurringJournals)
          .values({
            nama: input.nama,
            frekuensi: 'bulanan',
            nextRunDate: new Date(input.nextRunDate),
            linesJson: input.lines.map((l) => ({
              accountId: l.accountId,
              debit: normalizeMoney(l.debit),
              kredit: normalizeMoney(l.kredit),
              deskripsi: l.deskripsi ?? undefined,
            })),
            createdBy: session.userId,
          })
          .returning()
        return { item: created }
      }

      if (input.action === 'run_recurring') {
        const [tpl] = await tdb
          .select()
          .from(recurringJournals)
          .where(eq(recurringJournals.id, input.recurringId))
          .limit(1)
        if (!tpl) throw new BusinessRuleError('Template jurnal berulang tidak ditemukan.')

        const posted = await createAndPostJournal(tdb, client, {
          tanggal: input.tanggal ? new Date(input.tanggal) : new Date(),
          sourceDocType: 'recurring_journal',
          sourceDocId: tpl.id,
          sourceDocNumber: tpl.nama,
          journalType: 'berulang',
          deskripsi: `Jurnal Berulang: ${tpl.nama}`,
          lines: tpl.linesJson,
          actorId: session.userId,
          actorEmail: session.email,
        })
        return { item: posted }
      }

      const postNow = input.submitMode === 'post'
      const journal = await createAndPostJournal(tdb, client, {
        tanggal: new Date(input.tanggal),
        sourceDocType: 'manual',
        sourceDocId: 'manual',
        sourceDocNumber: '-',
        journalType: 'manual',
        deskripsi: input.deskripsi,
        isAccrualAutoReverse: input.isAccrualAutoReverse,
        autoReverseDate: input.autoReverseDate ? new Date(input.autoReverseDate) : null,
        lines: input.lines,
        actorId: session.userId,
        actorEmail: session.email,
        postImmediately: postNow,
      })

      if (input.submitMode === 'approve') {
        const appr = await submitForApproval(tdb, {
          docType: 'JOURNAL_MANUAL',
          entityId: journal.id,
          docNumber: journal.nomor,
          title: `Jurnal Manual ${journal.nomor}: ${input.deskripsi}`,
          amount: journal.totalDebit,
          actorId: session.userId,
          actorEmail: session.email,
        })

        if (appr.status === 'disetujui') {
          const posted = await postExistingDraftJournal(tdb, {
            journalId: journal.id,
            actorId: session.userId,
            actorEmail: session.email,
          })
          return { item: posted }
        }

        await tdb
          .update(journalEntries)
          .set({ status: 'diajukan' })
          .where(eq(journalEntries.id, journal.id))
      }

      return { item: journal }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'finance',
    action: 'edit',
    schema: patchJournalSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      if (input.action === 'post') {
        const posted = await postExistingDraftJournal(tdb, {
          journalId: input.id,
          actorId: session.userId,
          actorEmail: session.email,
        })
        return { item: posted }
      }

      const reversal = await reverseJournalEntry(tdb, client, {
        journalId: input.id,
        reason: input.reason,
        tanggal: input.tanggal ? new Date(input.tanggal) : new Date(),
        actorId: session.userId,
        actorEmail: session.email,
      })
      return { item: reversal }
    },
  })
}
