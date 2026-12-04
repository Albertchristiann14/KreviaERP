import assert from 'node:assert/strict'
import { and, eq } from 'drizzle-orm'
import { db, pool } from '../db'
import { modules, tenantModules, tenants } from '../db/control/schema'
import { withTenant } from '../db/tenant-context'
import { tenantDummyRecords, tenantUsers } from '../db/tenant/schema'
import {
  AccessDeniedError,
  ReadOnlyTenantError,
  assertModuleAccess,
  getEnabledModules,
} from '../lib/access'

async function runTests() {
  console.log('Menjalankan uji isolasi multi-tenant & access control...')

  const [tenantA] = await db.select().from(tenants).where(eq(tenants.slug, 'bangunjaya')).limit(1)
  const [tenantB] = await db.select().from(tenants).where(eq(tenants.slug, 'nusamarga')).limit(1)
  assert.ok(tenantA && tenantB, 'Tenant seed bangunjaya dan nusamarga harus tersedia.')

  const [userA] = await withTenant(tenantA.slug, async (tdb) =>
    tdb.select().from(tenantUsers).where(eq(tenantUsers.email, 'admin@bangunjaya.test')).limit(1),
  )
  assert.ok(userA, 'User admin@bangunjaya.test harus tersedia.')

  /* (a) Isolasi data antar tenant: data yang dibuat di tenant A tidak terlihat di tenant B */
  const markerRef = `ISO-TEST-${Date.now()}`
  await withTenant(tenantA.slug, async (tdb) => {
    await tdb.insert(tenantDummyRecords).values({
      moduleSlug: 'project-management',
      judul: 'Data Rahasia Bangun Jaya',
      referensi: markerRef,
    })
  })

  const foundInB = await withTenant(tenantB.slug, async (tdb) =>
    tdb
      .select()
      .from(tenantDummyRecords)
      .where(eq(tenantDummyRecords.referensi, markerRef)),
  )
  assert.equal(foundInB.length, 0, 'Data tenant A tidak boleh muncul di schema tenant B.')
  console.log('✓ (a) Isolasi schema-per-tenant terbukti: tenant B tidak melihat data tenant A.')

  /* (b) Modul yang dimatikan developer hilang dari launcher & ditolak assertModuleAccess */
  const [rabMod] = await db
    .select()
    .from(modules)
    .where(eq(modules.slug, 'rab-estimasi-biaya'))
    .limit(1)
  assert.ok(rabMod, 'Modul rab-estimasi-biaya harus ada.')

  await db
    .insert(tenantModules)
    .values({
      tenantId: tenantA.id,
      moduleId: rabMod.id,
      enabled: false,
      source: 'override',
      catatan: 'Uji penonaktifan modul',
    })
    .onConflictDoUpdate({
      target: [tenantModules.tenantId, tenantModules.moduleId],
      set: { enabled: false, source: 'override' },
    })

  const afterDisable = await getEnabledModules(tenantA.id, userA.id)
  assert.equal(
    afterDisable.enabledModules.some((m) => m.slug === 'rab-estimasi-biaya'),
    false,
    'Modul yang dimatikan harus hilang dari getEnabledModules.',
  )

  await assert.rejects(
    () => assertModuleAccess(tenantA.id, 'rab-estimasi-biaya', userA.id, 'view'),
    AccessDeniedError,
  )

  // Kembalikan state override
  await db
    .delete(tenantModules)
    .where(
      and(eq(tenantModules.tenantId, tenantA.id), eq(tenantModules.moduleId, rabMod.id)),
    )
  console.log('✓ (b) Penonaktifan modul oleh developer langsung memblokir launcher & route.')

  /* (c) Tenant suspended tidak bisa melakukan mutasi */
  await db.update(tenants).set({ status: 'suspended' }).where(eq(tenants.id, tenantA.id))

  // View tetap diizinkan (read-only)
  await assertModuleAccess(tenantA.id, 'project-management', userA.id, 'view')

  // Mutasi ditolak dengan ReadOnlyTenantError
  await assert.rejects(
    () => assertModuleAccess(tenantA.id, 'project-management', userA.id, 'create'),
    ReadOnlyTenantError,
  )

  // Kembalikan status tenant A ke aktif & bersihkan data uji
  await db.update(tenants).set({ status: 'aktif' }).where(eq(tenants.id, tenantA.id))
  await withTenant(tenantA.slug, async (tdb) => {
    await tdb.delete(tenantDummyRecords).where(eq(tenantDummyRecords.referensi, markerRef))
  })
  console.log('✓ (c) Tenant suspended masuk mode baca saja & memblokir mutasi.')

  console.log('Semua uji isolasi & access control LULUS.')
}

runTests()
  .catch((err) => {
    console.error('Uji gagal:', err)
    process.exit(1)
  })
  .finally(async () => {
    await pool.end()
  })
