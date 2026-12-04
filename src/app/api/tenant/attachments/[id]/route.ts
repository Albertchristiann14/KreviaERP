import { eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/db'
import { tenants } from '@/db/control/schema'
import { withTenant } from '@/db/tenant-context'
import { attachments } from '@/db/tenant/schema'
import { recordAuditTrail } from '@/lib/audit-trail'
import { storageProvider } from '@/lib/storage'
import { getTenantAuthContext } from '@/lib/tenant-server'

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  const { id } = await context.params
  const row = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [found] = await tdb.select().from(attachments).where(eq(attachments.id, id)).limit(1)
    return found ?? null
  })

  if (!row) {
    return NextResponse.json({ message: 'Lampiran tidak ditemukan.' }, { status: 404 })
  }

  const buffer = await storageProvider.read(row.storageKey)
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type': row.mimeType,
      'Content-Disposition': `inline; filename="${encodeURIComponent(row.fileName)}"`,
    },
  })
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }
  if (tenant.status === 'suspended') {
    return NextResponse.json({ message: 'Akun dalam mode baca saja.' }, { status: 403 })
  }

  const { id } = await context.params
  const removed = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [found] = await tdb.select().from(attachments).where(eq(attachments.id, id)).limit(1)
    if (!found) return null
    await tdb.delete(attachments).where(eq(attachments.id, id))
    await recordAuditTrail(tdb, {
      tableName: 'attachments',
      recordId: id,
      action: 'DELETE',
      actorId: session.userId,
      actorEmail: session.email,
      oldValues: { fileName: found.fileName, entityType: found.entityType, entityId: found.entityId },
    })
    return found
  })

  if (!removed) {
    return NextResponse.json({ message: 'Lampiran tidak ditemukan.' }, { status: 404 })
  }

  await storageProvider.remove(removed.storageKey)
  const fileMb = Math.max(1, Math.ceil(removed.sizeBytes / (1024 * 1024)))
  await db
    .update(tenants)
    .set({ storageUsedMb: Math.max(0, tenant.storageUsedMb - fileMb) })
    .where(eq(tenants.id, tenant.id))

  return NextResponse.json({ ok: true })
}
