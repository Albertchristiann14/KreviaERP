import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { withTenant } from '@/db/tenant-context'
import {
  masterVendors,
  projects,
  subconContractItems,
  subconContracts,
  subconOpnameItems,
  subconOpnames,
  tenantProfiles,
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
  signersOrder: ['QS / Pelaksana', 'Site Manager', 'Manajer Proyek', 'Subkontraktor'],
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
    const [opname] = await tdb
      .select()
      .from(subconOpnames)
      .where(eq(subconOpnames.id, id))
      .limit(1)
    if (!opname) return null
    const [contract] = await tdb
      .select()
      .from(subconContracts)
      .where(eq(subconContracts.id, opname.contractId))
      .limit(1)
    const [project] = await tdb
      .select()
      .from(projects)
      .where(eq(projects.id, opname.projectId))
      .limit(1)
    const vendor = contract
      ? (
          await tdb
            .select()
            .from(masterVendors)
            .where(eq(masterVendors.id, contract.vendorId))
            .limit(1)
        )[0]
      : null
    const items = await tdb
      .select({
        item: subconOpnameItems,
        uraian: subconContractItems.uraian,
        satuan: subconContractItems.satuan,
      })
      .from(subconOpnameItems)
      .leftJoin(subconContractItems, eq(subconOpnameItems.contractItemId, subconContractItems.id))
      .where(eq(subconOpnameItems.opnameId, id))
    const [profile] = await tdb.select().from(tenantProfiles).limit(1)
    return { opname, contract, project, vendor, items, profile }
  })

  if (!payload) return NextResponse.json({ message: 'Opname tidak ditemukan.' }, { status: 404 })

  const { opname, contract, project, vendor, items, profile } = payload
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
  doc.text('BERITA ACARA OPNAME PROGRES SUBKONTRAKTOR', 14, y)
  y += 7

  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'normal')
  doc.text(`No. Opname: ${opname.nomor}`, 14, y)
  doc.text(`Tanggal: ${formatTanggal(opname.tanggalOpname)}`, 140, y)
  y += 5
  doc.text(`Kontrak: ${contract?.nomor ?? '-'} | Periode: ${opname.periodeLabel}`, 14, y)
  doc.text(`Status: ${opname.status.toUpperCase()}`, 140, y)
  y += 5
  doc.text(`Proyek: ${project?.nama ?? '-'} | Subkon: ${vendor?.nama ?? '-'}`, 14, y)
  y += 7

  autoTable(doc, {
    startY: y,
    head: [['No', 'Uraian', 'Sat', 'Vol Kontrak', 'Vol Lalu', 'Vol Ini', 'Vol Kum', '% Kum', 'Nilai Periode Ini']],
    body: items.map((r, idx) => [
      String(idx + 1),
      r.uraian ?? '-',
      r.satuan ?? 'ls',
      toNumber(r.item.volumeKontrakEfektif).toLocaleString('id-ID', { maximumFractionDigits: 2 }),
      toNumber(r.item.volumeLalu).toLocaleString('id-ID', { maximumFractionDigits: 2 }),
      toNumber(r.item.volumePeriodeIni).toLocaleString('id-ID', { maximumFractionDigits: 2 }),
      toNumber(r.item.volumeKumulatif).toLocaleString('id-ID', { maximumFractionDigits: 2 }),
      `${toNumber(r.item.persenKumulatif).toFixed(2)}%`,
      formatRupiah(toNumber(r.item.nilaiPeriodeIni)),
    ]),
    styles: { fontSize: 8, cellPadding: 2 },
    headStyles: { fillColor: [26, 54, 93] },
  })

  const finalY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 30
  let cursorY = finalY + 7
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.text(`Nilai Kumulatif: ${formatRupiah(toNumber(opname.nilaiKumulatif))}`, 14, cursorY)
  cursorY += 5
  doc.text(`Nilai Periode Ini: ${formatRupiah(toNumber(opname.nilaiPeriodeIni))}`, 14, cursorY)
  cursorY += 10

  drawSignatureBlocks(doc, cursorY, DEFAULT_PRINT.signersOrder, [])
  addPageNumbers(doc)

  const buffer = Buffer.from(doc.output('arraybuffer'))
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${opname.nomor.replaceAll('/', '_')}.pdf"`,
    },
  })
}
