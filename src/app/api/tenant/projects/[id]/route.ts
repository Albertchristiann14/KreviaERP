import { and, asc, desc, eq, isNull } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  masterCustomers,
  projectMilestones,
  projectProgressEntries,
  projects,
  projectUserAccess,
  tenantUsers,
  wbsItems,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { normalizeMoney } from '@/lib/decimal'
import { executeTenantMutation, OptimisticLockError } from '@/lib/mutate'
import {
  buildSCurveSeries,
  calculateProjectProgress,
  computeMilestoneStatus,
  validateWbsTreeWeights,
} from '@/lib/project-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  try {
    await assertModuleAccess(tenant.id, 'project-management', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [project] = await tdb
      .select()
      .from(projects)
      .where(and(eq(projects.id, id), isNull(projects.deletedAt)))
      .limit(1)

    if (!project) return null

    const [wbs, progressEntries, milestones, team, users, customers] = await Promise.all([
      tdb.select().from(wbsItems).where(eq(wbsItems.projectId, id)).orderBy(asc(wbsItems.urutan)),
      tdb
        .select()
        .from(projectProgressEntries)
        .where(eq(projectProgressEntries.projectId, id))
        .orderBy(desc(projectProgressEntries.tanggalPeriode)),
      tdb
        .select()
        .from(projectMilestones)
        .where(eq(projectMilestones.projectId, id))
        .orderBy(asc(projectMilestones.targetTanggal)),
      tdb
        .select({
          userId: projectUserAccess.userId,
          roleLabel: projectUserAccess.roleLabel,
          nama: tenantUsers.nama,
          email: tenantUsers.email,
        })
        .from(projectUserAccess)
        .innerJoin(tenantUsers, eq(projectUserAccess.userId, tenantUsers.id))
        .where(eq(projectUserAccess.projectId, id)),
      tdb.select({ id: tenantUsers.id, nama: tenantUsers.nama }).from(tenantUsers),
      tdb
        .select({ id: masterCustomers.id, nama: masterCustomers.nama })
        .from(masterCustomers)
        .where(isNull(masterCustomers.deletedAt)),
    ])

    const { overallProgress, progressById } = calculateProjectProgress(wbs)
    const wbsValidation = validateWbsTreeWeights(wbs)
    const sCurve = buildSCurveSeries(progressEntries)

    return {
      project: {
        ...project,
        progresFisik: overallProgress,
      },
      wbs: wbs.map((w) => ({
        ...w,
        progresHitung: progressById.get(w.id) ?? 0,
      })),
      wbsValidation,
      progressEntries,
      sCurve,
      milestones: milestones.map((m) => ({
        ...m,
        statusHitung: computeMilestoneStatus(m.targetTanggal, m.aktualTanggal),
      })),
      team,
      users,
      customers,
    }
  })

  if (!data) {
    return NextResponse.json({ message: 'Proyek tidak ditemukan.' }, { status: 404 })
  }

  return NextResponse.json(data)
}

const updateProjectSchema = z.object({
  version: z.number().int().positive(),
  nama: z.string().min(3).optional(),
  lokasi: z.string().min(2).optional(),
  nilaiKontrak: z.union([z.string(), z.number()]).optional(),
  status: z
    .enum(['persiapan', 'berjalan', 'selesai', 'serah_terima', 'pemeliharaan', 'ditutup'])
    .optional(),
  addTeamUserId: z.string().uuid().optional(),
  addTeamRole: z.string().optional(),
})

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  const rawBody = await request.json().catch(() => null)

  return executeTenantMutation({
    moduleSlug: 'project-management',
    action: 'edit',
    schema: updateProjectSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      const [existing] = await tdb
        .select()
        .from(projects)
        .where(and(eq(projects.id, id), isNull(projects.deletedAt)))
        .limit(1)

      if (!existing) throw new Error('Proyek tidak ditemukan.')
      if (existing.version !== input.version) {
        throw new OptimisticLockError()
      }

      if (input.addTeamUserId) {
        await tdb
          .insert(projectUserAccess)
          .values({
            projectId: id,
            userId: input.addTeamUserId,
            roleLabel: input.addTeamRole?.trim() || 'Anggota Proyek',
          })
          .onConflictDoNothing()
      }

      const [updated] = await tdb
        .update(projects)
        .set({
          ...(input.nama ? { nama: input.nama.trim() } : {}),
          ...(input.lokasi ? { lokasi: input.lokasi.trim() } : {}),
          ...(input.nilaiKontrak !== undefined
            ? { nilaiKontrak: normalizeMoney(input.nilaiKontrak) }
            : {}),
          ...(input.status ? { status: input.status } : {}),
          version: existing.version + 1,
          updatedAt: new Date(),
          updatedBy: session.userId,
        })
        .where(eq(projects.id, id))
        .returning()

      await recordAuditTrail(tdb, {
        tableName: 'projects',
        recordId: id,
        action: 'UPDATE',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: existing as unknown as Record<string, unknown>,
        newValues: updated as unknown as Record<string, unknown>,
      })

      return { project: updated }
    },
  })
}
