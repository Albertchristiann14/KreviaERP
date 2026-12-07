import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { jsPDF } from 'jspdf'
import { withTenant } from '@/db/tenant-context'
import { projects, tenantProfiles, weeklyReports, type PrintConfig } from '@/db/tenant/schema'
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
  signersOrder: ['Site Manager', 'Manajer Proyek', 'Owner / Pengawas'],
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
    const [w] = await tdb.select().from(weeklyReports).where(eq(weeklyReports.id, id)).limit(1)
    if (!w) return null
    const [project] = await tdb.select().from(projects).where(eq(projects.id, w.projectId)).limit(1)
    const [profile] = await tdb.select().from(tenantProfiles).limit(1)
    return { w, project, profile }
  })

  if (!payload) return NextResponse.json({ message: 'Laporan mingguan tidak ditemukan.' }, { status: 404 })

  const { w, project, profile } = payload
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
  doc.text(`LAPORAN MINGGUAN PROYEK (MINGGU KE-${w.mingguKe})`, 14, y)
  y += 7

  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'normal')
  doc.text(`Nomor: ${w.nomor}`, 14, y)
  doc.text(`Periode: ${formatTanggal(w.startDate)} s/d ${formatTanggal(w.endDate)}`, 120, y)
  y += 6
  doc.text(`Proyek: ${project?.nama ?? '-'}`, 14, y)
  y += 6
  doc.text(
    `Progres Rencana: ${toNumber(w.progresRencanaPct).toFixed(2)}% | Realisasi: ${toNumber(w.progresRealisasiPct).toFixed(2)}%`,
    14,
    y,
  )
  y += 6
  doc.text(`Total Pekerja-Hari: ${w.totalPekerjaHari} | Total Jam Efektif: ${toNumber(w.totalJamEfektif)} jam`, 14, y)
  y += 8
  doc.text(`Ringkasan Kegiatan: ${w.ringkasanKegiatan || '-'}`, 14, y, { maxWidth: 180 })
  y += 12
  doc.text(`Ringkasan Kendala: ${w.ringkasanKendala || '-'}`, 14, y, { maxWidth: 180 })
  y += 12
  doc.text(`Rencana Minggu Depan: ${w.rencanaMingguDepan || '-'}`, 14, y, { maxWidth: 180 })
  y += 16

  drawSignatureBlocks(doc, y, DEFAULT_PRINT.signersOrder, [])
  addPageNumbers(doc)

  const buffer = Buffer.from(doc.output('arraybuffer'))
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${w.nomor.replaceAll('/', '_')}.pdf"`,
    },
  })
}
