import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { withTenant } from '@/db/tenant-context'
import {
  dailyReportActivities,
  dailyReportLabors,
  dailyReports,
  projects,
  tenantProfiles,
  type PrintConfig,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { toNumber } from '@/lib/decimal'
import { formatTanggal } from '@/lib/format'
import {
  addPageNumbers,
  drawCompanyLetterhead,
  drawSignatureBlocks,
  type CompanyProfileForPrint,
} from '@/lib/pdf-export'
import { getTenantAuthContext } from '@/lib/tenant-server'

const DEFAULT_PRINT: PrintConfig = {
  preset: 'ringkas',
  showCode: true,
  showUnit: true,
  showVolume: true,
  showUnitPrice: true,
  showAnalysisBreakdown: false,
  showTerbilang: false,
  showPageNumbers: true,
  showLetterhead: true,
  signersOrder: ['Pelaksana', 'Site Manager', 'Manajer Proyek'],
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'laporan-harian-lapangan', session.userId, 'export')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const { id } = await context.params
  const payload = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [report] = await tdb.select().from(dailyReports).where(eq(dailyReports.id, id)).limit(1)
    if (!report) return null
    const [project] = await tdb
      .select()
      .from(projects)
      .where(eq(projects.id, report.projectId))
      .limit(1)
    const labors = await tdb.select().from(dailyReportLabors).where(eq(dailyReportLabors.reportId, id))
    const activities = await tdb
      .select()
      .from(dailyReportActivities)
      .where(eq(dailyReportActivities.reportId, id))
    const [profile] = await tdb.select().from(tenantProfiles).limit(1)
    return { report, project, labors, activities, profile }
  })

  if (!payload) return NextResponse.json({ message: 'Laporan harian tidak ditemukan.' }, { status: 404 })

  const { report, project, labors, activities, profile } = payload
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const company: CompanyProfileForPrint = {
    companyName: profile?.companyName ?? tenant.nama,
    companyCode: profile?.companyCode ?? 'KRV',
    address: profile?.address ?? null,
    phone: profile?.phone ?? null,
    email: profile?.email ?? null,
    npwp: profile?.npwp ?? null,
    printConfig: profile?.printConfig ?? DEFAULT_PRINT,
  }

  let y = drawCompanyLetterhead(doc, company)
  doc.setFontSize(12)
  doc.setFont('helvetica', 'bold')
  doc.text('LAPORAN HARIAN LAPANGAN PROYEK', 14, y)
  y += 7

  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'normal')
  doc.text(`Nomor: ${report.nomor}`, 14, y)
  doc.text(`Tanggal: ${formatTanggal(report.tanggal)}`, 140, y)
  y += 5
  doc.text(`Proyek: ${project?.nama ?? '-'}`, 14, y)
  doc.text(`Jam Efektif: ${toNumber(report.jamKerjaEfektif)} jam`, 140, y)
  y += 5
  doc.text(
    `Cuaca: Pagi (${report.cuacaPagi}) | Siang (${report.cuacaSiang}) | Sore (${report.cuacaSore})`,
    14,
    y,
  )
  y += 7

  if (labors.length > 0) {
    autoTable(doc, {
      startY: y,
      head: [['Kategori Tenaga Kerja', 'Jumlah Orang', 'Jam Kerja', 'Lembur']],
      body: labors.map((l) => [
        l.kategori.toUpperCase(),
        String(l.jumlah),
        `${toNumber(l.jamKerja)} jam`,
        `${toNumber(l.jamLembur)} jam`,
      ]),
      styles: { fontSize: 8.5, cellPadding: 2 },
      headStyles: { fillColor: [26, 54, 93] },
    })
    y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 25) + 6
  }

  if (activities.length > 0) {
    autoTable(doc, {
      startY: y,
      head: [['Uraian Pekerjaan', 'Lokasi', 'Satuan', 'Volume Harian', '% Kemajuan']],
      body: activities.map((a) => [
        a.uraian,
        a.lokasi || '-',
        a.satuan,
        toNumber(a.volumeHarian).toLocaleString('id-ID', { maximumFractionDigits: 2 }),
        `${toNumber(a.persenKemajuanHarian).toFixed(2)}%`,
      ]),
      styles: { fontSize: 8.5, cellPadding: 2 },
      headStyles: { fillColor: [26, 54, 93] },
    })
    y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 25) + 6
  }

  doc.setFontSize(9)
  doc.text(`Kendala: ${report.kendala ?? '-'}`, 14, y, { maxWidth: 180 })
  y += 6
  doc.text(`Rencana Besok: ${report.rencanaBesok ?? '-'}`, 14, y, { maxWidth: 180 })
  y += 10

  drawSignatureBlocks(doc, y, DEFAULT_PRINT.signersOrder, [])
  addPageNumbers(doc)

  const buffer = Buffer.from(doc.output('arraybuffer'))
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${report.nomor.replaceAll('/', '_')}.pdf"`,
    },
  })
}
