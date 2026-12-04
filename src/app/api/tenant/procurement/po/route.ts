import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, ilike, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  masterTaxes,
  masterVendors,
  projects,
  purchaseOrderItems,
  purchaseOrders,
  tenantProfiles,
  vendorLegalDocs,
  warehouses,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { checkProjectBudgetForLines } from '@/lib/budget-control'
import { addMoney, normalizeMoney, normalizeQty, toNumber } from '@/lib/decimal'
import { BusinessRuleError, OptimisticLockError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { calculatePoTotals, validateVendorForPo } from '@/lib/po-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'
import { computeLegalDocStatus, getProcurementConfig } from '@/lib/vendor-calc'

const poItemSchema = z.object({
  materialId: z.string().uuid().optional().nullable(),
  rabItemId: z.string().uuid().optional().nullable(),
  kategoriBiaya: z.enum(['material', 'upah', 'alat', 'subkon', 'overhead']).default('material'),
  uraian: z.string().trim().min(1),
  satuan: z.string().trim().min(1),
  qtyOrdered: z.coerce.number().positive(),
  hargaSatuan: z.coerce.number().min(0),
})

const createPoSchema = z.object({
  prId: z.string().uuid().optional().nullable(),
  rfqId: z.string().uuid().optional().nullable(),
  vendorId: z.string().uuid(),
  projectId: z.string().uuid().optional().nullable(),
  warehouseId: z.string().uuid().optional().nullable(),
  isDirectToProject: z.boolean().default(false),
  alamatKirim: z.string().trim().min(2, 'Alamat kirim wajib diisi.'),
  tanggalKirimJanji: z.string().min(1),
  terminBayarHari: z.coerce.number().int().min(0).max(365).default(30),
  taxId: z.string().uuid().optional().nullable(),
  ppnPercent: z.coerce.number().min(0).max(100).default(0),
  pphPercent: z.coerce.number().min(0).max(100).default(0),
  diskon: z.coerce.number().min(0).default(0),
  ongkosKirim: z.coerce.number().min(0).default(0),
  catatan: z.string().trim().max(500).optional().nullable(),
  syarat: z.string().trim().max(500).optional().nullable(),
  items: z.array(poItemSchema).min(1, 'Minimal 1 baris item PO.'),
})

const patchPoSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('edit'),
    id: z.string().uuid(),
    version: z.number().int().positive(),
    alamatKirim: z.string().trim().min(2),
    tanggalKirimJanji: z.string().min(1),
    diskon: z.coerce.number().min(0).default(0),
    ongkosKirim: z.coerce.number().min(0).default(0),
    ppnPercent: z.coerce.number().min(0).max(100).default(0),
    pphPercent: z.coerce.number().min(0).max(100).default(0),
    items: z.array(poItemSchema).min(1),
  }),
  z.object({
    action: z.literal('submit'),
    id: z.string().uuid(),
    version: z.number().int().positive(),
  }),
  z.object({
    action: z.literal('send'),
    id: z.string().uuid(),
    version: z.number().int().positive(),
  }),
  z.object({
    action: z.literal('revise'),
    id: z.string().uuid(),
    reason: z.string().trim().min(5, 'Alasan revisi PO wajib diisi.'),
    items: z.array(poItemSchema).min(1),
  }),
  z.object({
    action: z.literal('cancel'),
    id: z.string().uuid(),
    version: z.number().int().positive(),
    reason: z.string().trim().min(3, 'Alasan pembatalan wajib diisi.'),
  }),
])

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  try {
    await assertModuleAccess(tenant.id, 'purchase-procurement', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const sp = req.nextUrl.searchParams
  const q = sp.get('q')?.trim() ?? ''
  const status = sp.get('status')?.trim() ?? ''
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1)
  const pageSize = 15

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const conds = []
    if (q) conds.push(ilike(purchaseOrders.nomor, `%${q}%`))
    if (status) conds.push(eq(purchaseOrders.status, status))
    const whereClause = conds.length > 0 ? and(...conds) : undefined

    const [{ total }] = await tdb
      .select({ total: sql<number>`count(*)::int` })
      .from(purchaseOrders)
      .where(whereClause)

    const rows = await tdb
      .select()
      .from(purchaseOrders)
      .where(whereClause)
      .orderBy(desc(purchaseOrders.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize)

    const poIds = rows.map((r) => r.id)
    const poItems =
      poIds.length > 0
        ? await tdb
            .select()
            .from(purchaseOrderItems)
            .where(inArray(purchaseOrderItems.poId, poIds))
        : []

    const allPos = await tdb.select().from(purchaseOrders)
    const allPoItems = await tdb.select().from(purchaseOrderItems)

    const vendors = await tdb
      .select()
      .from(masterVendors)
      .where(isNull(masterVendors.deletedAt))

    const taxes = await tdb
      .select()
      .from(masterTaxes)
      .where(and(eq(masterTaxes.isActive, true), isNull(masterTaxes.deletedAt)))

    const projRows = await tdb
      .select({ id: projects.id, kode: projects.kode, nama: projects.nama, lokasi: projects.lokasi })
      .from(projects)
      .where(isNull(projects.deletedAt))

    const whRows = await tdb
      .select({ id: warehouses.id, kode: warehouses.kode, nama: warehouses.nama })
      .from(warehouses)
      .where(isNull(warehouses.deletedAt))

    const vendorMap = new Map(vendors.map((v) => [v.id, v]))
    const projMap = new Map(projRows.map((p) => [p.id, p]))
    const whMap = new Map(whRows.map((w) => [w.id, w]))

    const now = new Date()
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1)
    let monthCommitment = '0.00'
    let latePoCount = 0
    const byCategory = new Map<string, string>()

    for (const po of allPos) {
      const isActivePo = ['disetujui', 'dikirim', 'diterima_sebagian'].includes(po.status)
      if (isActivePo && po.createdAt >= startOfMonth) {
        monthCommitment = addMoney(monthCommitment, po.grandTotal)
      }
      if (isActivePo && po.tanggalKirimJanji < now) {
        latePoCount += 1
      }
    }

    for (const item of allPoItems) {
      byCategory.set(
        item.kategoriBiaya,
        addMoney(byCategory.get(item.kategoriBiaya) ?? '0.00', item.subtotal)
      )
    }

    return {
      items: rows.map((po) => ({
        ...po,
        vendorName: vendorMap.get(po.vendorId)?.nama ?? '-',
        vendorCode: vendorMap.get(po.vendorId)?.kode ?? '-',
        projectName: po.projectId ? projMap.get(po.projectId)?.nama ?? '-' : 'Non-Proyek',
        warehouseName: po.warehouseId ? whMap.get(po.warehouseId)?.nama ?? '-' : 'Direct Site',
        lines: poItems.filter((i) => i.poId === po.id),
      })),
      pagination: { page, totalPages: Math.max(1, Math.ceil(total / pageSize)), total },
      kpis: {
        activePoCount: allPos.filter((p) =>
          ['disetujui', 'dikirim', 'diterima_sebagian'].includes(p.status)
        ).length,
        monthCommitment: toNumber(monthCommitment),
        latePoCount,
      },
      chartByCategory: Array.from(byCategory.entries()).map(([name, totalVal]) => ({
        name: name.toUpperCase(),
        nilai: toNumber(totalVal),
      })),
      vendors,
      taxes,
      projects: projRows,
      warehouses: whRows,
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'purchase-procurement',
    action: 'create',
    schema: createPoSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const [vendor] = await tdb
        .select()
        .from(masterVendors)
        .where(and(eq(masterVendors.id, input.vendorId), isNull(masterVendors.deletedAt)))
        .limit(1)
      if (!vendor) throw new BusinessRuleError('Vendor tidak ditemukan.')

      const docs = await tdb
        .select()
        .from(vendorLegalDocs)
        .where(eq(vendorLegalDocs.vendorId, vendor.id))
      const hasExpired = docs.some((d) => computeLegalDocStatus(d.expiresAt).status === 'kedaluwarsa')
      const procCfg = await getProcurementConfig(tdb)

      const vendorCheck = validateVendorForPo({
        vendorStatus: vendor.status,
        hasExpiredLegalDoc: hasExpired,
        vendorBlockPolicy: procCfg.vendorBlockPolicy,
      })
      if (!vendorCheck.allowed) {
        throw new BusinessRuleError(vendorCheck.error ?? 'Vendor tidak dapat dipilih.')
      }

      // Ambil tarif pajak dari master_taxes jika taxId diberikan
      let ppnPct = input.ppnPercent
      let pphPct = input.pphPercent
      if (input.taxId) {
        const [tax] = await tdb
          .select()
          .from(masterTaxes)
          .where(eq(masterTaxes.id, input.taxId))
          .limit(1)
        if (tax) {
          if (tax.jenis.toUpperCase() === 'PPN') ppnPct = toNumber(tax.ratePercent)
          if (tax.jenis.toUpperCase() === 'PPH') pphPct = toNumber(tax.ratePercent)
        }
      }

      const totals = calculatePoTotals({
        items: input.items,
        diskon: input.diskon,
        ongkosKirim: input.ongkosKirim,
        ppnPercent: ppnPct,
        pphPercent: pphPct,
      })

      // Cek Budget Control
      const budgetCheck = await checkProjectBudgetForLines(tdb, {
        projectId: input.projectId ?? null,
        isNonProjectOverhead: !input.projectId,
        lines: input.items.map((it, idx) => ({
          rabItemId: it.rabItemId ?? null,
          kategoriBiaya: it.kategoriBiaya,
          subtotal: totals.itemSubtotals[idx],
        })),
      })
      if (!budgetCheck.allowed) {
        throw new BusinessRuleError(budgetCheck.blockedReason ?? 'PO melebihi budget RAB.')
      }

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const nomor = await nextDocumentNumber(client, {
        docType: 'po',
        defaultPrefix: 'PO',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [created] = await tdb
        .insert(purchaseOrders)
        .values({
          nomor,
          versionNumber: 1,
          prId: input.prId || null,
          rfqId: input.rfqId || null,
          vendorId: input.vendorId,
          projectId: input.projectId || null,
          warehouseId: input.isDirectToProject ? null : input.warehouseId || null,
          isDirectToProject: input.isDirectToProject,
          alamatKirim: input.alamatKirim,
          tanggalKirimJanji: new Date(input.tanggalKirimJanji),
          terminBayarHari: input.terminBayarHari,
          taxId: input.taxId || null,
          ppnPercent: ppnPct.toFixed(4),
          pphPercent: pphPct.toFixed(4),
          diskon: normalizeMoney(input.diskon),
          ongkosKirim: normalizeMoney(input.ongkosKirim),
          subtotal: totals.subtotal,
          nilaiPpn: totals.nilaiPpn,
          nilaiPph: totals.nilaiPph,
          grandTotal: totals.grandTotal,
          status: 'draft',
          catatan: input.catatan || null,
          syarat: input.syarat || null,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      await tdb.insert(purchaseOrderItems).values(
        input.items.map((it, idx) => ({
          poId: created.id,
          materialId: it.materialId || null,
          rabItemId: it.rabItemId || null,
          kategoriBiaya: it.kategoriBiaya,
          uraian: it.uraian,
          satuan: it.satuan,
          qtyOrdered: normalizeQty(it.qtyOrdered),
          qtyReceived: '0.0000',
          hargaSatuan: normalizeMoney(it.hargaSatuan),
          subtotal: totals.itemSubtotals[idx],
        }))
      )

      await recordAuditTrail(tdb, {
        tableName: 'purchase_orders',
        recordId: created.id,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: null,
        newValues: created as unknown as Record<string, unknown>,
      })

      return { item: created, vendorWarning: vendorCheck.warning, budgetCheck }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'purchase-procurement',
    action: 'edit',
    schema: patchPoSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      const [existing] = await tdb
        .select()
        .from(purchaseOrders)
        .where(eq(purchaseOrders.id, input.id))
        .limit(1)
      if (!existing) throw new BusinessRuleError('Purchase Order tidak ditemukan.')

      if (input.action === 'edit') {
        if (existing.lockedAt || (existing.status !== 'draft' && existing.status !== 'dikembalikan')) {
          throw new BusinessRuleError(
            'PO yang sudah disetujui/terkunci tidak dapat diedit langsung. Gunakan Revisi PO.'
          )
        }
        const totals = calculatePoTotals({
          items: input.items,
          diskon: input.diskon,
          ongkosKirim: input.ongkosKirim,
          ppnPercent: input.ppnPercent,
          pphPercent: input.pphPercent,
        })

        const [updated] = await tdb
          .update(purchaseOrders)
          .set({
            alamatKirim: input.alamatKirim,
            tanggalKirimJanji: new Date(input.tanggalKirimJanji),
            diskon: normalizeMoney(input.diskon),
            ongkosKirim: normalizeMoney(input.ongkosKirim),
            ppnPercent: input.ppnPercent.toFixed(4),
            pphPercent: input.pphPercent.toFixed(4),
            subtotal: totals.subtotal,
            nilaiPpn: totals.nilaiPpn,
            nilaiPph: totals.nilaiPph,
            grandTotal: totals.grandTotal,
            version: sql`${purchaseOrders.version} + 1`,
            updatedAt: new Date(),
            updatedBy: session.userId,
          })
          .where(and(eq(purchaseOrders.id, input.id), eq(purchaseOrders.version, input.version)))
          .returning()
        if (!updated) throw new OptimisticLockError()

        await tdb.delete(purchaseOrderItems).where(eq(purchaseOrderItems.poId, input.id))
        await tdb.insert(purchaseOrderItems).values(
          input.items.map((it, idx) => ({
            poId: input.id,
            materialId: it.materialId || null,
            rabItemId: it.rabItemId || null,
            kategoriBiaya: it.kategoriBiaya,
            uraian: it.uraian,
            satuan: it.satuan,
            qtyOrdered: normalizeQty(it.qtyOrdered),
            qtyReceived: '0.0000',
            hargaSatuan: normalizeMoney(it.hargaSatuan),
            subtotal: totals.itemSubtotals[idx],
          }))
        )
        return { item: updated }
      }

      if (input.action === 'submit') {
        if (existing.status !== 'draft' && existing.status !== 'dikembalikan') {
          throw new BusinessRuleError('Hanya PO draft yang dapat diajukan.')
        }
        const appr = await submitForApproval(tdb, {
          docType: 'PO',
          entityId: existing.id,
          docNumber: existing.nomor,
          title: `Purchase Order ${existing.nomor}`,
          amount: existing.grandTotal,
          actorId: session.userId,
          actorEmail: session.email,
        })
        const nextStatus = appr.status === 'disetujui' ? 'disetujui' : 'diajukan'
        const [updated] = await tdb
          .update(purchaseOrders)
          .set({
            status: nextStatus,
            lockedAt: nextStatus === 'disetujui' ? new Date() : null,
            version: sql`${purchaseOrders.version} + 1`,
            updatedAt: new Date(),
            updatedBy: session.userId,
          })
          .where(and(eq(purchaseOrders.id, input.id), eq(purchaseOrders.version, input.version)))
          .returning()
        if (!updated) throw new OptimisticLockError()
        return { item: updated }
      }

      if (input.action === 'send') {
        if (existing.status !== 'disetujui') {
          throw new BusinessRuleError('Hanya PO yang sudah disetujui yang dapat dikirim ke vendor.')
        }
        const [updated] = await tdb
          .update(purchaseOrders)
          .set({
            status: 'dikirim',
            version: sql`${purchaseOrders.version} + 1`,
            updatedAt: new Date(),
            updatedBy: session.userId,
          })
          .where(and(eq(purchaseOrders.id, input.id), eq(purchaseOrders.version, input.version)))
          .returning()
        if (!updated) throw new OptimisticLockError()
        return { item: updated }
      }

      if (input.action === 'revise') {
        const totals = calculatePoTotals({
          items: input.items,
          diskon: existing.diskon,
          ongkosKirim: existing.ongkosKirim,
          ppnPercent: existing.ppnPercent,
          pphPercent: existing.pphPercent,
        })
        const nextVerNum = existing.versionNumber + 1
        const rootId = existing.rootPoId ?? existing.id
        const revNomor = `${existing.nomor.replace(/-R\d+$/, '')}-R${nextVerNum}`

        const [revised] = await tdb
          .insert(purchaseOrders)
          .values({
            nomor: revNomor,
            rootPoId: rootId,
            versionNumber: nextVerNum,
            prId: existing.prId,
            rfqId: existing.rfqId,
            vendorId: existing.vendorId,
            projectId: existing.projectId,
            warehouseId: existing.warehouseId,
            isDirectToProject: existing.isDirectToProject,
            alamatKirim: existing.alamatKirim,
            tanggalKirimJanji: existing.tanggalKirimJanji,
            terminBayarHari: existing.terminBayarHari,
            taxId: existing.taxId,
            ppnPercent: existing.ppnPercent,
            pphPercent: existing.pphPercent,
            diskon: existing.diskon,
            ongkosKirim: existing.ongkosKirim,
            subtotal: totals.subtotal,
            nilaiPpn: totals.nilaiPpn,
            nilaiPph: totals.nilaiPph,
            grandTotal: totals.grandTotal,
            status: 'diajukan',
            revisionReason: input.reason,
            createdBy: session.userId,
            updatedBy: session.userId,
          })
          .returning()

        await tdb.insert(purchaseOrderItems).values(
          input.items.map((it, idx) => ({
            poId: revised.id,
            materialId: it.materialId || null,
            rabItemId: it.rabItemId || null,
            kategoriBiaya: it.kategoriBiaya,
            uraian: it.uraian,
            satuan: it.satuan,
            qtyOrdered: normalizeQty(it.qtyOrdered),
            qtyReceived: '0.0000',
            hargaSatuan: normalizeMoney(it.hargaSatuan),
            subtotal: totals.itemSubtotals[idx],
          }))
        )

        const appr = await submitForApproval(tdb, {
          docType: 'PO_REVISION',
          entityId: revised.id,
          docNumber: revNomor,
          title: `Revisi PO ${revNomor}: ${input.reason}`,
          amount: revised.grandTotal,
          actorId: session.userId,
          actorEmail: session.email,
        })
        if (appr.status === 'disetujui') {
          await tdb
            .update(purchaseOrders)
            .set({ status: 'disetujui', lockedAt: new Date() })
            .where(eq(purchaseOrders.id, revised.id))
        }

        await recordAuditTrail(tdb, {
          tableName: 'purchase_orders',
          recordId: revised.id,
          action: 'INSERT',
          actorId: session.userId,
          actorEmail: session.email,
          oldValues: { previousPoId: existing.id },
          newValues: revised as unknown as Record<string, unknown>,
        })
        return { item: revised }
      }

      // cancel
      const [updated] = await tdb
        .update(purchaseOrders)
        .set({
          status: 'dibatalkan',
          cancelReason: input.reason,
          version: sql`${purchaseOrders.version} + 1`,
          updatedAt: new Date(),
          updatedBy: session.userId,
        })
        .where(and(eq(purchaseOrders.id, input.id), eq(purchaseOrders.version, input.version)))
        .returning()
      if (!updated) throw new OptimisticLockError()

      await recordAuditTrail(tdb, {
        tableName: 'purchase_orders',
        recordId: input.id,
        action: 'UPDATE',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: existing as unknown as Record<string, unknown>,
        newValues: updated as unknown as Record<string, unknown>,
      })
      return { item: updated }
    },
  })
}
