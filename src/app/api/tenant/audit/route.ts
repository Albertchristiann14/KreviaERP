import { NextRequest, NextResponse } from 'next/server'
import { withTenant } from '@/db/tenant-context'
import { getRecordAuditHistory } from '@/lib/audit-trail'
import { getTenantAuthContext } from '@/lib/tenant-server'

export async function GET(request: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  const tableName = request.nextUrl.searchParams.get('tableName')
  const recordId = request.nextUrl.searchParams.get('recordId')
  if (!tableName || !recordId) {
    return NextResponse.json({ message: 'tableName dan recordId wajib diisi.' }, { status: 400 })
  }

  const history = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) =>
    getRecordAuditHistory(tdb, tableName, recordId),
  )

  return NextResponse.json({ history })
}
