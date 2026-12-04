import assert from 'node:assert/strict'
import { and, eq, sql } from 'drizzle-orm'
import { db, pool } from '../db'
import { tenants } from '../db/control/schema'
import { withTenant } from '../db/tenant-context'
import {
  goodsReceiptItems,
  goodsReceipts,
  masterMaterials,
  masterVendors,
  materialIssueItems,
  materialIssues,
  projectCostEntries,
  projects,
  purchaseOrderItems,
  purchaseOrders,
  tenantRoles,
  tenantUserRoles,
  tenantUsers,
  warehouseUserAccess,
  warehouses,
} from '../db/tenant/schema'
import { ReadOnlyTenantError, assertModuleAccess } from '../lib/access'
import { emitAccountingOutbox, recordProjectCostEntry } from '../lib/cost-ledger'
import { assertWarehouseAccess, recordStockMovement } from '../lib/inventory-calc'
import { BusinessRuleError } from '../lib/mutate'
import { validateVendorForPo } from '../lib/po-calc'

async function runFase3Integration() {
  console.log('Menjalankan integration test Fase 3...')

  const [tenantA] = await db.select().from(tenants).where(eq(tenants.slug, 'bangunjaya')).limit(1)
  const [tenantB] = await db.select().from(tenants).where(eq(tenants.slug, 'nusamarga')).limit(1)
  assert.ok(tenantA && tenantB, 'Tenant seed bangunjaya & nusamarga wajib ada.')

  const [adminA] = await withTenant(tenantA.slug, async (tdb) =>
    tdb.select().from(tenantUsers).where(eq(tenantUsers.email, 'admin@bangunjaya.test')).limit(1)
  )
  assert.ok(adminA, 'User admin@bangunjaya.test wajib ada.')

  const suffix = Date.now()
  let projId = ''
  let whId = ''
  let matId = ''
  let vId = ''
  let poId = ''
  let grnId = ''

  try {
    await withTenant(tenantA.slug, async (tdb) => {
      const [proj] = await tdb
        .insert(projects)
        .values({
          kode: `PRJ-F3-${suffix}`,
          nama: 'Proyek Uji Fase 3',
          lokasi: 'Bandung',
          tanggalMulai: new Date(),
          tanggalSelesai: new Date(Date.now() + 30 * 86400000),
          createdBy: adminA.id,
        })
        .returning()
      projId = proj.id

      const [wh] = await tdb
        .insert(warehouses)
        .values({ kode: `GDG-F3-${suffix}`, nama: 'Gudang Uji Fase 3', tipe: 'pusat' })
        .returning()
      whId = wh.id

      const [mat] = await tdb
        .insert(masterMaterials)
        .values({
          kode: `MAT-F3-${suffix}`,
          nama: 'Material Uji Fase 3',
          baseUnit: 'kg',
          refPrice: '10000.00',
        })
        .returning()
      matId = mat.id

      const [vendor] = await tdb
        .insert(masterVendors)
        .values({
          kode: `VND-F3-${suffix}`,
          nama: 'Vendor Uji Blacklist',
          status: 'blacklist',
          blacklistReason: 'Uji blacklist',
        })
        .returning()
      vId = vendor.id

      assert.equal(
        validateVendorForPo({
          vendorStatus: vendor.status,
          hasExpiredLegalDoc: false,
          vendorBlockPolicy: 'block',
        }).allowed,
        false
      )
      console.log('✓ (1) Vendor blacklist ditolak untuk PO.')

      const [po] = await tdb
        .insert(purchaseOrders)
        .values({
          nomor: `PO-F3-${suffix}`,
          vendorId: vId,
          projectId: projId,
          warehouseId: whId,
          alamatKirim: 'Bandung',
          tanggalKirimJanji: new Date(),
          status: 'disetujui',
          lockedAt: new Date(),
        })
        .returning()
      poId = po.id

      const [poItem] = await tdb
        .insert(purchaseOrderItems)
        .values({
          poId: po.id,
          materialId: matId,
          uraian: 'Material Uji',
          satuan: 'kg',
          qtyOrdered: '10.0000',
          hargaSatuan: '10000.00',
          subtotal: '100000.00',
        })
        .returning()

      const [grn] = await tdb
        .insert(goodsReceipts)
        .values({
          nomor: `GRN-F3-${suffix}`,
          poId: po.id,
          warehouseId: whId,
          projectId: projId,
          suratJalanNomor: 'SJ-F3',
          status: 'draft',
        })
        .returning()
      grnId = grn.id

      await tdb.insert(goodsReceiptItems).values({
        grnId: grn.id,
        poItemId: poItem.id,
        materialId: matId,
        uraian: 'Material Uji',
        satuan: 'kg',
        qtyReceived: '10.0000',
        hargaSatuan: '10000.00',
        subtotal: '100000.00',
      })
    })

    // 2. Dua user memposting GRN yang sama bersamaan -> hanya satu berhasil
    const postAttempt = () =>
      withTenant(tenantA.slug, async (tdb, client) => {
        const locked = await client.query<{ status: string }>(
          `SELECT status FROM goods_receipts WHERE id = $1 FOR UPDATE`,
          [grnId]
        )
        if (locked.rows[0].status !== 'draft') {
          throw new BusinessRuleError('GRN sudah diposting.')
        }
        await recordStockMovement(tdb, client, {
          warehouseId: whId,
          materialId: matId,
          movementType: 'grn',
          refDocType: 'grn',
          refDocId: grnId,
          refDocNumber: `GRN-F3-${suffix}`,
          direction: 'in',
          qtyInput: 10,
          unitInput: 'kg',
          unitCostIn: 10000,
          actorId: adminA.id,
        })
        await tdb
          .update(goodsReceipts)
          .set({ status: 'posted', postedAt: new Date() })
          .where(eq(goodsReceipts.id, grnId))
        return true
      })

    const results = await Promise.allSettled([postAttempt(), postAttempt()])
    const succeeded = results.filter((r) => r.status === 'fulfilled').length
    const failed = results.filter((r) => r.status === 'rejected').length
    assert.equal(succeeded, 1, 'Hanya satu posting GRN bersamaan yang boleh berhasil.')
    assert.equal(failed, 1, 'Posting GRN kedua wajib ditolak.')
    console.log('✓ (2) Concurrency lock posting GRN: tidak ada stok ganda.')

    // 3. Pemakaian material melebihi stok ditolak
    await assert.rejects(
      () =>
        withTenant(tenantA.slug, async (tdb, client) =>
          recordStockMovement(tdb, client, {
            warehouseId: whId,
            materialId: matId,
            movementType: 'pemakaian',
            refDocType: 'material_issue',
            refDocId: 'ISS-OVER',
            refDocNumber: 'ISS-OVER',
            direction: 'out',
            qtyInput: 999,
            unitInput: 'kg',
            actorId: adminA.id,
          })
        ),
      BusinessRuleError
    )
    console.log('✓ (3) Pemakaian melebihi stok ditolak.')

    // 4. Tenant B tidak bisa melihat PO Tenant A + User tanpa izin gudang ditolak
    const leakedPo = await withTenant(tenantB.slug, async (tdb) =>
      tdb.select().from(purchaseOrders).where(eq(purchaseOrders.id, poId))
    )
    assert.equal(leakedPo.length, 0, 'PO Tenant A tidak boleh terbaca dari Tenant B.')

    await withTenant(tenantA.slug, async (tdb) => {
      const [whRole] = await tdb
        .insert(tenantRoles)
        .values({ kode: `staff_wh_${suffix}`, nama: 'Staff Uji', isSystem: false })
        .returning()
      const [staff] = await tdb
        .insert(tenantUsers)
        .values({
          nama: 'Staff Non Gudang',
          email: `nongdg-${suffix}@bangunjaya.test`,
          passwordHash: 'x',
          status: 'aktif',
        })
        .returning()
      await tdb.insert(tenantUserRoles).values({ userId: staff.id, roleId: whRole.id })
      await tdb.insert(warehouseUserAccess).values({ warehouseId: whId, userId: adminA.id })

      await assert.rejects(() => assertWarehouseAccess(tdb, staff.id, whId), BusinessRuleError)

      await tdb.delete(tenantUsers).where(eq(tenantUsers.id, staff.id))
      await tdb.delete(tenantRoles).where(eq(tenantRoles.id, whRole.id))
    })
    console.log('✓ (4) Isolasi PO lintas tenant & pembatasan akses gudang terverifikasi.')

    // 5. Tenant suspended tidak bisa memposting dokumen
    await db.update(tenants).set({ status: 'suspended' }).where(eq(tenants.id, tenantA.id))
    await assert.rejects(
      () => assertModuleAccess(tenantA.id, 'inventory', adminA.id, 'create'),
      ReadOnlyTenantError
    )
    await db.update(tenants).set({ status: 'aktif' }).where(eq(tenants.id, tenantA.id))
    console.log('✓ (5) Tenant suspended ditolak saat mutasi.')

    // 6. Konsistensi project_cost_entries == dokumen sumber
    await withTenant(tenantA.slug, async (tdb, client) => {
      const [iss] = await tdb
        .insert(materialIssues)
        .values({
          nomor: `PMK-F3-${suffix}`,
          warehouseId: whId,
          projectId: projId,
          totalNilai: '40000.00',
          status: 'posted',
          postedAt: new Date(),
        })
        .returning()
      const moved = await recordStockMovement(tdb, client, {
        warehouseId: whId,
        materialId: matId,
        movementType: 'pemakaian',
        refDocType: 'material_issue',
        refDocId: iss.id,
        refDocNumber: iss.nomor,
        direction: 'out',
        qtyInput: 4,
        unitInput: 'kg',
        actorId: adminA.id,
      })
      await tdb.insert(materialIssueItems).values({
        issueId: iss.id,
        materialId: matId,
        uraian: 'Material Uji',
        satuan: 'kg',
        qty: '4.0000',
        unitCost: moved.unitCost,
        totalCost: moved.totalCost,
      })
      await recordProjectCostEntry(tdb, {
        projectId: projId,
        kategoriBiaya: 'material',
        sourceType: 'pemakaian',
        sourceId: iss.id,
        sourceNumber: iss.nomor,
        jumlah: moved.totalCost,
        actorId: adminA.id,
      })
      await emitAccountingOutbox(tdb, {
        eventType: 'material_issue_posted',
        sourceDocType: 'material_issue',
        sourceDocId: iss.id,
        sourceDocNumber: iss.nomor,
        payload: { totalCost: moved.totalCost },
      })

      const [costSum] = await tdb
        .select({ total: sql<string>`COALESCE(SUM(${projectCostEntries.jumlah}), 0)::numeric(20,2)::text` })
        .from(projectCostEntries)
        .where(and(eq(projectCostEntries.projectId, projId), eq(projectCostEntries.sourceType, 'pemakaian')))
      assert.equal(costSum.total, '40000.00')
    })
    console.log('✓ (6) Rekonsiliasi project_cost_entries cocok dengan dokumen sumber.')
  } finally {
    await db.update(tenants).set({ status: 'aktif' }).where(eq(tenants.id, tenantA.id))
  }
}

runFase3Integration()
  .catch((err) => {
    console.error('Integration test Fase 3 gagal:', err)
    process.exit(1)
  })
  .finally(async () => {
    await pool.end()
  })
