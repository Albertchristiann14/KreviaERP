import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, inArray, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  masterMaterials,
  stockMovements,
  stockOpnameItems,
  stockOpnames,
  tenantNotifications,
  tenantProfiles,
  warehouses,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { emitAccountingOutbox } from '@/lib/cost-ledger'
import { mulQtyMoney, normalizeQty, subQty, toNumber } from '@/lib/decimal'
import { assertWarehouseAccess, recordStockMovement } from '@/lib/inventory-calc'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createOpnameSchema = z.object({
  warehouseId: z.string().uuid(),
  catatan: z.string().trim().max(300).optional().nullable(),
  items: z
    .array(
      z.object({
        materialId: z.string().uuid(),
        physicalQty: z.coerce.number().min(0),
        catatan: z.string().trim().max(200).optional().nullable(),
      })
    )
    .min(1),
})

const postOpnameSchema = z.object({
  id: z.string().uuid(),
})

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'inventory', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const rows = await tdb.select().from(stockOpnames).orderBy(desc(stockOpnames.createdAt)).limit(50)
    const ids = rows.map((r) => r.id)
    const items =
      ids.length > 0
        ? await tdb.select().from(stockOpnameItems).where(inArray(stockOpnameItems.opnameId, ids))
        : []
    const whs = await tdb.select().from(warehouses).where(isNull(warehouses.deletedAt))
    const whMap = new Map(whs.map((w) => [w.id, w]))

    return {
      items: rows.map((o) => ({
        ...o,
        warehouseName: whMap.get(o.warehouseId)?.nama ?? '-',
        lines: items.filter((i) => i.opnameId === o.id),
      })),
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'inventory',
    action: 'create',
    schema: createOpnameSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      await assertWarehouseAccess(tdb, session.userId, input.warehouseId)

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const nomor = await nextDocumentNumber(client, {
        docType: 'stock_opname',
        defaultPrefix: 'OPN',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [created] = await tdb
        .insert(stockOpnames)
        .values({
          nomor,
          warehouseId: input.warehouseId,
          catatan: input.catatan || null,
          status: 'diajukan',
          createdBy: session.userId,
        })
        .returning()

      let maxVariancePct = 0
      for (const reqItem of input.items) {
        const [mat] = await tdb
          .select()
          .from(masterMaterials)
          .where(eq(masterMaterials.id, reqItem.materialId))
          .limit(1)
        if (!mat) throw new BusinessRuleError('Material tidak ditemukan.')

        const [latest] = await tdb
          .select()
          .from(stockMovements)
          .where(
            and(
              eq(stockMovements.warehouseId, input.warehouseId),
              eq(stockMovements.materialId, reqItem.materialId)
            )
          )
          .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
          .limit(1)

        const sysQty = latest?.balanceQtyAfter ?? '0.0000'
        const unitCost = latest?.avgCostAfter ?? mat.refPrice
        const physQty = normalizeQty(reqItem.physicalQty)
        const diffQty = subQty(physQty, sysQty)
        const diffValue = mulQtyMoney(diffQty, unitCost)

        if (toNumber(sysQty) > 0) {
          const pct = (Math.abs(toNumber(diffQty)) / toNumber(sysQty)) * 100
          if (pct > maxVariancePct) maxVariancePct = pct
        }

        await tdb.insert(stockOpnameItems).values({
          opnameId: created.id,
          materialId: reqItem.materialId,
          uraian: mat.nama,
          satuan: mat.baseUnit,
          systemQty: sysQty,
          physicalQty: physQty,
          diffQty,
          unitCost,
          diffValue,
          catatan: reqItem.catatan || null,
        })
      }

      if (maxVariancePct >= 10) {
        await tdb.insert(tenantNotifications).values({
          judul: `Selisih opname signifikan (${maxVariancePct.toFixed(1)}%)`,
          pesan: `Stock Opname ${nomor} memiliki selisih fisik >= 10%.`,
          tautan: '/module/inventory/stock-opname',
        })
      }

      const appr = await submitForApproval(tdb, {
        docType: 'OPNAME',
        entityId: created.id,
        docNumber: nomor,
        title: `Stock Opname ${nomor}`,
        amount: '0.00',
        actorId: session.userId,
        actorEmail: session.email,
      })

      const finalStatus = appr.status === 'disetujui' ? 'disetujui' : 'diajukan'
      await tdb
        .update(stockOpnames)
        .set({ status: finalStatus })
        .where(eq(stockOpnames.id, created.id))

      await recordAuditTrail(tdb, {
        tableName: 'stock_opnames',
        recordId: created.id,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: null,
        newValues: { ...created, status: finalStatus } as unknown as Record<string, unknown>,
      })

      return { item: { ...created, status: finalStatus } }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'inventory',
    action: 'edit',
    schema: postOpnameSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const [opname] = await tdb
        .select()
        .from(stockOpnames)
        .where(eq(stockOpnames.id, input.id))
        .limit(1)
      if (!opname) throw new BusinessRuleError('Stock Opname tidak ditemukan.')
      if (opname.status !== 'disetujui') {
        throw new BusinessRuleError('Stock Opname harus berstatus disetujui sebelum diposting.')
      }

      const lines = await tdb
        .select()
        .from(stockOpnameItems)
        .where(eq(stockOpnameItems.opnameId, opname.id))

      for (const line of lines) {
        const diff = toNumber(line.diffQty)
        if (Math.abs(diff) <= 0.00001) continue

        await recordStockMovement(tdb, client, {
          warehouseId: opname.warehouseId,
          materialId: line.materialId,
          movementType: diff > 0 ? 'opname_plus' : 'opname_minus',
          refDocType: 'stock_opname',
          refDocId: opname.id,
          refDocNumber: opname.nomor,
          direction: diff > 0 ? 'in' : 'out',
          qtyInput: Math.abs(diff),
          unitInput: line.satuan,
          unitCostIn: line.unitCost,
          catatan: `Penyesuaian Stock Opname ${opname.nomor}`,
          actorId: session.userId,
        })
      }

      const [posted] = await tdb
        .update(stockOpnames)
        .set({ status: 'posted', postedAt: new Date() })
        .where(eq(stockOpnames.id, opname.id))
        .returning()

      await emitAccountingOutbox(tdb, {
        eventType: 'opname_posted',
        sourceDocType: 'stock_opname',
        sourceDocId: opname.id,
        sourceDocNumber: opname.nomor,
        payload: { warehouseId: opname.warehouseId },
      })

      return { item: posted }
    },
  })
}
