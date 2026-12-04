import bcrypt from 'bcryptjs'
import { eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/db'
import {
  invoices,
  plans,
  subscriptions,
  tenantDomains,
  tenants,
} from '@/db/control/schema'
import { createTenantSchema, validateTenantSlug, withTenant } from '@/db/tenant-context'
import {
  tenantPermissions,
  tenantRoles,
  tenantSettings,
  tenantUserRoles,
  tenantUsers,
} from '@/db/tenant/schema'
import { TENANT_ROLES } from '@/db/seed/tenants'
import { getConsoleSession } from '@/lib/auth'
import { logControlAudit } from '@/lib/audit'

const createTenantSchemaZ = z.object({
  nama: z.string().min(3, 'Nama perusahaan minimal 3 karakter.'),
  slug: z.string().min(3, 'Slug minimal 3 karakter.'),
  jenisUsaha: z.string().min(2),
  planId: z.number().int().positive(),
  storageQuotaGb: z.number().int().positive(),
  maxUser: z.number().int().positive(),
  status: z.enum(['trial', 'aktif']).default('trial'),
  domain: z.string().min(3),
  adminNama: z.string().min(3),
  adminEmail: z.string().email(),
  adminPassword: z.string().min(6),
})

export async function POST(request: NextRequest) {
  const session = await getConsoleSession()
  if (!session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  const body = await request.json().catch(() => null)
  const parsed = createTenantSchemaZ.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { message: parsed.error.issues[0]?.message ?? 'Data tidak valid.' },
      { status: 400 },
    )
  }

  const data = parsed.data
  let validSlug: string
  try {
    validSlug = validateTenantSlug(data.slug)
  } catch (err) {
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Slug tidak valid.' },
      { status: 400 },
    )
  }

  const [existing] = await db
    .select({ id: tenants.id })
    .from(tenants)
    .where(eq(tenants.slug, validSlug))
    .limit(1)
  if (existing) {
    return NextResponse.json({ message: `Slug "${validSlug}" sudah dipakai.` }, { status: 409 })
  }

  const [plan] = await db.select().from(plans).where(eq(plans.id, data.planId)).limit(1)
  if (!plan) {
    return NextResponse.json({ message: 'Paket tidak ditemukan.' }, { status: 404 })
  }

  const now = new Date()
  const plusDays = (d: number) => new Date(now.getTime() + d * 86_400_000)

  const [createdTenant] = await db
    .insert(tenants)
    .values({
      nama: data.nama.trim(),
      slug: validSlug,
      status: data.status,
      planId: plan.id,
      storageQuotaGb: data.storageQuotaGb,
      storageUsedMb: 50,
      maxUser: data.maxUser,
      trialBerakhir: data.status === 'trial' ? plusDays(14) : null,
      langgananBerakhir: plusDays(30),
      gracePeriodHari: 7,
      jenisUsaha: data.jenisUsaha.trim(),
    })
    .returning()

  await db.insert(tenantDomains).values({
    tenantId: createdTenant.id,
    domain: data.domain.trim().toLowerCase(),
    isPrimary: true,
    verified: true,
    sslStatus: 'active',
  })

  await db.insert(subscriptions).values({
    tenantId: createdTenant.id,
    planId: plan.id,
    periodeMulai: now,
    periodeSelesai: plusDays(30),
    status: data.status,
  })

  await db.insert(invoices).values({
    tenantId: createdTenant.id,
    nomor: `INV-${validSlug.toUpperCase()}-${Date.now().toString().slice(-4)}`,
    jumlah: plan.hargaBulanan,
    status: data.status === 'aktif' ? 'lunas' : 'draft',
    jatuhTempo: plusDays(14),
    dibayarPada: data.status === 'aktif' ? now : null,
  })

  // Provisioning schema tenant_<slug>, migrasi, seed 11 role & Super Admin
  await createTenantSchema(validSlug)
  const passwordHash = await bcrypt.hash(data.adminPassword, 10)

  await withTenant({ id: createdTenant.id, slug: validSlug }, async (tdb) => {
    await tdb.insert(tenantSettings).values([
      { key: 'company_name', value: data.nama.trim() },
      { key: 'business_type', value: data.jenisUsaha.trim() },
    ])

    let superAdminRoleId: number | null = null
    for (const r of TENANT_ROLES) {
      const [insertedRole] = await tdb
        .insert(tenantRoles)
        .values({
          kode: r.kode,
          nama: r.nama,
          deskripsi: r.deskripsi,
          isSystem: true,
        })
        .returning({ id: tenantRoles.id })

      if (r.kode === 'super_admin') {
        superAdminRoleId = insertedRole.id
      }

      for (const modSlug of r.moduleSlugs) {
        await tdb.insert(tenantPermissions).values({
          roleId: insertedRole.id,
          moduleSlug: modSlug,
          canView: true,
          canCreate: r.canCreate,
          canEdit: r.canEdit,
          canDelete: r.canDelete,
          canApprove: r.canApprove,
        })
      }
    }

    const [adminUser] = await tdb
      .insert(tenantUsers)
      .values({
        nama: data.adminNama.trim(),
        email: data.adminEmail.trim().toLowerCase(),
        username: 'admin',
        jabatan: 'Super Admin Tenant',
        passwordHash,
        status: 'aktif',
      })
      .returning({ id: tenantUsers.id })

    if (superAdminRoleId) {
      await tdb.insert(tenantUserRoles).values({
        userId: adminUser.id,
        roleId: superAdminRoleId,
      })
    }
  })

  await logControlAudit({
    actor: session.email,
    tenantId: createdTenant.id,
    aksi: 'CREATE_TENANT',
    detail: `Membuat tenant ${createdTenant.nama} (${validSlug}) paket ${plan.nama}`,
  })

  return NextResponse.json({ tenant: createdTenant }, { status: 201 })
}
