import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, ilike, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  budgetExceptions,
  materialRequests,
  projects,
  purchaseRequestItems,
  purchaseRequests,
  tenantProfiles,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { checkProjectBudgetForLines } from '@/lib/budget-control'
import { mulQtyMoney, normalizeMoney, normalizeQty, sumMoney } from '@/lib/decimal'
import { BusinessRuleError, OptimisticLockError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const prCreateSchema = z.object({
  mrId: z.string().uuid().optional().nullable(),
  projectId: z.string().uuid().optional().nullable(),
  isNonProjectOverhead: z.boolean().default(false),
  tanggalDibutuhkan: z.string().min(1),
  catatan: z.string().trim().max(500).optional().nullable(),
  items: z
    .array(
      z.object({
        materialId: z.string().uuid().optional().nullable(),
        rabItemId: z.string().uuid().optional().nullable(),
        kategoriBiaya: z.enum(['material', 'upah', 'alat', 'subkon', 'overhead']).default('material'),
        uraian: z.string().trim().min(1),
        satuan: z.string().trim().min(1),
        qty: z.coerce.number().positive(),
        hargaEstimasi: z.coerce.number().min(0),
      })
    )
    .min(1, 'Minimal harus ada 1 item PR.'),
})

const prPatchSchema = z.discriminatedUnion('action', [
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
    if (q) conds.push(ilike(purchaseRequests.nomor, `%${q}%`))
    if (status) conds.push(eq(purchaseRequests.status, status))
    const whereClause = conds.length > 0 ? and(...conds) : undefined

    const [{ total }] = await tdb
      .select({ total: sql<number>`count(*)::int` })
      .from(purchaseRequests)
      .where(whereClause)

    const rows = await tdb
      .select()
      .from(purchaseRequests)
      .where(whereClause)
      .orderBy(desc(purchaseRequests.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize)

    const prIds = rows.map((r) => r.id)
    const items =
      prIds.length > 0
        ? await tdb
            .select()
            .from(purchaseRequestItems)
            .where(inArray(purchaseRequestItems.prId, prIds))
        : []

    const projectRows = await tdb
      .select({ id: projects.id, kode: projects.kode, nama: projects.nama })
      .from(projects)
      .where(isNull(projects.deletedAt))

    const approvedMrs = await tdb
      .select()
      .from(materialRequests)
      .where(eq(materialRequests.status, 'disetujui'))
      .orderBy(desc(materialRequests.createdAt))
      .limit(30)

    const exceptions = await tdb
      .select()
      .from(budgetExceptions)
      .orderBy(desc(budgetExceptions.createdAt))
      .limit(30)

    const projMap = new Map(projectRows.map((p) => [p.id, p]))

    return {
      items: rows.map((pr) => ({
        ...pr,
        projectName: pr.projectId ? projMap.get(pr.projectId)?.nama ?? '-' : 'Overhead Non-Proyek',
        projectCode: pr.projectId ? projMap.get(pr.projectId)?.kode ?? '-' : 'NON-PRJ',
        lines: items.filter((i) => i.prId === pr.id),
      })),
      pagination: { page, totalPages: Math.max(1, Math.ceil(total / pageSize)), total },
      approvedMrs,
      budgetExceptions: exceptions,
      kpis: {
        totalPr: total,
        waitingApproval: rows.filter((r) => r.status === 'diajukan').length,
        approvedPr: rows.filter((r) => r.status === 'disetujui').length,
      },
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'purchase-procurement',
    action: 'create',
    schema: prCreateSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const calculatedLines = input.items.map((it) => {
        const qty = normalizeQty(it.qty)
        const hargaEstimasi = normalizeMoney(it.hargaEstimasi)
        const subtotal = mulQtyMoney(qty, hargaEstimasi)
        return {
          ...it,
          qty,
          hargaEstimasi,
          subtotal,
        }
      })

      const totalEstimasi = sumMoney(calculatedLines.map((l) => l.subtotal))

      // Cek Budget Control terhadap RAB aktif proyek
      const budgetCheck = await checkProjectBudgetForLines(tdb, {
        projectId: input.projectId ?? null,
        isNonProjectOverhead: input.isNonProjectOverhead,
        lines: calculatedLines.map((l) => ({
          rabItemId: l.rabItemId ?? null,
          kategoriBiaya: l.kategoriBiaya,
          subtotal: l.subtotal,
        })),
      })

      if (!budgetCheck.allowed) {
        return {
          blockedByBudget: true,
          budgetCheck,
        }
      }

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const nomor = await nextDocumentNumber(client, {
        docType: 'pr',
        defaultPrefix: 'PR',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [created] = await tdb
        .insert(purchaseRequests)
        .values({
          nomor,
          mrId: input.mrId || null,
          projectId: input.projectId || null,
          isNonProjectOverhead: input.isNonProjectOverhead,
          tanggalDibutuhkan: new Date(input.tanggalDibutuhkan),
          totalEstimasi,
          status: 'draft',
          catatan: input.catatan || null,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      await tdb.insert(purchaseRequestItems).values(
        calculatedLines.map((l) => ({
          prId: created.id,
          materialId: l.materialId || null,
          rabItemId: l.rabItemId || null,
          kategoriBiaya: l.kategoriBiaya,
          uraian: l.uraian,
          satuan: l.satuan,
          qty: l.qty,
          hargaEstimasi: l.hargaEstimasi,
          subtotal: l.subtotal,
        }))
      )

      await recordAuditTrail(tdb, {
        tableName: 'purchase_requests',
        recordId: created.id,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: null,
        newValues: created as unknown as Record<string, unknown>,
      })

      return { item: created, budgetCheck }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'purchase-procurement',
    action: 'edit',
    schema: prPatchSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      const [existing] = await tdb
        .select()
        .from(purchaseRequests)
        .where(eq(purchaseRequests.id, input.id))
        .limit(1)
      if (!existing) throw new BusinessRuleError('Purchase Request tidak ditemukan.')

      if (input.action === 'cancel') {
        if (existing.status === 'disetujui') {
          throw new BusinessRuleError('PR yang sudah disetujui tidak dapat dibatalkan.')
        }
        const [updated] = await tdb
          .update(purchaseRequests)
          .set({
            status: 'dibatalkan',
            cancelReason: input.reason,
            version: sql`${purchaseRequests.version} + 1`,
            updatedAt: new Date(),
            updatedBy: session.userId,
          })
          .where(and(eq(purchaseRequests.id, input.id), eq(purchaseRequests.version, input.version)))
          .returning()
        if (!updated) throw new OptimisticLockError()

        await recordAuditTrail(tdb, {
          tableName: 'purchase_requests',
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
        throw new BusinessRuleError('Hanya PR draft/dikembalikan yang dapat diajukan.')
      }

      const items = await tdb
        .select()
        .from(purchaseRequestItems)
        .where(eq(purchaseRequestItems.prId, existing.id))

      const budgetCheck = await checkProjectBudgetForLines(tdb, {
        projectId: existing.projectId,
        isNonProjectOverhead: existing.isNonProjectOverhead,
        refDocId: existing.id,
        emitAlerts: true,
        lines: items.map((l) => ({
          rabItemId: l.rabItemId,
          kategoriBiaya: l.kategoriBiaya,
          subtotal: l.subtotal,
        })),
      })

      if (!budgetCheck.allowed) {
        throw new BusinessRuleError(budgetCheck.blockedReason ?? 'Pengajuan PR melebihi budget RAB.')
      }

      const appr = await submitForApproval(tdb, {
        docType: 'PR',
        entityId: existing.id,
        docNumber: existing.nomor,
        title: `Purchase Request ${existing.nomor}`,
        amount: existing.totalEstimasi,
        actorId: session.userId,
        actorEmail: session.email,
      })

      const nextStatus = appr.status === 'disetujui' ? 'disetujui' : 'diajukan'
      const [updated] = await tdb
        .update(purchaseRequests)
        .set({
          status: nextStatus,
          lockedAt: nextStatus === 'disetujui' ? new Date() : null,
          version: sql`${purchaseRequests.version} + 1`,
          updatedAt: new Date(),
          updatedBy: session.userId,
        })
        .where(and(eq(purchaseRequests.id, input.id), eq(purchaseRequests.version, input.version)))
        .returning()
      if (!updated) throw new OptimisticLockError()

      return { item: updated, budgetCheck }
    },
  })
}
