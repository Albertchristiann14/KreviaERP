import { NextRequest, NextResponse } from 'next/server'
import { and, asc, eq, gte, isNull, lte } from 'drizzle-orm'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import * as XLSX from 'xlsx'
import { withTenant } from '@/db/tenant-context'
import {
  chartOfAccounts,
  journalEntries,
  journalLines,
  tenantProfiles,
  type PrintConfig,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { addMoney, subMoney, toNumber } from '@/lib/decimal'
import { formatRupiah, formatTanggal } from '@/lib/format'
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
  signersOrder: ['Akuntan', 'Finance Manager'],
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

  const mode = sp.get('mode') === 'trial_balance' ? 'trial_balance' : 'general_ledger'
  const accountId = sp.get('accountId') ?? ''
  const projectId = sp.get('projectId') ?? ''
  const from = sp.get('from') ?? ''
  const to = sp.get('to') ?? ''

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const accounts = await tdb
      .select()
      .from(chartOfAccounts)
      .where(isNull(chartOfAccounts.deletedAt))
      .orderBy(asc(chartOfAccounts.kode))

    const entryConds = [eq(journalEntries.status, 'posted')]
    if (from) entryConds.push(gte(journalEntries.tanggal, new Date(from)))
    if (to) {
      const end = new Date(to)
      end.setHours(23, 59, 59, 999)
      entryConds.push(lte(journalEntries.tanggal, end))
    }

    const entries = await tdb
      .select()
      .from(journalEntries)
      .where(and(...entryConds))
      .orderBy(asc(journalEntries.tanggal), asc(journalEntries.createdAt))

    const allLines = await tdb.select().from(journalLines)
    const entryMap = new Map(entries.map((e) => [e.id, e]))
    const accMap = new Map(accounts.map((a) => [a.id, a]))

    if (mode === 'trial_balance') {
      const totals = new Map<string, { debit: string; kredit: string }>()
      for (const l of allLines) {
        const entry = entryMap.get(l.journalId)
        if (!entry) continue
        if (projectId && l.projectId !== projectId) continue
        const prev = totals.get(l.accountId) ?? { debit: '0.00', kredit: '0.00' }
        totals.set(l.accountId, {
          debit: addMoney(prev.debit, l.debit),
          kredit: addMoney(prev.kredit, l.kredit),
        })
      }

      const rows = accounts
        .filter((a) => !a.isHeader)
        .map((a) => {
          const t = totals.get(a.id) ?? { debit: '0.00', kredit: '0.00' }
          const saldo =
            a.normalBalance === 'debit'
              ? subMoney(t.debit, t.kredit)
              : subMoney(t.kredit, t.debit)
          return {
            accountId: a.id,
            kode: a.kode,
            nama: a.nama,
            kategori: a.kategori,
            normalBalance: a.normalBalance,
            debit: toNumber(t.debit),
            kredit: toNumber(t.kredit),
            saldoAkhir: toNumber(saldo),
          }
        })
        .filter((r) => r.debit > 0 || r.kredit > 0)

      const totalDebit = rows.reduce((s, r) => s + r.debit, 0)
      const totalKredit = rows.reduce((s, r) => s + r.kredit, 0)

      return { mode, rows, totalDebit, totalKredit, accounts }
    }

    // General Ledger per accountId (atau semua akun posting)
    let running = '0.00'
    const selectedAcc = accountId ? accMap.get(accountId) : null
    const normalBal = selectedAcc?.normalBalance ?? 'debit'

    const glRows = allLines
      .map((l) => {
        const entry = entryMap.get(l.journalId)
        if (!entry) return null
        if (accountId && l.accountId !== accountId) return null
        if (projectId && l.projectId !== projectId) return null
        return { l, entry, acc: accMap.get(l.accountId) }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => a.entry.tanggal.getTime() - b.entry.tanggal.getTime())
      .map(({ l, entry, acc }) => {
        if (normalBal === 'debit') {
          running = subMoney(addMoney(running, l.debit), l.kredit)
        } else {
          running = subMoney(addMoney(running, l.kredit), l.debit)
        }
        return {
          journalId: entry.id,
          nomor: entry.nomor,
          tanggal: entry.tanggal,
          sourceDocType: entry.sourceDocType,
          sourceDocId: entry.sourceDocId,
          sourceDocNumber: entry.sourceDocNumber,
          accountCode: acc?.kode ?? '-',
          accountName: acc?.nama ?? '-',
          deskripsi: l.deskripsi ?? entry.deskripsi,
          debit: toNumber(l.debit),
          kredit: toNumber(l.kredit),
          saldoBerjalan: toNumber(running),
        }
      })

    const [profileRow] = await tdb.select().from(tenantProfiles).limit(1)

    return {
      mode,
      rows: glRows,
      accounts,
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
    if (data.mode === 'trial_balance') {
      const rows = [
        ['Kode Akun', 'Nama Akun', 'Kategori', 'Debit', 'Kredit', 'Saldo Akhir'],
        ...(data.rows as Array<{ kode: string; nama: string; kategori: string; debit: number; kredit: number; saldoAkhir: number }>).map((r) => [
          r.kode,
          r.nama,
          r.kategori,
          r.debit,
          r.kredit,
          r.saldoAkhir,
        ]),
      ]
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Neraca Saldo')
    } else {
      const rows = [
        ['Tanggal', 'Nomor Jurnal', 'Sumber', 'Akun', 'Deskripsi', 'Debit', 'Kredit', 'Saldo Berjalan'],
        ...(data.rows as Array<{ tanggal: Date; nomor: string; sourceDocNumber: string; accountCode: string; accountName: string; deskripsi: string; debit: number; kredit: number; saldoBerjalan: number }>).map((r) => [
          formatTanggal(r.tanggal),
          r.nomor,
          r.sourceDocNumber,
          `${r.accountCode} ${r.accountName}`,
          r.deskripsi,
          r.debit,
          r.kredit,
          r.saldoBerjalan,
        ]),
      ]
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Buku Besar')
    }
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${mode}.xlsx"`,
      },
    })
  }

  if (format === 'pdf' && 'profile' in data && data.profile) {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
    let y = drawCompanyLetterhead(doc, data.profile)
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.setTextColor(11, 31, 75)
    doc.text('BUKU BESAR (GENERAL LEDGER)', 14, y)
    y += 5

    autoTable(doc, {
      startY: y,
      head: [['Tanggal', 'No. Jurnal', 'Akun', 'Uraian', 'Debit', 'Kredit', 'Saldo']],
      body: (data.rows as Array<{ tanggal: Date; nomor: string; accountCode: string; accountName: string; deskripsi: string; debit: number; kredit: number; saldoBerjalan: number }>).map((r) => [
        formatTanggal(r.tanggal),
        r.nomor,
        `${r.accountCode} ${r.accountName}`,
        r.deskripsi,
        formatRupiah(r.debit),
        formatRupiah(r.kredit),
        formatRupiah(r.saldoBerjalan),
      ]),
      theme: 'grid',
      headStyles: { fillColor: [11, 31, 75], textColor: [255, 255, 255], fontSize: 7.5 },
      styles: { fontSize: 7.5, cellPadding: 1.8 },
      margin: { left: 14, right: 14, bottom: 16 },
    })

    if (data.profile.printConfig.showPageNumbers) addPageNumbers(doc)
    return new NextResponse(new Uint8Array(doc.output('arraybuffer')), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline; filename="buku-besar.pdf"',
      },
    })
  }

  return NextResponse.json(data)
}
