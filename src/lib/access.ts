import { eq } from 'drizzle-orm'
import { db } from '@/db'
import {
  moduleFeatures,
  modules,
  planModules,
  plans,
  tenantDomains,
  tenantModules,
  tenants,
} from '@/db/control/schema'
import { withTenant } from '@/db/tenant-context'
import { tenantPermissions, tenantUserRoles } from '@/db/tenant/schema'

export class AccessDeniedError extends Error {
  status = 403
  constructor(message = 'Anda tidak memiliki akses ke modul ini.') {
    super(message)
    this.name = 'AccessDeniedError'
  }
}

export class ReadOnlyTenantError extends Error {
  status = 403
  constructor(message = 'Akun perusahaan dalam mode baca saja (suspended).') {
    super(message)
    this.name = 'ReadOnlyTenantError'
  }
}

export type ModuleAction = 'view' | 'create' | 'edit' | 'delete' | 'approve' | 'export'

export interface ResolvedTenant {
  id: string
  nama: string
  slug: string
  status: 'trial' | 'aktif' | 'jatuh_tempo' | 'suspended' | 'dihentikan'
  planId: number
  planNama: string
  storageQuotaGb: number
  storageUsedMb: number
  maxUser: number
  trialBerakhir: Date | null
  langgananBerakhir: Date | null
  gracePeriodHari: number
  jenisUsaha: string
  tampilModulUpgrade: boolean
}

export interface EnabledModule {
  id: number
  slug: string
  nama: string
  kategori: string
  deskripsi: string
  ikon: string
  urutan: number
  tipe: 'standar' | 'konstruksi'
  source: 'plan' | 'override'
  features: Array<{ id: number; slug: string; nama: string; urutan: number }>
  permissions: {
    canView: boolean
    canCreate: boolean
    canEdit: boolean
    canDelete: boolean
    canApprove: boolean
    canExport: boolean
  }
}

export interface CatalogModuleSummary {
  id: number
  slug: string
  nama: string
  kategori: string
  deskripsi: string
  ikon: string
  tipe: 'standar' | 'konstruksi'
}

export function normalizeHost(rawHost: string | null | undefined): string {
  if (!rawHost) return ''
  return rawHost.split(':')[0].trim().toLowerCase()
}

export async function resolveTenantByHost(rawHost: string | null | undefined): Promise<ResolvedTenant | null> {
  const domain = normalizeHost(rawHost)
  if (!domain) return null

  const rows = await db
    .select({
      id: tenants.id,
      nama: tenants.nama,
      slug: tenants.slug,
      status: tenants.status,
      planId: tenants.planId,
      planNama: plans.nama,
      storageQuotaGb: tenants.storageQuotaGb,
      storageUsedMb: tenants.storageUsedMb,
      maxUser: tenants.maxUser,
      trialBerakhir: tenants.trialBerakhir,
      langgananBerakhir: tenants.langgananBerakhir,
      gracePeriodHari: tenants.gracePeriodHari,
      jenisUsaha: tenants.jenisUsaha,
      tampilModulUpgrade: tenants.tampilModulUpgrade,
    })
    .from(tenantDomains)
    .innerJoin(tenants, eq(tenantDomains.tenantId, tenants.id))
    .innerJoin(plans, eq(tenants.planId, plans.id))
    .where(eq(tenantDomains.domain, domain))
    .limit(1)

  if (rows.length > 0) return rows[0]

  // Fallback untuk subdomain <slug>.localhost
  const firstPart = domain.split('.')[0]
  if (firstPart && domain.endsWith('.localhost')) {
    const bySlug = await db
      .select({
        id: tenants.id,
        nama: tenants.nama,
        slug: tenants.slug,
        status: tenants.status,
        planId: tenants.planId,
        planNama: plans.nama,
        storageQuotaGb: tenants.storageQuotaGb,
        storageUsedMb: tenants.storageUsedMb,
        maxUser: tenants.maxUser,
        trialBerakhir: tenants.trialBerakhir,
        langgananBerakhir: tenants.langgananBerakhir,
        gracePeriodHari: tenants.gracePeriodHari,
        jenisUsaha: tenants.jenisUsaha,
        tampilModulUpgrade: tenants.tampilModulUpgrade,
      })
      .from(tenants)
      .innerJoin(plans, eq(tenants.planId, plans.id))
      .where(eq(tenants.slug, firstPart))
      .limit(1)
    return bySlug[0] ?? null
  }

  return null
}

/**
 * Sumber kebenaran tunggal untuk daftar modul aktif yang boleh diakses user pada sebuah tenant.
 * Memeriksa 4 aturan:
 * 1. modul.aktifGlobal === true
 * 2. (modul di paket tenant ATAU override enabled) DAN tidak di-override disabled
 * 3. status tenant bukan 'dihentikan'
 * 4. role user punya izin ke modul tersebut (jika userId diberikan)
 */
