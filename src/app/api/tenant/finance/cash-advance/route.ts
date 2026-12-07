import { NextRequest, NextResponse } from 'next/server'
import { desc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  accountMappings,
  cashAdvances,
  cashBankAccounts,
  reimbursements,
  tenantProfiles,
  tenantUsers,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { submitForApproval } from '@/lib/approval'
import { normalizeMoney, subMoney, toNumber } from '@/lib/decimal'
import { createAndPostJournal, type JournalLineInput } from '@/lib/journal-engine'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const postSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create_advance'),
    projectId: z.string().uuid().optional().nullable(),
    nominalPengajuan: z.coerce.number().positive(),
    keperluan: z.string().trim().min(3),
  }),
  z.object({
    action: z.literal('create_reimbursement'),
    projectId: z.string().uuid().optional().nullable(),
    expenseCoaId: z.string().uuid(),
    nominal: z.coerce.number().positive(),
    deskripsi: z.string().trim().min(3),
  }),
])

const patchSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('disburse_advance'),
    id: z.string().uuid(),
    cashBankAccountId: z.string().uuid(),
  }),
  z.object({
    action: z.literal('realize_advance'),
    id: z.string().uuid(),
    nominalRealisasi: z.coerce.number().min(0),
    expenseCoaId: z.string().uuid(),
  }),
  z.object({
    action: z.literal('post_reimbursement'),
    id: z.string().uuid(),
  }),
])

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  try {
    await assertModuleAccess(tenant.id, 'finance', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const advances = await tdb.select().from(cashAdvances).orderBy(desc(cashAdvances.createdAt)).limit(50)
    const reimbs = await tdb.select().from(reimbursements).orderBy(desc(reimbursements.createdAt)).limit(50)
    const users = await tdb.select({ id: tenantUsers.id, nama: tenantUsers.nama }).from(tenantUsers)
    const uMap = new Map(users.map((u) => [u.id, u.nama]))

    return {
      advances: advances.map((a) => ({ ...a, userName: uMap.get(a.userId) ?? '-' })),
      reimbursements: reimbs.map((r) => ({ ...r, userName: uMap.get(r.userId) ?? '-' })),
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'finance',
    action: 'create',
    schema: postSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)

      if (input.action === 'create_advance') {
        const nomor = await nextDocumentNumber(client, {
          docType: 'cash_advance',
          defaultPrefix: 'CAD',
          companyCode: profile?.companyCode ?? 'KRV',
        })
        const nominal = normalizeMoney(input.nominalPengajuan)
        const [created] = await tdb
          .insert(cashAdvances)
          .values({
            nomor,
            userId: session.userId,
            projectId: input.projectId || null,
            nominalPengajuan: nominal,
            keperluan: input.keperluan,
            status: 'diajukan',
            createdBy: session.userId,
          })
          .returning()

        const appr = await submitForApproval(tdb, {
          docType: 'CASH_ADVANCE',
          entityId: created.id,
          docNumber: nomor,
          title: `Cash Advance ${nomor}: ${input.keperluan}`,
          amount: nominal,
          actorId: session.userId,
          actorEmail: session.email,
        })
        if (appr.status === 'disetujui') {
          await tdb
            .update(cashAdvances)
            .set({ status: 'disetujui' })
            .where(eq(cashAdvances.id, created.id))
        }
        return { item: created }
      }

      const nomor = await nextDocumentNumber(client, {
        docType: 'reimbursement',
        defaultPrefix: 'RMB',
        companyCode: profile?.companyCode ?? 'KRV',
      })
      const nominal = normalizeMoney(input.nominal)
      const [created] = await tdb
        .insert(reimbursements)
        .values({
          nomor,
          userId: session.userId,
          projectId: input.projectId || null,
          expenseCoaId: input.expenseCoaId,
          nominal,
          deskripsi: input.deskripsi,
          status: 'diajukan',
          createdBy: session.userId,
        })
        .returning()

      const appr = await submitForApproval(tdb, {
        docType: 'REIMBURSEMENT',
        entityId: created.id,
        docNumber: nomor,
        title: `Reimbursement ${nomor}: ${input.deskripsi}`,
        amount: nominal,
        actorId: session.userId,
        actorEmail: session.email,
      })
      if (appr.status === 'disetujui') {
        await tdb
          .update(reimbursements)
          .set({ status: 'disetujui' })
          .where(eq(reimbursements.id, created.id))
      }
      return { item: created }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'finance',
    action: 'edit',
    schema: patchSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const mRows = await tdb.select().from(accountMappings)
      const map = new Map(mRows.filter((r) => r.accountId).map((r) => [r.mappingKey, r.accountId!]))
      const reqAcc = (k: string) => {
        const id = map.get(k)
        if (!id) throw new BusinessRuleError(`Pemetaan akun "${k}" belum diatur.`)
        return id
      }

      if (input.action === 'disburse_advance') {
        const [adv] = await tdb.select().from(cashAdvances).where(eq(cashAdvances.id, input.id)).limit(1)
        if (!adv || adv.status !== 'disetujui') {
          throw new BusinessRuleError('Cash Advance harus berstatus disetujui sebelum dicairkan.')
        }
        const [cb] = await tdb
          .select()
          .from(cashBankAccounts)
          .where(eq(cashBankAccounts.id, input.cashBankAccountId))
          .limit(1)
        if (!cb) throw new BusinessRuleError('Rekening kas/bank tidak ditemukan.')

        const journal = await createAndPostJournal(tdb, client, {
          tanggal: new Date(),
          sourceDocType: 'cash_advance_disburse',
          sourceDocId: adv.id,
          sourceDocNumber: adv.nomor,
          journalType: 'otomatis',
          deskripsi: `Pencairan Cash Advance ${adv.nomor}`,
          lines: [
            { accountId: reqAcc('cash_advance'), projectId: adv.projectId, debit: adv.nominalPengajuan, kredit: '0.00' },
            { accountId: cb.coaAccountId, projectId: adv.projectId, debit: '0.00', kredit: adv.nominalPengajuan },
          ],
          actorId: session.userId,
          actorEmail: session.email,
        })

        const [updated] = await tdb
          .update(cashAdvances)
          .set({
            status: 'dicairkan',
            cashBankAccountId: cb.id,
            disburseJournalId: journal.id,
          })
          .where(eq(cashAdvances.id, adv.id))
          .returning()
        return { item: updated }
      }

      if (input.action === 'realize_advance') {
        const [adv] = await tdb.select().from(cashAdvances).where(eq(cashAdvances.id, input.id)).limit(1)
        if (!adv || adv.status !== 'dicairkan') {
          throw new BusinessRuleError('Cash Advance harus berstatus dicairkan sebelum direalisasi.')
        }
        const [cb] = await tdb
          .select()
          .from(cashBankAccounts)
          .where(eq(cashBankAccounts.id, adv.cashBankAccountId!))
          .limit(1)
        if (!cb) throw new BusinessRuleError('Rekening pencairan tidak ditemukan.')

        const realAmt = normalizeMoney(input.nominalRealisasi)
        const diff = subMoney(adv.nominalPengajuan, realAmt) // > 0 sisa dikembalikan ke kas; < 0 kurang bayar dari kas
        const diffNum = toNumber(diff)
        const lines: JournalLineInput[] = []

        if (toNumber(realAmt) > 0) {
          lines.push({
            accountId: input.expenseCoaId,
            projectId: adv.projectId,
            debit: realAmt,
            kredit: '0.00',
          })
        }
        if (diffNum > 0.009) {
          lines.push({
            accountId: cb.coaAccountId,
            projectId: adv.projectId,
            debit: diff,
            kredit: '0.00',
          })
        }
        lines.push({
          accountId: reqAcc('cash_advance'),
          projectId: adv.projectId,
          debit: '0.00',
          kredit: adv.nominalPengajuan,
        })
        if (diffNum < -0.009) {
          lines.push({
            accountId: cb.coaAccountId,
            projectId: adv.projectId,
            debit: '0.00',
            kredit: normalizeMoney(Math.abs(diffNum)),
          })
        }

        const journal = await createAndPostJournal(tdb, client, {
          tanggal: new Date(),
          sourceDocType: 'cash_advance_realize',
          sourceDocId: adv.id,
          sourceDocNumber: adv.nomor,
          journalType: 'otomatis',
          deskripsi: `Realisasi Cash Advance ${adv.nomor}`,
          lines,
          actorId: session.userId,
          actorEmail: session.email,
        })

        const [updated] = await tdb
          .update(cashAdvances)
          .set({
            status: 'direalisasi',
            nominalRealisasi: realAmt,
            selisih: diff,
            realizeJournalId: journal.id,
          })
          .where(eq(cashAdvances.id, adv.id))
          .returning()
        return { item: updated }
      }

      // post_reimbursement
      const [rmb] = await tdb.select().from(reimbursements).where(eq(reimbursements.id, input.id)).limit(1)
      if (!rmb || rmb.status !== 'disetujui') {
        throw new BusinessRuleError('Reimbursement harus disetujui sebelum diposting.')
      }

      const journal = await createAndPostJournal(tdb, client, {
        tanggal: rmb.tanggal,
        sourceDocType: 'reimbursement',
        sourceDocId: rmb.id,
        sourceDocNumber: rmb.nomor,
        journalType: 'otomatis',
        deskripsi: `Reimbursement ${rmb.nomor}: ${rmb.deskripsi}`,
        lines: [
          { accountId: rmb.expenseCoaId, projectId: rmb.projectId, debit: rmb.nominal, kredit: '0.00' },
          { accountId: reqAcc('reimbursement_hutang'), projectId: rmb.projectId, debit: '0.00', kredit: rmb.nominal },
        ],
        actorId: session.userId,
        actorEmail: session.email,
      })

      const [updated] = await tdb
        .update(reimbursements)
        .set({ status: 'posted', journalId: journal.id })
        .where(eq(reimbursements.id, rmb.id))
        .returning()
      return { item: updated }
    },
  })
}
