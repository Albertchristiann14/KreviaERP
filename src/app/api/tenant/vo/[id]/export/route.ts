import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { withTenant } from '@/db/tenant-context'
import {
  projects,
  tenantProfiles,
  variationOrderItems,
  variationOrders,
  type PrintConfig,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { toNumber } from '@/lib/decimal'
import { formatRupiah, formatTanggal } from '@/lib/format'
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
  signersOrder: ['QS / Engineer', 'Manajer Proyek', 'Owner'],
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'variation-order-addendum', session.userId, 'export')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const { id } = await context.params
  const payload = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [vo] = await tdb
      .select()
      .from(variationOrders)
      .where(eq(variationOrders.id, id))
      .limit(1)
    if (!vo) return null
    const [project] = await tdb
      .select()
      .from(projects)
      .where(eq(projects.id, vo.projectId))
      .limit(1)
    const items = await tdb
      .select()
      .from(variationOrderItems)
      .where(eq(variationOrderItems.voId, id))
    const [profile] = await tdb.select().from(tenantProfiles).limit(1)
    return { vo, project, items, profile }
  })

  if (!payload) return NextResponse.json({ message: 'VO tidak ditemukan.' }, { status: 404 })

  const { vo, project, items, profile } = payload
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
  doc.text('SURAT PENGAJUAN VARIATION ORDER (VO) & EVALUASI DAMPAK', 14, y)
  y += 7

  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'normal')
  doc.text(`No. VO: ${vo.nomor}`, 14, y)
  doc.text(`Tanggal: ${formatTanggal(vo.tanggalPengajuan)}`, 140, y)
  y += 5
  doc.text(`Proyek: ${project?.nama ?? '-'} | Pemicu: ${vo.pemicu}`, 14, y)
  doc.text(`Dampak Waktu: ${vo.dampakWaktuHari} hari`, 140, y)
  y += 5
  doc.text(`Judul: ${vo.judul}`, 14, y)
  y += 7

  autoTable(doc, {
    startY: y,
    head: [['Jenis', 'Uraian', 'Sat', 'Vol Perubahan', 'Harga Owner', 'Subtotal Owner', 'Subtotal Biaya']],
    body: items.map((it) => [
      it.jenisPerubahan.toUpperCase(),
      it.uraian,
      it.satuan,
      toNumber(it.volumePerubahan).toLocaleString('id-ID', { maximumFractionDigits: 2 }),
      formatRupiah(toNumber(it.hargaSatuanOwner)),
      formatRupiah(toNumber(it.subtotalOwner)),
      formatRupiah(toNumber(it.subtotalBiaya)),
    ]),
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: [26, 54, 93] },
  })

  const finalY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 30
  let cursorY = finalY + 7
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9.5)
  doc.text(`Delta Nilai Owner: ${formatRupiah(toNumber(vo.deltaNilaiOwner))}`, 14, cursorY)
  cursorY += 5
  doc.text(`Delta Biaya RAB: ${formatRupiah(toNumber(vo.deltaBiayaRab))}`, 14, cursorY)
  cursorY += 5
  doc.text(`Delta Margin: ${formatRupiah(toNumber(vo.deltaMargin))}`, 14, cursorY)
  cursorY += 10

  drawSignatureBlocks(doc, cursorY, DEFAULT_PRINT.signersOrder, [])
  addPageNumbers(doc)

  const buffer = Buffer.from(doc.output('arraybuffer'))
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${vo.nomor.replaceAll('/', '_')}.pdf"`,
    },
  })
}
