import { NextRequest, NextResponse } from 'next/server'
import { desc, eq, inArray, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  accountMappings,
  apPaymentAllocations,
  apPayments,
  cashBankAccounts,
  masterVendors,
  tenantProfiles,
  vendorInvoices,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { addMoney, normalizeMoney, subMoney, sumMoney, toNumber } from '@/lib/decimal'
import { createAndPostJournal } from '@/lib/journal-engine'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createPaymentSchema = z.object({
  vendorId: z.string().uuid(),
  cashBankAccountId: z.string().uuid(),
  tanggalBayar: z.string().min(1),
  referensiBank: z.string().trim().max(120).optional().nullable(),
  allocations: z
    .array(
      z.object({
        invoiceId: z.string().uuid(),
        amountAllocated: z.coerce.number().positive(),
      })
    )
    .min(1, 'Pilih minimal 1 invoice untuk dibayar.'),
})

const postPaymentSchema = z.object({
  id: z.string().uuid(),
})

async function postApPaymentToLedger(
  tdb: Parameters<typeof createAndPostJournal>[0],
  client: Parameters<typeof createAndPostJournal>[1],
  paymentId: string,
  actor: { userId: string; email: string }
) {
  const [payment] = await tdb
    .select()
    .from(apPayments)
    .where(eq(apPayments.id, paymentId))
    .limit(1)
  if (!payment) throw new BusinessRuleError('Pembayaran AP tidak ditemukan.')
  if (payment.journalId) throw new BusinessRuleError('Pembayaran sudah diposting.')

  const allocations = await tdb
    .select()
    .from(apPaymentAllocations)
    .where(eq(apPaymentAllocations.paymentId, payment.id))

  for (const alloc of allocations) {
    const [inv] = await tdb
      .select()
      .from(vendorInvoices)
      .where(eq(vendorInvoices.id, alloc.invoiceId))
      .limit(1)
    if (!inv) throw new BusinessRuleError('Invoice alokasi tidak ditemukan.')
    if (toNumber(alloc.amountAllocated) > toNumber(inv.sisaTagihan) + 0.009) {
      throw new BusinessRuleError(
        `Pembayaran untuk ${inv.nomor} (${alloc.amountAllocated}) melebihi sisa tagihan (${inv.sisaTagihan}).`
      )
    }

    const nextPaid = addMoney(inv.paidAmount, alloc.amountAllocated)
    const nextSisa = subMoney(inv.sisaTagihan, alloc.amountAllocated)
    await tdb
      .update(vendorInvoices)
      .set({
        paidAmount: nextPaid,
        sisaTagihan: toNumber(nextSisa) < 0 ? '0.00' : nextSisa,
        status: toNumber(nextSisa) <= 0.009 ? 'lunas' : 'dibayar_sebagian',
        updatedAt: new Date(),
      })
      .where(eq(vendorInvoices.id, inv.id))
  }

  const [cb] = await tdb
    .select()
    .from(cashBankAccounts)
    .where(eq(cashBankAccounts.id, payment.cashBankAccountId))
    .limit(1)
  if (!cb) throw new BusinessRuleError('Rekening kas/bank tidak ditemukan.')

  const mRows = await tdb.select().from(accountMappings)
  const apAcc = mRows.find((r) => r.mappingKey === 'hutang_usaha')?.accountId
  if (!apAcc) throw new BusinessRuleError('Pemetaan akun "hutang_usaha" belum diatur.')

  const journal = await createAndPostJournal(tdb, client, {
    tanggal: payment.tanggalBayar,
    sourceDocType: 'ap_payment',
    sourceDocId: payment.id,
    sourceDocNumber: payment.nomor,
    journalType: 'otomatis',
    deskripsi: `Pembayaran Hutang ${payment.nomor}`,
    lines: [
      {
        accountId: apAcc,
        vendorId: payment.vendorId,
        debit: payment.totalBayar,
        kredit: '0.00',
      },
      {
        accountId: cb.coaAccountId,
        vendorId: payment.vendorId,
        debit: '0.00',
        kredit: payment.totalBayar,
      },
    ],
    actorId: actor.userId,
    actorEmail: actor.email,
  })

  await tdb
    .update(apPayments)
    .set({ status: 'posted', journalId: journal.id })
    .where(eq(apPayments.id, payment.id))

  return journal
}

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  const format = req.nextUrl.searchParams.get('format')
  try {
    await assertModuleAccess(tenant.id, 'finance', session.userId, format ? 'export' : 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const payments = await tdb.select().from(apPayments).orderBy(desc(apPayments.createdAt)).limit(100)
    const vendors = await tdb.select().from(masterVendors)
    const cbAccounts = await tdb
      .select()
      .from(cashBankAccounts)
      .where(isNull(cashBankAccounts.deletedAt))
    const openInvoices = await tdb
      .select()
      .from(vendorInvoices)
      .where(inArray(vendorInvoices.status, ['disetujui', 'dibayar_sebagian']))

    const vMap = new Map(vendors.map((v) => [v.id, v]))
    const cbMap = new Map(cbAccounts.map((c) => [c.id, c]))

    return {
      items: payments.map((p) => ({
        ...p,
        vendorName: vMap.get(p.vendorId)?.nama ?? '-',
        bankName: vMap.get(p.vendorId)?.bankName ?? '-',
        bankAccount: vMap.get(p.vendorId)?.bankAccount ?? '-',
        cashBankName: cbMap.get(p.cashBankAccountId)?.nama ?? '-',
      })),
      cashBankAccounts: cbAccounts,
      openInvoices: openInvoices.map((inv) => ({
        ...inv,
        vendorName: vMap.get(inv.vendorId)?.nama ?? '-',
      })),
    }
  })

  if (format === 'csv') {
    const lines = [
      'No_Pembayaran,Vendor,Bank_Tujuan,No_Rekening_Tujuan,Nominal_IDR,Tanggal,Status',
      ...data.items.map(
        (p) =>
          `"${p.nomor}","${p.vendorName}","${p.bankName}","${p.bankAccount}",${p.totalBayar},"${p.tanggalBayar.toISOString().slice(0, 10)}","${p.status}"`
      ),
    ]
    return new NextResponse(lines.join('\n'), {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="batch-payment-ap.csv"',
      },
    })
  }

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'finance',
    action: 'create',
    schema: createPaymentSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      // Validasi sisa tagihan tiap invoice sebelum simpan
      for (const alloc of input.allocations) {
        const [inv] = await tdb
          .select()
          .from(vendorInvoices)
          .where(eq(vendorInvoices.id, alloc.invoiceId))
          .limit(1)
        if (!inv) throw new BusinessRuleError('Invoice tidak ditemukan.')
        if (alloc.amountAllocated > toNumber(inv.sisaTagihan) + 0.009) {
          throw new BusinessRuleError(
            `Pembayaran untuk ${inv.nomor} melebihi sisa tagihan (${inv.sisaTagihan}).`
          )
        }
      }

      const totalBayar = sumMoney(input.allocations.map((a) => normalizeMoney(a.amountAllocated)))
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const nomor = await nextDocumentNumber(client, {
        docType: 'ap_payment',
        defaultPrefix: 'PAY-AP',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [created] = await tdb
        .insert(apPayments)
        .values({
          nomor,
          vendorId: input.vendorId,
          cashBankAccountId: input.cashBankAccountId,
          tanggalBayar: new Date(input.tanggalBayar),
          totalBayar,
          referensiBank: input.referensiBank || null,
          status: 'diajukan',
          createdBy: session.userId,
        })
        .returning()

      await tdb.insert(apPaymentAllocations).values(
        input.allocations.map((a) => ({
          paymentId: created.id,
          invoiceId: a.invoiceId,
          amountAllocated: normalizeMoney(a.amountAllocated),
        }))
      )

      const appr = await submitForApproval(tdb, {
        docType: 'AP_PAYMENT',
        entityId: created.id,
        docNumber: nomor,
        title: `Pembayaran Hutang ${nomor}`,
        amount: totalBayar,
        actorId: session.userId,
        actorEmail: session.email,
      })

      if (appr.status === 'disetujui') {
        await postApPaymentToLedger(tdb, client, created.id, {
          userId: session.userId,
          email: session.email,
        })
      }

      await recordAuditTrail(tdb, {
        tableName: 'ap_payments',
        recordId: created.id,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: null,
        newValues: created as unknown as Record<string, unknown>,
      })

      return { item: created, approvalStatus: appr.status }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'finance',
    action: 'edit',
    schema: postPaymentSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const journal = await postApPaymentToLedger(tdb, client, input.id, {
        userId: session.userId,
        email: session.email,
      })
      return { journal }
    },
  })
}
