import { NextResponse } from 'next/server'
import { withTenant } from '@/db/tenant-context'
import { tenantProfiles } from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { getExecutiveFieldOverview, getFieldEarlyWarnings } from '@/lib/fase6-reports'
import { getTenantAuthContext } from '@/lib/tenant-server'

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  // Direktur / PM / Lapangan cukup memiliki akses view proyek atau laporan harian
  try {
    await assertModuleAccess(tenant.id, 'project-wbs-progres', session.userId, 'view')
  } catch {
    try {
      await assertModuleAccess(tenant.id, 'laporan-harian-lapangan', session.userId, 'view')
    } catch {
      return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
    }
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [overview, warnings, profileRows] = await Promise.all([
      getExecutiveFieldOverview(tdb),
      getFieldEarlyWarnings(tdb),
      tdb.select().from(tenantProfiles).limit(1),
    ])
    return {
      overview,
      warnings,
      profile: profileRows[0] ?? null,
    }
  })

  return NextResponse.json(data)
}
