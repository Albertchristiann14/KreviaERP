import { NextRequest, NextResponse } from 'next/server'
import { desc, isNull } from 'drizzle-orm'
import * as XLSX from 'xlsx'
import { withTenant } from '@/db/tenant-context'
import {
  ownerProgressBillings,
  subconContracts,
  subconOpnames,
  subconPaymentCertificates,
  variationOrders,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { getProjectContractCashflow } from '@/lib/fase5-reports'
import { getTenantAuthContext } from '@/lib/tenant-server'

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'subkontraktor-opname', session.userId, 'export')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const type = req.nextUrl.searchParams.get('type') ?? 'subcon'
  const wb = XLSX.utils.book_new()

  await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    if (type === 'subcon') {
      const rows = await tdb
        .select()
        .from(subconContracts)
        .where(isNull(subconContracts.deletedAt))
        .orderBy(desc(subconContracts.createdAt))
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          rows.map((r) => ({
            Nomor: r.nomor,
            Judul: r.judul,
            Jenis: r.jenisKontrak,
            NilaiAwal: Number(r.nilaiKontrakAwal),
            Addendum: Number(r.totalAddendum),
            NilaiEfektif: Number(r.nilaiKontrakEfektif),
            RetensiPct: Number(r.retensiPct),
            Status: r.status,
          })),
        ),
        'Kontrak Subkon',
      )
    } else if (type === 'opname') {
      const rows = await tdb
        .select()
        .from(subconOpnames)
        .where(isNull(subconOpnames.deletedAt))
        .orderBy(desc(subconOpnames.createdAt))
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          rows.map((r) => ({
            Nomor: r.nomor,
            Periode: r.periodeLabel,
            NilaiKumulatif: Number(r.nilaiKumulatif),
            NilaiPeriodeIni: Number(r.nilaiPeriodeIni),
            PersenKumulatif: Number(r.persenKumulatif),
            Status: r.status,
          })),
        ),
        'Opname Subkon',
      )
    } else if (type === 'termin') {
      const rows = await tdb
        .select()
        .from(subconPaymentCertificates)
        .where(isNull(subconPaymentCertificates.deletedAt))
        .orderBy(desc(subconPaymentCertificates.createdAt))
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          rows.map((r) => ({
            Nomor: r.nomor,
            TerminKe: r.terminKe,
            PeriodeIni: Number(r.nilaiPekerjaanPeriodeIni),
            PotUangMuka: Number(r.potonganUangMuka),
            PotRetensi: Number(r.potonganRetensi),
            PPN: Number(r.nilaiPpn),
            PPh: Number(r.nilaiPph),
            NilaiDibayar: Number(r.nilaiDibayar),
            Status: r.status,
          })),
        ),
        'Termin Subkon',
      )
    } else if (type === 'owner') {
      const rows = await tdb
        .select()
        .from(ownerProgressBillings)
        .where(isNull(ownerProgressBillings.deletedAt))
        .orderBy(desc(ownerProgressBillings.createdAt))
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          rows.map((r) => ({
            Nomor: r.nomor,
            TerminKe: r.terminKe,
            FakturPajak: r.fakturPajakNomor ?? '',
            TagihanPeriodeIni: Number(r.nilaiTagihanPeriodeIni),
            PotUangMuka: Number(r.potonganUangMuka),
            PotRetensi: Number(r.potonganRetensi),
            PPN: Number(r.nilaiPpn),
            PPh: Number(r.nilaiPph),
            HarusDibayar: Number(r.jumlahHarusDibayar),
            Status: r.status,
          })),
        ),
        'Tagihan Owner',
      )
    } else if (type === 'vo') {
      const rows = await tdb
        .select()
        .from(variationOrders)
        .where(isNull(variationOrders.deletedAt))
        .orderBy(desc(variationOrders.createdAt))
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(
          rows.map((r) => ({
            Nomor: r.nomor,
            Judul: r.judul,
            Pemicu: r.pemicu,
            DeltaOwner: Number(r.deltaNilaiOwner),
            DeltaBiayaRAB: Number(r.deltaBiayaRab),
            DeltaMargin: Number(r.deltaMargin),
            DampakHari: r.dampakWaktuHari,
            Status: r.status,
          })),
        ),
        'Variation Order',
      )
    } else {
      const cf = await getProjectContractCashflow(tdb)
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(cf.buckets), 'Cashflow Proyek')
    }
  })

  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="rekap_${type}.xlsx"`,
    },
  })
}
