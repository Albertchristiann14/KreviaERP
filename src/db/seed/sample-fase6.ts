import { eq, isNull } from 'drizzle-orm'
import { db, pool } from '../index'
import { tenants } from '../control/schema'
import { withTenant } from '../tenant-context'
import {
  dailyReports,
  equipmentFuelLogs,
  equipmentMaintenances,
  equipmentOperationLogs,
  equipmentOperators,
  equipmentPeriodicCharges,
  heavyEquipments,
  hseIncidents,
  hseSiteWorkers,
  hseToolboxMeetings,
  hseWorkPermits,
  projectDrawings,
  projectRfis,
  projects,
  qcChecklistTemplateItems,
  qcChecklistTemplates,
  qcHoldPoints,
  qcInspections,
  qcNcrs,
  qcPunchLists,
  tenantUsers,
  wbsItems,
} from '../tenant/schema'

async function seedFase6Sample() {
  console.log('Menjalankan seed contoh Fase 6 untuk tenant bangunjaya...')

  const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, 'bangunjaya')).limit(1)
  if (!tenant) throw new Error('Tenant bangunjaya tidak ditemukan.')

  await withTenant(tenant.slug, async (tdb) => {
    const [admin] = await tdb
      .select()
      .from(tenantUsers)
      .where(eq(tenantUsers.email, 'admin@bangunjaya.test'))
      .limit(1)
    if (!admin) throw new Error('Admin bangunjaya tidak ditemukan.')

    const [existing] = await tdb
      .select()
      .from(dailyReports)
      .where(eq(dailyReports.nomor, 'LHR-CTH-001'))
      .limit(1)
    if (existing) {
      console.log('Data contoh Fase 6 sudah tersedia (idempotent skip).')
      return
    }

    const [proj] = await tdb
      .select()
      .from(projects)
      .where(isNull(projects.deletedAt))
      .limit(1)
    if (!proj) throw new Error('Minimal 1 proyek contoh wajib tersedia sebelum seed Fase 6.')

    const [wbs] = await tdb
      .select()
      .from(wbsItems)
      .where(eq(wbsItems.projectId, proj.id))
      .limit(1)

    const today = new Date()
    const todayStr = today.toISOString().slice(0, 10)
    const nextWeek = new Date(today.getTime() + 7 * 24 * 60 * 60 * 1000)
    const nextYear = new Date(today.getTime() + 365 * 24 * 60 * 60 * 1000)

    // 1. Laporan Harian
    await tdb.insert(dailyReports).values({
      nomor: 'LHR-CTH-001',
      projectId: proj.id,
      tanggal: today,
      tanggalStr: todayStr,
      cuacaPagi: 'cerah',
      cuacaSiang: 'cerah',
      cuacaSore: 'mendung',
      jamKerjaEfektif: '8.00',
      totalPekerja: 24,
      totalManHours: '192.00',
      rencanaBesok: 'Lanjut pengecoran kolom zona A',
      status: 'disetujui',
      verifiedBy: admin.id,
      verifiedAt: today,
      lockedAt: today,
      isSample: true,
      createdBy: admin.id,
    })

    // 2. Dokumen Proyek (Gambar & RFI)
    const [dwg] = await tdb
      .insert(projectDrawings)
      .values({
        projectId: proj.id,
        nomorGambar: 'STR-CTH-001',
        judul: 'Denah Pondasi & Pile Cap Zona A',
        disiplin: 'struktur',
        skala: '1:100',
        revisi: '0',
        status: 'ifc',
        isCurrent: true,
        isSample: true,
        createdBy: admin.id,
      })
      .returning()

    await tdb.insert(projectRfis).values({
      nomor: 'RFI-CTH-001',
      projectId: proj.id,
      drawingId: dwg.id,
      wbsItemId: wbs?.id ?? null,
      judul: 'Konfirmasi mutu beton pile cap Zona A',
      pertanyaan: 'Apakah selimut beton pile cap menggunakan 75mm sesuai catatan revisi 0?',
      tenggatJawaban: nextWeek,
      status: 'terbuka',
      isSample: true,
      createdBy: admin.id,
    })

    // 3. QC Lapangan
    const [tpl] = await tdb
      .insert(qcChecklistTemplates)
      .values({
        kode: 'CHK-CTH-001',
        nama: 'Checklist Pengecoran Beton (contoh, sesuaikan dengan spesifikasi proyek)',
        jenisPekerjaan: 'pengecoran',
        versi: 1,
        isSample: true,
        createdBy: admin.id,
      })
      .returning()

    await tdb.insert(qcChecklistTemplateItems).values([
      {
        templateId: tpl.id,
        urutan: 1,
        uraian: 'Kebersihan bekisting dan pembesian',
        kriteria: 'Bebas sampah dan karat lepas',
        tipeJawaban: 'ya_tidak',
        isKritis: true,
      },
      {
        templateId: tpl.id,
        urutan: 2,
        uraian: 'Slump test beton segar (mm)',
        kriteria: '100 - 140 mm',
        tipeJawaban: 'numerik',
        isKritis: true,
      },
    ])

    const [insp] = await tdb
      .insert(qcInspections)
      .values({
        nomor: 'QCI-CTH-001',
        projectId: proj.id,
        wbsItemId: wbs?.id ?? null,
        templateId: tpl.id,
        lokasi: 'Zona A - Pile Cap P1',
        hasilAkhir: 'diterima',
        status: 'disetujui',
        approvedBy: admin.id,
        approvedAt: today,
        lockedAt: today,
        isSample: true,
        createdBy: admin.id,
      })
      .returning()

    if (wbs) {
      await tdb.insert(qcHoldPoints).values({
        projectId: proj.id,
        wbsItemId: wbs.id,
        judul: 'Hold Point Pre-Pour Inspection',
        maxProgresTanpaQcPct: '50.0000',
        policy: 'block',
        isPassed: true,
        passedInspectionId: insp.id,
      })
    }

    await tdb.insert(qcPunchLists).values({
      nomor: 'PL-CTH-001',
      projectId: proj.id,
      wbsItemId: wbs?.id ?? null,
      lokasi: 'Kolom K1 Lantai 1',
      uraian: 'Grouting permukaan keropos ringan sisi barat',
      tenggat: nextWeek,
      status: 'terbuka',
      isSample: true,
      createdBy: admin.id,
    })

    await tdb.insert(qcNcrs).values({
      nomor: 'NCR-CTH-001',
      projectId: proj.id,
      sumber: 'inspeksi',
      uraian: 'Deviasi elevasi sloof 15mm di as B-3',
      tingkatKeparahan: 'sedang',
      tenggat: nextWeek,
      estimasiBiaya: '2500000.00',
      status: 'terbuka',
      isSample: true,
      createdBy: admin.id,
    })

    // 4. K3 Konstruksi (HSE)
    await tdb.insert(hseIncidents).values({
      nomor: 'INC-CTH-001',
      projectId: proj.id,
      jenis: 'near_miss',
      lokasi: 'Area Loading Material',
      kronologi: 'Palet bata ringan nyaris tergelincir saat pengangkatan crane, tidak ada korban.',
      hariKerjaHilang: 0,
      status: 'investigasi',
      isSample: true,
      createdBy: admin.id,
    })

    await tdb.insert(hseWorkPermits).values({
      nomor: 'PTW-CTH-001',
      projectId: proj.id,
      jenisKerja: 'kerja_panas',
      lokasi: 'Workshop Besi Zona A',
      berlakuMulai: today,
      berlakuSampai: nextWeek,
      pekerjaDanPengawas: 'Tim Las (2 orang), Pengawas K3',
      persyaratanApd: 'Helm, kedok las, sarung tangan kulit, APAR 6kg',
      status: 'disetujui',
      approvedBy: admin.id,
      approvedAt: today,
      isSample: true,
      createdBy: admin.id,
    })

    await tdb.insert(hseSiteWorkers).values({
      projectId: proj.id,
      nama: 'Budi Santoso (Contoh)',
      jabatan: 'Rigger',
      nomorSertifikat: 'SKK-RIG-2026-001',
      sertifikatBerlakuSampai: nextYear,
      induksiBerlakuSampai: nextYear,
      bolehMasukSite: true,
      isSample: true,
    })

    await tdb.insert(hseToolboxMeetings).values({
      nomor: 'TBM-CTH-001',
      projectId: proj.id,
      topik: 'Keselamatan Pengangkatan Crane & Area Swing',
      jumlahPeserta: 18,
      daftarPeserta: ['Budi Santoso (Rigger)'],
      isSample: true,
      createdBy: admin.id,
    })

    // 5. Manajemen Alat Berat & Biaya
    const [eqRow] = await tdb
      .insert(heavyEquipments)
      .values({
        kode: 'EXC-CTH-01',
        nama: 'Excavator Komatsu PC200-8 (Contoh)',
        kategori: 'Excavator',
        merek: 'Komatsu',
        tipe: 'PC200-8',
        kepemilikan: 'milik_sendiri',
        tarifSewaJam: '450000.00',
        tarifSewaHari: '3200000.00',
        kapasitasTangki: '400.00',
        hmSaatIni: '1250.00',
        intervalServisHm: '250.00',
        hmServisTerakhir: '1000.00',
        batasKonsumsiBbm: '20.00',
        lokasiProjectId: proj.id,
        status: 'beroperasi',
        dokumenSioAlatExp: nextYear,
        createdBy: admin.id,
      })
      .returning()

    const [opr] = await tdb
      .insert(equipmentOperators)
      .values({
        kode: 'OPR-CTH-01',
        nama: 'Hendra Wijaya (Contoh)',
        nomorSio: 'SIO-EXC-2026-088',
        jenisAlatSio: 'Excavator',
        sioBerlakuSampai: nextYear,
        assignedEquipmentId: eqRow.id,
        createdBy: admin.id,
      })
      .returning()

    await tdb.insert(equipmentOperationLogs).values({
      equipmentId: eqRow.id,
      projectId: proj.id,
      operatorId: opr.id,
      wbsItemId: wbs?.id ?? null,
      tanggal: today,
      hmAwal: '1242.00',
      hmAkhir: '1250.00',
      jamKerja: '8.00',
      pekerjaan: 'Galian pondasi zona A',
      status: 'dibebankan',
      createdBy: admin.id,
    })

    await tdb.insert(equipmentFuelLogs).values({
      nomor: 'BBM-CTH-001',
      equipmentId: eqRow.id,
      projectId: proj.id,
      tanggal: today,
      liter: '120.00',
      hmSaatIsi: '1250.00',
      konsumsiLiterPerHm: '15.00',
      isAnomali: false,
      biayaBbm: '1800000.00',
      createdBy: admin.id,
    })

    await tdb.insert(equipmentMaintenances).values({
      nomor: 'MNT-CTH-001',
      equipmentId: eqRow.id,
      projectId: proj.id,
      jenis: 'preventive',
      hmSaatServis: '1250.00',
      deskripsi: 'Servis berkala 1250 HM: ganti oli mesin & filter solar',
      biayaJasa: '750000.00',
      biayaSparepart: '1250000.00',
      totalBiaya: '2000000.00',
      status: 'terbuka',
      createdBy: admin.id,
    })

    await tdb.insert(equipmentPeriodicCharges).values({
      nomor: 'BBN-CTH-001',
      equipmentId: eqRow.id,
      projectId: proj.id,
      periodeMulai: today,
      periodeSelesai: today,
      totalJamKerja: '8.00',
      tarifJam: '450000.00',
      totalBiaya: '3600000.00',
      status: 'posted',
      postedAt: today,
      createdBy: admin.id,
    })

    console.log('Seed contoh Fase 6 berhasil diselesaikan untuk bangunjaya.')
  })

  await pool.end()
}

seedFase6Sample().catch((err) => {
  console.error('Seed Fase 6 gagal:', err)
  process.exit(1)
})
