import { NextRequest, NextResponse } from 'next/server'
import { asc, eq } from 'drizzle-orm'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { withTenant } from '@/db/tenant-context'
import {
  masterVendors,
  projects,
  subconContractItems,
  subconContracts,
  tenantProfiles,
  type PrintConfig,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { terbilangRupiah, toNumber } from '@/lib/decimal'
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
  signersOrder: ['QS / Engineer', 'Manajer Proyek', 'Subkontraktor'],
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  try {
    await assertModuleAccess(tenant.id, 'subkontraktor-opname', session.userId, 'export')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const { id } = await context.params

  const payload = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [contract] = await tdb
      .select()
      .from(subconContracts)
      .where(eq(subconContracts.id, id))
      .limit(1)
    if (!contract) return null

    const [project] = await tdb
      .select()
      .from(projects)
      .where(eq(projects.id, contract.projectId))
      .limit(1)
    const [vendor] = await tdb
      .select()
      .from(masterVendors)
      .where(eq(masterVendors.id, contract.vendorId))
      .limit(1)
    const items = await tdb
      .select()
      .from(subconContractItems)
      .where(eq(subconContractItems.contractId, id))
      .orderBy(asc(subconContractItems.sortOrder))
    const [profile] = await tdb.select().from(tenantProfiles).limit(1)

    return { contract, project, vendor, items, profile }
  })

  if (!payload) {
    return NextResponse.json({ message: 'Kontrak subkon tidak ditemukan.' }, { status: 404 })
  }

  const { contract, project, vendor, items, profile } = payload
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
  doc.text('SURAT PERINTAH KERJA / KONTRAK SUBKONTRAKTOR', 14, y)
  y += 7

  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'bold')
  doc.text(`No. Kontrak: ${contract.nomor}`, 14, y)
  doc.setFont('helvetica', 'normal')
  doc.text(`Tanggal: ${formatTanggal(contract.tanggalKontrak)}`, 140, y)
  y += 5
  doc.text(`Proyek: ${project?.kode ?? '-'} - ${project?.nama ?? '-'}`, 14, y)
  doc.text(`Status: ${contract.status.toUpperCase()}`, 140, y)
  y += 5
  doc.text(`Subkontraktor: ${vendor?.kode ?? '-'} - ${vendor?.nama ?? '-'}`, 14, y)
  doc.text(`Jenis: ${contract.jenisKontrak === 'lump_sum' ? 'Lump Sum' : 'Unit Price'}`, 140, y)
  y += 5
  doc.text(
    `Periode Pelaksanaan: ${formatTanggal(contract.tanggalMulai)} s/d ${formatTanggal(contract.tanggalSelesai)}`,
    14,
    y,
  )
  y += 5
  doc.text(
    `Uang Muka: ${toNumber(contract.uangMukaPct)}% | Retensi: ${toNumber(contract.retensiPct)}% | Pemeliharaan: ${contract.masaPemeliharaanHari} hari`,
    14,
    y,
  )
  y += 5
  doc.text(
    `PPN: ${toNumber(contract.ppnRatePct)}% | PPh: ${toNumber(contract.pphRatePct)}% (perlu divalidasi akuntan/konsultan pajak)`,
    14,
    y,
  )
  y += 7

  autoTable(doc, {
    startY: y,
    head: [['No', 'Kode', 'Uraian Pekerjaan', 'Satuan', 'Volume Efektif', 'Harga Satuan', 'Subtotal']],
    body: items.map((item, idx) => [
      String(idx + 1),
      item.kode || '-',
      item.uraian,
      item.satuan,
      toNumber(item.volumeEfektif).toLocaleString('id-ID', { maximumFractionDigits: 4 }),
      formatRupiah(toNumber(item.hargaSatuan)),
      formatRupiah(toNumber(item.subtotalEfektif)),
    ]),
    styles: { fontSize: 8.5, cellPadding: 2 },
    headStyles: { fillColor: [26, 54, 93] },
  })

  const finalY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 30
  let cursorY = finalY + 7

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.text(`Nilai Kontrak Awal: ${formatRupiah(toNumber(contract.nilaiKontrakAwal))}`, 14, cursorY)
  cursorY += 5
  doc.text(`Total Addendum: ${formatRupiah(toNumber(contract.totalAddendum))}`, 14, cursorY)
  cursorY += 5
  doc.text(`Nilai Kontrak Efektif: ${formatRupiah(toNumber(contract.nilaiKontrakEfektif))}`, 14, cursorY)
  cursorY += 5
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(8.5)
  doc.text(`Terbilang: ${terbilangRupiah(contract.nilaiKontrakEfektif)}`, 14, cursorY)
  cursorY += 10

  drawSignatureBlocks(doc, cursorY, DEFAULT_PRINT.signersOrder, [])
  addPageNumbers(doc)

  const buffer = Buffer.from(doc.output('arraybuffer'))
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${contract.nomor.replaceAll('/', '_')}.pdf"`,
    },
  })
}
