import { NextRequest, NextResponse } from 'next/server'
import { desc, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  dailyReports,
  hseIncidents,
  hseInspections,
  hsePpeDistributions,
  hseSiteWorkers,
  hseToolboxMeetings,
  hseWorkPermits,
  masterVendors,
  projects,
  tenantProfiles,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { toNumber } from '@/lib/decimal'
import { calculateSafetyRates, evaluateWorkerSiteEligibility } from '@/lib/hse-calc'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createHseSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('incident'),
    projectId: z.string().uuid(),
    vendorId: z.string().uuid().nullable().optional(),
    jenis: z.enum([
      'near_miss',
      'first_aid',
      'medical_treatment',
      'lost_time_injury',
      'kerusakan_properti',
      'kebakaran',
      'lingkungan',
      'fatalitas',
    ]),
    lokasi: z.string().trim().default(''),
    kronologi: z.string().trim().min(5),
    korbanNama: z.string().trim().optional(),
    bagianTubuhCedera: z.string().trim().optional(),
    tingkatCedera: z.string().trim().optional(),
    hariKerjaHilang: z.coerce.number().int().min(0).default(0),
    capaTindakan: z.string().trim().optional(),
    clientId: z.string().uuid().optional(),
  }),
  z.object({
    kind: z.literal('inspection'),
    projectId: z.string().uuid(),
    kategori: z.string().trim().default('apd'),
    skorPct: z.coerce.number().min(0).max(100).default(100),
    temuan: z.string().trim().optional(),
    capaTindakan: z.string().trim().optional(),
    clientId: z.string().uuid().optional(),
  }),
  z.object({
    kind: z.literal('work_permit'),
    projectId: z.string().uuid(),
    jenisKerja: z.enum(['kerja_panas', 'ketinggian', 'ruang_terbatas', 'galian', 'listrik', 'angkat_berat']),
    lokasi: z.string().trim().min(2),
    berlakuMulai: z.string().datetime(),
    berlakuSampai: z.string().datetime(),
    pekerjaDanPengawas: z.string().trim().default(''),
    persyaratanApd: z.string().trim().default('Helm, Sepatu Safety, Rompi'),
  }),
  z.object({
    kind: z.literal('worker'),
    projectId: z.string().uuid(),
    vendorId: z.string().uuid().nullable().optional(),
    nama: z.string().trim().min(2),
    jabatan: z.string().trim().default('Pekerja'),
    nomorSertifikat: z.string().trim().optional(),
    sertifikatBerlakuSampai: z.string().datetime().optional(),
  }),
  z.object({
    kind: z.literal('toolbox'),
    projectId: z.string().uuid(),
    topik: z.string().trim().min(3),
    pembicara: z.string().trim().default(''),
    daftarPeserta: z.array(z.string().trim()).default([]),
    clientId: z.string().uuid().optional(),
  }),
  z.object({
    kind: z.literal('ppe'),
    projectId: z.string().uuid(),
    workerId: z.string().uuid().nullable().optional(),
    namaApd: z.string().trim().min(2),
    jumlah: z.coerce.number().int().positive().default(1),
  }),
])

const patchHseSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('approve_permit'), id: z.string().uuid() }),
  z.object({ action: z.literal('close_permit'), id: z.string().uuid() }),
  z.object({ action: z.literal('close_incident'), id: z.string().uuid() }),
  z.object({ action: z.literal('close_inspection'), id: z.string().uuid() }),
])

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'k3-konstruksi', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  // Cek izin akses data cedera sensitif (hanya role dengan izin approve pada k3-konstruksi)
  let canViewSensitiveInjury = false
  try {
    await assertModuleAccess(tenant.id, 'k3-konstruksi', session.userId, 'approve')
    canViewSensitiveInjury = true
  } catch {
    canViewSensitiveInjury = false
  }

  const baseHoursParam = Number(req.nextUrl.searchParams.get('baseHours') ?? 200000)
  const baseHours: 200000 | 1000000 = baseHoursParam === 1000000 ? 1000000 : 200000

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [incidents, inspections, permits, workers, toolboxes, ppes, dailies, projList, vendors] =
      await Promise.all([
        tdb
          .select({ inc: hseIncidents, projectNama: projects.nama })
          .from(hseIncidents)
          .leftJoin(projects, eq(hseIncidents.projectId, projects.id))
          .orderBy(desc(hseIncidents.waktuKejadian)),
        tdb
          .select({ ins: hseInspections, projectNama: projects.nama })
          .from(hseInspections)
          .leftJoin(projects, eq(hseInspections.projectId, projects.id))
          .orderBy(desc(hseInspections.createdAt)),
        tdb
          .select({ ptw: hseWorkPermits, projectNama: projects.nama })
          .from(hseWorkPermits)
          .leftJoin(projects, eq(hseWorkPermits.projectId, projects.id))
          .orderBy(desc(hseWorkPermits.createdAt)),
        tdb
          .select({ w: hseSiteWorkers, projectNama: projects.nama })
          .from(hseSiteWorkers)
          .leftJoin(projects, eq(hseSiteWorkers.projectId, projects.id))
          .orderBy(desc(hseSiteWorkers.createdAt)),
        tdb
          .select({ t: hseToolboxMeetings, projectNama: projects.nama })
          .from(hseToolboxMeetings)
          .leftJoin(projects, eq(hseToolboxMeetings.projectId, projects.id))
          .orderBy(desc(hseToolboxMeetings.tanggal)),
        tdb
          .select({ p: hsePpeDistributions, projectNama: projects.nama })
          .from(hsePpeDistributions)
          .leftJoin(projects, eq(hsePpeDistributions.projectId, projects.id))
          .orderBy(desc(hsePpeDistributions.tanggalSerah)),
        tdb.select({ totalManHours: dailyReports.totalManHours }).from(dailyReports).where(isNull(dailyReports.deletedAt)),
        tdb.select({ id: projects.id, kode: projects.kode, nama: projects.nama }).from(projects).where(isNull(projects.deletedAt)),
        tdb.select({ id: masterVendors.id, nama: masterVendors.nama }).from(masterVendors).where(isNull(masterVendors.deletedAt)),
      ])

    // Log akses data cedera sensitif jika user berhak membacanya
    if (canViewSensitiveInjury && incidents.length > 0) {
      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'VERIFY',
        tableName: 'hse_incidents_sensitive_read',
        recordId: tenant.id,
        newValues: { accessedIncidentCount: incidents.length },
      })
    }

    const totalManHours = dailies.reduce((acc, d) => acc + toNumber(d.totalManHours), 0)
    const lostTimeInjuries = incidents.filter(
      (i) => i.inc.jenis === 'lost_time_injury' || i.inc.jenis === 'fatalitas',
    ).length
    const recordableInjuries = incidents.filter((i) =>
      ['first_aid', 'medical_treatment', 'lost_time_injury', 'fatalitas'].includes(i.inc.jenis),
    ).length

    const rates = calculateSafetyRates({
      totalManHours,
      lostTimeInjuries,
      recordableInjuries,
      baseHours,
    })

    const now = new Date()
    const lastLti = incidents.find((i) => i.inc.jenis === 'lost_time_injury' || i.inc.jenis === 'fatalitas')
    const daysWithoutAccident = lastLti
      ? Math.max(0, Math.floor((now.getTime() - lastLti.inc.waktuKejadian.getTime()) / 86400000))
      : 365

    const activePermits = permits.filter((p) => p.ptw.status === 'disetujui' && p.ptw.berlakuSampai >= now).length
    const openFindings = inspections.filter((i) => i.ins.status === 'terbuka').length

    return {
      kpis: {
        daysWithoutAccident,
        incidentsCount: incidents.length,
        activePermits,
        openFindings,
      },
      stats: { totalManHours, ...rates },
      canViewSensitiveInjury,
      incidents: incidents.map((x) => ({
        ...x.inc,
        // Masking data sensitif cedera di server untuk role tanpa izin
        korbanNama: canViewSensitiveInjury ? x.inc.korbanNama : '[TERBATAS - KHUSUS K3]',
        bagianTubuhCedera: canViewSensitiveInjury ? x.inc.bagianTubuhCedera : '[TERBATAS]',
        tingkatCedera: canViewSensitiveInjury ? x.inc.tingkatCedera : '[TERBATAS]',
        projectNama: x.projectNama ?? '-',
      })),
      inspections: inspections.map((x) => ({ ...x.ins, projectNama: x.projectNama ?? '-' })),
      permits: permits.map((x) => ({ ...x.ptw, projectNama: x.projectNama ?? '-' })),
      workers: workers.map((x) => {
        const elig = evaluateWorkerSiteEligibility(x.w, now)
        return {
          ...x.w,
          projectNama: x.projectNama ?? '-',
          eligible: elig.eligible,
          ineligibleReason: elig.reason,
        }
      }),
      toolboxes: toolboxes.map((x) => ({ ...x.t, projectNama: x.projectNama ?? '-' })),
      ppes: ppes.map((x) => ({ ...x.p, projectNama: x.projectNama ?? '-' })),
      meta: { projects: projList, vendors },
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'k3-konstruksi',
    action: 'create',
    schema: createHseSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const cc = profile?.companyCode ?? 'KRV'

      if (input.kind === 'incident') {
        if (input.clientId) {
          const [dup] = await tdb
            .select()
            .from(hseIncidents)
            .where(eq(hseIncidents.clientId, input.clientId))
            .limit(1)
          if (dup) return { statusCode: 200, data: { incident: dup, duplicateSkipped: true } }
        }
        const nomor = await nextDocumentNumber(client, {
          docType: 'hse_incident',
          defaultPrefix: 'INC',
          companyCode: cc,
        })
        const [created] = await tdb
          .insert(hseIncidents)
          .values({
            nomor,
            projectId: input.projectId,
            vendorId: input.vendorId ?? null,
            jenis: input.jenis,
            lokasi: input.lokasi,
            kronologi: input.kronologi,
            korbanNama: input.korbanNama ?? null,
            bagianTubuhCedera: input.bagianTubuhCedera ?? null,
            tingkatCedera: input.tingkatCedera ?? null,
            hariKerjaHilang: input.hariKerjaHilang,
            capaTindakan: input.capaTindakan ?? null,
            clientId: input.clientId ?? null,
            createdBy: session.userId,
          })
          .returning()
        return { statusCode: 201, data: { incident: created } }
      }

      if (input.kind === 'inspection') {
        const nomor = await nextDocumentNumber(client, {
          docType: 'hse_inspection',
          defaultPrefix: 'K3-INS',
          companyCode: cc,
        })
        const [created] = await tdb
          .insert(hseInspections)
          .values({
            nomor,
            projectId: input.projectId,
            kategori: input.kategori,
            skorPct: input.skorPct.toFixed(2),
            temuan: input.temuan ?? null,
            capaTindakan: input.capaTindakan ?? null,
            clientId: input.clientId ?? null,
            createdBy: session.userId,
          })
          .returning()
        return { statusCode: 201, data: { inspection: created } }
      }

      if (input.kind === 'work_permit') {
        const nomor = await nextDocumentNumber(client, {
          docType: 'hse_permit',
          defaultPrefix: 'PTW',
          companyCode: cc,
        })
        const [created] = await tdb
          .insert(hseWorkPermits)
          .values({
            nomor,
            projectId: input.projectId,
            jenisKerja: input.jenisKerja,
            lokasi: input.lokasi,
            berlakuMulai: new Date(input.berlakuMulai),
            berlakuSampai: new Date(input.berlakuSampai),
            pekerjaDanPengawas: input.pekerjaDanPengawas,
            persyaratanApd: input.persyaratanApd,
            status: 'diajukan',
            createdBy: session.userId,
          })
          .returning()
        return { statusCode: 201, data: { permit: created } }
      }

      if (input.kind === 'worker') {
        const expDate = input.sertifikatBerlakuSampai ? new Date(input.sertifikatBerlakuSampai) : null
        const elig = evaluateWorkerSiteEligibility({
          sertifikatBerlakuSampai: expDate,
          induksiBerlakuSampai: null,
        })
        const [created] = await tdb
          .insert(hseSiteWorkers)
          .values({
            projectId: input.projectId,
            vendorId: input.vendorId ?? null,
            nama: input.nama,
            jabatan: input.jabatan,
            nomorSertifikat: input.nomorSertifikat ?? null,
            sertifikatBerlakuSampai: expDate,
            bolehMasukSite: elig.eligible,
          })
          .returning()
        return { statusCode: 201, data: { worker: created } }
      }

      if (input.kind === 'toolbox') {
        const nomor = await nextDocumentNumber(client, {
          docType: 'hse_toolbox',
          defaultPrefix: 'TBM',
          companyCode: cc,
        })
        const [created] = await tdb
          .insert(hseToolboxMeetings)
          .values({
            nomor,
            projectId: input.projectId,
            topik: input.topik,
            pembicara: input.pembicara,
            jumlahPeserta: input.daftarPeserta.length,
            daftarPeserta: input.daftarPeserta,
            clientId: input.clientId ?? null,
            createdBy: session.userId,
          })
          .returning()
        return { statusCode: 201, data: { toolbox: created } }
      }

      // ppe
      const [created] = await tdb
        .insert(hsePpeDistributions)
        .values({
          projectId: input.projectId,
          workerId: input.workerId ?? null,
          namaApd: input.namaApd,
          jumlah: input.jumlah,
        })
        .returning()
      return { statusCode: 201, data: { ppe: created } }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = (await req.json()) as { action?: string }
  const requiredAction = rawBody?.action === 'approve_permit' ? 'approve' : 'edit'

  return executeTenantMutation({
    moduleSlug: 'k3-konstruksi',
    action: requiredAction,
    schema: patchHseSchema,
    rawBody,
    handler: async ({ session, input, tdb }) => {
      if (input.action === 'approve_permit') {
        const [ptw] = await tdb
          .select()
          .from(hseWorkPermits)
          .where(eq(hseWorkPermits.id, input.id))
          .limit(1)
        if (!ptw) throw new BusinessRuleError('Izin kerja tidak ditemukan.')
        if (ptw.createdBy === session.userId) {
          throw new BusinessRuleError('Segregation of duties: pembuat izin kerja tidak boleh menyetujui sendiri.')
        }
        await tdb
          .update(hseWorkPermits)
          .set({ status: 'disetujui', approvedBy: session.userId, approvedAt: new Date() })
          .where(eq(hseWorkPermits.id, input.id))
        return { data: { status: 'disetujui' } }
      }

      if (input.action === 'close_permit') {
        await tdb
          .update(hseWorkPermits)
          .set({ status: 'ditutup', closedAt: new Date() })
          .where(eq(hseWorkPermits.id, input.id))
        return { data: { status: 'ditutup' } }
      }

      if (input.action === 'close_incident') {
        await tdb
          .update(hseIncidents)
          .set({ status: 'selesai' })
          .where(eq(hseIncidents.id, input.id))
        return { data: { status: 'selesai' } }
      }

      await tdb
        .update(hseInspections)
        .set({ status: 'ditutup' })
        .where(eq(hseInspections.id, input.id))
      return { data: { status: 'ditutup' } }
    },
  })
}
