import { NextRequest, NextResponse } from 'next/server'
import { asc, eq } from 'drizzle-orm'
import * as XLSX from 'xlsx'
import { getTenantAuthContext } from '@/lib/tenant-server'
import { assertModuleAccess } from '@/lib/access'
import { withTenant } from '@/db/tenant-context'
import {
  projectMilestones,
  projects,
  tenantProfiles,
  wbsItems,
  type PrintConfig,
} from '@/db/tenant/schema'
import { buildProjectPdfBuffer, type CompanyProfileForPrint } from '@/lib/pdf-export'
import { toNumber } from '@/lib/decimal'
import { formatTanggal } from '@/lib/format'

const DEFAULT_PRINT_CONFIG: PrintConfig = {
  preset: 'ringkas',
  showCode: true,
  showUnit: true,
  showVolume: true,
  showUnitPrice: true,
  showAnalysisBreakdown: false,
  showTerbilang: true,
  showPageNumbers: true,
  showLetterhead: true,
  signersOrder: ['Disusun Oleh', 'Diperiksa Oleh', 'Disetujui Oleh'],
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 })
  }

  const { id } = await context.params

  try {
    await assertModuleAccess(tenant.id, 'project-management', session.userId, 'export')
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Akses ekspor ditolak.' },
      { status: 403 }
    )
  }

  const format = req.nextUrl.searchParams.get('format') === 'xlsx' ? 'xlsx' : 'pdf'

  const payload = await withTenant(
    { id: tenant.id, slug: tenant.slug },
    async (db) => {
      const [project] = await db.select().from(projects).where(eq(projects.id, id)).limit(1)
      if (!project) return null

      const wbs = await db
        .select()
        .from(wbsItems)
        .where(eq(wbsItems.projectId, project.id))
        .orderBy(asc(wbsItems.urutan))

      const milestones = await db
        .select()
        .from(projectMilestones)
        .where(eq(projectMilestones.projectId, project.id))
        .orderBy(asc(projectMilestones.targetTanggal))

      const [profileRow] = await db.select().from(tenantProfiles).limit(1)
      const profile: CompanyProfileForPrint = profileRow
        ? {
            companyName: profileRow.companyName,
            companyCode: profileRow.companyCode,
            npwp: profileRow.npwp,
            address: profileRow.address,
            phone: profileRow.phone,
            email: profileRow.email,
            printConfig: { ...DEFAULT_PRINT_CONFIG, ...profileRow.printConfig },
          }
        : {
            companyName: tenant.slug.toUpperCase(),
            companyCode: 'KRV',
            npwp: null,
            address: null,
            phone: null,
            email: null,
            printConfig: DEFAULT_PRINT_CONFIG,
          }

      return { project, wbs, milestones, profile }
    }
  )

  if (!payload) {
    return NextResponse.json({ error: 'Proyek tidak ditemukan.' }, { status: 404 })
  }

  const safeFilename = payload.project.kode.replace(/[^a-zA-Z0-9_-]+/g, '_')

  if (format === 'xlsx') {
    const wb = XLSX.utils.book_new()

    const summaryRows: Array<Array<string | number>> = [
      [payload.profile.companyName],
      [`RINGKASAN PROYEK — ${payload.project.kode}`],
      [],
      ['Kode Proyek', payload.project.kode],
      ['Nama Proyek', payload.project.nama],
      ['Jenis / Lokasi', `${payload.project.jenis} / ${payload.project.lokasi}`],
      ['Status', payload.project.status.toUpperCase()],
      ['Tanggal Mulai', formatTanggal(payload.project.tanggalMulai)],
      ['Tanggal Selesai', formatTanggal(payload.project.tanggalSelesai)],
      ['Nilai Kontrak', toNumber(payload.project.nilaiKontrak)],
      ['Retensi (%)', toNumber(payload.project.retensiPercent)],
      ['Uang Muka (%)', toNumber(payload.project.uangMukaPercent)],
      ['PPN (%)', toNumber(payload.project.ppnPercent)],
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), 'Ringkasan')

    const wbsRows: Array<Array<string | number>> = [
      ['Kode WBS', 'Uraian', 'Bobot (%)', 'Progres Aktual (%)', 'Mulai Rencana', 'Selesai Rencana'],
      ...payload.wbs.map((w) => [
        w.kodeWbs,
        w.nama,
        toNumber(w.bobotPercent),
        toNumber(w.progresAktual),
        formatTanggal(w.tanggalMulaiRencana),
        formatTanggal(w.tanggalSelesaiRencana),
      ]),
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(wbsRows), 'WBS')

    const msRows: Array<Array<string | number>> = [
      ['Milestone', 'Target', 'Aktual', 'Status'],
      ...payload.milestones.map((m) => [
        m.nama,
        formatTanggal(m.targetTanggal),
        m.aktualTanggal ? formatTanggal(m.aktualTanggal) : '-',
        m.status.toUpperCase(),
      ]),
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(msRows), 'Milestone')

    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${safeFilename}.xlsx"`,
      },
    })
  }

  const pdfBuffer = buildProjectPdfBuffer(payload)
  return new NextResponse(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${safeFilename}.pdf"`,
    },
  })
}
