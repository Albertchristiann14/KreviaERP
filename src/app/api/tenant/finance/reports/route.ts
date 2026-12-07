import { NextRequest, NextResponse } from 'next/server'
import { and, asc, eq, gte, isNull, lte } from 'drizzle-orm'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import * as XLSX from 'xlsx'
import { withTenant } from '@/db/tenant-context'
import {
  accountMappings,
  apPayments,
  arReceipts,
  cashBankAccounts,
  chartOfAccounts,
  customerInvoices,
  journalEntries,
  journalLines,
  projects,
  tenantProfiles,
  vendorInvoices,
  type PrintConfig,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { addMoney, normalizeMoney, subMoney, toNumber } from '@/lib/decimal'
import { formatRupiah } from '@/lib/format'
import { addPageNumbers, drawCompanyLetterhead } from '@/lib/pdf-export'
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
  signersOrder: ['Akuntan', 'Finance Manager', 'Direktur'],
}

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  const sp = req.nextUrl.searchParams
  const format = sp.get('format')
  try {
    await assertModuleAccess(tenant.id, 'finance', session.userId, format ? 'export' : 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const projectId = sp.get('projectId') ?? ''
  const from = sp.get('from') ?? ''
  const to = sp.get('to') ?? ''

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const accounts = await tdb
      .select()
      .from(chartOfAccounts)
      .where(isNull(chartOfAccounts.deletedAt))
      .orderBy(asc(chartOfAccounts.kode))
    const accMap = new Map(accounts.map((a) => [a.id, a]))

    const jConds = [eq(journalEntries.status, 'posted')]
    if (from) jConds.push(gte(journalEntries.tanggal, new Date(from)))
    if (to) {
      const end = new Date(to)
      end.setHours(23, 59, 59, 999)
      jConds.push(lte(journalEntries.tanggal, end))
    }

    const postedJournals = await tdb.select().from(journalEntries).where(and(...jConds))
    const postedIds = new Set(postedJournals.map((j) => j.id))
    const allLines = await tdb.select().from(journalLines)

    const balByAcc = new Map<string, string>()
    const costByProj = new Map<string, string>()

    for (const l of allLines) {
      if (!postedIds.has(l.journalId)) continue
      if (projectId && l.projectId !== projectId) continue
      const acc = accMap.get(l.accountId)
      if (!acc) continue

      const delta =
        acc.normalBalance === 'debit'
          ? subMoney(l.debit, l.kredit)
          : subMoney(l.kredit, l.debit)
      balByAcc.set(l.accountId, addMoney(balByAcc.get(l.accountId) ?? '0.00', delta))

      if (l.projectId && acc.kategori === 'beban_pokok') {
        costByProj.set(
          l.projectId,
          addMoney(costByProj.get(l.projectId) ?? '0.00', subMoney(l.debit, l.kredit))
        )
      }
    }

    const buildSection = (kategori: string) =>
      accounts
        .filter((a) => !a.isHeader && a.kategori === kategori)
        .map((a) => ({
          id: a.id,
          kode: a.kode,
          nama: a.nama,
          saldo: toNumber(balByAcc.get(a.id) ?? '0.00'),
        }))
        .filter((r) => Math.abs(r.saldo) > 0.001)

    const aset = buildSection('aset')
    const kewajiban = buildSection('kewajiban')
    const ekuitas = buildSection('ekuitas')
    const pendapatan = buildSection('pendapatan')
    const bebanPokok = buildSection('beban_pokok')
    const bebanUsaha = buildSection('beban_usaha')

    const totalPendapatan = pendapatan.reduce((s, r) => s + r.saldo, 0)
    const totalBebanPokok = bebanPokok.reduce((s, r) => s + r.saldo, 0)
    const labaKotor = Number((totalPendapatan - totalBebanPokok).toFixed(2))
    const totalBebanUsaha = bebanUsaha.reduce((s, r) => s + r.saldo, 0)
    const labaBersih = Number((labaKotor - totalBebanUsaha).toFixed(2))

    const totalAset = Number(aset.reduce((s, r) => s + r.saldo, 0).toFixed(2))
    const totalKewajiban = Number(kewajiban.reduce((s, r) => s + r.saldo, 0).toFixed(2))
    const totalEkuitas = Number(
      (ekuitas.reduce((s, r) => s + r.saldo, 0) + labaBersih).toFixed(2)
    )

    // Arus Kas langsung sederhana
    const receipts = await tdb.select().from(arReceipts)
    const payments = await tdb.select().from(apPayments).where(eq(apPayments.status, 'posted'))
    const kasMasuk = receipts.reduce((s, r) => s + toNumber(r.totalDiterima), 0)
    const kasKeluar = payments.reduce((s, p) => s + toNumber(p.totalBayar), 0)

    // Rekap Pajak
    const vInvs = await tdb.select().from(vendorInvoices)
    const cInvs = await tdb.select().from(customerInvoices)
    const ppnMasukan = vInvs
      .filter((v) => v.status !== 'draft' && v.status !== 'dibatalkan')
      .map((v) => ({
        nomor: v.nomor,
        fakturPajak: v.fakturPajakNomor || '-',
        tanggal: v.tanggalInvoice,
        dpp: toNumber(v.subtotal),
        ppn: toNumber(v.nilaiPpn),
        pph: toNumber(v.nilaiPph),
      }))
    const ppnKeluaran = cInvs
      .filter((c) => c.status !== 'draft' && c.status !== 'dibatalkan')
      .map((c) => ({
        nomor: c.nomor,
        fakturPajak: c.fakturPajakKeluaran || '-',
        tanggal: c.tanggalInvoice,
        dpp: toNumber(c.subtotal),
        ppn: toNumber(c.nilaiPpn),
      }))

    // Dashboard KPIs
    const cbAccounts = await tdb.select().from(cashBankAccounts).where(isNull(cashBankAccounts.deletedAt))
    const totalCashBank = cbAccounts.reduce(
      (s, c) => s + toNumber(balByAcc.get(c.coaAccountId) ?? '0.00'),
      0
    )
    const totalHutang = vInvs
      .filter((v) => v.status !== 'draft' && v.status !== 'dibatalkan')
      .reduce((s, v) => s + toNumber(v.sisaTagihan), 0)
    const totalPiutang = cInvs
      .filter((c) => c.status !== 'draft' && c.status !== 'dibatalkan')
      .reduce((s, c) => s + toNumber(c.sisaTagihan), 0)

    const in7Days = new Date(Date.now() + 7 * 86_400_000)
    const apDue7Days = vInvs.filter(
      (v) => toNumber(v.sisaTagihan) > 0 && v.tanggalJatuhTempo <= in7Days
    ).length
    const arDue7Days = cInvs.filter(
      (c) => toNumber(c.sisaTagihan) > 0 && c.tanggalJatuhTempo <= in7Days
    ).length

    const projs = await tdb.select({ id: projects.id, kode: projects.kode, nama: projects.nama }).from(projects)
    const costByProjectChart = projs.map((p) => ({
      name: p.kode,
      biaya: toNumber(costByProj.get(p.id) ?? '0.00'),
    }))

    const [profileRow] = await tdb.select().from(tenantProfiles).limit(1)

    return {
      dashboard: {
        totalCashBank: Number(totalCashBank.toFixed(2)),
        totalHutang: Number(totalHutang.toFixed(2)),
        totalPiutang: Number(totalPiutang.toFixed(2)),
        labaBersih,
        apDue7Days,
        arDue7Days,
        costByProjectChart,
        cashFlowChart: [
          { name: 'Kas Masuk (AR)', nilai: Number(kasMasuk.toFixed(2)) },
          { name: 'Kas Keluar (AP)', nilai: Number(kasKeluar.toFixed(2)) },
        ],
      },
      balanceSheet: {
        aset,
        kewajiban,
        ekuitas,
        labaBerjalan: labaBersih,
        totalAset,
        totalKewajiban,
        totalEkuitas,
        isBalanced: Math.abs(totalAset - (totalKewajiban + totalEkuitas)) <= 0.01,
      },
      incomeStatement: {
        pendapatan,
        bebanPokok,
        bebanUsaha,
        totalPendapatan,
        totalBebanPokok,
        labaKotor,
        totalBebanUsaha,
        labaBersih,
      },
      cashFlow: {
        kasMasuk: Number(kasMasuk.toFixed(2)),
        kasKeluar: Number(kasKeluar.toFixed(2)),
        arusKasBersih: Number((kasMasuk - kasKeluar).toFixed(2)),
      },
      taxRecap: {
        ppnMasukan,
        ppnKeluaran,
        totalPpnMasukan: ppnMasukan.reduce((s, r) => s + r.ppn, 0),
        totalPpnKeluaran: ppnKeluaran.reduce((s, r) => s + r.ppn, 0),
        totalPphDipotong: ppnMasukan.reduce((s, r) => s + r.pph, 0),
      },
      profile: profileRow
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
          },
    }
  })

  if (format === 'xlsx') {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['Kelompok', 'Kode', 'Nama Akun', 'Saldo'],
        ...data.balanceSheet.aset.map((r) => ['ASET', r.kode, r.nama, r.saldo]),
        ...data.balanceSheet.kewajiban.map((r) => ['KEWAJIBAN', r.kode, r.nama, r.saldo]),
        ...data.balanceSheet.ekuitas.map((r) => ['EKUITAS', r.kode, r.nama, r.saldo]),
        ['EKUITAS', '-', 'Laba Tahun Berjalan', data.balanceSheet.labaBerjalan],
      ]),
      'Neraca'
    )
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['Kelompok', 'Kode', 'Nama Akun', 'Jumlah'],
        ...data.incomeStatement.pendapatan.map((r) => ['PENDAPATAN', r.kode, r.nama, r.saldo]),
        ...data.incomeStatement.bebanPokok.map((r) => ['BEBAN POKOK', r.kode, r.nama, r.saldo]),
        ...data.incomeStatement.bebanUsaha.map((r) => ['BEBAN USAHA', r.kode, r.nama, r.saldo]),
        ['RINGKASAN', '-', 'Laba Bersih', data.incomeStatement.labaBersih],
      ]),
      'Laba Rugi'
    )
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['Jenis', 'No. Invoice', 'Faktur Pajak', 'DPP', 'PPN', 'PPh'],
        ...data.taxRecap.ppnMasukan.map((r) => ['PPN Masukan', r.nomor, r.fakturPajak, r.dpp, r.ppn, r.pph]),
        ...data.taxRecap.ppnKeluaran.map((r) => ['PPN Keluaran', r.nomor, r.fakturPajak, r.dpp, r.ppn, 0]),
      ]),
      'Rekap Pajak'
    )
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="laporan-keuangan-krevia.xlsx"',
      },
    })
  }

  if (format === 'pdf') {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
    let y = drawCompanyLetterhead(doc, data.profile)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.setTextColor(11, 31, 75)
    doc.text('LAPORAN NERACA & LABA RUGI', 14, y)
    y += 5

    autoTable(doc, {
      startY: y,
      head: [['Kelompok', 'Kode', 'Akun', 'Saldo (IDR)']],
      body: [
        ...data.balanceSheet.aset.map((r) => ['ASET', r.kode, r.nama, formatRupiah(r.saldo)]),
        ['TOTAL ASET', '', '', formatRupiah(data.balanceSheet.totalAset)],
        ...data.balanceSheet.kewajiban.map((r) => ['KEWAJIBAN', r.kode, r.nama, formatRupiah(r.saldo)]),
        ...data.balanceSheet.ekuitas.map((r) => ['EKUITAS', r.kode, r.nama, formatRupiah(r.saldo)]),
        ['LABA BERJALAN', '', '', formatRupiah(data.balanceSheet.labaBerjalan)],
        [
          'TOTAL KEWAJIBAN + EKUITAS',
          '',
          '',
          formatRupiah(data.balanceSheet.totalKewajiban + data.balanceSheet.totalEkuitas),
        ],
      ],
      theme: 'grid',
      headStyles: { fillColor: [11, 31, 75], textColor: [255, 255, 255], fontSize: 8 },
      styles: { fontSize: 7.5, cellPadding: 2 },
      margin: { left: 14, right: 14, bottom: 18 },
    })

    if (data.profile.printConfig.showPageNumbers) addPageNumbers(doc)
    return new NextResponse(new Uint8Array(doc.output('arraybuffer')), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline; filename="laporan-keuangan.pdf"',
      },
    })
  }

  return NextResponse.json(data)
}
