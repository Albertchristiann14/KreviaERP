import { NextRequest, NextResponse } from 'next/server'
import { desc, eq, inArray, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  masterMaterials,
  materialIssueItems,
  materialIssues,
  projects,
  tenantProfiles,
  warehouses,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { emitAccountingOutbox, recordProjectCostEntry } from '@/lib/cost-ledger'
import { normalizeQty, sumMoney } from '@/lib/decimal'
import { assertWarehouseAccess, recordStockMovement } from '@/lib/inventory-calc'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createIssueSchema = z.object({
  warehouseId: z.string().uuid(),
  projectId: z.string().uuid(),
  wbsItemId: z.string().uuid().optional().nullable(),
  rabItemId: z.string().uuid().optional().nullable(),
  tanggalKeluar: z.string().optional(),
  catatan: z.string().trim().max(500).optional().nullable(),
  items: z
    .array(
      z.object({
        materialId: z.string().uuid(),
        rabItemId: z.string().uuid().optional().nullable(),
        qty: z.coerce.number().positive(),
        unitInput: z.string().trim().optional(),
      })
    )
    .min(1),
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
    const rows = await tdb.select().from(materialIssues).orderBy(desc(materialIssues.createdAt)).limit(50)
    const ids = rows.map((r) => r.id)
    const items =
      ids.length > 0
        ? await tdb.select().from(materialIssueItems).where(inArray(materialIssueItems.issueId, ids))
        : []
    const projs = await tdb.select({ id: projects.id, kode: projects.kode, nama: projects.nama }).from(projects).where(isNull(projects.deletedAt))
    const whs = await tdb.select().from(warehouses).where(isNull(warehouses.deletedAt))
    const projMap = new Map(projs.map((p) => [p.id, p]))
    const whMap = new Map(whs.map((w) => [w.id, w]))

    return {
      items: rows.map((r) => ({
        ...r,
        projectName: projMap.get(r.projectId)?.nama ?? '-',
        warehouseName: whMap.get(r.warehouseId)?.nama ?? '-',
        lines: items.filter((i) => i.issueId === r.id),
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
    schema: createIssueSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      await assertWarehouseAccess(tdb, session.userId, input.warehouseId)

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const nomor = await nextDocumentNumber(client, {
        docType: 'pemakaian_material',
        defaultPrefix: 'PMK',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [created] = await tdb
        .insert(materialIssues)
        .values({
          nomor,
          warehouseId: input.warehouseId,
          projectId: input.projectId,
          wbsItemId: input.wbsItemId || null,
          rabItemId: input.rabItemId || null,
          tanggalKeluar: input.tanggalKeluar ? new Date(input.tanggalKeluar) : new Date(),
          catatan: input.catatan || null,
          status: 'posted',
          postedAt: new Date(),
          createdBy: session.userId,
        })
        .returning()

      const costTotals: string[] = []
      for (const reqItem of input.items) {
        const [mat] = await tdb
          .select()
          .from(masterMaterials)
          .where(eq(masterMaterials.id, reqItem.materialId))
          .limit(1)
        if (!mat) throw new BusinessRuleError('Material tidak ditemukan.')

        const unitInput = reqItem.unitInput || mat.baseUnit
        const moved = await recordStockMovement(tdb, client, {
          warehouseId: input.warehouseId,
          materialId: reqItem.materialId,
          movementType: 'pemakaian',
          refDocType: 'material_issue',
          refDocId: created.id,
          refDocNumber: nomor,
          direction: 'out',
          qtyInput: reqItem.qty,
          unitInput,
          catatan: input.catatan ?? 'Pemakaian material proyek',
          actorId: session.userId,
        })

        costTotals.push(moved.totalCost)
        await tdb.insert(materialIssueItems).values({
          issueId: created.id,
          materialId: reqItem.materialId,
          rabItemId: reqItem.rabItemId ?? input.rabItemId ?? null,
          uraian: mat.nama,
          satuan: unitInput,
          qty: normalizeQty(reqItem.qty),
          unitCost: moved.unitCost,
          totalCost: moved.totalCost,
        })

        await recordProjectCostEntry(tdb, {
          projectId: input.projectId,
          rabItemId: reqItem.rabItemId ?? input.rabItemId ?? null,
          kategoriBiaya: 'material',
          sourceType: 'pemakaian',
          sourceId: created.id,
          sourceNumber: nomor,
          jumlah: moved.totalCost,
          tanggal: created.tanggalKeluar,
          catatan: `Pemakaian ${mat.nama} (${nomor})`,
          actorId: session.userId,
        })
      }

      const totalNilai = sumMoney(costTotals)
      const [updated] = await tdb
        .update(materialIssues)
        .set({ totalNilai })
        .where(eq(materialIssues.id, created.id))
        .returning()

      await emitAccountingOutbox(tdb, {
        eventType: 'material_issue_posted',
        sourceDocType: 'material_issue',
        sourceDocId: created.id,
        sourceDocNumber: nomor,
        payload: { projectId: input.projectId, totalNilai },
      })

      await recordAuditTrail(tdb, {
        tableName: 'material_issues',
        recordId: created.id,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: null,
        newValues: updated as unknown as Record<string, unknown>,
      })

      return { item: updated }
    },
  })
}
