import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import type { PrintConfig } from '@/db/tenant/schema'
import { terbilangRupiah, toNumber } from '@/lib/decimal'
import { formatRupiah, formatTanggal } from '@/lib/format'

export interface CompanyProfileForPrint {
  companyName: string
  companyCode: string
  npwp: string | null
  address: string | null
  phone: string | null
  email: string | null
  printConfig: PrintConfig
}

export interface ApprovalSignInfo {
  stepOrder: number
  actorEmail: string
  action: string
  actedAt: Date | string
}

const NAVY: [number, number, number] = [11, 31, 75]
const SLATE: [number, number, number] = [71, 85, 105]

export function drawCompanyLetterhead(doc: jsPDF, profile: CompanyProfileForPrint): number {
  if (!profile.printConfig.showLetterhead) {
    return 16
  }

  const pageWidth = doc.internal.pageSize.getWidth()
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(14)
  doc.setTextColor(...NAVY)
  doc.text(profile.companyName.toUpperCase(), 14, 16)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(...SLATE)

  let y = 21
  if (profile.address) {
    doc.text(profile.address, 14, y)
    y += 4
  }
  const contactParts: string[] = []
  if (profile.phone) contactParts.push(`Telp: ${profile.phone}`)
  if (profile.email) contactParts.push(`Email: ${profile.email}`)
  if (profile.npwp) contactParts.push(`NPWP: ${profile.npwp}`)
  if (contactParts.length > 0) {
    doc.text(contactParts.join('  |  '), 14, y)
    y += 4
  }

  doc.setDrawColor(...NAVY)
  doc.setLineWidth(0.7)
  doc.line(14, y + 1, pageWidth - 14, y + 1)
  doc.setLineWidth(0.2)
  doc.line(14, y + 2.2, pageWidth - 14, y + 2.2)

  return y + 8
}

export function addPageNumbers(doc: jsPDF): void {
  const totalPages = doc.getNumberOfPages()
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()

  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(...SLATE)
    doc.text(`Halaman ${i} dari ${totalPages}`, pageWidth - 14, pageHeight - 8, {
      align: 'right',
    })
    doc.text('Dicetak oleh Krevia ERP', 14, pageHeight - 8)
  }
}

export function drawSignatureBlocks(
  doc: jsPDF,
  startY: number,
  signersOrder: string[],
  approvalHistory: ApprovalSignInfo[]
): void {
  const signers = signersOrder.length > 0 ? signersOrder : ['Disusun Oleh', 'Diperiksa Oleh', 'Disetujui Oleh']
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const usableWidth = pageWidth - 28
  const colWidth = usableWidth / signers.length

  let y = startY + 8
  if (y + 38 > pageHeight - 16) {
    doc.addPage()
    y = 20
  }

  const approvedActions = approvalHistory.filter((a) => a.action === 'setuju')

  signers.forEach((roleLabel, idx) => {
    const xCenter = 14 + colWidth * idx + colWidth / 2
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(8.5)
    doc.setTextColor(...NAVY)
    doc.text(roleLabel, xCenter, y, { align: 'center' })

    const matchedApproval =
      idx > 0 ? approvedActions[idx - 1] ?? approvedActions[approvedActions.length - 1] : undefined

    if (matchedApproval && idx > 0) {
      doc.setFont('helvetica', 'italic')
      doc.setFontSize(7.5)
      doc.setTextColor(22, 163, 74)
      doc.text(`[Disetujui ${formatTanggal(matchedApproval.actedAt)}]`, xCenter, y + 11, {
        align: 'center',
      })
    }

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(30, 41, 59)
    const signerName = matchedApproval && idx > 0 ? matchedApproval.actorEmail : '( .......................... )'
    doc.text(signerName, xCenter, y + 24, { align: 'center' })
  })
}

