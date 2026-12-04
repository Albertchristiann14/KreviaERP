import { NextRequest, NextResponse } from 'next/server'
import { asc, eq, inArray, and } from 'drizzle-orm'
import * as XLSX from 'xlsx'
import { getTenantAuthContext } from '@/lib/tenant-server'
import { assertModuleAccess } from '@/lib/access'
import { withTenant } from '@/db/tenant-context'
import {
  ahspComponents,
  ahspItems,
  approvalActions,
  approvalRequests,
  projects,
  rabDocuments,
  rabItems,
  tenantProfiles,
  type PrintConfig,
} from '@/db/tenant/schema'
import { buildRabPdfBuffer, type CompanyProfileForPrint } from '@/lib/pdf-export'
import { addMoney, terbilangRupiah, toNumber } from '@/lib/decimal'

const DEFAULT_PRINT_CONFIG: PrintConfig = {
  preset: 'ringkas',
  showCode: true,
  showUnit: true,
  showVolume: true,
  showUnitPrice: true,
  showAnalysisBreakdown: false,
  showTerbilang: true,
  showPageNumbers: true,
  showLetterhead: true,
  signersOrder: ['Disusun Oleh', 'Diperiksa Oleh', 'Disetujui Oleh'],
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ error: 'Sesi tidak valid.' }, { status: 401 })
  }

  try {
    await assertModuleAccess(tenant.id, 'rab-estimasi-biaya', session.userId, 'export')
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Akses ekspor ditolak.' },
      { status: 403 }
    )
  }

  const { id } = await context.params
  const format = req.nextUrl.searchParams.get('format') === 'xlsx' ? 'xlsx' : 'pdf'

  const payload = await withTenant(
    { id: tenant.id, slug: tenant.slug },
    async (db) => {
      const [rab] = await db.select().from(rabDocuments).where(eq(rabDocuments.id, id)).limit(1)
      if (!rab) return null

      const [project] = await db
        .select()
        .from(projects)
        .where(eq(projects.id, rab.projectId))
        .limit(1)
      if (!project) return null

      const items = await db
        .select()
        .from(rabItems)
        .where(eq(rabItems.rabId, rab.id))
        .orderBy(asc(rabItems.urutan))

      const [profileRow] = await db.select().from(tenantProfiles).limit(1)
      const profile: CompanyProfileForPrint = profileRow
        ? {
            companyName: profileRow.companyName,
            companyCode: profileRow.companyCode,
            npwp: profileRow.npwp,
            address: profileRow.address,
            phone: profileRow.phone,
            email: profileRow.email,
            printConfig: { ...DEFAULT_PRINT_CONFIG, ...profileRow.printConfig },
          }
        : {
            companyName: tenant.slug.toUpperCase(),
            companyCode: 'KRV',
            npwp: null,
            address: null,
            phone: null,
            email: null,
            printConfig: DEFAULT_PRINT_CONFIG,
          }

      const ahspIds = Array.from(
        new Set(items.map((i) => i.ahspId).filter((v): v is string => Boolean(v)))
      )
      const ahspDetails =
        ahspIds.length > 0
          ? await (async () => {
              const headers = await db
                .select()
                .from(ahspItems)
                .where(inArray(ahspItems.id, ahspIds))
              const comps = await db
                .select()
                .from(ahspComponents)
                .where(inArray(ahspComponents.ahspId, ahspIds))
              return headers.map((h) => ({
                kode: h.kode,
                uraian: h.uraian,
                satuan: h.satuan,
                sumberReferensi: h.sumberReferensi,
                totalHarga: h.totalHarga,
                components: comps
                  .filter((c) => c.ahspId === h.id)
                  .map((c) => ({
                    kategori: c.kategori,
                    uraian: c.uraian,
                    satuan: c.satuan,
                    koefisien: c.koefisien,
                    hargaDasar: c.hargaDasar,
                    subtotal: c.subtotal,
                  })),
              }))
            })()
          : []

      const [reqRow] = await db
        .select()
        .from(approvalRequests)
        .where(
          and(
            eq(approvalRequests.docType, 'rab'),
            eq(approvalRequests.entityId, rab.id)
          )
        )
        .limit(1)

      const approvalHistory = reqRow
        ? await db
            .select()
            .from(approvalActions)
            .where(eq(approvalActions.requestId, reqRow.id))
            .orderBy(asc(approvalActions.stepOrder))
        : []

      return { rab, project, items, profile, ahspDetails, approvalHistory }
    }
  )

  if (!payload) {
    return NextResponse.json({ error: 'Dokumen RAB tidak ditemukan.' }, { status: 404 })
  }

  const safeFilename = payload.rab.nomor.replace(/[^a-zA-Z0-9_-]+/g, '_')

  if (format === 'xlsx') {
    const wb = XLSX.utils.book_new()

    const rabSheetRows: Array<Array<string | number>> = [
      [payload.profile.companyName],
      [`RENCANA ANGGARAN BIAYA (RAB) — ${payload.rab.nomor} (v${payload.rab.versionNumber})`],
      [`Proyek: ${payload.project.kode} - ${payload.project.nama}`],
      [`Lokasi: ${payload.project.lokasi} | Status: ${payload.rab.status.toUpperCase()}`],
      [],
      ['No', 'Kode', 'Uraian Pekerjaan', 'Satuan', 'Kategori', 'Volume', 'Harga Satuan', 'Jumlah', 'Bobot (%)'],
    ]

    let idx = 0
    const categoryTotals = new Map<string, string>()

    for (const item of payload.items) {
      if (item.isSectionHeader) {
        rabSheetRows.push(['', item.kode, item.uraian, '', '', '', '', '', ''])
        continue
      }
      idx += 1
      rabSheetRows.push([
        idx,
        item.kode,
        item.uraian,
        item.satuan,
        item.kategoriBiaya,
        toNumber(item.volume),
        toNumber(item.hargaSatuan),
        toNumber(item.jumlah),
        toNumber(item.bobotPercent),
      ])
      const prev = categoryTotals.get(item.kategoriBiaya) ?? '0.00'
      categoryTotals.set(item.kategoriBiaya, addMoney(prev, item.jumlah))
    }

    rabSheetRows.push(
      [],
      ['', '', 'Subtotal Biaya Langsung', '', '', '', '', toNumber(payload.rab.subtotalLangsung), ''],
      [
        '',
        '',
        `Overhead (${toNumber(payload.rab.overheadPercent)}%) + Profit (${toNumber(payload.rab.profitPercent)}%)`,
        '',
        '',
        '',
        '',
        toNumber(payload.rab.nilaiOverheadProfit),
        '',
      ],
      ['', '', `PPN (${toNumber(payload.rab.ppnPercent)}%)`, '', '', '', '', toNumber(payload.rab.nilaiPpn), ''],
      ['', '', 'GRAND TOTAL RAB', '', '', '', '', toNumber(payload.rab.grandTotal), ''],
      ['', '', `Terbilang: ${terbilangRupiah(payload.rab.grandTotal)}`, '', '', '', '', '', '']
    )

    const wsRab = XLSX.utils.aoa_to_sheet(rabSheetRows)
    XLSX.utils.book_append_sheet(wb, wsRab, 'RAB')

    const rekapRows: Array<Array<string | number>> = [
      ['Kategori Biaya', 'Total (Rp)'],
      ...Array.from(categoryTotals.entries()).map(([cat, total]) => [cat.toUpperCase(), toNumber(total)]),
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rekapRows), 'Rekap Kategori')

    if (payload.ahspDetails.length > 0) {
      const ahspRows: Array<Array<string | number>> = [
        ['Kode AHSP', 'Uraian AHSP', 'Kategori', 'Komponen', 'Satuan', 'Koefisien', 'Harga Dasar', 'Subtotal'],
      ]
      for (const ahsp of payload.ahspDetails) {
        for (const c of ahsp.components) {
          ahspRows.push([
            ahsp.kode,
            ahsp.uraian,
            c.kategori,
            c.uraian,
            c.satuan,
            toNumber(c.koefisien),
            toNumber(c.hargaDasar),
            toNumber(c.subtotal),
          ])
        }
      }
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ahspRows), 'Analisis AHSP')
    }

    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${safeFilename}.xlsx"`,
      },
    })
  }

  const pdfBuffer = buildRabPdfBuffer({
    profile: payload.profile,
    project: {
      kode: payload.project.kode,
      nama: payload.project.nama,
      lokasi: payload.project.lokasi,
      jenis: payload.project.jenis,
    },
    rab: payload.rab,
    items: payload.items,
    ahspDetails: payload.ahspDetails,
    approvalHistory: payload.approvalHistory,
  })

  return new NextResponse(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${safeFilename}.pdf"`,
    },
  })
}
