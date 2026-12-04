import bcrypt from 'bcryptjs'
import { eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/db'
import { tenants } from '@/db/control/schema'
import { withTenant } from '@/db/tenant-context'
import { tenantUsers } from '@/db/tenant/schema'
import { getConsoleSession } from '@/lib/auth'
import { logControlAudit } from '@/lib/audit'

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getConsoleSession()
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  const { id } = await context.params
  const body = (await request.json().catch(() => ({}))) as {
    userId?: string
    newPassword?: string
  }

  if (!body.userId || !body.newPassword || body.newPassword.length < 6) {
    return NextResponse.json(
      { message: 'userId dan password baru (min. 6 karakter) wajib diisi.' },
      { status: 400 },
    )
  }

  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, id)).limit(1)
  if (!tenant) return NextResponse.json({ message: 'Tenant tidak ditemukan.' }, { status: 404 })

  const passwordHash = await bcrypt.hash(body.newPassword, 10)
  await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    await tdb
      .update(tenantUsers)
      .set({ passwordHash })
      .where(eq(tenantUsers.id, body.userId!))
  })

  await logControlAudit({
    actor: session.email,
    tenantId: id,
    aksi: 'RESET_TENANT_USER_PASSWORD',
    detail: `Reset password user ${body.userId} di ${tenant.slug}`,
  })

  return NextResponse.json({ ok: true })
}
