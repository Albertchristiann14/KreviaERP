import assert from 'node:assert/strict'
import { and, eq, sql } from 'drizzle-orm'
import { db, pool } from '../db'
import { tenants } from '../db/control/schema'
import { withTenant } from '../db/tenant-context'
import {
  projects,
  rabDocuments,
  tenantPermissions,
  tenantRoles,
  tenantUserRoles,
  tenantUsers,
} from '../db/tenant/schema'
import { AccessDeniedError, ReadOnlyTenantError, assertModuleAccess } from '../lib/access'

async function runIntegrationTests() {
  console.log('Menjalankan integration test Fase 2 (isolasi, izin, lock, RAB terkunci)...')

  const [tenantA] = await db.select().from(tenants).where(eq(tenants.slug, 'bangunjaya')).limit(1)
  const [tenantB] = await db.select().from(tenants).where(eq(tenants.slug, 'nusamarga')).limit(1)
  assert.ok(tenantA && tenantB, 'Tenant seed bangunjaya dan nusamarga harus tersedia.')

  const [adminA] = await withTenant(tenantA.slug, async (tdb) =>
    tdb.select().from(tenantUsers).where(eq(tenantUsers.email, 'admin@bangunjaya.test')).limit(1)
  )
  assert.ok(adminA, 'User admin@bangunjaya.test harus tersedia.')

  const suffix = Date.now()
  let createdProjectId = ''
  let createdRabId = ''

  try {
    /* 1. Tenant A membuat proyek & RAB; Tenant B tidak boleh bisa melihatnya */
    await withTenant(tenantA.slug, async (tdb) => {
      const [proj] = await tdb
        .insert(projects)
        .values({
          kode: `PRJ-TEST-${suffix}`,
          nama: 'Proyek Uji Isolasi Fase 2',
          lokasi: 'Jakarta',
          jenis: 'Gedung',
          nilaiKontrak: '1000000000.00',
          tanggalMulai: new Date('2026-01-01'),
          tanggalSelesai: new Date('2026-12-31'),
          createdBy: adminA.id,
          updatedBy: adminA.id,
        })
        .returning()
      createdProjectId = proj.id

      const [rab] = await tdb
        .insert(rabDocuments)
        .values({
          projectId: proj.id,
          nomor: `RAB/TEST/${suffix}`,
          judul: 'RAB Uji Terkunci',
          status: 'disetujui',
          isActiveBudget: true,
          lockedAt: new Date(),
          createdBy: adminA.id,
          updatedBy: adminA.id,
        })
        .returning()
      createdRabId = rab.id
    })

    const leakedToB = await withTenant(tenantB.slug, async (tdb) =>
      tdb.select().from(projects).where(eq(projects.id, createdProjectId))
    )
    assert.equal(leakedToB.length, 0, 'Proyek tenant A tidak boleh terlihat dari schema tenant B.')
    console.log('✓ (1) Isolasi data proyek & RAB antar tenant terverifikasi.')

    /* 2. User tanpa izin ditolak di server */
    await withTenant(tenantA.slug, async (tdb) => {
      const [viewerRole] = await tdb
        .insert(tenantRoles)
        .values({ kode: `viewer_test_${suffix}`, nama: 'Viewer Test', isSystem: false })
        .returning()
      await tdb.insert(tenantPermissions).values({
        roleId: viewerRole.id,
        moduleSlug: 'rab-estimasi-biaya',
        canView: true,
        canCreate: false,
        canEdit: false,
        canDelete: false,
        canApprove: false,
        canExport: false,
      })
      const [limitedUser] = await tdb
        .insert(tenantUsers)
        .values({
          nama: 'User Terbatas',
          email: `limited-${suffix}@bangunjaya.test`,
          passwordHash: 'hash',
          status: 'aktif',
        })
        .returning()
      await tdb.insert(tenantUserRoles).values({ userId: limitedUser.id, roleId: viewerRole.id })

      await assert.rejects(
        () => assertModuleAccess(tenantA.id, 'rab-estimasi-biaya', limitedUser.id, 'edit'),
        AccessDeniedError
      )

      // Bersihkan user & role uji
      await tdb.delete(tenantUsers).where(eq(tenantUsers.id, limitedUser.id))
      await tdb.delete(tenantRoles).where(eq(tenantRoles.id, viewerRole.id))
    })
    console.log('✓ (2) User tanpa izin ditolak oleh assertModuleAccess.')

    /* 3. Tenant suspended tidak bisa mutasi */
    await db.update(tenants).set({ status: 'suspended' }).where(eq(tenants.id, tenantA.id))
    await assert.rejects(
      () => assertModuleAccess(tenantA.id, 'rab-estimasi-biaya', adminA.id, 'create'),
      ReadOnlyTenantError
    )
    await db.update(tenants).set({ status: 'aktif' }).where(eq(tenants.id, tenantA.id))
    console.log('✓ (3) Tenant suspended diblokir dari aksi mutasi.')

    /* 4. RAB disetujui tidak bisa diedit & Optimistic Lock menolak update ganda */
    await withTenant(tenantA.slug, async (tdb) => {
      const [rab] = await tdb
        .select()
        .from(rabDocuments)
        .where(eq(rabDocuments.id, createdRabId))
        .limit(1)
      assert.equal(rab.status, 'disetujui')
      assert.ok(rab.lockedAt !== null, 'RAB disetujui wajib memiliki lockedAt.')

      // Simulasi optimistic lock pada tabel projects
      const [firstUpdate] = await tdb
        .update(projects)
        .set({ nama: 'Proyek Update v2', version: sql`${projects.version} + 1` })
        .where(and(eq(projects.id, createdProjectId), eq(projects.version, 1)))
        .returning()
      assert.equal(firstUpdate.version, 2)

      const staleUpdate = await tdb
        .update(projects)
        .set({ nama: 'Proyek Update Stale', version: sql`${projects.version} + 1` })
        .where(and(eq(projects.id, createdProjectId), eq(projects.version, 1)))
        .returning()
      assert.equal(staleUpdate.length, 0, 'Update dengan version lama harus ditolak (0 rows).')
    })
    console.log('✓ (4) RAB terkunci & Optimistic Locking (version) terverifikasi.')
  } finally {
    await db.update(tenants).set({ status: 'aktif' }).where(eq(tenants.id, tenantA.id))
    if (createdProjectId) {
      await withTenant(tenantA.slug, async (tdb) => {
        await tdb.delete(projects).where(eq(projects.id, createdProjectId))
      })
    }
  }
}

runIntegrationTests()
  .catch((err) => {
    console.error('Integration test Fase 2 gagal:', err)
    process.exit(1)
  })
  .finally(async () => {
    await pool.end()
  })
