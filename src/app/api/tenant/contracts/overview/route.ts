import { NextRequest, NextResponse } from 'next/server'
import { withTenant } from '@/db/tenant-context'
import { assertModuleAccess } from '@/lib/access'
import { getContractEarlyWarnings, getProjectContractCashflow } from '@/lib/fase5-reports'
import { getTenantAuthContext } from '@/lib/tenant-server'

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'subkontraktor-opname', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const projectId = req.nextUrl.searchParams.get('projectId') || undefined
  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const cashflow = await getProjectContractCashflow(tdb, projectId)
    const warnings = await getContractEarlyWarnings(tdb)
    return { cashflow, warnings }
  })

  return NextResponse.json(data)
}