export interface RabPdfParams {
  profile: CompanyProfileForPrint
  project: {
    kode: string
    nama: string
    lokasi: string
    jenis: string
  }
  rab: {
    nomor: string
    judul: string
    versionNumber: number
    status: string
    isActiveBudget: boolean
    overheadPercent: string
    profitPercent: string
    ppnPercent: string
    roundingMode: string
    subtotalLangsung: string
    nilaiOverheadProfit: string
    nilaiPpn: string
    grandTotal: string
    lockedAt: Date | string | null
  }
  items: Array<{
    kode: string
    uraian: string
    satuan: string
    kategoriBiaya: string
    volume: string
    hargaSatuan: string
    jumlah: string
    bobotPercent: string
    isSectionHeader: boolean
  }>
  ahspDetails?: Array<{
    kode: string
    uraian: string
    satuan: string
    sumberReferensi: string
    totalHarga: string
    components: Array<{
      kategori: string
      uraian: string
      satuan: string
      koefisien: string
      hargaDasar: string
      subtotal: string
    }>
  }>
  approvalHistory: ApprovalSignInfo[]
}

export function buildRabPdfBuffer(params: RabPdfParams): ArrayBuffer {
  const { profile, project, rab, items, ahspDetails, approvalHistory } = params
  const cfg = profile.printConfig
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })

  let y = drawCompanyLetterhead(doc, profile)

  // Document Title
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.setTextColor(...NAVY)
  doc.text('RENCANA ANGGARAN BIAYA (RAB)', 14, y)
  y += 5

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(30, 41, 59)

  const metaLeft = [
    `Nomor RAB : ${rab.nomor} (v${rab.versionNumber})`,
    `Judul     : ${rab.judul}`,
    `Status    : ${rab.status.toUpperCase()}${rab.isActiveBudget ? ' [BUDGET AKTIF]' : ''}`,
  ]
  const metaRight = [
    `Proyek : ${project.kode} — ${project.nama}`,
    `Lokasi : ${project.lokasi} (${project.jenis})`,
    `Tanggal: ${formatTanggal(new Date())}`,
  ]

  metaLeft.forEach((line, i) => doc.text(line, 14, y + i * 4.5))
  metaRight.forEach((line, i) => doc.text(line, 110, y + i * 4.5))
  y += 16

  // Dynamic columns based on PrintConfig
  const headers: string[] = ['No']
  if (cfg.showCode) headers.push('Kode')
  headers.push('Uraian Pekerjaan')
  if (cfg.showUnit) headers.push('Sat')
  if (cfg.showVolume) headers.push('Volume')
  if (cfg.showUnitPrice) headers.push('Harga Satuan')
  headers.push('Jumlah (Rp)', 'Bobot')

  let rowCounter = 0
  const bodyRows: Array<Array<string | { content: string; colSpan?: number; styles?: Record<string, unknown> }>> = []

  for (const item of items) {
    if (item.isSectionHeader) {
      bodyRows.push([
        {
          content: `${item.kode ? item.kode + ' ' : ''}${item.uraian}`,
          colSpan: headers.length,
          styles: {
            fillColor: [232, 238, 248],
            textColor: NAVY,
            fontStyle: 'bold',
          },
        },
      ])
      continue
    }

    rowCounter += 1
    const row: string[] = [String(rowCounter)]
    if (cfg.showCode) row.push(item.kode)
    row.push(item.uraian)
    if (cfg.showUnit) row.push(item.satuan)
    if (cfg.showVolume) row.push(toNumber(item.volume).toLocaleString('id-ID', { maximumFractionDigits: 4 }))
    if (cfg.showUnitPrice) row.push(formatRupiah(toNumber(item.hargaSatuan)))
    row.push(formatRupiah(toNumber(item.jumlah)))
    row.push(`${toNumber(item.bobotPercent).toFixed(2)}%`)
    bodyRows.push(row)
  }

  autoTable(doc, {
    startY: y,
    head: [headers],
    body: bodyRows,
    theme: 'grid',
    headStyles: {
      fillColor: NAVY,
      textColor: [255, 255, 255],
      fontSize: 8,
      fontStyle: 'bold',
    },
    styles: {
      fontSize: 7.5,
      cellPadding: 2,
      textColor: [30, 41, 59],
    },
    margin: { left: 14, right: 14, bottom: 18 },
  })

  const afterTableY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 20

  // Summary box
  autoTable(doc, {
    startY: afterTableY + 4,
    body: [
      ['Subtotal Biaya Langsung', formatRupiah(toNumber(rab.subtotalLangsung))],
      [
        `Overhead (${toNumber(rab.overheadPercent)}%) + Profit (${toNumber(rab.profitPercent)}%)`,
        formatRupiah(toNumber(rab.nilaiOverheadProfit)),
      ],
      [`PPN (${toNumber(rab.ppnPercent)}%)`, formatRupiah(toNumber(rab.nilaiPpn))],
      [
        { content: 'GRAND TOTAL RAB', styles: { fontStyle: 'bold', fillColor: [232, 238, 248], textColor: NAVY } },
        {
          content: formatRupiah(toNumber(rab.grandTotal)),
          styles: { fontStyle: 'bold', fillColor: [232, 238, 248], textColor: NAVY, halign: 'right' },
        },
      ],
    ],
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.2 },
    columnStyles: {
      0: { cellWidth: 110 },
      1: { halign: 'right' },
    },
    margin: { left: 14, right: 14, bottom: 18 },
  })

  let currentY =
    (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? afterTableY + 32

  if (cfg.showTerbilang) {
    currentY += 6
    doc.setFont('helvetica', 'bolditalic')
    doc.setFontSize(8.5)
    doc.setTextColor(...NAVY)
    const terbilangText = `Terbilang: ${terbilangRupiah(rab.grandTotal)}`
    const wrapped = doc.splitTextToSize(terbilangText, doc.internal.pageSize.getWidth() - 28) as string[]
    doc.text(wrapped, 14, currentY)
    currentY += wrapped.length * 4
  }

  // Optional AHSP breakdown
  if ((cfg.preset === 'rinci' || cfg.showAnalysisBreakdown) && ahspDetails && ahspDetails.length > 0) {
    doc.addPage()
    let ahspY = drawCompanyLetterhead(doc, profile)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(11)
    doc.setTextColor(...NAVY)
    doc.text('LAMPIRAN ANALISIS HARGA SATUAN PEKERJAAN (AHSP)', 14, ahspY)
    ahspY += 6

    for (const ahsp of ahspDetails) {
      if (ahspY > doc.internal.pageSize.getHeight() - 40) {
        doc.addPage()
        ahspY = 20
      }
      doc.setFont('helvetica', 'bold')
      doc.setFontSize(8.5)
      doc.setTextColor(...NAVY)
      doc.text(`${ahsp.kode} — ${ahsp.uraian} (${ahsp.satuan}) [${ahsp.sumberReferensi}]`, 14, ahspY)
      ahspY += 2

      autoTable(doc, {
        startY: ahspY,
        head: [['Kategori', 'Uraian Komponen', 'Sat', 'Koefisien', 'Harga Dasar', 'Subtotal']],
        body: [
          ...ahsp.components.map((c) => [
            c.kategori.toUpperCase(),
            c.uraian,
            c.satuan,
            toNumber(c.koefisien).toFixed(4),
            formatRupiah(toNumber(c.hargaDasar)),
            formatRupiah(toNumber(c.subtotal)),
          ]),
          [
            { content: 'Total Harga Satuan', colSpan: 5, styles: { fontStyle: 'bold' } },
            { content: formatRupiah(toNumber(ahsp.totalHarga)), styles: { fontStyle: 'bold', halign: 'right' } },
          ],
        ],
        theme: 'grid',
        headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontSize: 7.5 },
        styles: { fontSize: 7.5, cellPadding: 1.8 },
        margin: { left: 14, right: 14, bottom: 18 },
      })

      ahspY =
        ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? ahspY + 20) + 6
    }
    currentY = ahspY
  }

  drawSignatureBlocks(doc, currentY, cfg.signersOrder, approvalHistory)

  if (cfg.showPageNumbers) {
    addPageNumbers(doc)
  }

  return doc.output('arraybuffer')
}

