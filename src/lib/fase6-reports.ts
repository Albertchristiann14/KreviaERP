import { eq, isNull } from 'drizzle-orm'
import type { TenantDb } from '@/db/tenant-context'
import {
  dailyReports,
  equipmentMaintenances,
  equipmentOperators,
  equipmentPeriodicCharges,
  heavyEquipments,
  hseIncidents,
  hseSiteWorkers,
  hseWorkPermits,
  projectRfis,
  projects,
  qcHoldPoints,
  qcNcrs,
  qcPunchLists,
} from '@/db/tenant/schema'
import { evaluateServiceDue } from '@/lib/equipment-calc'

export interface FieldEarlyWarning {
  category:
    | 'daily_report_missing'
    | 'qc_hold_point'
    | 'overdue_punch_list'
    | 'overdue_ncr'
    | 'overdue_rfi'
    | 'expiring_ptw'
    | 'expiring_worker_cert'
    | 'expiring_operator_sio'
    | 'expiring_equipment_doc'
    | 'equipment_service_due'
  severity: 'critical' | 'warning'
  title: string
  detail: string
  projectId?: string
  projectName?: string
  dueDate?: string
}

export async function getFieldEarlyWarnings(
  tdb: TenantDb,
  daysThreshold = 30
): Promise<FieldEarlyWarning[]> {
  const now = new Date()
  const todayStr = now.toISOString().slice(0, 10)
  const thresholdDate = new Date(now.getTime() + daysThreshold * 24 * 60 * 60 * 1000)
  const ptwThreshold = new Date(now.getTime() + 24 * 60 * 60 * 1000)

  const [
    projRows,
    todayReports,
    holdPoints,
    punchLists,
    ncrs,
    rfis,
    ptws,
    workers,
    operators,
    equipments,
  ] = await Promise.all([
    tdb
      .select({ id: projects.id, nama: projects.nama, status: projects.status })
      .from(projects)
      .where(isNull(projects.deletedAt)),
    tdb
      .select({ projectId: dailyReports.projectId })
      .from(dailyReports)
      .where(eq(dailyReports.tanggalStr, todayStr)),
    tdb.select().from(qcHoldPoints),
    tdb.select().from(qcPunchLists),
    tdb.select().from(qcNcrs),
    tdb.select().from(projectRfis),
    tdb.select().from(hseWorkPermits),
    tdb.select().from(hseSiteWorkers),
    tdb.select().from(equipmentOperators).where(isNull(equipmentOperators.deletedAt)),
    tdb.select().from(heavyEquipments).where(isNull(heavyEquipments.deletedAt)),
  ])

  const projMap = new Map(projRows.map((p) => [p.id, p.nama]))
  const reportedProjIds = new Set(todayReports.map((r) => r.projectId))
  const warnings: FieldEarlyWarning[] = []

  // 1. Proyek aktif belum buat laporan harian hari ini
  for (const p of projRows.filter((x) => x.status === 'berjalan')) {
    if (!reportedProjIds.has(p.id)) {
      warnings.push({
        category: 'daily_report_missing',
        severity: 'warning',
        title: `Laporan harian ${todayStr} belum dibuat`,
        detail: `Proyek ${p.nama} belum memiliki laporan harian untuk hari ini.`,
        projectId: p.id,
        projectName: p.nama,
      })
    }
  }

  // 2. QC Hold Point menunggu
  for (const hp of holdPoints.filter((h) => !h.isPassed)) {
    warnings.push({
      category: 'qc_hold_point',
      severity: 'critical',
      title: `QC Hold Point: ${hp.judul}`,
      detail: `Progres ditahan pada batas ${hp.maxProgresTanpaQcPct}% sampai inspeksi lulus.`,
      projectId: hp.projectId,
      projectName: projMap.get(hp.projectId),
    })
  }

  // 3. Punch list overdue
  for (const pl of punchLists.filter((x) => x.status !== 'ditutup' && new Date(x.tenggat) < now)) {
    warnings.push({
      category: 'overdue_punch_list',
      severity: 'warning',
      title: `Punch List melewati tenggat: ${pl.nomor}`,
      detail: pl.uraian,
      projectId: pl.projectId,
      projectName: projMap.get(pl.projectId),
      dueDate: new Date(pl.tenggat).toISOString(),
    })
  }

  // 4. NCR overdue
  for (const n of ncrs.filter((x) => x.status !== 'ditutup' && new Date(x.tenggat) < now)) {
    warnings.push({
      category: 'overdue_ncr',
      severity: 'critical',
      title: `NCR melewati tenggat: ${n.nomor}`,
      detail: n.uraian,
      projectId: n.projectId,
      projectName: projMap.get(n.projectId),
      dueDate: new Date(n.tenggat).toISOString(),
    })
  }

  // 5. RFI overdue
  for (const r of rfis.filter((x) => x.status === 'terbuka' && new Date(x.tenggatJawaban) < now)) {
    warnings.push({
      category: 'overdue_rfi',
      severity: 'warning',
      title: `RFI belum dijawab melewati tenggat: ${r.nomor}`,
      detail: r.judul,
      projectId: r.projectId,
      projectName: projMap.get(r.projectId),
      dueDate: new Date(r.tenggatJawaban).toISOString(),
    })
  }

  // 6. Izin Kerja (PTW) hampir kedaluwarsa (<= 24 jam)
  for (const ptw of ptws.filter(
    (x) => x.status === 'disetujui' && new Date(x.berlakuSampai) <= ptwThreshold
  )) {
    warnings.push({
      category: 'expiring_ptw',
      severity: 'critical',
      title: `Izin Kerja (PTW) ${ptw.nomor} segera berakhir`,
      detail: `${ptw.jenisKerja} di ${ptw.lokasi}`,
      projectId: ptw.projectId,
      projectName: projMap.get(ptw.projectId),
      dueDate: new Date(ptw.berlakuSampai).toISOString(),
    })
  }

  // 7. Sertifikat / induksi pekerja hampir kedaluwarsa
  for (const w of workers) {
    const exp = w.sertifikatBerlakuSampai ?? w.induksiBerlakuSampai
    if (exp && new Date(exp) <= thresholdDate) {
      warnings.push({
        category: 'expiring_worker_cert',
        severity: new Date(exp) < now ? 'critical' : 'warning',
        title: `Sertifikat/Induksi pekerja hampir/sudah habis: ${w.nama}`,
        detail: `Jabatan: ${w.jabatan}`,
        projectId: w.projectId,
        projectName: projMap.get(w.projectId),
        dueDate: new Date(exp).toISOString(),
      })
    }
  }

  // 8. SIO Operator hampir kedaluwarsa
  for (const op of operators) {
    if (op.sioBerlakuSampai && new Date(op.sioBerlakuSampai) <= thresholdDate) {
      warnings.push({
        category: 'expiring_operator_sio',
        severity: new Date(op.sioBerlakuSampai) < now ? 'critical' : 'warning',
        title: `SIO Operator ${op.nama} (${op.nomorSio ?? '-'}) hampir habis`,
        detail: `Jenis alat SIO: ${op.jenisAlatSio ?? '-'}`,
        dueDate: new Date(op.sioBerlakuSampai).toISOString(),
      })
    }
  }

  // 9. Dokumen & Servis Alat Berat
  for (const eqItem of equipments) {
    const svc = evaluateServiceDue({
      currentHm: Number(eqItem.hmSaatIni),
      lastServiceHm: Number(eqItem.hmServisTerakhir),
      serviceIntervalHm: Number(eqItem.intervalServisHm),
    })
    if (svc.isDue || svc.isWarning) {
      warnings.push({
        category: 'equipment_service_due',
        severity: svc.isDue ? 'critical' : 'warning',
        title: `Servis Alat ${eqItem.kode} - ${eqItem.nama}`,
        detail: svc.isDue
          ? `Sudah melewati jadwal servis (${eqItem.hmSaatIni} HM / target ${svc.nextServiceHm} HM).`
          : `Mendekati jadwal servis (sisa ${svc.remainingHm} HM).`,
        projectId: eqItem.lokasiProjectId ?? undefined,
        projectName: eqItem.lokasiProjectId ? projMap.get(eqItem.lokasiProjectId) : undefined,
      })
    }

    const docs: Array<{ label: string; exp: Date | null }> = [
      { label: 'STNK', exp: eqItem.dokumenStnkExp },
      { label: 'KIR', exp: eqItem.dokumenKirExp },
      { label: 'SIO Alat', exp: eqItem.dokumenSioAlatExp },
    ]
    for (const d of docs) {
      if (d.exp && new Date(d.exp) <= thresholdDate) {
        warnings.push({
          category: 'expiring_equipment_doc',
          severity: new Date(d.exp) < now ? 'critical' : 'warning',
          title: `${d.label} Alat ${eqItem.kode} hampir/sudah kedaluwarsa`,
          detail: eqItem.nama,
          dueDate: new Date(d.exp).toISOString(),
        })
      }
    }
  }

  return warnings
}

