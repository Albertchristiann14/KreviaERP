import { eq } from 'drizzle-orm'
import { db, pool } from '../index'
import { tenants } from '../control/schema'
import { withTenant } from '../tenant-context'
import {
  contractGuarantees,
  masterCustomers,
  masterVendors,
  ownerAddendums,
  ownerBaps,
  ownerContracts,
  projects,
  subconContractItems,
  subconContracts,
  subconOpnameItems,
  subconOpnames,
  subconPaymentCertificates,
  tenantUsers,
  variationOrderItems,
  variationOrders,
} from '../tenant/schema'
import { finalizeSubconTerminApproval } from '../../lib/subcon-calc'
import { applyApprovedOwnerAddendum } from '../../lib/vo-calc'

async function seedFase5Sample() {
  console.log('Menjalankan seed contoh Fase 5 untuk tenant bangunjaya...')

  const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, 'bangunjaya')).limit(1)
  if (!tenant) throw new Error('Tenant bangunjaya tidak ditemukan.')

  await withTenant(tenant.slug, async (tdb, client) => {
    const [admin] = await tdb
      .select()
      .from(tenantUsers)
      .where(eq(tenantUsers.email, 'admin@bangunjaya.test'))
      .limit(1)
    if (!admin) throw new Error('Admin bangunjaya tidak ditemukan.')

    const [existingOc] = await tdb
      .select()
      .from(ownerContracts)
      .where(eq(ownerContracts.nomor, 'KON-OWN-CTH-001'))
      .limit(1)
    if (existingOc) {
      console.log('Data contoh Fase 5 sudah tersedia (idempotent skip).')
      return
    }

    const [project] = await tdb.select().from(projects).limit(1)
    if (!project) throw new Error('Belum ada proyek contoh. Jalankan npm run db:seed:sample lebih dulu.')

    let [customer] = await tdb.select().from(masterCustomers).limit(1)
    if (!customer) {
      ;[customer] = await tdb
        .insert(masterCustomers)
        .values({ kode: 'OWN-CTH-01', nama: 'PT Graha Sentosa [Contoh]' })
        .returning()
    }

    const vendors = await tdb.select().from(masterVendors).limit(2)
    let sub1 = vendors[0]
    let sub2 = vendors[1]
    if (!sub1) {
      ;[sub1] = await tdb
        .insert(masterVendors)
        .values({ kode: 'SUB-CTH-01', nama: 'CV Baja Karya [Contoh]', kategori: 'Subkontraktor', isSample: true })
        .returning()
    }
    if (!sub2) {
      ;[sub2] = await tdb
        .insert(masterVendors)
        .values({ kode: 'SUB-CTH-02', nama: 'PT MEP Prima [Contoh]', kategori: 'Subkontraktor', isSample: true })
        .returning()
    }

    // 1. Kontrak Owner Contoh
    const [oc] = await tdb
      .insert(ownerContracts)
      .values({
        nomor: 'KON-OWN-CTH-001',
        projectId: project.id,
        customerId: customer.id,
        judul: 'Kontrak Utama Gedung Perkantoran [Contoh]',
        billingPattern: 'progress',
        revenueModeRule: 'close_unbilled_ar',
        tanggalMulai: new Date('2026-01-01T00:00:00Z'),
        tanggalSelesai: new Date('2026-12-31T00:00:00Z'),
        nilaiKontrakAwal: '5000000000.00',
        totalAddendum: '0.00',
        nilaiKontrakEfektif: '5000000000.00',
        uangMukaPct: '15.0000',
        retensiPct: '5.0000',
        ppnRatePct: '11.0000',
        pphRatePct: '2.6500',
        status: 'berjalan',
        lockedAt: new Date(),
        approvedAt: new Date(),
        approvedBy: admin.id,
        isSample: true,
        createdBy: admin.id,
      })
      .returning()

    await tdb.insert(ownerBaps).values({
      nomor: 'BAP-CTH-001',
      contractId: oc.id,
      projectId: project.id,
      customerId: customer.id,
      periodeLabel: 'Periode 1 [Contoh]',
      persenProgresProject: '20.0000',
      persenKumulatif: '20.0000',
      nilaiPrestasiKumulatif: '1000000000.00',
      nilaiPrestasiSebelumnya: '0.00',
      nilaiPrestasiPeriodeIni: '1000000000.00',
      ownerSignerName: 'Bpk. Hendra [Contoh]',
      signedByOwnerAt: new Date(),
      status: 'disetujui',
      lockedAt: new Date(),
      approvedAt: new Date(),
      approvedBy: admin.id,
      isSample: true,
      createdBy: admin.id,
    })

    // 2. Dua Kontrak Subkon Contoh + Opname + Termin
    const [sc1] = await tdb
      .insert(subconContracts)
      .values({
        nomor: 'SPK-CTH-001',
        projectId: project.id,
        vendorId: sub1.id,
        judul: 'Pekerjaan Struktur Baja [Contoh]',
        tanggalMulai: new Date('2026-02-01T00:00:00Z'),
        tanggalSelesai: new Date('2026-08-31T00:00:00Z'),
        nilaiKontrakAwal: '800000000.00',
        totalAddendum: '0.00',
        nilaiKontrakEfektif: '800000000.00',
        uangMukaPct: '10.0000',
        retensiPct: '5.0000',
        ppnRatePct: '11.0000',
        pphRatePct: '2.0000',
        status: 'berjalan',
        lockedAt: new Date(),
        approvedAt: new Date(),
        approvedBy: admin.id,
        isSample: true,
        createdBy: admin.id,
      })
      .returning()

    const [sc1Item] = await tdb
      .insert(subconContractItems)
      .values({
        contractId: sc1.id,
        kode: 'STR-01',
        uraian: 'Erection Struktur Baja WF [Contoh]',
        satuan: 'kg',
        volumeAwal: '40000.0000',
        volumeEfektif: '40000.0000',
        hargaSatuan: '20000.00',
        subtotalAwal: '800000000.00',
        subtotalEfektif: '800000000.00',
      })
      .returning()

    await tdb.insert(contractGuarantees).values({
      contractType: 'subcon',
      contractId: sc1.id,
      projectId: project.id,
      jenis: 'pelaksanaan',
      nomor: 'BG-CTH-001',
      penerbit: 'Bank Mandiri [Contoh]',
      nilai: '40000000.00',
      tanggalTerbit: new Date('2026-02-01T00:00:00Z'),
      berlakuSampai: new Date('2026-09-30T00:00:00Z'),
      status: 'aktif',
      isSample: true,
      createdBy: admin.id,
    })

    const [opn1] = await tdb
      .insert(subconOpnames)
      .values({
        nomor: 'OPN-CTH-001',
        contractId: sc1.id,
        projectId: project.id,
        periodeLabel: 'Bulan 1 [Contoh]',
        nilaiKumulatif: '240000000.00',
        nilaiSebelumnya: '0.00',
        nilaiPeriodeIni: '240000000.00',
        persenKumulatif: '30.0000',
        status: 'disetujui',
        lockedAt: new Date(),
        approvedAt: new Date(),
        approvedBy: admin.id,
        isSample: true,
        createdBy: admin.id,
      })
      .returning()

    await tdb.insert(subconOpnameItems).values({
      opnameId: opn1.id,
      contractItemId: sc1Item.id,
      volumeKontrakEfektif: '40000.0000',
      volumeLalu: '0.0000',
      volumePeriodeIni: '12000.0000',
      volumeKumulatif: '12000.0000',
      persenKumulatif: '30.0000',
      hargaSatuan: '20000.00',
      nilaiKumulatif: '240000000.00',
      nilaiPeriodeIni: '240000000.00',
    })

    const [cert1] = await tdb
      .insert(subconPaymentCertificates)
      .values({
        nomor: 'TRM-SUB-CTH-001',
        contractId: sc1.id,
        projectId: project.id,
        vendorId: sub1.id,
        opnameId: opn1.id,
        terminKe: 1,
        tanggalJatuhTempo: new Date(Date.now() + 30 * 86400000),
        nilaiPekerjaanKumulatif: '240000000.00',
        nilaiPekerjaanSebelumnya: '0.00',
        nilaiPekerjaanPeriodeIni: '240000000.00',
        potonganUangMuka: '24000000.00',
        potonganRetensi: '12000000.00',
        dppPeriodeIni: '204000000.00',
        ppnRatePct: '11.0000',
        nilaiPpn: '22440000.00',
        pphRatePct: '2.0000',
        nilaiPph: '4080000.00',
        nilaiDibayar: '222360000.00',
        status: 'menunggu_approval',
        isSample: true,
        createdBy: admin.id,
      })
      .returning()

    await finalizeSubconTerminApproval(tdb, client, cert1.id, admin.id)

    await tdb.insert(subconContracts).values({
      nomor: 'SPK-CTH-002',
      projectId: project.id,
      vendorId: sub2.id,
      judul: 'Pekerjaan Mekanikal & Elektrikal [Contoh]',
      tanggalMulai: new Date('2026-03-01T00:00:00Z'),
      tanggalSelesai: new Date('2026-10-31T00:00:00Z'),
      nilaiKontrakAwal: '450000000.00',
      totalAddendum: '0.00',
      nilaiKontrakEfektif: '450000000.00',
      status: 'berjalan',
      lockedAt: new Date(),
      isSample: true,
      createdBy: admin.id,
    })

    // 3. Satu VO + Addendum Owner Contoh
    const [vo] = await tdb
      .insert(variationOrders)
      .values({
        nomor: 'VO-CTH-001',
        projectId: project.id,
        ownerContractId: oc.id,
        judul: 'Penambahan Kanopi Lobby Utama [Contoh]',
        pemicu: 'permintaan_owner',
        dampakWaktuHari: 14,
        deltaNilaiOwner: '150000000.00',
        deltaBiayaRab: '110000000.00',
        deltaMargin: '40000000.00',
        nilaiDisepakati: '150000000.00',
        status: 'disetujui_owner',
        approvedOwnerAt: new Date(),
        isSample: true,
        createdBy: admin.id,
      })
      .returning()

    await tdb.insert(variationOrderItems).values({
      voId: vo.id,
      jenisPerubahan: 'tambah',
      kode: 'VO-01',
      uraian: 'Kanopi Kaca Tempered & Rangka Baja [Contoh]',
      satuan: 'ls',
      volumePerubahan: '1.0000',
      hargaSatuanOwner: '150000000.00',
      hargaSatuanBiaya: '110000000.00',
      subtotalOwner: '150000000.00',
      subtotalBiaya: '110000000.00',
    })

    const [add] = await tdb
      .insert(ownerAddendums)
      .values({
        nomor: 'ADD-OWN-CTH-001',
        contractId: oc.id,
        projectId: project.id,
        voId: vo.id,
        addendumKe: 1,
        nilaiPerubahan: '150000000.00',
        nilaiKontrakEfektifBaru: '5150000000.00',
        tambahanHari: 14,
        tanggalSelesaiBaru: new Date('2027-01-14T00:00:00Z'),
        status: 'menunggu_approval',
        isSample: true,
        createdBy: admin.id,
      })
      .returning()

    await applyApprovedOwnerAddendum(tdb, add.id, admin.id)
  })

  console.log('Seed contoh Fase 5 selesai.')
}

seedFase5Sample()
  .catch((err) => {
    console.error('Seed contoh Fase 5 gagal:', err)
    process.exit(1)
  })
  .finally(async () => {
    await pool.end()
  })