export interface ProjectPdfParams {
  profile: CompanyProfileForPrint
  project: {
    kode: string
    nama: string
    lokasi: string
    jenis: string
    status: string
    nilaiKontrak: string
    tanggalMulai: Date | string
    tanggalSelesai: Date | string
    ppnPercent: string
    retensiPercent: string
    uangMukaPercent: string
  }
  wbs: Array<{
    kodeWbs: string
    nama: string
    bobotPercent: string
    progresAktual: string
    tanggalMulaiRencana: Date | string
    tanggalSelesaiRencana: Date | string
  }>
  milestones: Array<{
    nama: string
    targetTanggal: Date | string
    aktualTanggal: Date | string | null
    status: string
  }>
}

export function buildProjectPdfBuffer(params: ProjectPdfParams): ArrayBuffer {
  const { profile, project, wbs, milestones } = params
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  let y = drawCompanyLetterhead(doc, profile)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.setTextColor(...NAVY)
  doc.text('RINGKASAN & JADWAL WBS PROYEK', 14, y)
  y += 6

  autoTable(doc, {
    startY: y,
    body: [
      ['Kode / Nama Proyek', `${project.kode} — ${project.nama}`],
      ['Lokasi / Jenis', `${project.lokasi} (${project.jenis})`],
      ['Status', project.status.toUpperCase()],
      ['Periode Kontrak', `${formatTanggal(project.tanggalMulai)} s/d ${formatTanggal(project.tanggalSelesai)}`],
      ['Nilai Kontrak', formatRupiah(toNumber(project.nilaiKontrak))],
      [
        'Retensi / DP / PPN',
        `${toNumber(project.retensiPercent)}% / ${toNumber(project.uangMukaPercent)}% / ${toNumber(project.ppnPercent)}%`,
      ],
    ],
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.2 },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 50, fillColor: [241, 245, 249] } },
    margin: { left: 14, right: 14 },
  })

  y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 35) + 8

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.setTextColor(...NAVY)
  doc.text('Work Breakdown Structure (WBS)', 14, y)
  y += 3

  autoTable(doc, {
    startY: y,
    head: [['Kode', 'Uraian WBS', 'Bobot', 'Progres', 'Mulai', 'Selesai']],
    body: wbs.map((w) => [
      w.kodeWbs,
      w.nama,
      `${toNumber(w.bobotPercent).toFixed(2)}%`,
      `${toNumber(w.progresAktual).toFixed(2)}%`,
      formatTanggal(w.tanggalMulaiRencana),
      formatTanggal(w.tanggalSelesaiRencana),
    ]),
    theme: 'grid',
    headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontSize: 8 },
    styles: { fontSize: 7.5, cellPadding: 2 },
    margin: { left: 14, right: 14, bottom: 18 },
  })

  if (milestones.length > 0) {
    y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y + 25) + 8
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(10)
    doc.setTextColor(...NAVY)
    doc.text('Milestone Proyek', 14, y)
    y += 3

    autoTable(doc, {
      startY: y,
      head: [['Milestone', 'Target', 'Aktual', 'Status']],
      body: milestones.map((m) => [
        m.nama,
        formatTanggal(m.targetTanggal),
        m.aktualTanggal ? formatTanggal(m.aktualTanggal) : '-',
        m.status.toUpperCase(),
      ]),
      theme: 'grid',
      headStyles: { fillColor: NAVY, textColor: [255, 255, 255], fontSize: 8 },
      styles: { fontSize: 7.5, cellPadding: 2 },
      margin: { left: 14, right: 14, bottom: 18 },
    })
  }

  if (profile.printConfig.showPageNumbers) {
    addPageNumbers(doc)
  }

  return doc.output('arraybuffer')
}
