import bcrypt from 'bcryptjs'
import { eq } from 'drizzle-orm'
import { db, pool } from '../index'
import {
  auditLogs,
  consoleUsers,
  invoices,
  moduleFeatures,
  modules,
  planModules,
  plans,
  subscriptions,
  tenantDomains,
  tenantModules,
  tenants,
} from '../control/schema'
import { createTenantSchema, withTenant } from '../tenant-context'
import {
  tenantPermissions,
  tenantRoles,
  tenantSettings,
  tenantUserRoles,
  tenantUsers,
  tenantNotifications,
} from '../tenant/schema'
import { SEED_MODULES } from './modules'
import { SEED_PLANS } from './plans'
import { SEED_TENANTS, TENANT_ROLES } from './tenants'

async function main() {
  console.log('Memulai seeding database Krevia ERP...')

  const passwordHash = await bcrypt.hash('Krevia123!', 10)

  /* 1. Seed Console Developer User */
  await db
    .insert(consoleUsers)
    .values({
      nama: 'Developer Krevia',
      email: 'developer@krevia.id',
      passwordHash,
      role: 'developer',
    })
    .onConflictDoNothing({ target: consoleUsers.email })

  /* 2. Seed 63 Modul & Fitur */
  const moduleIdBySlug = new Map<string, number>()

  for (let i = 0; i < SEED_MODULES.length; i++) {
    const mod = SEED_MODULES[i]
    const [existing] = await db
      .select({ id: modules.id })
      .from(modules)
      .where(eq(modules.slug, mod.slug))

    let moduleId: number
    if (existing) {
      moduleId = existing.id
    } else {
      const [inserted] = await db
        .insert(modules)
        .values({
          slug: mod.slug,
          nama: mod.nama,
          kategori: mod.kategori,
          deskripsi: mod.deskripsi,
          ikon: mod.ikon,
          aktifGlobal: true,
          urutan: i + 1,
          tipe: mod.tipe,
        })
        .returning({ id: modules.id })
      moduleId = inserted.id

      if (mod.features.length > 0) {
        await db.insert(moduleFeatures).values(
          mod.features.map((feat, idx) => ({
            moduleId,
            slug: feat.slug,
            nama: feat.nama,
            urutan: idx + 1,
          })),
        )
      }
    }
    moduleIdBySlug.set(mod.slug, moduleId)
  }
  console.log(`✓ ${moduleIdBySlug.size} modul tersimpan.`)

  /* 3. Seed Paket (Starter, Professional, Enterprise) */
  const planByKode = new Map<string, { id: number; storageGb: number; maxUser: number }>()

  for (const p of SEED_PLANS) {
    const [existing] = await db.select().from(plans).where(eq(plans.kode, p.kode))
    let planId: number

    if (existing) {
      planId = existing.id
    } else {
      const [inserted] = await db
        .insert(plans)
        .values({
          kode: p.kode,
          nama: p.nama,
          hargaBulanan: p.hargaBulanan,
          storageGb: p.storageGb,
          maxUser: p.maxUser,
          maxDomain: p.maxDomain,
        })
        .returning({ id: plans.id })
      planId = inserted.id
    }

    planByKode.set(p.kode, { id: planId, storageGb: p.storageGb, maxUser: p.maxUser })

    for (const modSlug of p.moduleSlugs) {
      const moduleId = moduleIdBySlug.get(modSlug)
      if (!moduleId) continue
      await db
        .insert(planModules)
        .values({ planId, moduleId })
        .onConflictDoNothing()
    }
  }
  console.log(`✓ ${planByKode.size} paket tersimpan.`)

  /* 4. Seed 3 Tenant Contoh + Schema + Role + User */
  const now = new Date()
  const plusDays = (days: number) => new Date(now.getTime() + days * 86_400_000)

  for (const t of SEED_TENANTS) {
    const planInfo = planByKode.get(t.planKode)!
    const [existingTenant] = await db.select().from(tenants).where(eq(tenants.slug, t.slug))

    let tenantId: string
    if (existingTenant) {
      tenantId = existingTenant.id
    } else {
      const [insertedTenant] = await db
        .insert(tenants)
        .values({
          nama: t.nama,
          slug: t.slug,
          status: t.status,
          planId: planInfo.id,
          storageQuotaGb: planInfo.storageGb,
          storageUsedMb: t.storageUsedMb,
          maxUser: planInfo.maxUser,
          trialBerakhir: t.status === 'trial' ? plusDays(11) : null,
          langgananBerakhir: t.status === 'jatuh_tempo' ? plusDays(-2) : plusDays(28),
          gracePeriodHari: 7,
          jenisUsaha: t.jenisUsaha,
        })
        .returning({ id: tenants.id })
      tenantId = insertedTenant.id

      // Domain lokal utama
      await db
        .insert(tenantDomains)
        .values({
          tenantId,
          domain: `${t.slug}.localhost`,
          isPrimary: true,
          verified: true,
          sslStatus: 'active',
        })
        .onConflictDoNothing()

      // Override modul (misal nusamarga: Manajemen Alat Berat aktif)
      if (t.overrideEnabledSlugs) {
        for (const modSlug of t.overrideEnabledSlugs) {
          const moduleId = moduleIdBySlug.get(modSlug)
          if (!moduleId) continue
          await db
            .insert(tenantModules)
            .values({
              tenantId,
              moduleId,
              enabled: true,
              source: 'override',
              catatan: 'Aktifkan khusus untuk operasional alat berat',
            })
            .onConflictDoNothing()
        }
      }

      // Subscription & Invoice contoh
      await db.insert(subscriptions).values({
        tenantId,
        planId: planInfo.id,
        periodeMulai: plusDays(-2),
        periodeSelesai: t.status === 'jatuh_tempo' ? plusDays(-2) : plusDays(28),
        status: t.status,
      })

      const planPrice = SEED_PLANS.find((p) => p.kode === t.planKode)!.hargaBulanan
      await db
        .insert(invoices)
        .values({
          tenantId,
          nomor: `INV-${t.slug.toUpperCase()}-2026-001`,
          jumlah: planPrice,
          status: t.status === 'jatuh_tempo' ? 'jatuh_tempo' : 'lunas',
          jatuhTempo: t.status === 'jatuh_tempo' ? plusDays(-2) : plusDays(7),
          dibayarPada: t.status === 'jatuh_tempo' ? null : now,
        })
        .onConflictDoNothing()

      await db.insert(auditLogs).values({
        actor: 'developer@krevia.id',
        tenantId,
        aksi: 'SEED_TENANT',
        detail: `Provisioning awal tenant ${t.nama} (${t.slug}) paket ${t.planKode}`,
      })
    }

    // Buat schema tenant_<slug> & seed role + user
    await createTenantSchema(t.slug)

    await withTenant({ id: tenantId, slug: t.slug }, async (tdb) => {
      await tdb
        .insert(tenantSettings)
        .values([
          { key: 'company_name', value: t.nama },
          { key: 'business_type', value: t.jenisUsaha },
        ])
        .onConflictDoNothing()

      const roleIdByKode = new Map<string, number>()

      for (const r of TENANT_ROLES) {
        const [existingRole] = await tdb
          .select()
          .from(tenantRoles)
          .where(eq(tenantRoles.kode, r.kode))

        let roleId: number
        if (existingRole) {
          roleId = existingRole.id
        } else {
          const [insertedRole] = await tdb
            .insert(tenantRoles)
            .values({
              kode: r.kode,
              nama: r.nama,
              deskripsi: r.deskripsi,
              isSystem: true,
            })
            .returning({ id: tenantRoles.id })
          roleId = insertedRole.id

          for (const modSlug of r.moduleSlugs) {
            await tdb
              .insert(tenantPermissions)
              .values({
                roleId,
                moduleSlug: modSlug,
                canView: true,
                canCreate: r.canCreate,
                canEdit: r.canEdit,
                canDelete: r.canDelete,
                canApprove: r.canApprove,
              })
              .onConflictDoNothing()
          }
        }
        roleIdByKode.set(r.kode, roleId)
      }

      // Seed Super Admin + beberapa user dummy per role
      const dummyUsers = [
        {
          nama: `Admin ${t.nama.replace(/^PT\s+/i, '')}`,
          email: `admin@${t.slug}.test`,
          username: 'admin',
          jabatan: 'Super Admin Tenant',
          roleKode: 'super_admin',
        },
        {
          nama: 'Hendra Wijaya',
          email: `pm@${t.slug}.test`,
          username: 'pm',
          jabatan: 'Manajer Proyek',
          roleKode: 'manajer_proyek',
        },
        {
          nama: 'Rina Wulandari',
          email: `finance@${t.slug}.test`,
          username: 'finance',
          jabatan: 'Finance Manager',
          roleKode: 'finance',
        },
        {
          nama: 'Budi Santoso',
          email: `site@${t.slug}.test`,
          username: 'site',
          jabatan: 'Site Manager',
          roleKode: 'site_manager',
        },
      ]

      for (const u of dummyUsers) {
        const [existingUser] = await tdb
          .select()
          .from(tenantUsers)
          .where(eq(tenantUsers.email, u.email))

        if (!existingUser) {
          const [insertedUser] = await tdb
            .insert(tenantUsers)
            .values({
              nama: u.nama,
              email: u.email,
              username: u.username,
              telepon: '081234567890',
              jabatan: u.jabatan,
              passwordHash,
              status: 'aktif',
            })
            .returning({ id: tenantUsers.id })

          const roleId = roleIdByKode.get(u.roleKode)
          if (roleId) {
            await tdb
              .insert(tenantUserRoles)
              .values({ userId: insertedUser.id, roleId })
              .onConflictDoNothing()
          }
        }
      }

      // Notifikasi awal tenant
      const existingNotif = await tdb.select().from(tenantNotifications)
      if (existingNotif.length === 0) {
        await tdb.insert(tenantNotifications).values([
          {
            judul: 'Selamat datang di Krevia ERP',
            pesan: `Workspace ${t.nama} siap digunakan.`,
            tautan: '/home',
          },
          {
            judul: 'Laporan Harian Lapangan menunggu review',
            pesan: '2 laporan progres proyek perlu ditinjau Manajer Proyek.',
            tautan: '/module/laporan-harian-lapangan',
          },
        ])
      }
    })

    console.log(`✓ Tenant ${t.nama} (${t.slug}) + schema tenant_${t.slug} siap.`)
  }

  console.log('Seeding selesai.')
}

main()
  .catch((err) => {
    console.error('Gagal seeding:', err)
    process.exit(1)
  })
  .finally(async () => {
    await pool.end()
  })
