import { NextRequest, NextResponse } from 'next/server'
import { and, asc, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  masterVendors,
  tenantProfiles,
  vendorEvaluations,
  vendorLegalDocs,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'
import { computeLegalDocStatus } from '@/lib/vendor-calc'

const createVendorSchema = z.object({
  kode: z.string().trim().max(40).optional(),
  nama: z.string().trim().min(2, 'Nama vendor minimal 2 karakter.'),
  kategori: z.enum(['Material', 'Subkontraktor', 'Sewa Alat', 'Jasa']).default('Material'),
  npwp: z.string().trim().max(40).optional().nullable(),
  alamat: z.string().trim().max(300).optional().nullable(),
  picNama: z.string().trim().max(120).optional().nullable(),
  picTelepon: z.string().trim().max(50).optional().nullable(),
  picEmail: z.string().trim().email('Format email PIC tidak valid.').or(z.literal('')).optional().nullable(),
  bankName: z.string().trim().max(100).optional().nullable(),
  bankAccount: z.string().trim().max(100).optional().nullable(),
  terminBayarHari: z.coerce.number().int().min(0).max(365).default(30),
  status: z.enum(['calon', 'terverifikasi', 'aktif', 'ditangguhkan', 'blacklist']).default('calon'),
})

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  try {
    await assertModuleAccess(tenant.id, 'vendor-management-system', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const sp = req.nextUrl.searchParams
  const q = sp.get('q')?.trim() ?? ''
  const kategori = sp.get('kategori')?.trim() ?? ''
  const status = sp.get('status')?.trim() ?? ''
  const page = Math.max(1, Number(sp.get('page') ?? '1') || 1)
  const pageSize = Math.min(50, Math.max(5, Number(sp.get('pageSize') ?? '15') || 15))
  const sortBy = sp.get('sortBy') ?? 'createdAt'
  const sortDir = sp.get('sortDir') === 'asc' ? 'asc' : 'desc'

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const conditions = [isNull(masterVendors.deletedAt)]
    if (q) {
      conditions.push(
        or(
          ilike(masterVendors.kode, `%${q}%`),
          ilike(masterVendors.nama, `%${q}%`),
          ilike(masterVendors.picNama, `%${q}%`)
        )!
      )
    }
    if (kategori) conditions.push(eq(masterVendors.kategori, kategori))
    if (status) conditions.push(eq(masterVendors.status, status))

    const whereClause = and(...conditions)

    const [{ total }] = await tdb
      .select({ total: sql<number>`count(*)::int` })
      .from(masterVendors)
      .where(whereClause)

    const orderCol =
      sortBy === 'nama'
        ? masterVendors.nama
        : sortBy === 'kode'
          ? masterVendors.kode
          : sortBy === 'status'
            ? masterVendors.status
            : masterVendors.createdAt

    const rows = await tdb
      .select()
      .from(masterVendors)
      .where(whereClause)
      .orderBy(sortDir === 'asc' ? asc(orderCol) : desc(orderCol))
      .limit(pageSize)
      .offset((page - 1) * pageSize)

    const allDocs = await tdb.select().from(vendorLegalDocs)
    const allEvals = await tdb.select().from(vendorEvaluations)
    const allVendors = await tdb
      .select({ id: masterVendors.id, status: masterVendors.status })
      .from(masterVendors)
      .where(isNull(masterVendors.deletedAt))

    const now = new Date()
    let expiringDocsCount = 0
    let expiredDocsCount = 0
    for (const d of allDocs) {
      const st = computeLegalDocStatus(d.expiresAt, now)
      if (st.status === 'segera_berakhir') expiringDocsCount += 1
      if (st.status === 'kedaluwarsa') expiredDocsCount += 1
    }

    const items = rows.map((v) => {
      const docs = allDocs.filter((d) => d.vendorId === v.id)
      const docStatuses = docs.map((d) => computeLegalDocStatus(d.expiresAt, now).status)
      const evals = allEvals.filter((e) => e.vendorId === v.id)
      const avgScore =
        evals.length > 0
          ? Number(
              (
                evals.reduce((sum, e) => sum + Number(e.skorTotal), 0) / evals.length
              ).toFixed(2)
            )
          : null

      return {
        ...v,
        totalLegalDocs: docs.length,
        expiredDocsCount: docStatuses.filter((s) => s === 'kedaluwarsa').length,
        expiringDocsCount: docStatuses.filter((s) => s === 'segera_berakhir').length,
        avgScore,
        evalCount: evals.length,
      }
    })

    return {
      items,
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
      kpis: {
        totalVendors: allVendors.length,
        activeVendors: allVendors.filter((v) => v.status === 'aktif' || v.status === 'terverifikasi').length,
        blacklistCount: allVendors.filter((v) => v.status === 'blacklist').length,
        expiringDocsCount: expiringDocsCount + expiredDocsCount,
      },
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'vendor-management-system',
    action: 'create',
    schema: createVendorSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const kode =
        input.kode && input.kode.length > 0
          ? input.kode.toUpperCase()
          : await nextDocumentNumber(client, {
              docType: 'vendor',
              defaultPrefix: 'VND',
              companyCode: profile?.companyCode ?? 'KRV',
            })

      const [created] = await tdb
        .insert(masterVendors)
        .values({
          kode,
          nama: input.nama,
          kategori: input.kategori,
          npwp: input.npwp || null,
          alamat: input.alamat || null,
          picNama: input.picNama || null,
          picTelepon: input.picTelepon || null,
          picEmail: input.picEmail || null,
          bankName: input.bankName || null,
          bankAccount: input.bankAccount || null,
          terminBayarHari: input.terminBayarHari,
          status: input.status,
          isActive: input.status !== 'blacklist' && input.status !== 'ditangguhkan',
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      await recordAuditTrail(tdb, {
        tableName: 'master_vendors',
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
