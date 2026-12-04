import { eq } from 'drizzle-orm'
import { db, pool } from '../index'
import { tenants } from '../control/schema'
import { withTenant } from '../tenant-context'
import {
  ahspComponents,
  ahspItems,
  masterBasicPrices,
  masterCustomers,
  masterTaxes,
  masterUnits,
  projects,
  wbsItems,
} from '../tenant/schema'
import { calculateAhsp } from '@/lib/rab-calc'

/**
 * Seed OPSIONAL data contoh konstruksi realistis untuk tenant seed (bangunjaya).
 * Maksimal 10 item Harga Dasar & AHSP contoh dengan isSample=true, isVerified=false.
 */
async function main() {
  const [tenant] = await db
    .select()
    .from(tenants)
    .where(eq(tenants.slug, 'bangunjaya'))
    .limit(1)

  if (!tenant) {
    console.log('Tenant bangunjaya belum ada. Jalankan npm run db:seed terlebih dahulu.')
    return
  }

  await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    await tdb
      .insert(masterUnits)
      .values([
        { kode: 'm3', nama: 'Meter Kubik', baseUnitCode: 'm3', conversionFactor: '1.0000' },
        { kode: 'm2', nama: 'Meter Persegi', baseUnitCode: 'm2', conversionFactor: '1.0000' },
        { kode: 'kg', nama: 'Kilogram', baseUnitCode: 'kg', conversionFactor: '1.0000' },
        { kode: 'OH', nama: 'Orang Hari', baseUnitCode: 'OH', conversionFactor: '1.0000' },
      ])
      .onConflictDoNothing()

    await tdb
      .insert(masterTaxes)
      .values([
        { kode: 'PPN-11', nama: 'PPN 11%', jenis: 'PPN', ratePercent: '11.0000', isDefault: true },
        { kode: 'PPH-4-2', nama: 'PPh Final Konstruksi 2.65%', jenis: 'PPh', ratePercent: '2.6500', isDefault: false },
      ])
      .onConflictDoNothing()

    const [customer] = await tdb
      .insert(masterCustomers)
      .values({
        kode: 'OWN-0001',
        nama: 'PT Properti Sentosa Abadi',
        npwp: '01.234.567.8-901.000',
        pic: 'Bapak Hendra',
        terminBayarHari: 30,
      })
      .onConflictDoNothing()
      .returning()

    // Maks 10 item Harga Dasar contoh
    const samplePrices = [
      { kode: 'HD-MAT-01', nama: 'Beton Ready Mix K-300 (Contoh)', kategori: 'material', satuan: 'm3', harga: '1150000.00', isSample: true },
      { kode: 'HD-MAT-02', nama: 'Besi Beton Ulir D16 (Contoh)', kategori: 'material', satuan: 'kg', harga: '14500.00', isSample: true },
      { kode: 'HD-UPH-01', nama: 'Pekerja Konstruksi (Contoh)', kategori: 'upah', satuan: 'OH', harga: '145000.00', isSample: true },
      { kode: 'HD-UPH-02', nama: 'Tukang Batu / Besi (Contoh)', kategori: 'upah', satuan: 'OH', harga: '175000.00', isSample: true },
      { kode: 'HD-ALT-01', nama: 'Concrete Vibrator (Contoh)', kategori: 'alat', satuan: 'jam', harga: '45000.00', isSample: true },
    ]
    for (const p of samplePrices) {
      await tdb.insert(masterBasicPrices).values(p).onConflictDoNothing()
    }

    // Contoh AHSP (isVerified = false, isSample = true)
    const [existingAhsp] = await tdb
      .select()
      .from(ahspItems)
      .where(eq(ahspItems.kode, 'AHSP-STR-001'))
      .limit(1)

    if (!existingAhsp) {
      const comps = [
        { kategori: 'material', uraian: 'Beton Ready Mix K-300', satuan: 'm3', koefisien: '1.0200', hargaDasar: '1150000.00' },
        { kategori: 'upah', uraian: 'Pekerja Konstruksi', satuan: 'OH', koefisien: '1.6500', hargaDasar: '145000.00' },
        { kategori: 'upah', uraian: 'Tukang Batu', satuan: 'OH', koefisien: '0.2750', hargaDasar: '175000.00' },
      ]
      const calc = calculateAhsp(comps)
      const [ahsp] = await tdb
        .insert(ahspItems)
        .values({
          kode: 'AHSP-STR-001',
          uraian: '1 m3 Pengecoran Beton K-300 (Contoh)',
          satuan: 'm3',
          sumberReferensi: 'Contoh Referensi PUPR',
          tahun: 2026,
          isVerified: false,
          isSample: true,
          totalHarga: calc.totalHarga,
        })
        .returning()

      await tdb.insert(ahspComponents).values(
        calc.components.map((c) => ({
          ahspId: ahsp.id,
          kategori: c.kategori,
          uraian: c.uraian,
          satuan: c.satuan,
          koefisien: c.koefisien,
          hargaDasar: c.hargaDasar,
          subtotal: c.subtotal,
        })),
      )
    }

    // 1 Proyek Contoh
    const [existingProj] = await tdb
      .select()
      .from(projects)
      .where(eq(projects.kode, 'PRJ/BGJ/2026/0001'))
      .limit(1)

    if (!existingProj) {
      const [proj] = await tdb
        .insert(projects)
        .values({
          kode: 'PRJ/BGJ/2026/0001',
          nama: 'Pembangunan Gedung Perkantoran Tower A',
          ownerId: customer?.id ?? null,
          lokasi: 'Jakarta Selatan',
          jenis: 'Gedung',
          nilaiKontrak: '12500000000.00',
          tanggalMulai: new Date('2026-10-01'),
          tanggalSelesai: new Date('2027-06-30'),
          status: 'berjalan',
        })
        .returning()

      await tdb.insert(wbsItems).values([
        {
          projectId: proj.id,
          kodeWbs: '1',
          nama: 'Pekerjaan Persiapan & Tanah',
          bobotPercent: '20.0000',
          tanggalMulaiRencana: new Date('2026-10-01'),
          tanggalSelesaiRencana: new Date('2026-11-30'),
          progresAktual: '100.0000',
          urutan: 1,
        },
        {
          projectId: proj.id,
          kodeWbs: '2',
          nama: 'Pekerjaan Struktur Utama',
          bobotPercent: '50.0000',
          tanggalMulaiRencana: new Date('2026-11-15'),
          tanggalSelesaiRencana: new Date('2027-03-31'),
          progresAktual: '45.0000',
          urutan: 2,
        },
        {
          projectId: proj.id,
          kodeWbs: '3',
          nama: 'Pekerjaan Arsitektur & MEP',
          bobotPercent: '30.0000',
          tanggalMulaiRencana: new Date('2027-02-01'),
          tanggalSelesaiRencana: new Date('2027-06-30'),
          progresAktual: '0.0000',
          urutan: 3,
        },
      ])
    }
  })

  console.log('✓ Data contoh konstruksi opsional selesai di-seed untuk bangunjaya.')
}

main()
  .catch((err) => {
    console.error('Gagal seed sample:', err)
    process.exit(1)
  })
  .finally(async () => {
    await pool.end()
  })
