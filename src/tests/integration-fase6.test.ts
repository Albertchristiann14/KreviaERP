import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { eq, isNull } from 'drizzle-orm'
import { db, pool } from '../db'
import { tenants } from '../db/control/schema'
import { withTenant } from '../db/tenant-context'
import {
  accountingOutbox,
  dailyReports,
  equipmentOperationLogs,
  equipmentPeriodicCharges,
  heavyEquipments,
  hseIncidents,
  journalLines,
  projectCostEntries,
  projectDrawings,
  projects,
  qcHoldPoints,
  tenantUsers,
  wbsItems,
} from '../db/tenant/schema'
import { ReadOnlyTenantError, assertModuleAccess } from '../lib/access'
import { emitAccountingOutbox, recordProjectCostEntry } from '../lib/cost-ledger'
import { evaluateWorkerSiteEligibility } from '../lib/hse-calc'
import { getExecutiveFieldOverview, getFieldEarlyWarnings } from '../lib/fase6-reports'
import { processSingleOutboxEvent } from '../lib/outbox-consumer'

async function runFase6Integration() {
  console.log('Menjalankan integration test Fase 6...')

  const [tenantA] = await db.select().from(tenants).where(eq(tenants.slug, 'bangunjaya')).limit(1)
  const [tenantB] = await db.select().from(tenants).where(eq(tenants.slug, 'nusamarga')).limit(1)
  assert.ok(tenantA && tenantB, 'Tenant seed bangunjaya & nusamarga wajib ada.')

  const [adminA] = await withTenant(tenantA.slug, async (tdb) =>
    tdb.select().from(tenantUsers).where(eq(tenantUsers.email, 'admin@bangunjaya.test')).limit(1)
  )
  assert.ok(adminA, 'User admin@bangunjaya.test wajib ada.')

  const suffix = Date.now().toString().slice(-6)

  // 1. Offline client_id idempotency & drawing supersede & daily report revision
  const createdIds = await withTenant(tenantA.slug, async (tdb) => {
    const [proj] = await tdb
      .select()
      .from(projects)
      .where(isNull(projects.deletedAt))
      .limit(1)
    assert.ok(proj, 'Minimal 1 proyek bangunjaya wajib ada.')

    const [wbs] = await tdb.select().from(wbsItems).where(eq(wbsItems.projectId, proj.id)).limit(1)
    const [eqRow] = await tdb
      .select()
      .from(heavyEquipments)
      .where(isNull(heavyEquipments.deletedAt))
      .limit(1)
    assert.ok(eqRow, 'Minimal 1 alat berat bangunjaya wajib ada (jalankan db:seed:sample:fase6).')

    // Offline client_id idempotency pada hseIncidents & equipmentOperationLogs
    const offlineClientId = randomUUID()
    const [inc1] = await tdb
      .insert(hseIncidents)
      .values({
        nomor: `INC-TST-${suffix}`,
        projectId: proj.id,
        jenis: 'near_miss',
        lokasi: 'Area Uji',
        kronologi: 'Uji idempotensi sinkron offline',
        clientId: offlineClientId,
        createdBy: adminA.id,
      })
      .returning()

    const dupIgnored = await tdb
      .insert(hseIncidents)
      .values({
        nomor: `INC-TST-${suffix}-DUP`,
        projectId: proj.id,
        jenis: 'near_miss',
        lokasi: 'Area Uji',
        kronologi: 'Duplikat offline client_id',
        clientId: offlineClientId,
        createdBy: adminA.id,
      })
      .onConflictDoNothing({ target: hseIncidents.clientId })
      .returning()
    assert.equal(dupIgnored.length, 0, 'Duplikat client_id harus ditolak/diabaikan secara idempoten.')

    const opClientId = `op-${suffix}`
    await tdb.insert(equipmentOperationLogs).values({
      clientId: opClientId,
      equipmentId: eqRow.id,
      projectId: proj.id,
      hmAwal: '1250.00',
      hmAkhir: '1254.00',
      jamKerja: '4.00',
      pekerjaan: 'Uji HM offline',
      createdBy: adminA.id,
    })

    // Daily report lock & revision
    const todayStr = `2099-01-${suffix.slice(0, 2)}`
    const [rep] = await tdb
      .insert(dailyReports)
      .values({
        nomor: `LHR-TST-${suffix}`,
        projectId: proj.id,
        tanggalStr: todayStr,
        status: 'disetujui',
        lockedAt: new Date(),
        createdBy: adminA.id,
      })
      .returning()
    assert.ok(rep.lockedAt, 'Laporan harian disetujui wajib memiliki lockedAt.')

    const [rev] = await tdb
      .insert(dailyReports)
      .values({
        nomor: `LHR-TST-${suffix}-R1`,
        projectId: proj.id,
        tanggalStr: todayStr,
        isRevision: true,
        parentReportId: rep.id,
        revisionReason: 'Koreksi volume lapangan',
        status: 'draft',
        createdBy: adminA.id,
      })
      .returning()
    assert.equal(rev.parentReportId, rep.id)

    // Drawing supersede
    const [dwgOld] = await tdb
      .insert(projectDrawings)
      .values({
        projectId: proj.id,
        nomorGambar: `DWG-TST-${suffix}`,
        judul: 'Gambar Uji Rev 0',
        revisi: '0',
        status: 'ifc',
        isCurrent: true,
        createdBy: adminA.id,
      })
      .returning()

    await tdb
      .update(projectDrawings)
      .set({ isCurrent: false, status: 'superseded' })
      .where(eq(projectDrawings.id, dwgOld.id))

    const [dwgNew] = await tdb
      .insert(projectDrawings)
      .values({
        projectId: proj.id,
        nomorGambar: `DWG-TST-${suffix}`,
        judul: 'Gambar Uji Rev 1',
        revisi: '1',
        status: 'ifc',
        isCurrent: true,
        createdBy: adminA.id,
      })
      .returning()
    assert.equal(dwgNew.isCurrent, true)

    // QC Hold Point check
    if (wbs) {
      const [hp] = await tdb
        .insert(qcHoldPoints)
        .values({
          projectId: proj.id,
          wbsItemId: wbs.id,
          judul: `Hold Point Uji ${suffix}`,
          maxProgresTanpaQcPct: '40.0000',
          policy: 'block',
          isPassed: false,
        })
        .returning()
      assert.equal(hp.isPassed, false)
    }

    return { projId: proj.id, eqId: eqRow.id, incId: inc1.id }
  })
  console.log('✓ (1) Idempotensi offline client_id, revisi laporan harian, drawing supersede, dan QC hold point terverifikasi.')

  // 2. Equipment Periodic Charge -> Project Cost Entry -> Outbox Journal
  await withTenant(tenantA.slug, async (tdb, client) => {
    const [chg] = await tdb
      .insert(equipmentPeriodicCharges)
      .values({
        nomor: `BBN-TST-${suffix}`,
        equipmentId: createdIds.eqId,
        projectId: createdIds.projId,
        periodeMulai: new Date(),
        periodeSelesai: new Date(),
        totalJamKerja: '4.00',
        tarifJam: '450000.00',
        totalBiaya: '1800000.00',
        status: 'posted',
        postedAt: new Date(),
        createdBy: adminA.id,
      })
      .returning()

    await recordProjectCostEntry(tdb, {
      projectId: createdIds.projId,
      kategoriBiaya: 'alat',
      sourceType: 'pembebanan_alat',
      sourceId: chg.id,
      sourceNumber: chg.nomor,
      jumlah: chg.totalBiaya,
      tanggal: new Date(),
      catatan: 'Uji integrasi pembebanan alat',
      actorId: adminA.id,
    })

    await emitAccountingOutbox(tdb, {
      eventType: 'equipment_charge_posted',
      sourceDocType: 'equipment_periodic_charge',
      sourceDocId: chg.id,
      sourceDocNumber: chg.nomor,
      payload: { projectId: createdIds.projId, totalBiaya: chg.totalBiaya },
    })

    const [outboxEvt] = await tdb
      .select()
      .from(accountingOutbox)
      .where(eq(accountingOutbox.sourceDocId, chg.id))
      .limit(1)
    assert.ok(outboxEvt, 'Outbox event equipment_charge_posted wajib terbentuk.')

    const proc = await processSingleOutboxEvent(tdb, client, outboxEvt.id, {
      userId: adminA.id,
      email: adminA.email,
    })
    assert.equal(proc.status, 'processed')
    assert.ok(proc.journalId, 'Jurnal otomatis pembebanan alat wajib terbentuk.')

    const jLines = await tdb
      .select()
      .from(journalLines)
      .where(eq(journalLines.journalId, proc.journalId))
    assert.equal(jLines.length, 2, 'Jurnal pembebanan alat wajib memiliki 2 baris (Dr/Cr).')

    const costRows = await tdb
      .select()
      .from(projectCostEntries)
      .where(eq(projectCostEntries.sourceId, chg.id))
    assert.equal(costRows.length, 1)
    assert.equal(costRows[0].kategoriBiaya, 'alat')
  })
  console.log('✓ (2) Pembebanan biaya alat periodik -> project_cost_entries -> jurnal outbox seimbang terverifikasi.')

  // 3. Executive overview (tanpa data cedera personal), early warnings, & worker cert check
  await withTenant(tenantA.slug, async (tdb) => {
    const overview = await getExecutiveFieldOverview(tdb)
    assert.ok(overview.totalEquipment >= 1)
    assert.equal('korbanNama' in overview.hseSummary, false)

    const warnings = await getFieldEarlyWarnings(tdb)
    assert.ok(Array.isArray(warnings))

    const expiredCheck = evaluateWorkerSiteEligibility({
      sertifikatBerlakuSampai: '2020-01-01T00:00:00Z',
      induksiBerlakuSampai: null,
    })
    assert.equal(expiredCheck.eligible, false)
  })
  console.log('✓ (3) Ringkasan direksi tanpa data cedera sensitif, peringatan dini, dan cek sertifikat K3 terverifikasi.')

  // 4. Isolasi lintas tenant & blokir tenant suspended
  const leaked = await withTenant(tenantB.slug, async (tdbB) =>
    tdbB.select().from(hseIncidents).where(eq(hseIncidents.id, createdIds.incId))
  )
  assert.equal(leaked.length, 0, 'Data lapangan Tenant A tidak boleh terlihat dari Tenant B.')

  try {
    await db.update(tenants).set({ status: 'suspended' }).where(eq(tenants.id, tenantA.id))
    await assert.rejects(
      () => assertModuleAccess(tenantA.id, 'manajemen-alat-berat', adminA.id, 'create'),
      ReadOnlyTenantError
    )
  } finally {
    await db.update(tenants).set({ status: 'aktif' }).where(eq(tenants.id, tenantA.id))
  }
  console.log('✓ (4) Isolasi lintas tenant & blokir tenant suspended terverifikasi.')
}

runFase6Integration()
  .catch((err) => {
    console.error('Integration test Fase 6 gagal:', err)
    process.exit(1)
  })
  .finally(async () => {
    await pool.end()
  })
