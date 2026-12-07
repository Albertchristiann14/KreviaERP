import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { jsPDF } from 'jspdf'
import { withTenant } from '@/db/tenant-context'
import {
  projectMeetingMinutes,
  projectRfis,
  projectSubmittals,
  projectTransmittals,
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
  showTerbilang: false,
  showPageNumbers: true,
  showLetterhead: true,
  signersOrder: ['Document Controller', 'Manajer Proyek', 'Penerima / Owner'],
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'dokumen-proyek', session.userId, 'export')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const { id } = await context.params
  const type = req.nextUrl.searchParams.get('type') ?? 'transmittal'

  const docData = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [profile] = await tdb.select().from(tenantProfiles).limit(1)
    if (type === 'rfi') {
      const [r] = await tdb.select().from(projectRfis).where(eq(projectRfis.id, id)).limit(1)
      return r ? { title: 'REQUEST FOR INFORMATION (RFI)', nomor: r.nomor, lines: [`Judul: ${r.judul}`, `Pertanyaan: ${r.pertanyaan}`, `Jawaban: ${r.jawaban ?? 'Belum dijawab'}`, `Status: ${r.status}`], profile } : null
    }
    if (type === 'submittal') {
      const [s] = await tdb.select().from(projectSubmittals).where(eq(projectSubmittals.id, id)).limit(1)
      return s ? { title: 'SUBMITTAL MATERIAL / SHOP DRAWING', nomor: s.nomor, lines: [`Judul: ${s.judul}`, `Jenis: ${s.jenis}`, `Revisi: ${s.revisiKe}`, `Status: ${s.status}`], profile } : null
    }
    if (type === 'meeting') {
      const [m] = await tdb.select().from(projectMeetingMinutes).where(eq(projectMeetingMinutes.id, id)).limit(1)
      return m ? { title: 'NOTULEN RAPAT PROYEK', nomor: m.nomor, lines: [`Judul: ${m.judul}`, `Tanggal: ${formatTanggal(m.tanggalRapat)}`, `Peserta: ${m.peserta}`, `Agenda: ${m.agenda}`, `Keputusan: ${m.keputusan}`], profile } : null
    }
    const [t] = await tdb.select().from(projectTransmittals).where(eq(projectTransmittals.id, id)).limit(1)
    return t ? { title: 'DOCUMENT TRANSMITTAL', nomor: t.nomor, lines: [`Tujuan: ${t.tujuanPihak} (${t.namaPenerima})`, `Maksud: ${t.maksud}`, `Dokumen: ${(t.daftarDokumen ?? []).join(', ')}`, `Status: ${t.status}`], profile } : null
  })

  if (!docData) return NextResponse.json({ message: 'Dokumen tidak ditemukan.' }, { status: 404 })

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const company: CompanyProfileForPrint = {
    companyName: docData.profile?.companyName ?? tenant.nama,
    companyCode: docData.profile?.companyCode ?? 'KRV',
    address: docData.profile?.address ?? null,
    phone: docData.profile?.phone ?? null,
    email: docData.profile?.email ?? null,
    npwp: docData.profile?.npwp ?? null,
    printConfig: docData.profile?.printConfig ?? DEFAULT_PRINT,
  }

  let y = drawCompanyLetterhead(doc, company)
  doc.setFontSize(12)
  doc.setFont('helvetica', 'bold')
  doc.text(docData.title, 14, y)
  y += 7
  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'normal')
  doc.text(`Nomor: ${docData.nomor}`, 14, y)
  y += 7

  for (const line of docData.lines) {
    doc.text(line, 14, y, { maxWidth: 180 })
    y += 7
  }
  y += 8

  drawSignatureBlocks(doc, y, DEFAULT_PRINT.signersOrder, [])
  addPageNumbers(doc)

  const buffer = Buffer.from(doc.output('arraybuffer'))
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${docData.nomor.replaceAll('/', '_')}.pdf"`,
    },
  })
}
