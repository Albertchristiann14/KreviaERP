import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  dailyReportActivities,
  dailyReportEquipments,
  dailyReportLabors,
  dailyReportPhotos,
  dailyReports,
  masterVendors,
  projects,
  tenantProfiles,
  wbsItems,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { toNumber } from '@/lib/decimal'
import { computeDailyLaborTotals } from '@/lib/field-report-calc'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createDailySchema = z.object({
  projectId: z.string().uuid('Proyek wajib dipilih.'),
  tanggal: z.string().datetime().optional(),
  cuacaPagi: z.enum(['cerah', 'mendung', 'hujan_ringan', 'hujan_lebat']).default('cerah'),
  cuacaSiang: z.enum(['cerah', 'mendung', 'hujan_ringan', 'hujan_lebat']).default('cerah'),
  cuacaSore: z.enum(['cerah', 'mendung', 'hujan_ringan', 'hujan_lebat']).default('cerah'),
  jamKerjaEfektif: z.coerce.number().min(0).max(24).default(8),
  kendalaCuaca: z.string().trim().optional(),
  kendala: z.string().trim().optional(),
  instruksiOwner: z.string().trim().optional(),
  tamuKunjungan: z.string().trim().optional(),
  kejadianPenting: z.string().trim().optional(),
  rencanaBesok: z.string().trim().optional(),
  clientId: z.string().uuid().optional(),
  labors: z
    .array(
      z.object({
        kategori: z.enum(['mandor', 'tukang', 'pekerja', 'staf']).default('pekerja'),
        vendorId: z.string().uuid().nullable().optional(),
        jumlah: z.coerce.number().int().min(0),
        jamKerja: z.coerce.number().min(0).max(24).default(8),
        jamLembur: z.coerce.number().min(0).max(16).default(0),
      }),
    )
    .default([]),
  equipments: z
    .array(
      z.object({
        equipmentId: z.string().uuid().nullable().optional(),
        namaAlat: z.string().trim().min(1),
        jamOperasi: z.coerce.number().min(0).max(24).default(0),
        kondisi: z.enum(['baik', 'standby', 'rusak']).default('baik'),
      }),
    )
    .default([]),
  activities: z
    .array(
      z.object({
        wbsItemId: z.string().uuid().nullable().optional(),
        rabItemId: z.string().uuid().nullable().optional(),
        uraian: z.string().trim().min(2),
        lokasi: z.string().trim().default(''),
        satuan: z.string().trim().default('ls'),
        volumeHarian: z.coerce.number().min(0).default(0),
        persenKemajuanHarian: z.coerce.number().min(0).max(100).default(0),
      }),
    )
    .default([]),
})

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'laporan-harian-lapangan', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const sp = req.nextUrl.searchParams
  const page = Math.max(1, Number(sp.get('page') ?? 1))
  const pageSize = Math.min(50, Math.max(5, Number(sp.get('pageSize') ?? 15)))
  const search = (sp.get('search') ?? '').trim()
  const projectId = sp.get('projectId') ?? ''
  const includeMeta = sp.get('includeMeta') === '1'

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const conds = [isNull(dailyReports.deletedAt)]
    if (projectId) conds.push(eq(dailyReports.projectId, projectId))
    if (search) {
      const q = `%${search}%`
      conds.push(or(ilike(dailyReports.nomor, q), ilike(dailyReports.tanggalStr, q))!)
    }

    const whereClause = and(...conds)
    const [{ total }] = await tdb
      .select({ total: sql<number>`count(*)::int` })
      .from(dailyReports)
      .where(whereClause)

    const rows = await tdb
      .select({
        report: dailyReports,
        projectNama: projects.nama,
        projectKode: projects.kode,
      })
      .from(dailyReports)
      .leftJoin(projects, eq(dailyReports.projectId, projects.id))
      .where(whereClause)
      .orderBy(desc(dailyReports.tanggal), desc(dailyReports.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize)

    const todayStr = new Date().toISOString().slice(0, 10)
    const monthPrefix = todayStr.slice(0, 7)
    const allMonth = await tdb
      .select()
      .from(dailyReports)
      .where(and(isNull(dailyReports.deletedAt), ilike(dailyReports.tanggalStr, `${monthPrefix}%`)))

    const todayReports = allMonth.filter((r) => r.tanggalStr === todayStr)
    const todayWorkers = todayReports.reduce((acc, r) => acc + r.totalPekerja, 0)
    const weatherDelayedDays = allMonth.filter(
      (r) =>
        r.cuacaPagi === 'hujan_lebat' ||
        r.cuacaSiang === 'hujan_lebat' ||
        Boolean(r.kendalaCuaca),
    ).length
    const uniqueDays = new Set(allMonth.map((r) => r.tanggalStr)).size
    const dayOfMonth = new Date().getUTCDate()
    const completenessPct = dayOfMonth > 0 ? Math.min(100, Math.round((uniqueDays / dayOfMonth) * 100)) : 0

    const photos = await tdb
      .select({
        photo: dailyReportPhotos,
        projectNama: projects.nama,
      })
      .from(dailyReportPhotos)
      .leftJoin(projects, eq(dailyReportPhotos.projectId, projects.id))
      .orderBy(desc(dailyReportPhotos.capturedAt))
      .limit(40)

    let meta = null
    if (includeMeta) {
      const projList = await tdb
        .select({ id: projects.id, kode: projects.kode, nama: projects.nama })
        .from(projects)
        .where(isNull(projects.deletedAt))
      const wbsList = await tdb
        .select({ id: wbsItems.id, projectId: wbsItems.projectId, kodeWbs: wbsItems.kodeWbs, nama: wbsItems.nama })
        .from(wbsItems)
      const subcons = await tdb
        .select({ id: masterVendors.id, nama: masterVendors.nama })
        .from(masterVendors)
        .where(isNull(masterVendors.deletedAt))
      meta = { projects: projList, wbsItems: wbsList, vendors: subcons }
    }

    return {
      rows: rows.map((r) => ({
        ...r.report,
        projectNama: r.projectNama ?? '-',
        projectKode: r.projectKode ?? '-',
      })),
      total,
      page,
      pageSize,
      kpis: {
        reportsToday: todayReports.length,
        completenessPct,
        todayWorkers,
        weatherDelayedDays,
      },
      photos: photos.map((p) => ({ ...p.photo, projectNama: p.projectNama ?? '-' })),
      meta,
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'laporan-harian-lapangan',
    action: 'create',
    schema: createDailySchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      if (input.clientId) {
        const [dup] = await tdb
          .select()
          .from(dailyReports)
          .where(eq(dailyReports.clientId, input.clientId))
          .limit(1)
        if (dup) return { statusCode: 200, data: { report: dup, duplicateSkipped: true } }
      }

      const tgl = input.tanggal ? new Date(input.tanggal) : new Date()
      const tanggalStr = tgl.toISOString().slice(0, 10)

      const [existingSameDay] = await tdb
        .select()
        .from(dailyReports)
        .where(
          and(
            eq(dailyReports.projectId, input.projectId),
            eq(dailyReports.tanggalStr, tanggalStr),
            eq(dailyReports.isRevision, false),
            isNull(dailyReports.deletedAt),
          ),
        )
        .limit(1)

      if (existingSameDay) {
        throw new BusinessRuleError(
          `Laporan harian untuk proyek ini pada tanggal ${tanggalStr} sudah ada (${existingSameDay.nomor}).`,
        )
      }

      const laborTotals = computeDailyLaborTotals(input.labors)
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const nomor = await nextDocumentNumber(client, {
        docType: 'daily_report',
        defaultPrefix: 'LHL',
        companyCode: profile?.companyCode ?? 'KRV',
        date: tgl,
      })

      const [created] = await tdb
        .insert(dailyReports)
        .values({
          nomor,
          projectId: input.projectId,
          tanggal: tgl,
          tanggalStr,
          cuacaPagi: input.cuacaPagi,
          cuacaSiang: input.cuacaSiang,
          cuacaSore: input.cuacaSore,
          jamKerjaEfektif: toNumber(input.jamKerjaEfektif).toFixed(2),
          kendalaCuaca: input.kendalaCuaca ?? null,
          totalPekerja: laborTotals.totalPekerja,
          totalManHours: laborTotals.totalManHours,
          kendala: input.kendala ?? null,
          instruksiOwner: input.instruksiOwner ?? null,
          tamuKunjungan: input.tamuKunjungan ?? null,
          kejadianPenting: input.kejadianPenting ?? null,
          rencanaBesok: input.rencanaBesok ?? null,
          status: 'draft',
          clientId: input.clientId ?? null,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      if (input.labors.length > 0) {
        await tdb.insert(dailyReportLabors).values(
          input.labors.map((l) => ({
            reportId: created.id,
            kategori: l.kategori,
            vendorId: l.vendorId ?? null,
            jumlah: l.jumlah,
            jamKerja: toNumber(l.jamKerja).toFixed(2),
            jamLembur: toNumber(l.jamLembur).toFixed(2),
          })),
        )
      }

      if (input.equipments.length > 0) {
        await tdb.insert(dailyReportEquipments).values(
          input.equipments.map((e) => ({
            reportId: created.id,
            equipmentId: e.equipmentId ?? null,
            namaAlat: e.namaAlat,
            jamOperasi: toNumber(e.jamOperasi).toFixed(2),
            kondisi: e.kondisi,
          })),
        )
      }

      if (input.activities.length > 0) {
        await tdb.insert(dailyReportActivities).values(
          input.activities.map((a) => ({
            reportId: created.id,
            wbsItemId: a.wbsItemId ?? null,
            rabItemId: a.rabItemId ?? null,
            uraian: a.uraian,
            lokasi: a.lokasi,
            satuan: a.satuan,
            volumeHarian: toNumber(a.volumeHarian).toFixed(4),
            persenKemajuanHarian: toNumber(a.persenKemajuanHarian).toFixed(4),
          })),
        )
      }

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'INSERT',
        tableName: 'daily_reports',
        recordId: created.id,
        newValues: { nomor: created.nomor, tanggalStr, totalPekerja: created.totalPekerja },
      })

      return { statusCode: 201, data: { report: created } }
    },
  })
}
