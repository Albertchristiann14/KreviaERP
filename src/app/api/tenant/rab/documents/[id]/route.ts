import { asc, eq, isNull } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  ahspItems,
  projects,
  rabDocuments,
  rabItems,
  wbsItems,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import {
  BusinessRuleError,
  executeTenantMutation,
  OptimisticLockError,
} from '@/lib/mutate'
import { calculateRabTotals, compareRabVersions } from '@/lib/rab-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }
  try {
    await assertModuleAccess(tenant.id, 'rab-estimasi-biaya', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const compareWithId = request.nextUrl.searchParams.get('compareWith')

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [doc] = await tdb
      .select()
      .from(rabDocuments)
      .where(eq(rabDocuments.id, id))
      .limit(1)
    if (!doc) return null

    const [items, project, wbs, ahsp, siblingVersions] = await Promise.all([
      tdb.select().from(rabItems).where(eq(rabItems.rabId, id)).orderBy(asc(rabItems.urutan)),
      tdb.select().from(projects).where(eq(projects.id, doc.projectId)).limit(1),
      tdb.select().from(wbsItems).where(eq(wbsItems.projectId, doc.projectId)),
      tdb.select().from(ahspItems).where(isNull(ahspItems.deletedAt)),
      tdb
        .select({
          id: rabDocuments.id,
          nomor: rabDocuments.nomor,
          versionNumber: rabDocuments.versionNumber,
          status: rabDocuments.status,
          grandTotal: rabDocuments.grandTotal,
        })
        .from(rabDocuments)
        .where(eq(rabDocuments.projectId, doc.projectId)),
    ])

    const summary = calculateRabTotals(items, {
      overheadPercent: doc.overheadPercent,
      profitPercent: doc.profitPercent,
      ppnPercent: doc.ppnPercent,
      roundingMode: doc.roundingMode as 'none' | 'hundred' | 'thousand',
    })

    let comparison = null
    if (compareWithId) {
      const otherItems = await tdb
        .select()
        .from(rabItems)
        .where(eq(rabItems.rabId, compareWithId))
      comparison = compareRabVersions(otherItems, items)
    }

    return {
      document: doc,
      items,
      byCategory: summary.byCategory,
      project: project[0] ?? null,
      wbs,
      ahsp,
      siblingVersions,
      comparison,
    }
  })

  if (!data) return NextResponse.json({ message: 'RAB tidak ditemukan.' }, { status: 404 })
  return NextResponse.json(data)
}

const updateRabSchema = z.object({
  version: z.number().int().positive(),
  judul: z.string().min(3).optional(),
  overheadPercent: z.union([z.string(), z.number()]),
  profitPercent: z.union([z.string(), z.number()]),
  ppnPercent: z.union([z.string(), z.number()]),
  roundingMode: z.enum(['none', 'hundred', 'thousand']),
  items: z.array(
    z.object({
      wbsItemId: z.string().uuid().nullable().optional(),
      sectionTitle: z.string().nullable().optional(),
      kode: z.string().min(1),
      uraian: z.string().min(1),
      satuan: z.string().default('-'),
      kategoriBiaya: z.string().default('material'),
      ahspId: z.string().uuid().nullable().optional(),
      volume: z.union([z.string(), z.number()]),
      hargaSatuan: z.union([z.string(), z.number()]),
      isSectionHeader: z.boolean().default(false),
    }),
  ),
})

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  const rawBody = await request.json().catch(() => null)

  return executeTenantMutation({
    moduleSlug: 'rab-estimasi-biaya',
    action: 'edit',
    schema: updateRabSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      const [existing] = await tdb
        .select()
        .from(rabDocuments)
        .where(eq(rabDocuments.id, id))
        .limit(1)
      if (!existing) throw new Error('RAB tidak ditemukan.')

      if (existing.status === 'disetujui' || existing.status === 'diajukan') {
        throw new BusinessRuleError(
          'RAB yang sudah diajukan atau disetujui terkunci dan tidak dapat diubah. Buat Revisi RAB untuk versi baru.',
        )
      }

      if (existing.version !== input.version) {
        throw new OptimisticLockError()
      }

      const calc = calculateRabTotals(input.items, {
        overheadPercent: input.overheadPercent,
        profitPercent: input.profitPercent,
        ppnPercent: input.ppnPercent,
        roundingMode: input.roundingMode,
      })

      await tdb.delete(rabItems).where(eq(rabItems.rabId, id))
      if (calc.items.length > 0) {
        await tdb.insert(rabItems).values(
          calc.items.map((item, idx) => ({
            rabId: id,
            wbsItemId: item.wbsItemId ?? null,
            sectionTitle: item.sectionTitle ?? null,
            kode: item.kode,
            uraian: item.uraian,
            satuan: item.satuan,
            kategoriBiaya: item.kategoriBiaya,
            ahspId: item.ahspId ?? null,
            volume: item.volume,
            hargaSatuan: item.hargaSatuan,
            jumlah: item.jumlah,
            bobotPercent: item.bobotPercent,
            isSectionHeader: item.isSectionHeader,
            urutan: idx + 1,
          })),
        )
      }

      const [updated] = await tdb
        .update(rabDocuments)
        .set({
          ...(input.judul ? { judul: input.judul.trim() } : {}),
          overheadPercent: String(input.overheadPercent),
          profitPercent: String(input.profitPercent),
          ppnPercent: String(input.ppnPercent),
          roundingMode: input.roundingMode,
          subtotalLangsung: calc.subtotalLangsung,
          nilaiOverheadProfit: calc.nilaiOverheadProfit,
          nilaiPpn: calc.nilaiPpn,
          grandTotal: calc.grandTotal,
          version: existing.version + 1,
          updatedAt: new Date(),
          updatedBy: session.userId,
        })
        .where(eq(rabDocuments.id, id))
        .returning()

      await recordAuditTrail(tdb, {
        tableName: 'rab_documents',
        recordId: id,
        action: 'UPDATE',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: { grandTotal: existing.grandTotal, version: existing.version },
        newValues: { grandTotal: updated.grandTotal, version: updated.version },
      })

      return { document: updated }
    },
  })
}

