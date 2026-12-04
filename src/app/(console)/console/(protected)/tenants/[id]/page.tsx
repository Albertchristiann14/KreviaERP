import { notFound } from 'next/navigation'
import { desc, eq } from 'drizzle-orm'
import { db } from '@/db'
import {
  auditLogs,
  invoices,
  modules,
  planModules,
  plans,
  tenantDomains,
  tenantModules,
  tenants,
} from '@/db/control/schema'
import { withTenant } from '@/db/tenant-context'
import { tenantUsers } from '@/db/tenant/schema'
import { TenantDetailClient } from './TenantDetailClient'

export const dynamic = 'force-dynamic'

export default async function TenantDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params

  const [tenantRow] = await db
    .select({
      id: tenants.id,
      nama: tenants.nama,
      slug: tenants.slug,
      status: tenants.status,
      planId: tenants.planId,
      planNama: plans.nama,
      hargaBulanan: plans.hargaBulanan,
      storageQuotaGb: tenants.storageQuotaGb,
      storageUsedMb: tenants.storageUsedMb,
      maxUser: tenants.maxUser,
      jenisUsaha: tenants.jenisUsaha,
      tampilModulUpgrade: tenants.tampilModulUpgrade,
      trialBerakhir: tenants.trialBerakhir,
      langgananBerakhir: tenants.langgananBerakhir,
    })
    .from(tenants)
    .innerJoin(plans, eq(tenants.planId, plans.id))
    .where(eq(tenants.id, id))
    .limit(1)

  if (!tenantRow) notFound()

  const [allModules, planModRows, overrideRows, domainRows, invoiceRows, auditRows, userRows] =
    await Promise.all([
      db.select().from(modules).orderBy(modules.urutan),
      db.select().from(planModules).where(eq(planModules.planId, tenantRow.planId)),
      db.select().from(tenantModules).where(eq(tenantModules.tenantId, id)),
      db.select().from(tenantDomains).where(eq(tenantDomains.tenantId, id)),
      db.select().from(invoices).where(eq(invoices.tenantId, id)),
      db
        .select()
        .from(auditLogs)
        .where(eq(auditLogs.tenantId, id))
        .orderBy(desc(auditLogs.waktu))
        .limit(40),
      withTenant({ id: tenantRow.id, slug: tenantRow.slug }, async (tdb) => {
        return tdb
          .select({
            id: tenantUsers.id,
            nama: tenantUsers.nama,
            email: tenantUsers.email,
            jabatan: tenantUsers.jabatan,
            status: tenantUsers.status,
          })
          .from(tenantUsers)
      }).catch(() => []),
    ])

  const planModSet = new Set(planModRows.map((r) => r.moduleId))
  const overrideMap = new Map(overrideRows.map((r) => [r.moduleId, r]))

  const moduleMatrix = allModules.map((m) => {
    const override = overrideMap.get(m.id)
    const inPlan = planModSet.has(m.id)
    return {
      id: m.id,
      slug: m.slug,
      nama: m.nama,
      kategori: m.kategori,
      tipe: m.tipe,
      aktifGlobal: m.aktifGlobal,
      enabled: override ? override.enabled : inPlan,
      source: (override ? 'override' : 'plan') as 'plan' | 'override',
    }
  })

  return (
    <TenantDetailClient
      tenant={{
        ...tenantRow,
        trialBerakhir: tenantRow.trialBerakhir?.toISOString() ?? null,
        langgananBerakhir: tenantRow.langgananBerakhir?.toISOString() ?? null,
      }}
      moduleMatrix={moduleMatrix}
      domains={domainRows.map((d) => ({
        ...d,
        dibuatPada: d.dibuatPada.toISOString(),
      }))}
      invoices={invoiceRows.map((inv) => ({
        ...inv,
        jatuhTempo: inv.jatuhTempo.toISOString(),
        dibayarPada: inv.dibayarPada?.toISOString() ?? null,
      }))}
      users={userRows}
      audits={auditRows.map((a) => ({
        ...a,
        waktu: a.waktu.toISOString(),
      }))}
    />
  )
}
