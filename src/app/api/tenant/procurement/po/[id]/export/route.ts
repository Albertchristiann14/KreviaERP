import { NextRequest, NextResponse } from 'next/server'
import { and, asc, eq } from 'drizzle-orm'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import * as XLSX from 'xlsx'
import { withTenant } from '@/db/tenant-context'
import {
  approvalActions,
  approvalRequests,
  masterVendors,
  projects,
  purchaseOrderItems,
  purchaseOrders,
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
  signersOrder: ['Procurement', 'Manajer Proyek', 'Direktur'],
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  try {
    await assertModuleAccess(tenant.id, 'purchase-procurement', session.userId, 'export')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const { id } = await context.params
  const format = req.nextUrl.searchParams.get('format') === 'xlsx' ? 'xlsx' : 'pdf'

  const payload = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [po] = await tdb.select().from(purchaseOrders).where(eq(purchaseOrders.id, id)).limit(1)
    if (!po) return null

    const items = await tdb
      .select()
      .from(purchaseOrderItems)
      .where(eq(purchaseOrderItems.poId, po.id))

    const [vendor] = await tdb
      .select()
      .from(masterVendors)
      .where(eq(masterVendors.id, po.vendorId))
      .limit(1)

    const [project] = po.projectId
      ? await tdb.select().from(projects).where(eq(projects.id, po.projectId)).limit(1)
      : [null]

    const [profileRow] = await tdb.select().from(tenantProfiles).limit(1)
    const profile: CompanyProfileForPrint = profileRow
      ? {
          companyName: profileRow.companyName,
          companyCode: profileRow.companyCode,
          npwp: profileRow.npwp,
          address: profileRow.address,
          phone: profileRow.phone,
          email: profileRow.email,
          printConfig: { ...DEFAULT_PRINT, ...profileRow.printConfig },
        }
      : {
          companyName: tenant.slug.toUpperCase(),
          companyCode: 'KRV',
          npwp: null,
          address: null,
          phone: null,
          email: null,
          printConfig: DEFAULT_PRINT,
        }

    const [apprReq] = await tdb
      .select()
      .from(approvalRequests)
      .where(and(eq(approvalRequests.docType, 'PO'), eq(approvalRequests.entityId, po.id)))
      .limit(1)

    const approvalHistory = apprReq
      ? await tdb
          .select()
          .from(approvalActions)
          .where(eq(approvalActions.requestId, apprReq.id))
          .orderBy(asc(approvalActions.stepOrder))
      : []

    return { po, items, vendor, project, profile, approvalHistory }
  })

  if (!payload) {
    return NextResponse.json({ message: 'PO tidak ditemukan.' }, { status: 404 })
  }

  const safeName = payload.po.nomor.replace(/[^a-zA-Z0-9_-]+/g, '_')

  if (format === 'xlsx') {
    const wb = XLSX.utils.book_new()
    const rows: Array<Array<string | number>> = [
      [payload.profile.companyName],
      [`PURCHASE ORDER: ${payload.po.nomor}`],
      [`Vendor: ${payload.vendor?.nama ?? '-'}`],
      [`Proyek: ${payload.project?.nama ?? 'Non-Proyek'}`],
      [],
      ['No', 'Uraian', 'Satuan', 'Qty', 'Harga Satuan', 'Subtotal'],
      ...payload.items.map((it, idx) => [
        idx + 1,
        it.uraian,
        it.satuan,
        toNumber(it.qtyOrdered),
        toNumber(it.hargaSatuan),
        toNumber(it.subtotal),
      ]),
      [],
      ['', '', '', '', 'Subtotal', toNumber(payload.po.subtotal)],
      ['', '', '', '', 'Diskon', toNumber(payload.po.diskon)],
      ['', '', '', '', 'Ongkos Kirim', toNumber(payload.po.ongkosKirim)],
      ['', '', '', '', `PPN (${toNumber(payload.po.ppnPercent)}%)`, toNumber(payload.po.nilaiPpn)],
      ['', '', '', '', `PPh (${toNumber(payload.po.pphPercent)}%)`, toNumber(payload.po.nilaiPph)],
      ['', '', '', '', 'GRAND TOTAL', toNumber(payload.po.grandTotal)],
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Purchase Order')
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${safeName}.xlsx"`,
      },
    })
  }

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  let y = drawCompanyLetterhead(doc, payload.profile)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.setTextColor(11, 31, 75)
  doc.text('PURCHASE ORDER (PO)', 14, y)
  y += 5

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(30, 41, 59)
  doc.text(`Nomor PO : ${payload.po.nomor} (v${payload.po.versionNumber})`, 14, y)
  doc.text(`Vendor   : ${payload.vendor?.nama ?? '-'}`, 110, y)
  y += 4.5
  doc.text(`Status   : ${payload.po.status.toUpperCase()}`, 14, y)
  doc.text(`Proyek   : ${payload.project ? `${payload.project.kode} ${payload.project.nama}` : 'Non-Proyek'}`, 110, y)
  y += 4.5
  doc.text(`Tgl Janji: ${formatTanggal(payload.po.tanggalKirimJanji)}`, 14, y)
  doc.text(`Termin   : ${payload.po.terminBayarHari} hari`, 110, y)
  y += 4.5
  doc.text(`Kirim Ke : ${payload.po.alamatKirim}`, 14, y)
  y += 7

  autoTable(doc, {
    startY: y,
    head: [['No', 'Uraian Barang / Jasa', 'Satuan', 'Qty', 'Harga Satuan', 'Subtotal']],
    body: payload.items.map((it, idx) => [
      String(idx + 1),
      it.uraian,
      it.satuan,
      toNumber(it.qtyOrdered).toLocaleString('id-ID'),
      formatRupiah(toNumber(it.hargaSatuan)),
      formatRupiah(toNumber(it.subtotal)),
    ]),
    theme: 'grid',
    headStyles: { fillColor: [11, 31, 75], textColor: [255, 255, 255], fontSize: 8 },
    styles: { fontSize: 8, cellPadding: 2 },
    margin: { left: 14, right: 14 },
  })

  const afterY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 25

  autoTable(doc, {
    startY: afterY + 4,
    body: [
      ['Subtotal', formatRupiah(toNumber(payload.po.subtotal))],
      ['Diskon', `-${formatRupiah(toNumber(payload.po.diskon))}`],
      ['Ongkos Kirim', formatRupiah(toNumber(payload.po.ongkosKirim))],
      [`PPN (${toNumber(payload.po.ppnPercent)}%)`, formatRupiah(toNumber(payload.po.nilaiPpn))],
      [`PPh (${toNumber(payload.po.pphPercent)}%)`, `-${formatRupiah(toNumber(payload.po.nilaiPph))}`],
      [
        { content: 'GRAND TOTAL PO', styles: { fontStyle: 'bold', fillColor: [232, 238, 248] } },
        {
          content: formatRupiah(toNumber(payload.po.grandTotal)),
          styles: { fontStyle: 'bold', fillColor: [232, 238, 248], halign: 'right' },
        },
      ],
    ],
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2 },
    columnStyles: { 0: { cellWidth: 110 }, 1: { halign: 'right' } },
    margin: { left: 14, right: 14 },
  })

  let curY =
    ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? afterY + 35) +
    6

  if (payload.profile.printConfig.showTerbilang) {
    doc.setFont('helvetica', 'bolditalic')
    doc.setFontSize(8.5)
    doc.setTextColor(11, 31, 75)
    doc.text(`Terbilang: ${terbilangRupiah(payload.po.grandTotal)}`, 14, curY)
    curY += 6
  }

  drawSignatureBlocks(
    doc,
    curY,
    payload.profile.printConfig.signersOrder,
    payload.approvalHistory
  )

  if (payload.profile.printConfig.showPageNumbers) {
    addPageNumbers(doc)
  }

  return new NextResponse(new Uint8Array(doc.output('arraybuffer')), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${safeName}.pdf"`,
    },
  })
}
