import { NextRequest, NextResponse } from 'next/server'
import { desc, eq, inArray, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  masterVendors,
  projects,
  purchaseRequestItems,
  purchaseRequests,
  rfqQuoteItems,
  rfqQuotes,
  rfqs,
  tenantProfiles,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { mulQtyMoney, normalizeMoney, normalizeQty, sumMoney } from '@/lib/decimal'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createRfqSchema = z.object({
  prId: z.string().uuid().optional().nullable(),
  projectId: z.string().uuid().optional().nullable(),
  judul: z.string().trim().min(3, 'Judul RFQ wajib diisi.'),
  batasPenawaran: z.string().min(1),
})

const patchRfqSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('add_quote'),
    rfqId: z.string().uuid(),
    vendorId: z.string().uuid(),
    terminBayarHari: z.coerce.number().int().min(0).max(365).default(30),
    leadTimeHari: z.coerce.number().int().min(1).max(365).default(7),
    catatan: z.string().trim().max(300).optional().nullable(),
    items: z
      .array(
        z.object({
          prItemId: z.string().uuid().optional().nullable(),
          materialId: z.string().uuid().optional().nullable(),
          uraian: z.string().trim().min(1),
          satuan: z.string().trim().min(1),
          qty: z.coerce.number().positive(),
          hargaSatuan: z.coerce.number().min(0),
        })
      )
      .min(1),
  }),
  z.object({
    action: z.literal('select_winner'),
    rfqId: z.string().uuid(),
    quoteId: z.string().uuid(),
    reason: z.string().trim().min(5, 'Alasan pemilihan pemenang wajib diisi (min 5 karakter).'),
  }),
])

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  try {
    await assertModuleAccess(tenant.id, 'purchase-procurement', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const rows = await tdb.select().from(rfqs).orderBy(desc(rfqs.createdAt)).limit(50)
    const rfqIds = rows.map((r) => r.id)
    const quotes =
      rfqIds.length > 0
        ? await tdb.select().from(rfqQuotes).where(inArray(rfqQuotes.rfqId, rfqIds))
        : []
    const quoteIds = quotes.map((q) => q.id)
    const quoteItems =
      quoteIds.length > 0
        ? await tdb.select().from(rfqQuoteItems).where(inArray(rfqQuoteItems.quoteId, quoteIds))
        : []

    const vendors = await tdb
      .select({
        id: masterVendors.id,
        kode: masterVendors.kode,
        nama: masterVendors.nama,
        status: masterVendors.status,
      })
      .from(masterVendors)
      .where(isNull(masterVendors.deletedAt))

    const approvedPrs = await tdb
      .select()
      .from(purchaseRequests)
      .where(eq(purchaseRequests.status, 'disetujui'))
      .orderBy(desc(purchaseRequests.createdAt))

    const prItems =
      approvedPrs.length > 0
        ? await tdb
            .select()
            .from(purchaseRequestItems)
            .where(inArray(purchaseRequestItems.prId, approvedPrs.map((p) => p.id)))
        : []

    const projRows = await tdb
      .select({ id: projects.id, kode: projects.kode, nama: projects.nama })
      .from(projects)

    const vendorMap = new Map(vendors.map((v) => [v.id, v]))
    const projMap = new Map(projRows.map((p) => [p.id, p]))

    return {
      items: rows.map((r) => ({
        ...r,
        projectName: r.projectId ? projMap.get(r.projectId)?.nama ?? '-' : 'Non-Proyek',
        quotes: quotes
          .filter((q) => q.rfqId === r.id)
          .map((q) => ({
            ...q,
            vendorName: vendorMap.get(q.vendorId)?.nama ?? '-',
            items: quoteItems.filter((qi) => qi.quoteId === q.id),
          })),
      })),
      vendors: vendors.filter((v) => v.status !== 'blacklist'),
      approvedPrs: approvedPrs.map((p) => ({
        ...p,
        lines: prItems.filter((i) => i.prId === p.id),
      })),
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'purchase-procurement',
    action: 'create',
    schema: createRfqSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const nomor = await nextDocumentNumber(client, {
        docType: 'rfq',
        defaultPrefix: 'RFQ',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [created] = await tdb
        .insert(rfqs)
        .values({
          nomor,
          prId: input.prId || null,
          projectId: input.projectId || null,
          judul: input.judul,
          batasPenawaran: new Date(input.batasPenawaran),
          status: 'dikirim',
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      await recordAuditTrail(tdb, {
        tableName: 'rfqs',
        recordId: created.id,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: null,
        newValues: created as unknown as Record<string, unknown>,
      })

      return { item: created }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'purchase-procurement',
    action: 'edit',
    schema: patchRfqSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      const [rfq] = await tdb.select().from(rfqs).where(eq(rfqs.id, input.rfqId)).limit(1)
      if (!rfq) throw new BusinessRuleError('RFQ tidak ditemukan.')

      if (input.action === 'add_quote') {
        const calcItems = input.items.map((it) => {
          const qty = normalizeQty(it.qty)
          const hargaSatuan = normalizeMoney(it.hargaSatuan)
          const subtotal = mulQtyMoney(qty, hargaSatuan)
          return { ...it, qty, hargaSatuan, subtotal }
        })
        const totalPenawaran = sumMoney(calcItems.map((c) => c.subtotal))

        const [quote] = await tdb
          .insert(rfqQuotes)
          .values({
            rfqId: input.rfqId,
            vendorId: input.vendorId,
            terminBayarHari: input.terminBayarHari,
            leadTimeHari: input.leadTimeHari,
            totalPenawaran,
            catatan: input.catatan || null,
          })
          .returning()

        await tdb.insert(rfqQuoteItems).values(
          calcItems.map((c) => ({
            quoteId: quote.id,
            prItemId: c.prItemId || null,
            materialId: c.materialId || null,
            uraian: c.uraian,
            satuan: c.satuan,
            qty: c.qty,
            hargaSatuan: c.hargaSatuan,
            subtotal: c.subtotal,
          }))
        )

        return { quote }
      }

      // select_winner
      const [winnerQuote] = await tdb
        .select()
        .from(rfqQuotes)
        .where(eq(rfqQuotes.id, input.quoteId))
        .limit(1)
      if (!winnerQuote || winnerQuote.rfqId !== rfq.id) {
        throw new BusinessRuleError('Penawaran vendor tidak ditemukan pada RFQ ini.')
      }

      await tdb.update(rfqQuotes).set({ isWinner: false }).where(eq(rfqQuotes.rfqId, rfq.id))
      await tdb.update(rfqQuotes).set({ isWinner: true }).where(eq(rfqQuotes.id, winnerQuote.id))
      await tdb
        .update(rfqQuoteItems)
        .set({ isWinner: true })
        .where(eq(rfqQuoteItems.quoteId, winnerQuote.id))

      const [updated] = await tdb
        .update(rfqs)
        .set({
          status: 'selesai',
          selectedVendorId: winnerQuote.vendorId,
          decisionReason: input.reason,
          updatedAt: new Date(),
          updatedBy: session.userId,
        })
        .where(eq(rfqs.id, rfq.id))
        .returning()

      await recordAuditTrail(tdb, {
        tableName: 'rfqs',
        recordId: rfq.id,
        action: 'UPDATE',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: { status: rfq.status, selectedVendorId: rfq.selectedVendorId },
        newValues: {
          status: 'selesai',
          selectedVendorId: winnerQuote.vendorId,
          decisionReason: input.reason,
        },
      })

      return { item: updated }
    },
  })
}
