import { NextRequest, NextResponse } from 'next/server'
import { desc } from 'drizzle-orm'
import * as XLSX from 'xlsx'
import { withTenant } from '@/db/tenant-context'
import {
  dailyReports,
  equipmentFuelLogs,
  equipmentOperationLogs,
  equipmentPeriodicCharges,
  heavyEquipments,
  hseIncidents,
  projects,
  qcNcrs,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { getTenantAuthContext } from '@/lib/tenant-server'

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  const type = req.nextUrl.searchParams.get('type') || 'daily_labor'
  const moduleMap: Record<string, string> = {
    daily_labor: 'laporan-harian-lapangan',
    hse_stats: 'k3-konstruksi',
    ncr: 'qc-lapangan',
    operation_hours: 'manajemen-alat-berat',
    bbm: 'manajemen-alat-berat',
    equipment_costs: 'manajemen-alat-berat',
  }
  const moduleSlug = moduleMap[type] ?? 'laporan-harian-lapangan'

  try {
    await assertModuleAccess(tenant.id, moduleSlug, session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const rows: Record<string, unknown>[] = await withTenant(
    { id: tenant.id, slug: tenant.slug },
    async (tdb) => {
      const projRows = await tdb
        .select({ id: projects.id, nama: projects.nama })
        .from(projects)
      const projMap = new Map(projRows.map((p) => [p.id, p.nama]))

      if (type === 'hse_stats') {
        // Ekspor statistik K3 agregat tanpa data cedera personal sensitif
        const incidents = await tdb
          .select({
            nomor: hseIncidents.nomor,
            projectId: hseIncidents.projectId,
            jenis: hseIncidents.jenis,
            waktuKejadian: hseIncidents.waktuKejadian,
            lokasi: hseIncidents.lokasi,
            hariKerjaHilang: hseIncidents.hariKerjaHilang,
            status: hseIncidents.status,
          })
          .from(hseIncidents)
          .orderBy(desc(hseIncidents.waktuKejadian))
        return incidents.map((i) => ({
          Nomor: i.nomor,
          Proyek: projMap.get(i.projectId) ?? '-',
          Jenis: i.jenis,
          Tanggal: new Date(i.waktuKejadian).toISOString().slice(0, 10),
          Lokasi: i.lokasi,
          'Hari Kerja Hilang': i.hariKerjaHilang,
          Status: i.status,
        }))
      }

      if (type === 'ncr') {
        const ncrs = await tdb.select().from(qcNcrs).orderBy(desc(qcNcrs.createdAt))
        return ncrs.map((n) => ({
          Nomor: n.nomor,
          Proyek: projMap.get(n.projectId) ?? '-',
          Sumber: n.sumber,
          Keparahan: n.tingkatKeparahan,
          Uraian: n.uraian,
          'Estimasi Biaya': Number(n.estimasiBiaya),
          Tenggat: new Date(n.tenggat).toISOString().slice(0, 10),
          Status: n.status,
        }))
      }

      if (type === 'operation_hours') {
        const [logs, eqs] = await Promise.all([
          tdb.select().from(equipmentOperationLogs).orderBy(desc(equipmentOperationLogs.tanggal)),
          tdb.select({ id: heavyEquipments.id, kode: heavyEquipments.kode, nama: heavyEquipments.nama }).from(heavyEquipments),
        ])
        const eqMap = new Map(eqs.map((e) => [e.id, e]))
        return logs.map((l) => ({
          Tanggal: new Date(l.tanggal).toISOString().slice(0, 10),
          Alat: `${eqMap.get(l.equipmentId)?.kode ?? ''} - ${eqMap.get(l.equipmentId)?.nama ?? '-'}`,
          Proyek: projMap.get(l.projectId) ?? '-',
          'HM Awal': Number(l.hmAwal),
          'HM Akhir': Number(l.hmAkhir),
          'Jam Kerja': Number(l.jamKerja),
          Pekerjaan: l.pekerjaan,
          Anomali: l.anomaliHm ? 'Ya' : 'Tidak',
          Status: l.status,
        }))
      }

      if (type === 'bbm') {
        const [logs, eqs] = await Promise.all([
          tdb.select().from(equipmentFuelLogs).orderBy(desc(equipmentFuelLogs.tanggal)),
          tdb.select({ id: heavyEquipments.id, kode: heavyEquipments.kode, nama: heavyEquipments.nama }).from(heavyEquipments),
        ])
        const eqMap = new Map(eqs.map((e) => [e.id, e]))
        return logs.map((f) => ({
          Nomor: f.nomor,
          Tanggal: new Date(f.tanggal).toISOString().slice(0, 10),
          Alat: `${eqMap.get(f.equipmentId)?.kode ?? ''} - ${eqMap.get(f.equipmentId)?.nama ?? '-'}`,
          Proyek: projMap.get(f.projectId) ?? '-',
          Liter: Number(f.liter),
          'HM Saat Isi': Number(f.hmSaatIsi),
          'Konsumsi L/HM': Number(f.konsumsiLiterPerHm),
          Anomali: f.isAnomali ? 'Ya' : 'Tidak',
          Biaya: Number(f.biayaBbm),
        }))
      }

      if (type === 'equipment_costs') {
        const [charges, eqs] = await Promise.all([
          tdb.select().from(equipmentPeriodicCharges).orderBy(desc(equipmentPeriodicCharges.createdAt)),
          tdb.select({ id: heavyEquipments.id, kode: heavyEquipments.kode, nama: heavyEquipments.nama }).from(heavyEquipments),
        ])
        const eqMap = new Map(eqs.map((e) => [e.id, e]))
        return charges.map((c) => ({
          Nomor: c.nomor,
          Alat: `${eqMap.get(c.equipmentId)?.kode ?? ''} - ${eqMap.get(c.equipmentId)?.nama ?? '-'}`,
          Proyek: projMap.get(c.projectId) ?? '-',
          'Periode Mulai': new Date(c.periodeMulai).toISOString().slice(0, 10),
          'Periode Selesai': new Date(c.periodeSelesai).toISOString().slice(0, 10),
          'Total HM': Number(c.totalJamKerja),
          'Tarif / HM': Number(c.tarifJam),
          'Total Biaya': Number(c.totalBiaya),
          Status: c.status,
        }))
      }

      // default: daily_labor
      const reports = await tdb.select().from(dailyReports).orderBy(desc(dailyReports.tanggal))
      return reports.map((r) => ({
        Nomor: r.nomor,
        Tanggal: r.tanggalStr,
        Proyek: projMap.get(r.projectId) ?? '-',
        'Cuaca Pagi': r.cuacaPagi,
        'Cuaca Siang': r.cuacaSiang,
        'Jam Kerja Efektif': Number(r.jamKerjaEfektif),
        'Total Pekerja': r.totalPekerja,
        'Total Man-Hours': Number(r.totalManHours),
        Status: r.status,
      }))
    }
  )

  const ws = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{ Info: 'Tidak ada data' }])
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, type.slice(0, 31))
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer

  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="krevia-field-${type}.xlsx"`,
    },
  })
}
