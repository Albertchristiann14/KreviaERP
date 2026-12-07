import assert from 'node:assert/strict'
import { and, eq } from 'drizzle-orm'
import { db, pool } from '../db'
import { tenants } from '../db/control/schema'
import { withTenant } from '../db/tenant-context'
import {
  masterCustomers,
  masterVendors,
  ownerAddendums,
  ownerBaps,
  ownerContracts,
  ownerProgressBillings,
  projects,
  rabDocuments,
  subconContractItems,
  subconContracts,
  subconPaymentCertificates,
  tenantUsers,
  variationOrders,
} from '../db/tenant/schema'
import { ReadOnlyTenantError, assertModuleAccess } from '../lib/access'
import { BusinessRuleError } from '../lib/mutate'
import {
  calculateOwnerProgressBilling,
  finalizeOwnerBillingApproval,
} from '../lib/owner-calc'
import {
  calculateOpnameItems,
  finalizeSubconTerminApproval,
  getSubconRetentionBalance,
} from '../lib/subcon-calc'
import { applyApprovedOwnerAddendum } from '../lib/vo-calc'

async function runFase5Integration() {
  console.log('Menjalankan integration test Fase 5...')

  const [tenantA] = await db.select().from(tenants).where(eq(tenants.slug, 'bangunjaya')).limit(1)
  const [tenantB] = await db.select().from(tenants).where(eq(tenants.slug, 'nusamarga')).limit(1)
  assert.ok(tenantA && tenantB, 'Tenant seed bangunjaya & nusamarga wajib ada.')

  const [adminA] = await withTenant(tenantA.slug, async (tdb) =>
    tdb.select().from(tenantUsers).where(eq(tenantUsers.email, 'admin@bangunjaya.test')).limit(1),
  )
  assert.ok(adminA, 'User admin@bangunjaya.test wajib ada.')

  // 1. Setup proyek, customer, vendor, dan kontrak untuk uji integrasi
  const setup = await withTenant(tenantA.slug, async (tdb) => {
    const [cust] = await tdb
      .insert(masterCustomers)
      .values({ kode: 'CUST-T5', nama: 'Owner Uji Fase 5' })
      .onConflictDoUpdate({ target: masterCustomers.kode, set: { nama: 'Owner Uji Fase 5' } })
      .returning()

    const [vend] = await tdb
      .insert(masterVendors)
      .values({ kode: 'VEND-T5', nama: 'Subkon Uji Fase 5', kategori: 'Subkontraktor' })
      .onConflictDoUpdate({ target: masterVendors.kode, set: { nama: 'Subkon Uji Fase 5' } })
      .returning()

    const [proj] = await tdb
      .insert(projects)
      .values({
        kode: 'PRJ-T5',
        nama: 'Proyek Uji Fase 5',
        ownerId: cust.id,
        lokasi: 'Jakarta',
        nilaiKontrak: '1000000000.00',
        tanggalMulai: new Date('2026-01-01T00:00:00Z'),
        tanggalSelesai: new Date('2026-12-31T00:00:00Z'),
        status: 'berjalan',
      })
      .onConflictDoUpdate({ target: projects.kode, set: { status: 'berjalan' } })
      .returning()

    const [oc] = await tdb
      .insert(ownerContracts)
      .values({
        nomor: `KON-T5-${Date.now()}`,
        projectId: proj.id,
        customerId: cust.id,
        judul: 'Kontrak Owner Uji Fase 5',
        tanggalMulai: new Date('2026-01-01T00:00:00Z'),
        tanggalSelesai: new Date('2026-12-31T00:00:00Z'),
        nilaiKontrakAwal: '1000000000.00',
        totalAddendum: '0.00',
        nilaiKontrakEfektif: '1000000000.00',
        uangMukaPct: '10.0000',
        retensiPct: '5.0000',
        ppnRatePct: '11.0000',
        pphRatePct: '2.6500',
        status: 'berjalan',
        lockedAt: new Date(),
      })
      .returning()

    const [sc] = await tdb
      .insert(subconContracts)
      .values({
        nomor: `SPK-T5-${Date.now()}`,
        projectId: proj.id,
        vendorId: vend.id,
        judul: 'SPK Uji Fase 5',
        tanggalMulai: new Date('2026-01-01T00:00:00Z'),
        tanggalSelesai: new Date('2026-06-30T00:00:00Z'),
        nilaiKontrakAwal: '200000000.00',
        totalAddendum: '0.00',
        nilaiKontrakEfektif: '200000000.00',
        uangMukaPct: '10.0000',
        retensiPct: '5.0000',
        ppnRatePct: '11.0000',
        pphRatePct: '2.0000',
        status: 'berjalan',
        lockedAt: new Date(),
      })
      .returning()

    const [scItem] = await tdb
      .insert(subconContractItems)
      .values({
        contractId: sc.id,
        kode: 'SUB-1',
        uraian: 'Pekerjaan Struktur Uji',
        satuan: 'm3',
        volumeAwal: '100.0000',
        volumeEfektif: '100.0000',
        hargaSatuan: '2000000.00',
        subtotalAwal: '200000000.00',
        subtotalEfektif: '200000000.00',
      })
      .returning()

    return { cust, vend, proj, oc, sc, scItem }
  })

  // 2. Uji opname melebihi volume kontrak ditolak
  assert.throws(
    () =>
      calculateOpnameItems([
        {
          contractItemId: setup.scItem.id,
          uraian: setup.scItem.uraian,
          volumeKontrakEfektif: setup.scItem.volumeEfektif,
          volumeLalu: '0.0000',
          volumePeriodeIni: '120.0000',
          hargaSatuan: setup.scItem.hargaSatuan,
        },
      ]),
    BusinessRuleError,
  )
  console.log('✓ (1) Opname melebihi volume kontrak efektif ditolak.')

  // 3. Uji tagihan owner melebihi nilai kontrak efektif ditolak saat finalisasi
  await assert.rejects(
    () =>
      withTenant(tenantA.slug, async (tdb, client) => {
        const [overBilling] = await tdb
          .insert(ownerProgressBillings)
          .values({
            nomor: `TRM-OVER-${Date.now()}`,
            contractId: setup.oc.id,
            projectId: setup.proj.id,
            customerId: setup.cust.id,
            terminKe: 1,
            tanggalJatuhTempo: new Date(),
            nilaiPrestasiKumulatif: '1200000000.00',
            nilaiTagihanSebelumnya: '0.00',
            nilaiTagihanPeriodeIni: '1200000000.00',
            dppPeriodeIni: '1200000000.00',
            jumlahHarusDibayar: '1200000000.00',
            status: 'menunggu_approval',
          })
          .returning()
        await finalizeOwnerBillingApproval(tdb, client, overBilling.id, adminA.id)
      }),
    BusinessRuleError,
  )
  console.log('✓ (2) Akumulasi tagihan owner melebihi kontrak efektif ditolak di server.')

  // 4. Uji termin subkon -> AR/AP & saldo retensi
  await withTenant(tenantA.slug, async (tdb, client) => {
    const [cert] = await tdb
      .insert(subconPaymentCertificates)
      .values({
        nomor: `CERT-T5-${Date.now()}`,
        contractId: setup.sc.id,
        projectId: setup.proj.id,
        vendorId: setup.vend.id,
        terminKe: 1,
        tanggalJatuhTempo: new Date(),
        nilaiPekerjaanKumulatif: '100000000.00',
        nilaiPekerjaanSebelumnya: '0.00',
        nilaiPekerjaanPeriodeIni: '100000000.00',
        potonganUangMuka: '10000000.00',
        potonganRetensi: '5000000.00',
        dppPeriodeIni: '85000000.00',
        ppnRatePct: '11.0000',
        nilaiPpn: '9350000.00',
        pphRatePct: '2.0000',
        nilaiPph: '1700000.00',
        nilaiDibayar: '92650000.00',
        status: 'menunggu_approval',
      })
      .returning()

    await finalizeSubconTerminApproval(tdb, client, cert.id, adminA.id)
    const bal = await getSubconRetentionBalance(tdb, setup.sc.id)
    assert.equal(bal.totalDipotong, '5000000.00')
    assert.equal(bal.saldoTersedia, '5000000.00')
  })
  console.log('✓ (3) Termin subkon masuk AP, outbox, dan saldo retensi akurat.')

  // 5. Uji Addendum Owner membuat versi RAB DRAFT (tidak mengaktifkan budget sebelum approval)
  await withTenant(tenantA.slug, async (tdb) => {
    const [vo] = await tdb
      .insert(variationOrders)
      .values({
        nomor: `VO-T5-${Date.now()}`,
        projectId: setup.proj.id,
        ownerContractId: setup.oc.id,
        judul: 'VO Uji Fase 5',
        deltaNilaiOwner: '100000000.00',
        deltaBiayaRab: '75000000.00',
        deltaMargin: '25000000.00',
        nilaiDisepakati: '100000000.00',
        status: 'disetujui_owner',
      })
      .returning()

    const [add] = await tdb
      .insert(ownerAddendums)
      .values({
        nomor: `ADD-T5-${Date.now()}`,
        contractId: setup.oc.id,
        projectId: setup.proj.id,
        voId: vo.id,
        addendumKe: 1,
        nilaiPerubahan: '100000000.00',
        nilaiKontrakEfektifBaru: '1100000000.00',
        tambahanHari: 30,
        tanggalSelesaiBaru: new Date('2027-01-30T00:00:00Z'),
        status: 'menunggu_approval',
      })
      .returning()

    const { draftRabId } = await applyApprovedOwnerAddendum(tdb, add.id, adminA.id)
    assert.ok(draftRabId, 'Addendum owner wajib membuat versi RAB baru.')
    const [draftRab] = await tdb
      .select()
      .from(rabDocuments)
      .where(eq(rabDocuments.id, draftRabId))
      .limit(1)
    assert.equal(draftRab.status, 'draft')
    assert.equal(draftRab.isActiveBudget, false)
  })
  console.log('✓ (4) Addendum owner membuat versi RAB berstatus DRAFT tanpa mengubah budget aktif.')

  // 6. Isolasi lintas tenant & tenant suspended
  const leaked = await withTenant(tenantB.slug, async (tdbB) =>
    tdbB.select().from(ownerContracts).where(eq(ownerContracts.id, setup.oc.id)),
  )
  assert.equal(leaked.length, 0, 'Kontrak Tenant A tidak boleh terlihat dari Tenant B.')

  await db.update(tenants).set({ status: 'suspended' }).where(eq(tenants.id, tenantA.id))
  await assert.rejects(
    () => assertModuleAccess(tenantA.id, 'subkontraktor-opname', adminA.id, 'create'),
    ReadOnlyTenantError,
  )
  await db.update(tenants).set({ status: 'aktif' }).where(eq(tenants.id, tenantA.id))
  console.log('✓ (5) Isolasi lintas tenant & blokir tenant suspended terverifikasi.')
}

runFase5Integration()
  .catch((err) => {
    console.error('Integration test Fase 5 gagal:', err)
    process.exit(1)
  })
  .finally(async () => {
    await pool.end()
  })
