import { NextRequest, NextResponse } from 'next/server'
import { and, asc, desc, eq, ilike, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  masterMaterials,
  materialRequestItems,
  materialRequests,
  projects,
  rabDocuments,
  rabItems,
  tenantProfiles,
  warehouses,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { normalizeQty } from '@/lib/decimal'
import { BusinessRuleError, OptimisticLockError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const mrCreateSchema = z.object({
  projectId: z.string().uuid(),
  warehouseId: z.string().uuid().optional().nullable(),
  tanggalDibutuhkan: z.string().min(1),
  lokasiKirim: z.string().trim().min(2, 'Lokasi pengiriman wajib diisi.'),
  catatan: z.string().trim().max(500).optional().nullable(),
  submitImmediately: z.boolean().optional(),
  items: z
    .array(
      z.object({
        materialId: z.string().uuid().optional().nullable(),
        wbsItemId: z.string().uuid().optional().nullable(),
        rabItemId: z.string().uuid().optional().nullable(),
        uraian: z.string().trim().min(1),
        satuan: z.string().trim().min(1),
        qty: z.coerce.number().positive(),
        catatan: z.string().trim().max(200).optional().nullable(),
      })
    )
    .min(1, 'Minimal harus ada 1 item material.'),
})

const mrPatchSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('submit'),
    id: z.string().uuid(),
    version: z.number().int().positive(),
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
    if (q) conds.push(ilike(materialRequests.nomor, `%${q}%`))
    if (status) conds.push(eq(materialRequests.status, status))
    const whereClause = conds.length > 0 ? and(...conds) : undefined

    const [{ total }] = await tdb
      .select({ total: sql<number>`count(*)::int` })
      .from(materialRequests)
      .where(whereClause)

    const rows = await tdb
      .select()
      .from(materialRequests)
      .where(whereClause)
      .orderBy(desc(materialRequests.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize)

    const mrIds = rows.map((r) => r.id)
    const items =
      mrIds.length > 0
        ? await tdb
            .select()
            .from(materialRequestItems)
            .where(inArray(materialRequestItems.mrId, mrIds))
        : []

    const projectRows = await tdb
      .select({ id: projects.id, kode: projects.kode, nama: projects.nama, lokasi: projects.lokasi })
      .from(projects)
      .where(isNull(projects.deletedAt))
      .orderBy(asc(projects.kode))

    const whRows = await tdb
      .select({ id: warehouses.id, kode: warehouses.kode, nama: warehouses.nama })
      .from(warehouses)
      .where(isNull(warehouses.deletedAt))

    const matRows = await tdb
      .select({
        id: masterMaterials.id,
        kode: masterMaterials.kode,
        nama: masterMaterials.nama,
        baseUnit: masterMaterials.baseUnit,
        refPrice: masterMaterials.refPrice,
      })
      .from(masterMaterials)
      .where(isNull(masterMaterials.deletedAt))
      .orderBy(asc(masterMaterials.kode))

    const activeRabs = await tdb
      .select({ id: rabDocuments.id, projectId: rabDocuments.projectId })
      .from(rabDocuments)
      .where(and(eq(rabDocuments.isActiveBudget, true), eq(rabDocuments.status, 'disetujui')))

    const rabItemsRows =
      activeRabs.length > 0
        ? await tdb
            .select({
              id: rabItems.id,
              rabId: rabItems.rabId,
              wbsItemId: rabItems.wbsItemId,
              kode: rabItems.kode,
              uraian: rabItems.uraian,
              satuan: rabItems.satuan,
              kategoriBiaya: rabItems.kategoriBiaya,
              hargaSatuan: rabItems.hargaSatuan,
              jumlah: rabItems.jumlah,
              isSectionHeader: rabItems.isSectionHeader,
            })
            .from(rabItems)
            .where(inArray(rabItems.rabId, activeRabs.map((r) => r.id)))
        : []

    const projMap = new Map(projectRows.map((p) => [p.id, p]))
    const activeRabByProj = new Map(activeRabs.map((r) => [r.projectId, r.id]))

    return {
      items: rows.map((mr) => ({
        ...mr,
        projectName: projMap.get(mr.projectId)?.nama ?? '-',
        projectCode: projMap.get(mr.projectId)?.kode ?? '-',
        lines: items.filter((i) => i.mrId === mr.id),
      })),
      pagination: { page, totalPages: Math.max(1, Math.ceil(total / pageSize)), total },
      projects: projectRows.map((p) => ({
        ...p,
        activeRabId: activeRabByProj.get(p.id) ?? null,
      })),
      warehouses: whRows,
      materials: matRows,
      rabItems: rabItemsRows.filter((i) => !i.isSectionHeader),
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'purchase-procurement',
    action: 'create',
    schema: mrCreateSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const nomor = await nextDocumentNumber(client, {
        docType: 'mr',
        defaultPrefix: 'MR',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [created] = await tdb
        .insert(materialRequests)
        .values({
          nomor,
          projectId: input.projectId,
          warehouseId: input.warehouseId || null,
          tanggalDibutuhkan: new Date(input.tanggalDibutuhkan),
          lokasiKirim: input.lokasiKirim,
          status: 'draft',
          catatan: input.catatan || null,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      await tdb.insert(materialRequestItems).values(
        input.items.map((it) => ({
          mrId: created.id,
          materialId: it.materialId || null,
          wbsItemId: it.wbsItemId || null,
          rabItemId: it.rabItemId || null,
          uraian: it.uraian,
          satuan: it.satuan,
          qty: normalizeQty(it.qty),
          catatan: it.catatan || null,
        }))
      )

      let finalStatus = 'draft'
      if (input.submitImmediately) {
        const appr = await submitForApproval(tdb, {
          docType: 'MR',
          entityId: created.id,
          docNumber: nomor,
          title: `Material Request ${nomor}`,
          amount: '0.00',
          actorId: session.userId,
          actorEmail: session.email,
        })
        finalStatus = appr.status === 'disetujui' ? 'disetujui' : 'diajukan'
        await tdb
          .update(materialRequests)
          .set({ status: finalStatus })
          .where(eq(materialRequests.id, created.id))
      }

      await recordAuditTrail(tdb, {
        tableName: 'material_requests',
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
    moduleSlug: 'purchase-procurement',
    action: 'edit',
    schema: mrPatchSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      const [existing] = await tdb
        .select()
        .from(materialRequests)
        .where(eq(materialRequests.id, input.id))
        .limit(1)
      if (!existing) throw new BusinessRuleError('Material Request tidak ditemukan.')

      if (input.action === 'cancel') {
        const [updated] = await tdb
          .update(materialRequests)
          .set({
            status: 'dibatalkan',
            cancelReason: input.reason,
            version: sql`${materialRequests.version} + 1`,
            updatedAt: new Date(),
            updatedBy: session.userId,
          })
          .where(and(eq(materialRequests.id, input.id), eq(materialRequests.version, input.version)))
          .returning()
        if (!updated) throw new OptimisticLockError()

        await recordAuditTrail(tdb, {
          tableName: 'material_requests',
          recordId: input.id,
          action: 'UPDATE',
          actorId: session.userId,
          actorEmail: session.email,
          oldValues: existing as unknown as Record<string, unknown>,
          newValues: updated as unknown as Record<string, unknown>,
        })
        return { item: updated }
      }

      if (existing.status !== 'draft' && existing.status !== 'dikembalikan') {
        throw new BusinessRuleError('Hanya MR berstatus draft/dikembalikan yang dapat diajukan.')
      }

      const appr = await submitForApproval(tdb, {
        docType: 'MR',
        entityId: existing.id,
        docNumber: existing.nomor,
        title: `Material Request ${existing.nomor}`,
        amount: '0.00',
        actorId: session.userId,
        actorEmail: session.email,
      })

      const nextStatus = appr.status === 'disetujui' ? 'disetujui' : 'diajukan'
      const [updated] = await tdb
        .update(materialRequests)
        .set({
          status: nextStatus,
          version: sql`${materialRequests.version} + 1`,
          updatedAt: new Date(),
          updatedBy: session.userId,
        })
        .where(and(eq(materialRequests.id, input.id), eq(materialRequests.version, input.version)))
        .returning()
      if (!updated) throw new OptimisticLockError()

      return { item: updated }
    },
  })
}
