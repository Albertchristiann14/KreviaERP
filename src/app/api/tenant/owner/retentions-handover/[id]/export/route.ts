import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { jsPDF } from 'jspdf'
import { withTenant } from '@/db/tenant-context'
import {
  masterCustomers,
  ownerContracts,
  projectHandovers,
  projects,
  tenantProfiles,
  type PrintConfig,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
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
  showTerbilang: true,
  showPageNumbers: true,
  showLetterhead: true,
  signersOrder: ['Kontraktor (PM)', 'Konsultan Pengawas', 'Owner / Pemberi Tugas'],
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'termin-penagihan-owner', session.userId, 'export')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const { id } = await context.params
  const payload = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [ho] = await tdb
      .select()
      .from(projectHandovers)
      .where(eq(projectHandovers.id, id))
      .limit(1)
    if (!ho) return null
    const [contract] = await tdb
      .select()
      .from(ownerContracts)
      .where(eq(ownerContracts.id, ho.contractId))
      .limit(1)
    const [project] = await tdb
      .select()
      .from(projects)
      .where(eq(projects.id, ho.projectId))
      .limit(1)
    const [customer] = await tdb
      .select()
      .from(masterCustomers)
      .where(eq(masterCustomers.id, ho.customerId))
      .limit(1)
    const [profile] = await tdb.select().from(tenantProfiles).limit(1)
    return { ho, contract, project, customer, profile }
  })

  if (!payload) return NextResponse.json({ message: 'Berita Acara tidak ditemukan.' }, { status: 404 })

  const { ho, contract, project, customer, profile } = payload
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
  doc.text(
    `BERITA ACARA SERAH TERIMA PEKERJAAN (${ho.jenis === 'PHO' ? 'PHO / PERTAMA' : 'FHO / AKHIR'})`,
    14,
    y,
  )
  y += 8

  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'normal')
  doc.text(`Nomor Berita Acara: ${ho.nomor}`, 14, y)
  doc.text(`Tanggal: ${formatTanggal(ho.tanggalSerahTerima)}`, 140, y)
  y += 6
  doc.text(`Proyek: ${project?.kode ?? '-'} - ${project?.nama ?? '-'}`, 14, y)
  y += 6
  doc.text(`Kontrak Owner: ${contract?.nomor ?? '-'} | Pemberi Tugas: ${customer?.nama ?? '-'}`, 14, y)
  y += 6
  if (ho.tanggalRetensiCair) {
    doc.text(`Jadwal Pencairan Retensi: ${formatTanggal(ho.tanggalRetensiCair)}`, 14, y)
    y += 6
  }
  doc.text(`Catatan Pemeriksaan: ${ho.catatanPemeriksaan ?? 'Pekerjaan telah diperiksa dan diterima dengan baik.'}`, 14, y, {
    maxWidth: 180,
  })
  y += 18

  drawSignatureBlocks(doc, y, DEFAULT_PRINT.signersOrder, [])
  addPageNumbers(doc)

  const buffer = Buffer.from(doc.output('arraybuffer'))
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${ho.nomor.replaceAll('/', '_')}.pdf"`,
    },
  })
}