export async function getEnabledModules(
  tenantId: string,
  userId?: string,
): Promise<{
  tenant: ResolvedTenant
  enabledModules: EnabledModule[]
  upgradeModules: CatalogModuleSummary[]
}> {
  const [tenant] = await db
    .select({
      id: tenants.id,
      nama: tenants.nama,
      slug: tenants.slug,
      status: tenants.status,
      planId: tenants.planId,
      planNama: plans.nama,
      storageQuotaGb: tenants.storageQuotaGb,
      storageUsedMb: tenants.storageUsedMb,
      maxUser: tenants.maxUser,
      trialBerakhir: tenants.trialBerakhir,
      langgananBerakhir: tenants.langgananBerakhir,
      gracePeriodHari: tenants.gracePeriodHari,
      jenisUsaha: tenants.jenisUsaha,
      tampilModulUpgrade: tenants.tampilModulUpgrade,
    })
    .from(tenants)
    .innerJoin(plans, eq(tenants.planId, plans.id))
    .where(eq(tenants.id, tenantId))
    .limit(1)

  if (!tenant) {
    throw new AccessDeniedError('Tenant tidak ditemukan.')
  }

  if (tenant.status === 'dihentikan') {
    return { tenant, enabledModules: [], upgradeModules: [] }
  }

  const allModules = await db.select().from(modules).orderBy(modules.urutan)
  const allFeatures = await db.select().from(moduleFeatures).orderBy(moduleFeatures.urutan)
  const planModRows = await db
    .select({ moduleId: planModules.moduleId })
    .from(planModules)
    .where(eq(planModules.planId, tenant.planId))
  const overrideRows = await db
    .select()
    .from(tenantModules)
    .where(eq(tenantModules.tenantId, tenant.id))

  const planModuleIds = new Set(planModRows.map((r) => r.moduleId))
  const overrideByModuleId = new Map(overrideRows.map((r) => [r.moduleId, r]))

  // Ambil izin role user di schema tenant_<slug>
  type PermRow = {
    moduleSlug: string
    canView: boolean
    canCreate: boolean
    canEdit: boolean
    canDelete: boolean
    canApprove: boolean
    canExport: boolean
  }
  let userPerms: PermRow[] = []

  if (userId) {
    userPerms = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
      return tdb
        .select({
          moduleSlug: tenantPermissions.moduleSlug,
          canView: tenantPermissions.canView,
          canCreate: tenantPermissions.canCreate,
          canEdit: tenantPermissions.canEdit,
          canDelete: tenantPermissions.canDelete,
          canApprove: tenantPermissions.canApprove,
          canExport: tenantPermissions.canExport,
        })
        .from(tenantUserRoles)
        .innerJoin(tenantPermissions, eq(tenantUserRoles.roleId, tenantPermissions.roleId))
        .where(eq(tenantUserRoles.userId, userId))
    })
  }

  const wildcardPerm = userPerms.find((p) => p.moduleSlug === '*')
  const permBySlug = new Map(userPerms.map((p) => [p.moduleSlug, p]))

  const featuresByModuleId = new Map<
    number,
    Array<{ id: number; slug: string; nama: string; urutan: number }>
  >()
  for (const feat of allFeatures) {
    const list = featuresByModuleId.get(feat.moduleId) ?? []
    list.push({ id: feat.id, slug: feat.slug, nama: feat.nama, urutan: feat.urutan })
    featuresByModuleId.set(feat.moduleId, list)
  }

  const enabledModules: EnabledModule[] = []
  const upgradeModules: CatalogModuleSummary[] = []
  const isSuspended = tenant.status === 'suspended'

  for (const mod of allModules) {
    if (!mod.aktifGlobal) continue

    const override = overrideByModuleId.get(mod.id)
    const inPlan = planModuleIds.has(mod.id)
    const isEnabledForTenant = override ? override.enabled : inPlan

    if (!isEnabledForTenant) {
      upgradeModules.push({
        id: mod.id,
        slug: mod.slug,
        nama: mod.nama,
        kategori: mod.kategori,
        deskripsi: mod.deskripsi,
        ikon: mod.ikon,
        tipe: mod.tipe,
      })
      continue
    }

    const specificPerm = permBySlug.get(mod.slug)
    const effective = specificPerm ?? wildcardPerm

    if (userId && (!effective || !effective.canView)) {
      continue
    }

    enabledModules.push({
      id: mod.id,
      slug: mod.slug,
      nama: mod.nama,
      kategori: mod.kategori,
      deskripsi: mod.deskripsi,
      ikon: mod.ikon,
      urutan: mod.urutan,
      tipe: mod.tipe,
      source: override ? 'override' : 'plan',
      features: featuresByModuleId.get(mod.id) ?? [],
      permissions: {
        canView: true,
        canCreate: isSuspended ? false : (effective?.canCreate ?? true),
        canEdit: isSuspended ? false : (effective?.canEdit ?? true),
        canDelete: isSuspended ? false : (effective?.canDelete ?? true),
        canApprove: isSuspended ? false : (effective?.canApprove ?? true),
        canExport: effective?.canExport ?? true,
      },
    })
  }

  return { tenant, enabledModules, upgradeModules }
}

/**
 * Penegakan akses modul di server action, route handler, dan halaman /module/[slug].
 * Menolak akses jika modul tidak aktif, role tidak punya izin, atau tenant suspended saat mutasi.
 */
export async function assertModuleAccess(
  tenantId: string,
  moduleSlug: string,
  userId: string,
  action: ModuleAction = 'view',
): Promise<{ tenant: ResolvedTenant; module: EnabledModule }> {
  const { tenant, enabledModules } = await getEnabledModules(tenantId, userId)

  if (tenant.status === 'dihentikan') {
    throw new AccessDeniedError('Layanan perusahaan ini telah dihentikan.')
  }

  if (tenant.status === 'suspended' && action !== 'view') {
    throw new ReadOnlyTenantError()
  }

  const found = enabledModules.find((m) => m.slug === moduleSlug)
  if (!found) {
    throw new AccessDeniedError(
      'Modul ini tidak aktif untuk perusahaan atau peran Anda. Hubungi administrator.',
    )
  }

  const allowed =
    action === 'view'
      ? found.permissions.canView
      : action === 'create'
        ? found.permissions.canCreate
        : action === 'edit'
          ? found.permissions.canEdit
          : action === 'delete'
            ? found.permissions.canDelete
            : action === 'export'
              ? found.permissions.canExport
              : found.permissions.canApprove

  if (!allowed) {
    throw new AccessDeniedError('Peran Anda tidak memiliki izin untuk aksi ini.')
  }

  return { tenant, module: found }
}
