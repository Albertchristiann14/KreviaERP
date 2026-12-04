import { desc, eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { withTenant } from '@/db/tenant-context'
import { tenantNotifications } from '@/db/tenant/schema'
import { getTenantAuthContext } from '@/lib/tenant-server'

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  const rows = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) =>
    tdb
      .select()
      .from(tenantNotifications)
      .orderBy(desc(tenantNotifications.dibuatPada))
      .limit(30),
  )

  return NextResponse.json({ notifications: rows })
}

export async function PATCH(request: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  const body = (await request.json().catch(() => ({}))) as { id?: number; all?: boolean }

  await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    if (body.all) {
      await tdb.update(tenantNotifications).set({ dibaca: true })
    } else if (typeof body.id === 'number') {
      await tdb
        .update(tenantNotifications)
        .set({ dibaca: true })
        .where(eq(tenantNotifications.id, body.id))
    }
  })

  return NextResponse.json({ ok: true })
}
