import { eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/db'
import { tenantDomains, tenants } from '@/db/control/schema'
import { withTenant } from '@/db/tenant-context'
import { tenantUsers } from '@/db/tenant/schema'
import { TENANT_COOKIE, encodeSession, getConsoleSession } from '@/lib/auth'
import { logControlAudit } from '@/lib/audit'

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getConsoleSession()
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  const { id } = await context.params
  const body = (await request.json().catch(() => ({}))) as {
    status?: 'trial' | 'aktif' | 'jatuh_tempo' | 'suspended' | 'dihentikan'
    extendDays?: number
    tampilModulUpgrade?: boolean
  }

  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, id)).limit(1)
  if (!tenant) return NextResponse.json({ message: 'Tenant tidak ditemukan' }, { status: 404 })

  const updates: Partial<typeof tenants.$inferInsert> = {}
  if (body.status) updates.status = body.status
  if (typeof body.tampilModulUpgrade === 'boolean') {
    updates.tampilModulUpgrade = body.tampilModulUpgrade
  }
  if (body.extendDays && body.extendDays > 0) {
    const base = tenant.langgananBerakhir && tenant.langgananBerakhir > new Date()
      ? tenant.langgananBerakhir
      : new Date()
    updates.langgananBerakhir = new Date(base.getTime() + body.extendDays * 86_400_000)
    if (tenant.status === 'jatuh_tempo' || tenant.status === 'suspended') {
      updates.status = 'aktif'
    }
  }

  const [updated] = await db
    .update(tenants)
    .set(updates)
    .where(eq(tenants.id, id))
    .returning()

  await logControlAudit({
    actor: session.email,
    tenantId: id,
    aksi: 'UPDATE_TENANT',
    detail: `Update tenant ${tenant.slug}: ${JSON.stringify(updates)}`,
  })

  return NextResponse.json({ tenant: updated })
}

/** Impersonate: masuk sebagai Super Admin Tenant (tercatat di audit log) */
export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getConsoleSession()
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  const { id } = await context.params
  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, id)).limit(1)
  if (!tenant) return NextResponse.json({ message: 'Tenant tidak ditemukan' }, { status: 404 })

  const [primaryDomain] = await db
    .select()
    .from(tenantDomains)
    .where(eq(tenantDomains.tenantId, id))
    .limit(1)

  const adminUser = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const rows = await tdb.select().from(tenantUsers).limit(1)
    return rows[0] ?? null
  })

  if (!adminUser) {
    return NextResponse.json({ message: 'Admin tenant tidak ditemukan.' }, { status: 404 })
  }

  const token = encodeSession({
    userId: adminUser.id,
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
    email: adminUser.email,
    nama: adminUser.nama,
    impersonatedBy: session.email,
    exp: Date.now() + 2 * 3600_000,
  })

  await logControlAudit({
    actor: session.email,
    tenantId: tenant.id,
    aksi: 'IMPERSONATE_TENANT',
    detail: `Developer masuk sebagai ${adminUser.email} di ${tenant.slug}`,
  })

  const domainHost = primaryDomain?.domain ?? `${tenant.slug}.localhost`
  const targetUrl = `http://${domainHost}:3000/home`

  const response = NextResponse.json({ ok: true, targetUrl })
  response.cookies.set(TENANT_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 2 * 3600,
  })
  return response
}