const actionSchema = z.object({
  action: z.enum(['submit', 'approve']),
})

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  const rawBody = (await request.json().catch(() => null)) as { action?: string } | null
  const permAction = rawBody?.action === 'approve' ? 'approve' : 'edit'

  return executeTenantMutation({
    moduleSlug: 'rab-estimasi-biaya',
    action: permAction,
    schema: actionSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      const [doc] = await tdb
        .select()
        .from(rabDocuments)
        .where(eq(rabDocuments.id, id))
        .limit(1)
      if (!doc) throw new Error('RAB tidak ditemukan.')

      if (input.action === 'submit') {
        if (doc.status !== 'draft' && doc.status !== 'dikembalikan') {
          throw new BusinessRuleError('Hanya RAB berstatus draft/dikembalikan yang dapat diajukan.')
        }

        const res = await submitForApproval(tdb, {
          docType: 'RAB',
          entityId: doc.id,
          docNumber: doc.nomor,
          title: doc.judul,
          amount: doc.grandTotal,
          actorId: session.userId,
          actorEmail: session.email,
        })

        const finalStatus = res.status === 'disetujui' ? 'disetujui' : 'diajukan'
        if (finalStatus === 'disetujui') {
          await tdb
            .update(rabDocuments)
            .set({ isActiveBudget: false })
            .where(eq(rabDocuments.projectId, doc.projectId))
        }

        const [updated] = await tdb
          .update(rabDocuments)
          .set({
            status: finalStatus,
            isActiveBudget: finalStatus === 'disetujui',
            lockedAt: finalStatus === 'disetujui' ? new Date() : null,
            updatedAt: new Date(),
            updatedBy: session.userId,
          })
          .where(eq(rabDocuments.id, id))
          .returning()

        return { document: updated }
      }

      // Langsung setujui & kunci budget (hanya 1 versi aktif per proyek)
      await tdb
        .update(rabDocuments)
        .set({ isActiveBudget: false })
        .where(eq(rabDocuments.projectId, doc.projectId))

      const [approved] = await tdb
        .update(rabDocuments)
        .set({
          status: 'disetujui',
          isActiveBudget: true,
          lockedAt: new Date(),
          updatedAt: new Date(),
          updatedBy: session.userId,
        })
        .where(eq(rabDocuments.id, id))
        .returning()

      await recordAuditTrail(tdb, {
        tableName: 'rab_documents',
        recordId: id,
        action: 'APPROVE',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: { status: doc.status },
        newValues: { status: 'disetujui', isActiveBudget: true },
      })

      return { document: approved }
    },
  })
}
