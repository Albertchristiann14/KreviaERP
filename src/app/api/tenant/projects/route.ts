import { and, desc, eq, ilike, inArray, isNull, or } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  masterCustomers,
  projects,
  projectUserAccess,
  tenantRoles,
  tenantUserRoles,
  tenantUsers,
  wbsItems,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { normalizeMoney, toNumber } from '@/lib/decimal'
import { executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { calculateProjectProgress } from '@/lib/project-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'

export async function GET(request: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  try {
    await assertModuleAccess(tenant.id, 'project-management', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const sp = request.nextUrl.searchParams
  const q = (sp.get('q') ?? '').trim()
  const statusFilter = sp.get('status') ?? 'ALL'

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const userRoleRows = await tdb
      .select({ kode: tenantRoles.kode })
      .from(tenantUserRoles)
      .innerJoin(tenantRoles, eq(tenantUserRoles.roleId, tenantRoles.id))
      .where(eq(tenantUserRoles.userId, session.userId))
    const isPrivileged = userRoleRows.some(
      (r) => r.kode === 'super_admin' || r.kode === 'direktur',
    )

    const accessRows = isPrivileged
      ? []
      : await tdb
          .select({ projectId: projectUserAccess.projectId })
          .from(projectUserAccess)
          .where(eq(projectUserAccess.userId, session.userId))
    const allowedIds = accessRows.map((a) => a.projectId)

    if (!isPrivileged && allowedIds.length === 0) {
      const [customers, users] = await Promise.all([
        tdb
          .select({ id: masterCustomers.id, nama: masterCustomers.nama })
          .from(masterCustomers)
          .where(isNull(masterCustomers.deletedAt)),
        tdb
          .select({ id: tenantUsers.id, nama: tenantUsers.nama, jabatan: tenantUsers.jabatan })
          .from(tenantUsers),
      ])
      return {
        projects: [],
        kpis: { running: 0, avgProgress: 0, delayed: 0, totalContractValue: 0 },
        customers,
        users,
      }
    }

    const conditions = [isNull(projects.deletedAt)]
    if (!isPrivileged) {
      conditions.push(inArray(projects.id, allowedIds))
    }
    if (statusFilter !== 'ALL') {
      conditions.push(eq(projects.status, statusFilter))
    }
    if (q) {
      conditions.push(or(ilike(projects.nama, `%${q}%`), ilike(projects.kode, `%${q}%`))!)
    }

    const [projectRows, allWbs, customers, users] = await Promise.all([
      tdb
        .select()
        .from(projects)
        .where(and(...conditions))
        .orderBy(desc(projects.createdAt)),
      tdb.select().from(wbsItems),
      tdb
        .select({ id: masterCustomers.id, nama: masterCustomers.nama })
        .from(masterCustomers)
        .where(isNull(masterCustomers.deletedAt)),
      tdb
        .select({ id: tenantUsers.id, nama: tenantUsers.nama, jabatan: tenantUsers.jabatan })
        .from(tenantUsers),
    ])

    const customerMap = new Map(customers.map((c) => [c.id, c.nama]))
    const now = Date.now()

    const enriched = projectRows.map((p) => {
      const pWbs = allWbs.filter((w) => w.projectId === p.id)
      const { overallProgress } = calculateProjectProgress(pWbs)
      const isDelayed =
        p.status === 'berjalan' &&
        p.tanggalSelesai.getTime() < now &&
        overallProgress < 100

      return {
        ...p,
        ownerNama: p.ownerId ? (customerMap.get(p.ownerId) ?? '—') : '—',
        progresFisik: overallProgress,
        isDelayed,
      }
    })

    const running = enriched.filter((p) => p.status === 'berjalan').length
    const delayed = enriched.filter((p) => p.isDelayed).length
    const avgProgress =
      enriched.length > 0
        ? Number(
            (
              enriched.reduce((sum, p) => sum + p.progresFisik, 0) / enriched.length
            ).toFixed(1),
          )
        : 0
    const totalContractValue = enriched.reduce(
      (sum, p) => sum + toNumber(p.nilaiKontrak),
      0,
    )

    return {
      projects: enriched,
      kpis: { running, avgProgress, delayed, totalContractValue },
      customers,
      users,
    }
  })

  return NextResponse.json(data)
}

const createProjectSchema = z.object({
  kode: z.string().optional(),
  nama: z.string().min(3, 'Nama proyek minimal 3 karakter.'),
  ownerId: z.string().uuid().nullable().optional(),
  lokasi: z.string().min(2, 'Lokasi proyek wajib diisi.'),
  jenis: z.string().min(2).default('Gedung'),
  nilaiKontrak: z.union([z.string(), z.number()]),
  tanggalMulai: z.string().min(4),
  tanggalSelesai: z.string().min(4),
  masaPemeliharaanHari: z.number().int().min(0).default(180),
  retensiPercent: z.string().default('5.0000'),
  uangMukaPercent: z.string().default('15.0000'),
  ppnPercent: z.string().default('11.0000'),
  pmUserId: z.string().uuid().nullable().optional(),
  status: z
    .enum(['persiapan', 'berjalan', 'selesai', 'serah_terima', 'pemeliharaan', 'ditutup'])
    .default('persiapan'),
})

export async function POST(request: NextRequest) {
  const rawBody = await request.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'project-management',
    action: 'create',
    schema: createProjectSchema,
    rawBody,
    handler: async ({ tdb, client, session, input, tenant }) => {
      const kode =
        input.kode?.trim() ||
        (await nextDocumentNumber(client, {
          docType: 'PROYEK',
          defaultPrefix: 'PRJ',
          companyCode: tenant.slug.slice(0, 4),
        }))

      const [created] = await tdb
        .insert(projects)
        .values({
          kode: kode.toUpperCase(),
          nama: input.nama.trim(),
          ownerId: input.ownerId ?? null,
          lokasi: input.lokasi.trim(),
          jenis: input.jenis,
          nilaiKontrak: normalizeMoney(input.nilaiKontrak),
          tanggalMulai: new Date(input.tanggalMulai),
          tanggalSelesai: new Date(input.tanggalSelesai),
          masaPemeliharaanHari: input.masaPemeliharaanHari,
          retensiPercent: input.retensiPercent,
          uangMukaPercent: input.uangMukaPercent,
          ppnPercent: input.ppnPercent,
          pmUserId: input.pmUserId ?? session.userId,
          status: input.status,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      // Beri akses proyek ke pembuat & PM
      const accessIds = new Set<string>([session.userId])
      if (input.pmUserId) accessIds.add(input.pmUserId)
      for (const uid of accessIds) {
        await tdb
          .insert(projectUserAccess)
          .values({
            projectId: created.id,
            userId: uid,
            roleLabel: uid === input.pmUserId ? 'Project Manager' : 'Pembuat',
          })
          .onConflictDoNothing()
      }

      await recordAuditTrail(tdb, {
        tableName: 'projects',
        recordId: created.id,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        newValues: created as unknown as Record<string, unknown>,
      })

      return { project: created }
    },
  })
}
