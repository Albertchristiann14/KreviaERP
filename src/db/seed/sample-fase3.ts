import { eq } from 'drizzle-orm'
import { db, pool } from '../index'
import { tenants } from '../control/schema'
import { withTenant } from '../tenant-context'
import {
  goodsReceiptItems,
  goodsReceipts,
  masterMaterials,
  masterVendors,
  materialIssueItems,
  materialIssues,
  projects,
  purchaseOrderItems,
  purchaseOrders,
  purchaseRequestItems,
  purchaseRequests,
  stockMovements,
  tenantUsers,
  vendorLegalDocs,
  warehouses,
} from '../tenant/schema'
import { emitAccountingOutbox, recordProjectCostEntry } from '../../lib/cost-ledger'
import { recordStockMovement } from '../../lib/inventory-calc'

async function seedFase3Sample() {
  console.log('Menjalankan seed contoh konstruksi Fase 3 untuk tenant bangunjaya...')

  const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, 'bangunjaya')).limit(1)
  if (!tenant) {
    console.log('Tenant seed bangunjaya tidak ditemukan. Jalankan npm run db:seed terlebih dahulu.')
    return
  }

  await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb, client) => {
    const [admin] = await tdb
      .select()
      .from(tenantUsers)
      .where(eq(tenantUsers.email, 'admin@bangunjaya.test'))
      .limit(1)
    if (!admin) return

    // 1. Vendor contoh
    const vendorSeeds = [
      {
        kode: 'VND-CTH-01',
        nama: 'PT Semen & Baja Nusantara [Contoh]',
        kategori: 'Material',
        npwp: '01.111.222.3-001.000',
        picNama: 'Hendra Wijaya',
        picTelepon: '081211122233',
        bankName: 'BCA',
        bankAccount: '1234567890',
        terminBayarHari: 30,
        status: 'aktif',
        isSample: true,
      },
      {
        kode: 'VND-CTH-02',
        nama: 'CV Agregat Pasir Makmur [Contoh]',
        kategori: 'Material',
        npwp: '02.222.333.4-002.000',
        picNama: 'Slamet Riyadi',
        picTelepon: '081344455566',
        bankName: 'Mandiri',
        bankAccount: '9876543210',
        terminBayarHari: 14,
        status: 'terverifikasi',
        isSample: true,
      },
      {
        kode: 'VND-CTH-03',
        nama: 'PT Electro Pipe Mandiri [Contoh]',
        kategori: 'Material',
        npwp: '03.333.444.5-003.000',
        picNama: 'Rina Kusuma',
        picTelepon: '081577788899',
        bankName: 'BNI',
        bankAccount: '5556667778',
        terminBayarHari: 30,
        status: 'aktif',
        isSample: true,
      },
    ]

    for (const v of vendorSeeds) {
      await tdb.insert(masterVendors).values(v).onConflictDoNothing()
    }

    const [v1] = await tdb
      .select()
      .from(masterVendors)
      .where(eq(masterVendors.kode, 'VND-CTH-01'))
      .limit(1)

    if (v1) {
      const existingDocs = await tdb
        .select()
        .from(vendorLegalDocs)
        .where(eq(vendorLegalDocs.vendorId, v1.id))
      if (existingDocs.length === 0) {
        const soon = new Date(Date.now() + 15 * 86400000)
        await tdb.insert(vendorLegalDocs).values({
          vendorId: v1.id,
          docType: 'NIB',
          docNumber: 'NIB-0123456789 [Contoh]',
          expiresAt: soon,
          createdBy: admin.id,
        })
      }
    }

    // 2. Material konstruksi umum
    const materialSeeds = [
      { kode: 'MAT-CTH-SMN', nama: 'Semen Portland 50kg [Contoh]', kategori: 'Material', baseUnit: 'kg', conversionUnit: 'sak', conversionFactor: '50.0000', refPrice: '1500.00', minStock: '500.0000', isSample: true },
      { kode: 'MAT-CTH-BSI', nama: 'Besi Beton Ulir D13 [Contoh]', kategori: 'Material', baseUnit: 'btg', conversionUnit: 'ikat', conversionFactor: '10.0000', refPrice: '115000.00', minStock: '50.0000', isSample: true },
      { kode: 'MAT-CTH-PSR', nama: 'Pasir Beton Cor [Contoh]', kategori: 'Material', baseUnit: 'm3', conversionUnit: 'rit', conversionFactor: '7.0000', refPrice: '320000.00', minStock: '14.0000', isSample: true },
      { kode: 'MAT-CTH-SPL', nama: 'Batu Split 1-2 [Contoh]', kategori: 'Material', baseUnit: 'm3', conversionUnit: 'rit', conversionFactor: '7.0000', refPrice: '350000.00', minStock: '10.0000', isSample: true },
      { kode: 'MAT-CTH-BTA', nama: 'Bata Ringan AAC 10cm [Contoh]', kategori: 'Material', baseUnit: 'bh', conversionUnit: 'm3', conversionFactor: '83.0000', refPrice: '9500.00', minStock: '500.0000', isSample: true },
      { kode: 'MAT-CTH-CAT', nama: 'Cat Tembok Eksterior 20kg [Contoh]', kategori: 'Material', baseUnit: 'pail', conversionUnit: null, conversionFactor: '1.0000', refPrice: '1450000.00', minStock: '5.0000', isSample: true },
      { kode: 'MAT-CTH-KBL', nama: 'Kabel NYM 3x2.5mm [Contoh]', kategori: 'Material', baseUnit: 'm', conversionUnit: 'roll', conversionFactor: '50.0000', refPrice: '14000.00', minStock: '100.0000', isSample: true },
      { kode: 'MAT-CTH-PPA', nama: 'Pipa PVC AW 4 inch [Contoh]', kategori: 'Material', baseUnit: 'btg', conversionUnit: null, conversionFactor: '1.0000', refPrice: '185000.00', minStock: '20.0000', isSample: true },
    ]

    for (const m of materialSeeds) {
      await tdb.insert(masterMaterials).values(m).onConflictDoNothing()
    }

    // 3. Gudang
    const [proj] = await tdb.select().from(projects).limit(1)
    await tdb
      .insert(warehouses)
      .values({
        kode: 'GDG-CTH-PUSAT',
        nama: 'Gudang Pusat Bangun Jaya [Contoh]',
        tipe: 'pusat',
        alamat: 'Jl. Raya Industri No. 10',
        rakBin: 'A1-C4',
        isSample: true,
        createdBy: admin.id,
      })
      .onConflictDoNothing()

    if (proj) {
      await tdb
        .insert(warehouses)
        .values({
          kode: 'GDG-CTH-PROYEK',
          nama: `Gudang Site ${proj.kode} [Contoh]`,
          tipe: 'proyek',
          projectId: proj.id,
          alamat: proj.lokasi,
          isSample: true,
          createdBy: admin.id,
        })
        .onConflictDoNothing()
    }

    const [whPusat] = await tdb
      .select()
      .from(warehouses)
      .where(eq(warehouses.kode, 'GDG-CTH-PUSAT'))
      .limit(1)
    const [matSemen] = await tdb
      .select()
      .from(masterMaterials)
      .where(eq(masterMaterials.kode, 'MAT-CTH-SMN'))
      .limit(1)

    if (whPusat && matSemen) {
      const existingMoves = await tdb
        .select()
        .from(stockMovements)
        .where(eq(stockMovements.refDocNumber, 'SAW/CTH/0001'))
      if (existingMoves.length === 0) {
        await recordStockMovement(tdb, client, {
          warehouseId: whPusat.id,
          materialId: matSemen.id,
          movementType: 'saldo_awal',
          refDocType: 'opening_balance',
          refDocId: 'SAW-CTH-0001',
          refDocNumber: 'SAW/CTH/0001',
          direction: 'in',
          qtyInput: 20,
          unitInput: 'sak',
          unitCostIn: 75000,
          catatan: 'Saldo Awal Semen [Contoh]',
          actorId: admin.id,
        })
      }
    }

    // 4. Contoh PR -> PO -> GRN -> Pemakaian jika ada proyek & vendor
    if (proj && v1 && whPusat && matSemen) {
      const existingPo = await tdb
        .select()
        .from(purchaseOrders)
        .where(eq(purchaseOrders.nomor, 'PO/CTH/2026/0001'))
      if (existingPo.length === 0) {
        const [pr] = await tdb
          .insert(purchaseRequests)
          .values({
            nomor: 'PR/CTH/2026/0001',
            projectId: proj.id,
            tanggalDibutuhkan: new Date(),
            totalEstimasi: '7500000.00',
            status: 'disetujui',
            isSample: true,
            lockedAt: new Date(),
            createdBy: admin.id,
          })
          .returning()

        await tdb.insert(purchaseRequestItems).values({
          prId: pr.id,
          materialId: matSemen.id,
          kategoriBiaya: 'material',
          uraian: matSemen.nama,
          satuan: 'kg',
          qty: '5000.0000',
          hargaEstimasi: '1500.00',
          subtotal: '7500000.00',
        })

        const [po] = await tdb
          .insert(purchaseOrders)
          .values({
            nomor: 'PO/CTH/2026/0001',
            prId: pr.id,
            vendorId: v1.id,
            projectId: proj.id,
            warehouseId: whPusat.id,
            alamatKirim: proj.lokasi,
            tanggalKirimJanji: new Date(Date.now() + 3 * 86400000),
            ppnPercent: '11.0000',
            subtotal: '7500000.00',
            nilaiPpn: '825000.00',
            grandTotal: '8325000.00',
            status: 'diterima_penuh',
            isSample: true,
            lockedAt: new Date(),
            createdBy: admin.id,
          })
          .returning()

        const [poItem] = await tdb
          .insert(purchaseOrderItems)
          .values({
            poId: po.id,
            materialId: matSemen.id,
            kategoriBiaya: 'material',
            uraian: matSemen.nama,
            satuan: 'kg',
            qtyOrdered: '5000.0000',
            qtyReceived: '5000.0000',
            hargaSatuan: '1500.00',
            subtotal: '7500000.00',
          })
          .returning()

        const [grn] = await tdb
          .insert(goodsReceipts)
          .values({
            nomor: 'GRN/CTH/2026/0001',
            poId: po.id,
            warehouseId: whPusat.id,
            projectId: proj.id,
            suratJalanNomor: 'SJ-CTH-881',
            status: 'posted',
            isSample: true,
            postedAt: new Date(),
            postedBy: admin.id,
            createdBy: admin.id,
          })
          .returning()

        await tdb.insert(goodsReceiptItems).values({
          grnId: grn.id,
          poItemId: poItem.id,
          materialId: matSemen.id,
          kategoriBiaya: 'material',
          uraian: matSemen.nama,
          satuan: 'kg',
          qtyReceived: '5000.0000',
          hargaSatuan: '1500.00',
          subtotal: '7500000.00',
        })

        await recordStockMovement(tdb, client, {
          warehouseId: whPusat.id,
          materialId: matSemen.id,
          movementType: 'grn',
          refDocType: 'grn',
          refDocId: grn.id,
          refDocNumber: grn.nomor,
          direction: 'in',
          qtyInput: 5000,
          unitInput: 'kg',
          unitCostIn: 1500,
          catatan: 'Penerimaan PO Contoh',
          actorId: admin.id,
        })

        const [issue] = await tdb
          .insert(materialIssues)
          .values({
            nomor: 'PMK/CTH/2026/0001',
            warehouseId: whPusat.id,
            projectId: proj.id,
            totalNilai: '1500000.00',
            status: 'posted',
            postedAt: new Date(),
            createdBy: admin.id,
          })
          .returning()

        const movedOut = await recordStockMovement(tdb, client, {
          warehouseId: whPusat.id,
          materialId: matSemen.id,
          movementType: 'pemakaian',
          refDocType: 'material_issue',
          refDocId: issue.id,
          refDocNumber: issue.nomor,
          direction: 'out',
          qtyInput: 1000,
          unitInput: 'kg',
          catatan: 'Pemakaian Semen Pengecoran [Contoh]',
          actorId: admin.id,
        })

        await tdb.insert(materialIssueItems).values({
          issueId: issue.id,
          materialId: matSemen.id,
          uraian: matSemen.nama,
          satuan: 'kg',
          qty: '1000.0000',
          unitCost: movedOut.unitCost,
          totalCost: movedOut.totalCost,
        })

        await recordProjectCostEntry(tdb, {
          projectId: proj.id,
          kategoriBiaya: 'material',
          sourceType: 'pemakaian',
          sourceId: issue.id,
          sourceNumber: issue.nomor,
          jumlah: movedOut.totalCost,
          catatan: 'Pemakaian Material [Contoh]',
          actorId: admin.id,
        })

        await emitAccountingOutbox(tdb, {
          eventType: 'material_issue_posted',
          sourceDocType: 'material_issue',
          sourceDocId: issue.id,
          sourceDocNumber: issue.nomor,
          payload: { isSample: true, totalCost: movedOut.totalCost },
        })
      }
    }
  })

  console.log('Seed contoh Fase 3 selesai.')
}

seedFase3Sample()
  .catch((err) => {
    console.error('Seed contoh Fase 3 gagal:', err)
    process.exit(1)
  })
  .finally(async () => {
    await pool.end()
  })
