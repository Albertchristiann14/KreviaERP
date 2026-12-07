import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, gte, isNull, lte } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  dailyReports,
  projects,
  tenantProfiles,
  weeklyReports,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { aggregateWeeklyReportFromDaily } from '@/lib/field-report-calc'
import { executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createWeeklySchema = z.object({
  projectId: z.string().uuid(),
  mingguKe: z.coerce.number().int().positive(),
  startDate: z.string().datetime(),
  endDate: z.string().datetime(),
  progresRencanaPct: z.coerce.number().min(0).max(100).default(0),
  progresRealisasiPct: z.coerce.number().min(0).max(100).default(0),
  ringkasanKegiatan: z.string().trim().default(''),
  rencanaMingguDepan: z.string().trim().default(''),
})

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'laporan-harian-lapangan', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const rows = await tdb
      .select({ weekly: weeklyReports, projectNama: projects.nama })
      .from(weeklyReports)
      .leftJoin(projects, eq(weeklyReports.projectId, projects.id))
      .orderBy(desc(weeklyReports.createdAt))
    return {
      rows: rows.map((r) => ({ ...r.weekly, projectNama: r.projectNama ?? '-' })),
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'laporan-harian-lapangan',
    action: 'create',
    schema: createWeeklySchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const start = new Date(input.startDate)
      const end = new Date(input.endDate)

      const dailies = await tdb
        .select()
        .from(dailyReports)
        .where(
          and(
            eq(dailyReports.projectId, input.projectId),
            gte(dailyReports.tanggal, start),
            lte(dailyReports.tanggal, end),
            isNull(dailyReports.deletedAt),
          ),
        )

      const agg = aggregateWeeklyReportFromDaily(dailies)
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const nomor = await nextDocumentNumber(client, {
        docType: 'weekly_report',
        defaultPrefix: 'LML',
        companyCode: profile?.companyCode ?? 'KRV',
        date: end,
      })

      const [created] = await tdb
        .insert(weeklyReports)
        .values({
          nomor,
          projectId: input.projectId,
          mingguKe: input.mingguKe,
          startDate: start,
          endDate: end,
          totalPekerjaHari: agg.totalPekerjaHari,
          totalJamEfektif: agg.totalJamEfektif,
          progresRencanaPct: input.progresRencanaPct.toFixed(4),
          progresRealisasiPct: input.progresRealisasiPct.toFixed(4),
          ringkasanKegiatan: input.ringkasanKegiatan,
          ringkasanKendala: agg.ringkasanKendala,
          rencanaMingguDepan: input.rencanaMingguDepan,
          status: 'disetujui',
          createdBy: session.userId,
        })
        .returning()

      return { statusCode: 201, data: { weekly: created, aggregation: agg } }
    },
  })
}