export interface ExecutiveFieldOverview {
  activeProjects: number
  dailyReportsToday: number
  openPunchLists: number
  openNcrs: number
  openRfis: number
  totalEquipment: number
  equipmentMaintenance: number
  postedEquipmentCostTotal: number
  /** Agregat K3 untuk direksi tanpa mengekspos data cedera personal sensitif */
  hseSummary: {
    totalIncidents: number
    nearMissCount: number
    lostTimeInjuryCount: number
    totalLostWorkDays: number
  }
}

export async function getExecutiveFieldOverview(
  tdb: TenantDb
): Promise<ExecutiveFieldOverview> {
  const todayStr = new Date().toISOString().slice(0, 10)
  const [
    projRows,
    todayReports,
    punchLists,
    ncrs,
    rfis,
    equipments,
    maintenances,
    charges,
    incidents,
  ] = await Promise.all([
    tdb
      .select({ id: projects.id, status: projects.status })
      .from(projects)
      .where(isNull(projects.deletedAt)),
    tdb
      .select({ id: dailyReports.id })
      .from(dailyReports)
      .where(eq(dailyReports.tanggalStr, todayStr)),
    tdb.select({ status: qcPunchLists.status }).from(qcPunchLists),
    tdb.select({ status: qcNcrs.status }).from(qcNcrs),
    tdb.select({ status: projectRfis.status }).from(projectRfis),
    tdb
      .select({ id: heavyEquipments.id, status: heavyEquipments.status })
      .from(heavyEquipments)
      .where(isNull(heavyEquipments.deletedAt)),
    tdb.select({ status: equipmentMaintenances.status }).from(equipmentMaintenances),
    tdb
      .select({ status: equipmentPeriodicCharges.status, totalBiaya: equipmentPeriodicCharges.totalBiaya })
      .from(equipmentPeriodicCharges),
    tdb
      .select({
        jenis: hseIncidents.jenis,
        hariKerjaHilang: hseIncidents.hariKerjaHilang,
      })
      .from(hseIncidents),
  ])

  const postedEquipmentCostTotal = charges
    .filter((c) => c.status === 'posted')
    .reduce((acc, c) => acc + Number(c.totalBiaya), 0)

  return {
    activeProjects: projRows.filter((p) => p.status === 'berjalan').length,
    dailyReportsToday: todayReports.length,
    openPunchLists: punchLists.filter((p) => p.status !== 'ditutup').length,
    openNcrs: ncrs.filter((n) => n.status !== 'ditutup').length,
    openRfis: rfis.filter((r) => r.status === 'terbuka').length,
    totalEquipment: equipments.length,
    equipmentMaintenance: maintenances.filter((m) => m.status !== 'selesai').length,
    postedEquipmentCostTotal: Number(postedEquipmentCostTotal.toFixed(2)),
    hseSummary: {
      totalIncidents: incidents.length,
      nearMissCount: incidents.filter((i) => i.jenis === 'near_miss').length,
      lostTimeInjuryCount: incidents.filter(
        (i) => i.jenis === 'lost_time_injury' || i.jenis === 'fatalitas'
      ).length,
      totalLostWorkDays: incidents.reduce((acc, i) => acc + (i.hariKerjaHilang || 0), 0),
    },
  }
}
