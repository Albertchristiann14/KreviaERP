import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  accountMappings,
  arReceiptAllocations,
  arReceipts,
  cashBankAccounts,
  customerInvoiceItems,
  customerInvoices,
  masterCustomers,
  masterTaxes,
  projects,
  tenantProfiles,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { computeAgingBucket } from '@/lib/ap-calc'
import { recordAuditTrail } from '@/lib/audit-trail'
import {
  addMoney,
  mulMoneyPercent,
  mulQtyMoney,
  normalizeMoney,
  normalizeQty,
  subMoney,
  sumMoney,
  toNumber,
} from '@/lib/decimal'
import { createAndPostJournal, type JournalLineInput } from '@/lib/journal-engine'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const arPostSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create_invoice'),
    customerId: z.string().uuid(),
    projectId: z.string().uuid().optional().nullable(),
    fakturPajakKeluaran: z.string().trim().optional().nullable(),
    tanggalInvoice: z.string().min(1),
    tanggalJatuhTempo: z.string().min(1),
    ppnTaxId: z.string().uuid().optional().nullable(),
    items: z
      .array(
        z.object({
          uraian: z.string().trim().min(1),
          satuan: z.string().trim().min(1).default('unit'),
          qty: z.coerce.number().positive(),
          hargaSatuan: z.coerce.number().min(0),
        })
      )
      .min(1),
  }),
  z.object({
    action: z.literal('create_receipt'),
    customerId: z.string().uuid(),
    cashBankAccountId: z.string().uuid(),
    tanggalTerima: z.string().min(1),
    totalDiterima: z.coerce.number().positive(),
    pphDipotongCustomer: z.coerce.number().min(0).default(0),
    buktiPotongNomor: z.string().trim().optional().nullable(),
    allocations: z
      .array(
        z.object({
          invoiceId: z.string().uuid(),
          amountAllocated: z.coerce.number().positive(),
        })
      )
      .min(1),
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
    const invoices = await tdb
      .select()
      .from(customerInvoices)
      .orderBy(desc(customerInvoices.createdAt))
      .limit(100)
    const receipts = await tdb
      .select()
      .from(arReceipts)
      .orderBy(desc(arReceipts.createdAt))
      .limit(100)
    const customers = await tdb.select().from(masterCustomers).where(isNull(masterCustomers.deletedAt))
    const projs = await tdb.select({ id: projects.id, kode: projects.kode, nama: projects.nama }).from(projects)
    const taxes = await tdb
      .select()
      .from(masterTaxes)
      .where(and(eq(masterTaxes.isActive, true), isNull(masterTaxes.deletedAt)))
    const cbAccounts = await tdb
      .select()
      .from(cashBankAccounts)
      .where(isNull(cashBankAccounts.deletedAt))

    const cMap = new Map(customers.map((c) => [c.id, c]))
    const now = new Date()
    const aging = { belum_jatuh_tempo: 0, '0_30': 0, '31_60': 0, '61_90': 0, gt_90: 0 }

    const items = invoices.map((inv) => {
      const sisa = toNumber(inv.sisaTagihan)
      const bucket = computeAgingBucket(inv.tanggalJatuhTempo, now)
      if (sisa > 0 && inv.status !== 'dibatalkan' && inv.status !== 'draft') {
        aging[bucket] += sisa
      }
      return {
        ...inv,
        customerName: cMap.get(inv.customerId)?.nama ?? '-',
        agingBucket: bucket,
      }
    })

    return {
      invoices: items,
      receipts: receipts.map((r) => ({
        ...r,
        customerName: cMap.get(r.customerId)?.nama ?? '-',
      })),
      aging,
      customers,
      projects: projs,
      taxes,
      cashBankAccounts: cbAccounts,
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'finance',
    action: 'create',
    schema: arPostSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const mRows = await tdb.select().from(accountMappings)
      const map = new Map(mRows.filter((r) => r.accountId).map((r) => [r.mappingKey, r.accountId!]))
      const reqAcc = (k: string) => {
        const id = map.get(k)
        if (!id) throw new BusinessRuleError(`Pemetaan akun "${k}" belum diatur.`)
        return id
      }
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)

      if (input.action === 'create_invoice') {
        let ppnPct = 0
        if (input.ppnTaxId) {
          const [t] = await tdb.select().from(masterTaxes).where(eq(masterTaxes.id, input.ppnTaxId)).limit(1)
          if (t) ppnPct = toNumber(t.ratePercent)
        }

        const itemSubtotals = input.items.map((it) =>
          mulQtyMoney(normalizeQty(it.qty), normalizeMoney(it.hargaSatuan))
        )
        const subtotal = sumMoney(itemSubtotals)
        const nilaiPpn = mulMoneyPercent(subtotal, ppnPct)
        const totalTagihan = addMoney(subtotal, nilaiPpn)

        const nomor = await nextDocumentNumber(client, {
          docType: 'customer_invoice',
          defaultPrefix: 'INV-AR',
          companyCode: profile?.companyCode ?? 'KRV',
        })

        const [created] = await tdb
          .insert(customerInvoices)
          .values({
            nomor,
            fakturPajakKeluaran: input.fakturPajakKeluaran || null,
            customerId: input.customerId,
            projectId: input.projectId || null,
            tanggalInvoice: new Date(input.tanggalInvoice),
            tanggalJatuhTempo: new Date(input.tanggalJatuhTempo),
            ppnPercent: ppnPct.toFixed(4),
            subtotal,
            nilaiPpn,
            totalTagihan,
            paidAmount: '0.00',
            sisaTagihan: totalTagihan,
            status: 'posted',
            createdBy: session.userId,
          })
          .returning()

        await tdb.insert(customerInvoiceItems).values(
          input.items.map((it, idx) => ({
            invoiceId: created.id,
            uraian: it.uraian,
            satuan: it.satuan,
            qty: normalizeQty(it.qty),
            hargaSatuan: normalizeMoney(it.hargaSatuan),
            subtotal: itemSubtotals[idx],
          }))
        )

        const lines: JournalLineInput[] = [
          {
            accountId: reqAcc('piutang_usaha'),
            projectId: created.projectId,
            customerId: created.customerId,
            debit: totalTagihan,
            kredit: '0.00',
          },
          {
            accountId: reqAcc('pendapatan_kontrak'),
            projectId: created.projectId,
            customerId: created.customerId,
            debit: '0.00',
            kredit: subtotal,
          },
        ]
        if (toNumber(nilaiPpn) > 0) {
          lines.push({
            accountId: reqAcc('ppn_keluaran'),
            projectId: created.projectId,
            customerId: created.customerId,
            debit: '0.00',
            kredit: nilaiPpn,
          })
        }

        const journal = await createAndPostJournal(tdb, client, {
          tanggal: created.tanggalInvoice,
          sourceDocType: 'customer_invoice',
          sourceDocId: created.id,
          sourceDocNumber: nomor,
          journalType: 'otomatis',
          deskripsi: `Invoice Customer ${nomor}`,
          lines,
          actorId: session.userId,
          actorEmail: session.email,
        })

        await tdb
          .update(customerInvoices)
          .set({ journalId: journal.id })
          .where(eq(customerInvoices.id, created.id))

        return { item: created }
      }

      // create_receipt
      const [cb] = await tdb
        .select()
        .from(cashBankAccounts)
        .where(eq(cashBankAccounts.id, input.cashBankAccountId))
        .limit(1)
      if (!cb) throw new BusinessRuleError('Rekening kas/bank tidak ditemukan.')

      const totalAllocated = sumMoney(input.allocations.map((a) => normalizeMoney(a.amountAllocated)))
      const cashReceived = normalizeMoney(input.totalDiterima)
      const pphCut = normalizeMoney(input.pphDipotongCustomer)
      const totalSettled = addMoney(cashReceived, pphCut)
      const diff = subMoney(totalSettled, totalAllocated)
      const overpayment = toNumber(diff) > 0.009 ? diff : '0.00'

      if (toNumber(diff) < -0.009) {
        throw new BusinessRuleError('Total kas diterima + potongan PPh lebih kecil dari total alokasi invoice.')
      }

      const nomor = await nextDocumentNumber(client, {
        docType: 'ar_receipt',
        defaultPrefix: 'RCV-AR',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [receipt] = await tdb
        .insert(arReceipts)
        .values({
          nomor,
          customerId: input.customerId,
          cashBankAccountId: input.cashBankAccountId,
          tanggalTerima: new Date(input.tanggalTerima),
          totalDiterima: cashReceived,
          pphDipotongCustomer: pphCut,
          buktiPotongNomor: input.buktiPotongNomor || null,
          kelebihanBayar: overpayment,
          createdBy: session.userId,
        })
        .returning()

      for (const alloc of input.allocations) {
        const [inv] = await tdb
          .select()
          .from(customerInvoices)
          .where(eq(customerInvoices.id, alloc.invoiceId))
          .limit(1)
        if (!inv) throw new BusinessRuleError('Invoice customer tidak ditemukan.')
        if (alloc.amountAllocated > toNumber(inv.sisaTagihan) + 0.009) {
          throw new BusinessRuleError(`Alokasi melebihi sisa piutang ${inv.nomor}.`)
        }

        await tdb.insert(arReceiptAllocations).values({
          receiptId: receipt.id,
          invoiceId: inv.id,
          amountAllocated: normalizeMoney(alloc.amountAllocated),
        })

        const nextPaid = addMoney(inv.paidAmount, alloc.amountAllocated)
        const nextSisa = subMoney(inv.sisaTagihan, alloc.amountAllocated)
        await tdb
          .update(customerInvoices)
          .set({
            paidAmount: nextPaid,
            sisaTagihan: toNumber(nextSisa) < 0 ? '0.00' : nextSisa,
            status: toNumber(nextSisa) <= 0.009 ? 'lunas' : 'dibayar_sebagian',
          })
          .where(eq(customerInvoices.id, inv.id))
      }

      const lines: JournalLineInput[] = [
        {
          accountId: cb.coaAccountId,
          customerId: input.customerId,
          debit: cashReceived,
          kredit: '0.00',
        },
      ]
      if (toNumber(pphCut) > 0) {
        lines.push({
          accountId: reqAcc('hutang_pph'),
          customerId: input.customerId,
          debit: pphCut,
          kredit: '0.00',
          deskripsi: `Bukti Potong PPh ${input.buktiPotongNomor ?? ''}`,
        })
      }
      lines.push({
        accountId: reqAcc('piutang_usaha'),
        customerId: input.customerId,
        debit: '0.00',
        kredit: totalAllocated,
      })
      if (toNumber(overpayment) > 0) {
        lines.push({
          accountId: reqAcc('uang_muka_customer'),
          customerId: input.customerId,
          debit: '0.00',
          kredit: overpayment,
          deskripsi: `Kelebihan bayar ${nomor}`,
        })
      }

      const journal = await createAndPostJournal(tdb, client, {
        tanggal: receipt.tanggalTerima,
        sourceDocType: 'ar_receipt',
        sourceDocId: receipt.id,
        sourceDocNumber: nomor,
        journalType: 'otomatis',
        deskripsi: `Penerimaan Piutang ${nomor}`,
        lines,
        actorId: session.userId,
        actorEmail: session.email,
      })

      await tdb.update(arReceipts).set({ journalId: journal.id }).where(eq(arReceipts.id, receipt.id))

      await recordAuditTrail(tdb, {
        tableName: 'ar_receipts',
        recordId: receipt.id,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: null,
        newValues: receipt as unknown as Record<string, unknown>,
      })

      return { item: receipt }
    },
  })
}
