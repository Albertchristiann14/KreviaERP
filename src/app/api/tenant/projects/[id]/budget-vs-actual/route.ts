import { NextRequest, NextResponse } from 'next/server'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { withTenant } from '@/db/tenant-context'
import {
  projectCostEntries,
  purchaseOrderItems,
  purchaseOrders,
  rabDocuments,
  rabItems,
  vendorInvoices,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { addMoney, mulQtyMoney, subMoney, subQty, toNumber } from '@/lib/decimal'
import { getTenantAuthContext } from '@/lib/tenant-server'
import { getProcurementConfig } from '@/lib/vendor-calc'

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  try {
    await assertModuleAccess(tenant.id, 'project-management', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const { id: projectId } = await context.params

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const cfg = await getProcurementConfig(tdb)
    const threshold = toNumber(cfg.budgetAlertThresholdPercent)

    const [activeRab] = await tdb
      .select()
      .from(rabDocuments)
      .where(
        and(
          eq(rabDocuments.projectId, projectId),
          eq(rabDocuments.isActiveBudget, true),
          eq(rabDocuments.status, 'disetujui')
        )
      )
      .limit(1)

    const rItems = activeRab
      ? await tdb
          .select()
          .from(rabItems)
          .where(eq(rabItems.rabId, activeRab.id))
          .orderBy(asc(rabItems.urutan))
      : []

    const activePos = await tdb
      .select()
      .from(purchaseOrders)
      .where(
        and(
          eq(purchaseOrders.projectId, projectId),
          inArray(purchaseOrders.status, ['disetujui', 'dikirim', 'diterima_sebagian'])
        )
      )

    const poIds = activePos.map((p) => p.id)
    const poItems =
      poIds.length > 0
        ? await tdb.select().from(purchaseOrderItems).where(inArray(purchaseOrderItems.poId, poIds))
        : []

    const costEntries = await tdb
      .select()
      .from(projectCostEntries)
      .where(eq(projectCostEntries.projectId, projectId))

    const committedByItem = new Map<string, string>()
    const committedByCat = new Map<string, string>()
    for (const pi of poItems) {
      const remQty = subQty(pi.qtyOrdered, pi.qtyReceived)
      if (toNumber(remQty) <= 0) continue
      const remVal = mulQtyMoney(remQty, pi.hargaSatuan)
      if (pi.rabItemId) {
        committedByItem.set(pi.rabItemId, addMoney(committedByItem.get(pi.rabItemId) ?? '0.00', remVal))
      }
      committedByCat.set(pi.kategoriBiaya, addMoney(committedByCat.get(pi.kategoriBiaya) ?? '0.00', remVal))
    }

    const realByItem = new Map<string, string>()
    const realByCat = new Map<string, string>()
    for (const ce of costEntries) {
      if (ce.rabItemId) {
        realByItem.set(ce.rabItemId, addMoney(realByItem.get(ce.rabItemId) ?? '0.00', ce.jumlah))
      }
      realByCat.set(ce.kategoriBiaya, addMoney(realByCat.get(ce.kategoriBiaya) ?? '0.00', ce.jumlah))
    }

    const items = rItems
      .filter((i) => !i.isSectionHeader)
      .map((i) => {
        const budget = i.jumlah
        const committed = committedByItem.get(i.id) ?? '0.00'
        const realisasi = realByItem.get(i.id) ?? '0.00'
        const terpakai = addMoney(committed, realisasi)
        const sisa = subMoney(budget, terpakai)
        const pct = toNumber(budget) > 0 ? Number(((toNumber(terpakai) / toNumber(budget)) * 100).toFixed(2)) : 0
        const statusAlert =
          pct > 100 ? 'over' : pct >= threshold ? 'warning' : 'normal'

        return {
          id: i.id,
          kode: i.kode,
          uraian: i.uraian,
          kategoriBiaya: i.kategoriBiaya,
          budget: toNumber(budget),
          committed: toNumber(committed),
          realisasi: toNumber(realisasi),
          sisa: toNumber(sisa),
          persenTerpakai: pct,
          statusAlert,
        }
      })

    const categories = ['material', 'upah', 'alat', 'subkon', 'overhead'].map((cat) => {
      const budget = rItems
        .filter((i) => !i.isSectionHeader && i.kategoriBiaya === cat)
        .reduce((acc, i) => addMoney(acc, i.jumlah), '0.00')
      const committed = committedByCat.get(cat) ?? '0.00'
      const realisasi = realByCat.get(cat) ?? '0.00'
      const terpakai = addMoney(committed, realisasi)
      const sisa = subMoney(budget, terpakai)
      const pct = toNumber(budget) > 0 ? Number(((toNumber(terpakai) / toNumber(budget)) * 100).toFixed(2)) : 0
      return {
        kategori: cat.toUpperCase(),
        budget: toNumber(budget),
        committed: toNumber(committed),
        realisasi: toNumber(realisasi),
        sisa: toNumber(sisa),
        persenTerpakai: pct,
      }
    })

    const totalBudget = activeRab ? toNumber(activeRab.subtotalLangsung) : 0
    const totalCommitted = Array.from(committedByCat.values()).reduce((s, v) => s + toNumber(v), 0)
    const totalRealisasi = Array.from(realByCat.values()).reduce((s, v) => s + toNumber(v), 0)

    const billedInvoices = await tdb
      .select({ subtotal: vendorInvoices.subtotal })
      .from(vendorInvoices)
      .where(and(eq(vendorInvoices.projectId, projectId), eq(vendorInvoices.status, 'disetujui')))
    const totalDitagih = billedInvoices.reduce((s, i) => s + toNumber(i.subtotal), 0)

    return {
      hasActiveRab: Boolean(activeRab),
      rabNomor: activeRab?.nomor ?? null,
      summary: {
        budget: totalBudget,
        committed: Number(totalCommitted.toFixed(2)),
        realisasi: Number(totalRealisasi.toFixed(2)),
        ditagih: Number(totalDitagih.toFixed(2)),
        sisa: Number((totalBudget - totalCommitted - totalRealisasi).toFixed(2)),
      },
      categories,
      items,
    }
  })

  return NextResponse.json(data)
}
