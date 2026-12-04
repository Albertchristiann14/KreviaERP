import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { plans, tenants } from '@/db/control/schema'
import { TenantsTableClient } from './TenantsTableClient'

export const dynamic = 'force-dynamic'

export default async function ConsoleTenantsPage() {
  const rows = await db
    .select({
      id: tenants.id,
      nama: tenants.nama,
      slug: tenants.slug,
      status: tenants.status,
      planNama: plans.nama,
      storageQuotaGb: tenants.storageQuotaGb,
      storageUsedMb: tenants.storageUsedMb,
      maxUser: tenants.maxUser,
      langgananBerakhir: tenants.langgananBerakhir,
    })
    .from(tenants)
    .innerJoin(plans, eq(tenants.planId, plans.id))

  return (
    <TenantsTableClient
      tenants={rows.map((r) => ({
        ...r,
        langgananBerakhir: r.langgananBerakhir?.toISOString() ?? null,
      }))}
    />
  )
}
