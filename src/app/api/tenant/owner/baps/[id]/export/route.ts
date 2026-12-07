import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import { withTenant } from '@/db/tenant-context'
import {
  masterCustomers,
  ownerBapItems,
  ownerBaps,
  ownerContracts,
  projects,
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
    const [bap] = await tdb.select().from(ownerBaps).where(eq(ownerBaps.id, id)).limit(1)
    if (!bap) return null
    const [contract] = await tdb
      .select()
      .from(ownerContracts)
      .where(eq(ownerContracts.id, bap.contractId))
      .limit(1)
    const [project] = await tdb
      .select()
      .from(projects)
      .where(eq(projects.id, bap.projectId))
      .limit(1)
    const [customer] = await tdb
      .select()
      .from(masterCustomers)
      .where(eq(masterCustomers.id, bap.customerId))
      .limit(1)
    const items = await tdb.select().from(ownerBapItems).where(eq(ownerBapItems.bapId, id))
    const [profile] = await tdb.select().from(tenantProfiles).limit(1)
    return { bap, contract, project, customer, items, profile }
  })

  if (!payload) return NextResponse.json({ message: 'BAP tidak ditemukan.' }, { status: 404 })

  const { bap, contract, project, customer, items, profile } = payload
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
  doc.text('BERITA ACARA PROGRES PEKERJAAN (BAP OWNER)', 14, y)
  y += 7

  doc.setFontSize(9.5)
  doc.setFont('helvetica', 'normal')
  doc.text(`No. BAP: ${bap.nomor}`, 14, y)
  doc.text(`Tanggal: ${formatTanggal(bap.tanggalBap)}`, 140, y)
  y += 5
  doc.text(`Kontrak: ${contract?.nomor ?? '-'} | Periode: ${bap.periodeLabel}`, 14, y)
  doc.text(`Progres Kumulatif: ${toNumber(bap.persenKumulatif).toFixed(2)}%`, 140, y)
  y += 5
  doc.text(`Proyek: ${project?.nama ?? '-'} | Owner: ${customer?.nama ?? '-'}`, 14, y)
  y += 7

  if (items.length > 0) {
    autoTable(doc, {
      startY: y,
      head: [['Kode', 'Uraian BOQ', 'Nilai Item', '% Kum', 'Nilai Kumulatif', 'Nilai Periode Ini']],
      body: items.map((it) => [
        it.kode,
        it.uraian,
        formatRupiah(toNumber(it.nilaiItem)),
        `${toNumber(it.persenKumulatif).toFixed(2)}%`,
        formatRupiah(toNumber(it.nilaiKumulatif)),
        formatRupiah(toNumber(it.nilaiPeriodeIni)),
      ]),
      styles: { fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [26, 54, 93] },
    })
    y = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? y + 30) + 7
  }

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.text(`Prestasi Kumulatif: ${formatRupiah(toNumber(bap.nilaiPrestasiKumulatif))}`, 14, y)
  y += 5
  doc.text(`Prestasi Periode Ini: ${formatRupiah(toNumber(bap.nilaiPrestasiPeriodeIni))}`, 14, y)
  y += 10

  drawSignatureBlocks(doc, y, DEFAULT_PRINT.signersOrder, [])
  addPageNumbers(doc)

  const buffer = Buffer.from(doc.output('arraybuffer'))
  return new NextResponse(buffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${bap.nomor.replaceAll('/', '_')}.pdf"`,
    },
  })
}
