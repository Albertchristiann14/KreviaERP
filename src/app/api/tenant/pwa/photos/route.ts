import { NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { tenants } from '@/db/control/schema'
import { withTenant } from '@/db/tenant-context'
import { attachments, pwaSyncLogs } from '@/db/tenant/schema'
import { ReadOnlyTenantError } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { ALLOWED_MIME_TYPES, MAX_UPLOAD_BYTES, storageProvider } from '@/lib/storage'
import { getTenantAuthContext } from '@/lib/tenant-server'

export async function POST(request: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  if (tenant.status === 'suspended') {
    return NextResponse.json(
      { message: `${new ReadOnlyTenantError().message} Unggah foto offline ditolak.` },
      { status: 403 },
    )
  }

  const formData = await request.formData().catch(() => null)
  if (!formData) {
    return NextResponse.json({ message: 'Form data tidak valid.' }, { status: 400 })
  }

  const file = formData.get('file')
  const clientId = String(formData.get('clientId') ?? '').trim()
  const projectId = String(formData.get('projectId') ?? '').trim()
  const entityType = String(formData.get('entityType') ?? 'progress_photo')
  const caption = String(formData.get('caption') ?? '')
  const capturedAt = String(formData.get('capturedAt') ?? new Date().toISOString())
  const gpsLat = formData.get('gpsLat') ? String(formData.get('gpsLat')) : null
  const gpsLng = formData.get('gpsLng') ? String(formData.get('gpsLng')) : null

  if (!(file instanceof File) || !clientId || !projectId) {
    return NextResponse.json(
      { message: 'File foto, clientId, dan projectId wajib diisi.' },
      { status: 400 },
    )
  }

  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return NextResponse.json({ message: 'Tipe file foto tidak diizinkan.' }, { status: 400 })
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ message: 'Ukuran foto maksimal 10 MB.' }, { status: 400 })
  }

  // Idempotency check
  const existing = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [found] = await tdb
      .select()
      .from(pwaSyncLogs)
      .where(eq(pwaSyncLogs.clientId, clientId))
      .limit(1)
    return found ?? null
  })
  if (existing) {
    return NextResponse.json({
      status: 'duplicate_skipped',
      attachmentId: existing.entityId,
    })
  }

  // Tegakkan kuota storage tenant saat sinkron foto
  const fileMb = Math.max(1, Math.ceil(file.size / (1024 * 1024)))
  const quotaMb = tenant.storageQuotaGb * 1024
  if (tenant.storageUsedMb + fileMb > quotaMb) {
    return NextResponse.json(
      { message: `Kuota storage perusahaan (${tenant.storageQuotaGb} GB) penuh.` },
      { status: 403 },
    )
  }

  const buffer = Buffer.from(await file.arrayBuffer())
  const storageKey = await storageProvider.save(tenant.slug, file.name, buffer)

  const created = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [att] = await tdb
      .insert(attachments)
      .values({
        entityType,
        entityId: projectId,
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        storageKey,
        createdBy: session.userId,
      })
      .returning()

    await tdb.insert(pwaSyncLogs).values({
      clientId,
      entityType: 'progress_photo',
      entityId: att.id,
      action: 'upload_photo',
      deviceTimestamp: new Date(capturedAt),
      status: 'synced',
      payloadJson: { caption, gpsLat, gpsLng, capturedAt, projectId },
      actorId: session.userId,
    })

    await recordAuditTrail(tdb, {
      tableName: 'attachments',
      recordId: att.id,
      action: 'INSERT',
      actorId: session.userId,
      actorEmail: session.email,
      newValues: { fileName: file.name, caption, gpsLat, gpsLng, capturedAt },
    })

    return att
  })

  await db
    .update(tenants)
    .set({ storageUsedMb: tenant.storageUsedMb + fileMb })
    .where(eq(tenants.id, tenant.id))

  return NextResponse.json({ status: 'synced', attachment: created }, { status: 201 })
}
