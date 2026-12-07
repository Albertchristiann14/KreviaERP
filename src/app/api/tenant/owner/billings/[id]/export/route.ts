import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { withTenant } from '@/db/tenant-context'
import {
  masterCustomers,
  ownerContracts,
  ownerProgressBillings,
  projects,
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
  signersOrder: ['Project Manager', 'Finance', 'Direktur'],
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
    const [b] = await tdb
      .select()
      .from(ownerProgressBillings)
      .where(eq(ownerProgressBillings.id, id))
      .limit(1)
    if (!b) return null
    const [contract] = await tdb
      .select()
      .from(ownerContracts)
      .where(eq(ownerContracts.id, b.contractId))
      .limit(1)
    const [project] = await tdb
      .select()
      .from(projects)
      .where(eq(projects.id, b.projectId))
      .limit(1)
    const [customer] = await tdb
      .select()
      .from(masterCustomers)
      .where(eq(masterCustomers.id, b.customerId))
      .limit(1)
    const [profile] = await tdb.select().from(tenantProfiles).limit(1)
    return { b, contract, project, customer, profile }
  })

  if (!payload) return NextResponse.json({ message: 'Faktur termin tidak ditemukan.' }, { status: 404 })

  const { b, contract, project, customer, profile } = payload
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
  doc.text(`FAKTUR TERMIN OWNER (TERMIN KE-${b.terminKe})`, 14, y)
  y += 7

  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'normal')
  doc.text(`No. Faktur: ${b.nomor}`, 14, y)
  doc.text(`Tanggal: ${formatTanggal(b.tanggalFaktur)}`, 140, y)
  y += 5
  doc.text(`Kontrak: ${contract?.nomor ?? '-'} | Proyek: ${project?.nama ?? '-'}`, 14, y)
  doc.text(`Jatuh Tempo: ${formatTanggal(b.tanggalJatuhTempo)}`, 140, y)
  y += 5
  doc.text(`Kepada Owner: ${customer?.nama ?? '-'} | Faktur Pajak: ${b.fakturPajakNomor ?? '-'}`, 14, y)
  y += 7

  autoTable(doc, {
    startY: y,
    head: [['Uraian Perhitungan Tagihan Termin', 'Tarif / Keterangan', 'Jumlah (Rp)']],
    body: [
      ['1. Prestasi Pekerjaan Kumulatif', 'Sesuai BAP/Milestone', formatRupiah(toNumber(b.nilaiPrestasiKumulatif))],
      ['2. Dikurangi: Tagihan Kumulatif Sebelumnya', '-', `(${formatRupiah(toNumber(b.nilaiTagihanSebelumnya))})`],
      ['3. Nilai Tagihan Periode Ini (Bruto)', '1 - 2', formatRupiah(toNumber(b.nilaiTagihanPeriodeIni))],
      ['4. Dikurangi: Pemotongan Uang Muka', `${toNumber(contract?.uangMukaPct ?? 0)}%`, `(${formatRupiah(toNumber(b.potonganUangMuka))})`],
      ['5. Dikurangi: Retensi Owner', `${toNumber(contract?.retensiPct ?? 0)}%`, `(${formatRupiah(toNumber(b.potonganRetensi))})`],
      ['6. Dikurangi: Potongan Lain / Denda', '-', `(${formatRupiah(toNumber(b.potonganLain))})`],
      ['7. Dasar Pengenaan Pajak (DPP)', '3 - 4 - 5 - 6', formatRupiah(toNumber(b.dppPeriodeIni))],
      ['8. Ditambah: PPN Keluaran', `${toNumber(b.ppnRatePct)}% (validasi pajak)`, formatRupiah(toNumber(b.nilaiPpn))],
      ['9. Dikurangi: PPh Dipotong Owner', `${toNumber(b.pphRatePct)}% (validasi pajak)`, `(${formatRupiah(toNumber(b.nilaiPph))})`],
      ['10. JUMLAH YANG HARUS DIBAYAR OWNER', '7 + 8 - 9', formatRupiah(toNumber(b.jumlahHarusDibayar))],
    ],
    styles: { fontSize: 8.5, cellPadding: 2.2 },
    headStyles: { fillColor: [26, 54, 93] },
  })

  const finalY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 60
  let cursorY = finalY + 7
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(8.5)
  doc.text(`Terbilang: ${terbilangRupiah(b.jumlahHarusDibayar)}`, 14, cursorY)
  cursorY += 10

  drawSignatureBlocks(doc, cursorY, DEFAULT_PRINT.signersOrder, [])
  addPageNumbers(doc)

  const buffer = Buffer.from(doc.output('arraybuffer'))
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${b.nomor.replaceAll('/', '_')}.pdf"`,
    },
  })
}
