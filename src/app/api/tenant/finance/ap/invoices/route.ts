import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  accountMappings,
  goodsReceiptItems,
  goodsReceipts,
  masterTaxes,
  masterVendors,
  projects,
  purchaseOrders,
  tenantProfiles,
  vendorDebitNotes,
  vendorInvoiceGrns,
  vendorInvoiceItems,
  vendorInvoices,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { submitForApproval } from '@/lib/approval'
import { computeAgingBucket, calculateVendorInvoiceTotals, evaluateThreeWayMatch } from '@/lib/ap-calc'
import { recordAuditTrail } from '@/lib/audit-trail'
import { addMoney, normalizeMoney, normalizeQty, subMoney, sumMoney, toNumber } from '@/lib/decimal'
import { getFinanceConfig } from '@/lib/finance-coa'
import { createAndPostJournal, type JournalLineInput } from '@/lib/journal-engine'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createInvoiceSchema = z.object({
  vendorId: z.string().uuid(),
  poId: z.string().uuid().optional().nullable(),
  projectId: z.string().uuid().optional().nullable(),
  grnIds: z.array(z.string().uuid()).default([]),
  vendorInvoiceNumber: z.string().trim().min(1, 'Nomor invoice vendor wajib diisi.'),
  fakturPajakNomor: z.string().trim().optional().nullable(),
  tanggalInvoice: z.string().min(1),
  tanggalJatuhTempo: z.string().min(1),
  ppnTaxId: z.string().uuid().optional().nullable(),
  pphTaxId: z.string().uuid().optional().nullable(),
  uangMukaDipotong: z.coerce.number().min(0).default(0),
  items: z
    .array(
      z.object({
        grnItemId: z.string().uuid().optional().nullable(),
        uraian: z.string().trim().min(1),
        satuan: z.string().trim().min(1),
        qty: z.coerce.number().positive(),
        hargaSatuan: z.coerce.number().min(0),
      })
    )
    .min(1),
})

const patchInvoiceSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('post'), id: z.string().uuid() }),
  z.object({
    action: z.literal('debit_note'),
    invoiceId: z.string().uuid(),
    nominal: z.coerce.number().positive(),
    alasan: z.string().trim().min(5),
  }),
])

