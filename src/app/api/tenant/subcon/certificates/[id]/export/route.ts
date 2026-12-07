import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { withTenant } from '@/db/tenant-context'
import {
  masterVendors,
  projects,
  subconContracts,
  subconOpnames,
  subconPaymentCertificates,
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
  signersOrder: ['QS / Engineer', 'Manajer Proyek', 'Finance', 'Subkontraktor'],
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  try {
    await assertModuleAccess(tenant.id, 'subkontraktor-opname', session.userId, 'export')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const { id } = await context.params
  const payload = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [cert] = await tdb
      .select()
      .from(subconPaymentCertificates)
      .where(eq(subconPaymentCertificates.id, id))
      .limit(1)
    if (!cert) return null

    const [contract] = await tdb
      .select()
      .from(subconContracts)
      .where(eq(subconContracts.id, cert.contractId))
      .limit(1)
    const [project] = await tdb
      .select()
      .from(projects)
      .where(eq(projects.id, cert.projectId))
      .limit(1)
    const [vendor] = await tdb
      .select()
      .from(masterVendors)
      .where(eq(masterVendors.id, cert.vendorId))
      .limit(1)
    const opname = cert.opnameId
      ? (
          await tdb
            .select()
            .from(subconOpnames)
            .where(eq(subconOpnames.id, cert.opnameId))
            .limit(1)
        )[0]
      : null
    const [profile] = await tdb.select().from(tenantProfiles).limit(1)
    return { cert, contract, project, vendor, opname, profile }
  })

  if (!payload) return NextResponse.json({ message: 'Sertifikat tidak ditemukan.' }, { status: 404 })

  const { cert, contract, project, vendor, opname, profile } = payload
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
  doc.text(`SERTIFIKAT PEMBAYARAN SUBKONTRAKTOR (TERMIN KE-${cert.terminKe})`, 14, y)
  y += 7

  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'normal')
  doc.text(`No. Sertifikat: ${cert.nomor}`, 14, y)
  doc.text(`Tanggal: ${formatTanggal(cert.tanggalSertifikat)}`, 140, y)
  y += 5
  doc.text(`Kontrak: ${contract?.nomor ?? '-'} | Opname: ${opname?.nomor ?? '-'}`, 14, y)
  doc.text(`Jatuh Tempo: ${formatTanggal(cert.tanggalJatuhTempo)}`, 140, y)
  y += 5
  doc.text(`Proyek: ${project?.nama ?? '-'} | Subkon: ${vendor?.nama ?? '-'}`, 14, y)
  y += 7

  autoTable(doc, {
    startY: y,
    head: [['Komponen Perhitungan Sertifikat Pembayaran', 'Keterangan / Tarif', 'Jumlah (Rp)']],
    body: [
      ['1. Nilai Pekerjaan Kumulatif', 'Sesuai opname disetujui', formatRupiah(toNumber(cert.nilaiPekerjaanKumulatif))],
      ['2. Dikurangi: Pekerjaan Sudah Ditagih Sebelumnya', '-', `(${formatRupiah(toNumber(cert.nilaiPekerjaanSebelumnya))})`],
      ['3. Nilai Pekerjaan Periode Ini (Bruto)', '1 - 2', formatRupiah(toNumber(cert.nilaiPekerjaanPeriodeIni))],
      ['4. Dikurangi: Pemotongan Uang Muka', `${toNumber(contract?.uangMukaPct ?? 0)}% proporsional`, `(${formatRupiah(toNumber(cert.potonganUangMuka))})`],
      ['5. Dikurangi: Retensi Subkon', `${toNumber(contract?.retensiPct ?? 0)}%`, `(${formatRupiah(toNumber(cert.potonganRetensi))})`],
      ['6. Dikurangi: Potongan Denda / Material / Lain', 'Free issue & denda', `(${formatRupiah(toNumber(cert.potonganDenda) + toNumber(cert.potonganMaterial) + toNumber(cert.potonganLain))})`],
      ['7. Dasar Pengenaan Pajak (DPP) Periode Ini', '3 - 4 - 5 - 6', formatRupiah(toNumber(cert.dppPeriodeIni))],
      ['8. Ditambah: PPN Masukan', `${toNumber(cert.ppnRatePct)}% (validasi pajak)`, formatRupiah(toNumber(cert.nilaiPpn))],
      ['9. Dikurangi: PPh Dipotong', `${toNumber(cert.pphRatePct)}% (validasi pajak)`, `(${formatRupiah(toNumber(cert.nilaiPph))})`],
      ['10. TOTAL NILAI DIBAYAR PERIODE INI', '7 + 8 - 9', formatRupiah(toNumber(cert.nilaiDibayar))],
    ],
    styles: { fontSize: 8.5, cellPadding: 2.2 },
    headStyles: { fillColor: [26, 54, 93] },
  })

  const finalY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 60
  let cursorY = finalY + 7
  doc.setFont('helvetica', 'italic')
  doc.setFontSize(8.5)
  doc.text(`Terbilang: ${terbilangRupiah(cert.nilaiDibayar)}`, 14, cursorY)
  cursorY += 10

  drawSignatureBlocks(doc, cursorY, DEFAULT_PRINT.signersOrder, [])
  addPageNumbers(doc)

  const buffer = Buffer.from(doc.output('arraybuffer'))
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${cert.nomor.replaceAll('/', '_')}.pdf"`,
    },
  })
}