async function postVendorInvoiceJournal(
  tdb: Parameters<typeof createAndPostJournal>[0],
  client: Parameters<typeof createAndPostJournal>[1],
  inv: typeof vendorInvoices.$inferSelect,
  actor: { userId: string; email: string }
) {
  const mRows = await tdb.select().from(accountMappings)
  const map = new Map(mRows.filter((r) => r.accountId).map((r) => [r.mappingKey, r.accountId!]))
  const reqAcc = (k: string) => {
    const id = map.get(k)
    if (!id) throw new BusinessRuleError(`Pemetaan akun "${k}" belum diatur.`)
    return id
  }

  const grniAmount = subMoney(inv.subtotal, inv.priceVariance)
  const lines: JournalLineInput[] = []

  if (toNumber(grniAmount) > 0) {
    lines.push({
      accountId: reqAcc('grni'),
      projectId: inv.projectId,
      vendorId: inv.vendorId,
      debit: grniAmount,
      kredit: '0.00',
      deskripsi: `Invoice ${inv.nomor} (GRNI)`,
    })
  }

  const pv = toNumber(inv.priceVariance)
  if (Math.abs(pv) > 0.009) {
    const ppvAcc = reqAcc('selisih_harga')
    lines.push({
      accountId: ppvAcc,
      projectId: inv.projectId,
      vendorId: inv.vendorId,
      debit: pv > 0 ? normalizeMoney(pv) : '0.00',
      kredit: pv < 0 ? normalizeMoney(Math.abs(pv)) : '0.00',
      deskripsi: `Selisih harga Invoice ${inv.nomor}`,
    })
  }

  if (toNumber(inv.nilaiPpn) > 0) {
    lines.push({
      accountId: reqAcc('ppn_masukan'),
      projectId: inv.projectId,
      vendorId: inv.vendorId,
      debit: inv.nilaiPpn,
      kredit: '0.00',
      deskripsi: `PPN Masukan ${inv.nomor}`,
    })
  }

  if (toNumber(inv.uangMukaDipotong) > 0) {
    lines.push({
      accountId: reqAcc('uang_muka_vendor'),
      projectId: inv.projectId,
      vendorId: inv.vendorId,
      debit: '0.00',
      kredit: inv.uangMukaDipotong,
      deskripsi: `Potong Uang Muka ${inv.nomor}`,
    })
  }

  if (toNumber(inv.nilaiPph) > 0) {
    lines.push({
      accountId: reqAcc('hutang_pph'),
      projectId: inv.projectId,
      vendorId: inv.vendorId,
      debit: '0.00',
      kredit: inv.nilaiPph,
      deskripsi: `Potong PPh ${inv.nomor}`,
    })
  }

  if (toNumber(inv.totalTagihan) > 0) {
    lines.push({
      accountId: reqAcc('hutang_usaha'),
      projectId: inv.projectId,
      vendorId: inv.vendorId,
      debit: '0.00',
      kredit: inv.totalTagihan,
      deskripsi: `Hutang Usaha ${inv.nomor}`,
    })
  }

  const journal = await createAndPostJournal(tdb, client, {
    tanggal: inv.tanggalInvoice,
    sourceDocType: 'vendor_invoice',
    sourceDocId: inv.id,
    sourceDocNumber: inv.nomor,
    journalType: 'otomatis',
    deskripsi: `Invoice Vendor ${inv.nomor} (${inv.vendorInvoiceNumber})`,
    lines,
    actorId: actor.userId,
    actorEmail: actor.email,
  })

  await tdb
    .update(vendorInvoices)
    .set({ journalId: journal.id, status: 'disetujui' })
    .where(eq(vendorInvoices.id, inv.id))

  return journal
}

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  try {
    await assertModuleAccess(tenant.id, 'finance', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const rows = await tdb
      .select()
      .from(vendorInvoices)
      .orderBy(desc(vendorInvoices.createdAt))
      .limit(100)

    const vendors = await tdb.select().from(masterVendors).where(isNull(masterVendors.deletedAt))
    const pos = await tdb.select().from(purchaseOrders).orderBy(desc(purchaseOrders.createdAt))
    const grns = await tdb
      .select()
      .from(goodsReceipts)
      .where(eq(goodsReceipts.status, 'posted'))
      .orderBy(desc(goodsReceipts.createdAt))
    const grnIds = grns.map((g) => g.id)
    const grnItems =
      grnIds.length > 0
        ? await tdb.select().from(goodsReceiptItems).where(inArray(goodsReceiptItems.grnId, grnIds))
        : []
    const taxes = await tdb
      .select()
      .from(masterTaxes)
      .where(and(eq(masterTaxes.isActive, true), isNull(masterTaxes.deletedAt)))
    const projs = await tdb.select({ id: projects.id, kode: projects.kode, nama: projects.nama }).from(projects)

    const vMap = new Map(vendors.map((v) => [v.id, v]))
    const now = new Date()
    const aging = { belum_jatuh_tempo: 0, '0_30': 0, '31_60': 0, '61_90': 0, gt_90: 0 }

    const items = rows.map((inv) => {
      const sisa = toNumber(inv.sisaTagihan)
      const bucket = computeAgingBucket(inv.tanggalJatuhTempo, now)
      if (sisa > 0 && inv.status !== 'dibatalkan' && inv.status !== 'draft') {
        aging[bucket] += sisa
      }
      return {
        ...inv,
        vendorName: vMap.get(inv.vendorId)?.nama ?? '-',
        agingBucket: bucket,
      }
    })

    return {
      items,
      aging,
      vendors,
      pos,
      postedGrns: grns.map((g) => ({
        ...g,
        lines: grnItems.filter((gi) => gi.grnId === g.id),
      })),
      taxes,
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
    schema: createInvoiceSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const cfg = await getFinanceConfig(tdb)

      let ppnPct = 0
      let pphPct = 0
      if (input.ppnTaxId) {
        const [t] = await tdb.select().from(masterTaxes).where(eq(masterTaxes.id, input.ppnTaxId)).limit(1)
        if (t) ppnPct = toNumber(t.ratePercent)
      }
      if (input.pphTaxId) {
        const [t] = await tdb.select().from(masterTaxes).where(eq(masterTaxes.id, input.pphTaxId)).limit(1)
        if (t) pphPct = toNumber(t.ratePercent)
      }

      const totals = calculateVendorInvoiceTotals({
        items: input.items,
        ppnPercent: ppnPct,
        pphPercent: pphPct,
        uangMukaDipotong: input.uangMukaDipotong,
      })

      // Three-Way Matching jika ada GRN
      let grnTotal = totals.subtotal
      let grnQtyTotal = input.items.reduce((s, i) => s + i.qty, 0)
      if (input.grnIds.length > 0) {
        const gItems = await tdb
          .select()
          .from(goodsReceiptItems)
          .where(inArray(goodsReceiptItems.grnId, input.grnIds))
        grnTotal = sumMoney(gItems.map((g) => g.subtotal))
        grnQtyTotal = gItems.reduce((s, g) => s + toNumber(g.qtyReceived), 0)
      }

      const match = evaluateThreeWayMatch({
        grnAmount: grnTotal,
        invoiceQty: input.items.reduce((s, i) => s + i.qty, 0),
        grnQty: grnQtyTotal,
        invoiceAmount: totals.subtotal,
        tolerancePercent: cfg.threeWayMatchTolerancePercent,
      })

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const nomor = await nextDocumentNumber(client, {
        docType: 'vendor_invoice',
        defaultPrefix: 'INV-AP',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [created] = await tdb
        .insert(vendorInvoices)
        .values({
          nomor,
          vendorInvoiceNumber: input.vendorInvoiceNumber,
          fakturPajakNomor: input.fakturPajakNomor || null,
          vendorId: input.vendorId,
          poId: input.poId || null,
          projectId: input.projectId || null,
          tanggalInvoice: new Date(input.tanggalInvoice),
          tanggalJatuhTempo: new Date(input.tanggalJatuhTempo),
          ppnPercent: ppnPct.toFixed(4),
          pphPercent: pphPct.toFixed(4),
          subtotal: totals.subtotal,
          nilaiPpn: totals.nilaiPpn,
          nilaiPph: totals.nilaiPph,
          uangMukaDipotong: normalizeMoney(input.uangMukaDipotong),
          priceVariance: match.priceVariance,
          totalTagihan: totals.totalTagihan,
          paidAmount: '0.00',
          sisaTagihan: totals.totalTagihan,
          matchingStatus: match.matchingStatus,
          status: match.needsApproval ? 'diajukan' : 'draft',
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      if (input.grnIds.length > 0) {
        await tdb.insert(vendorInvoiceGrns).values(
          input.grnIds.map((grnId) => ({ invoiceId: created.id, grnId }))
        )
      }

      await tdb.insert(vendorInvoiceItems).values(
        input.items.map((it, idx) => ({
          invoiceId: created.id,
          grnItemId: it.grnItemId || null,
          uraian: it.uraian,
          satuan: it.satuan,
          qty: normalizeQty(it.qty),
          hargaSatuan: normalizeMoney(it.hargaSatuan),
          subtotal: totals.itemSubtotals[idx],
        }))
      )

      if (match.needsApproval) {
        const appr = await submitForApproval(tdb, {
          docType: 'INVOICE_VENDOR',
          entityId: created.id,
          docNumber: nomor,
          title: `Three-Way Match Selisih: ${nomor} (${match.reason ?? ''})`,
          amount: totals.totalTagihan,
          actorId: session.userId,
          actorEmail: session.email,
        })
        if (appr.status === 'disetujui') {
          await postVendorInvoiceJournal(tdb, client, created, {
            userId: session.userId,
            email: session.email,
          })
        }
      } else {
        await postVendorInvoiceJournal(tdb, client, created, {
          userId: session.userId,
          email: session.email,
        })
      }

      await recordAuditTrail(tdb, {
        tableName: 'vendor_invoices',
        recordId: created.id,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: null,
        newValues: created as unknown as Record<string, unknown>,
      })

      return { item: created, match }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'finance',
    action: 'edit',
    schema: patchInvoiceSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      if (input.action === 'post') {
        const [inv] = await tdb
          .select()
          .from(vendorInvoices)
          .where(eq(vendorInvoices.id, input.id))
          .limit(1)
        if (!inv) throw new BusinessRuleError('Invoice vendor tidak ditemukan.')
        if (inv.journalId) throw new BusinessRuleError('Invoice sudah memiliki jurnal.')

        const journal = await postVendorInvoiceJournal(tdb, client, inv, {
          userId: session.userId,
          email: session.email,
        })
        return { journal }
      }

      // Debit Note
      const [inv] = await tdb
        .select()
        .from(vendorInvoices)
        .where(eq(vendorInvoices.id, input.invoiceId))
        .limit(1)
      if (!inv) throw new BusinessRuleError('Invoice vendor tidak ditemukan.')
      const nom = normalizeMoney(input.nominal)
      if (toNumber(nom) > toNumber(inv.sisaTagihan)) {
        throw new BusinessRuleError('Nominal debit note melebihi sisa tagihan invoice.')
      }

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const dnNomor = await nextDocumentNumber(client, {
        docType: 'debit_note',
        defaultPrefix: 'DN-AP',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const mRows = await tdb.select().from(accountMappings)
      const map = new Map(mRows.filter((r) => r.accountId).map((r) => [r.mappingKey, r.accountId!]))
      const apAcc = map.get('hutang_usaha')
      const grniAcc = map.get('grni')
      if (!apAcc || !grniAcc) throw new BusinessRuleError('Pemetaan akun hutang_usaha / grni belum diatur.')

      const journal = await createAndPostJournal(tdb, client, {
        tanggal: new Date(),
        sourceDocType: 'vendor_debit_note',
        sourceDocId: inv.id,
        sourceDocNumber: dnNomor,
        journalType: 'otomatis',
        deskripsi: `Debit Note ${dnNomor} untuk ${inv.nomor}: ${input.alasan}`,
        lines: [
          { accountId: apAcc, vendorId: inv.vendorId, debit: nom, kredit: '0.00' },
          { accountId: grniAcc, vendorId: inv.vendorId, debit: '0.00', kredit: nom },
        ],
        actorId: session.userId,
        actorEmail: session.email,
      })

      const [dn] = await tdb
        .insert(vendorDebitNotes)
        .values({
          nomor: dnNomor,
          vendorId: inv.vendorId,
          invoiceId: inv.id,
          nominal: nom,
          alasan: input.alasan,
          journalId: journal.id,
          createdBy: session.userId,
        })
        .returning()

      const nextSisa = subMoney(inv.sisaTagihan, nom)
      await tdb
        .update(vendorInvoices)
        .set({
          sisaTagihan: nextSisa,
          paidAmount: addMoney(inv.paidAmount, nom),
          status: toNumber(nextSisa) <= 0 ? 'lunas' : 'dibayar_sebagian',
        })
        .where(eq(vendorInvoices.id, inv.id))

      return { debitNote: dn }
    },
  })
}
