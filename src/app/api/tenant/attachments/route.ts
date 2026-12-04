import { and, desc, eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/db'
import { tenants } from '@/db/control/schema'
import { withTenant } from '@/db/tenant-context'
import { attachments } from '@/db/tenant/schema'
import { ReadOnlyTenantError } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { ALLOWED_MIME_TYPES, MAX_UPLOAD_BYTES, storageProvider } from '@/lib/storage'
import { getTenantAuthContext } from '@/lib/tenant-server'

export async function GET(request: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  const entityType = request.nextUrl.searchParams.get('entityType')
  const entityId = request.nextUrl.searchParams.get('entityId')
  if (!entityType || !entityId) {
    return NextResponse.json({ message: 'entityType dan entityId wajib diisi.' }, { status: 400 })
  }

  const rows = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) =>
    tdb
      .select()
      .from(attachments)
      .where(and(eq(attachments.entityType, entityType), eq(attachments.entityId, entityId)))
      .orderBy(desc(attachments.createdAt)),
  )

  return NextResponse.json({ attachments: rows })
}

export async function POST(request: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  if (tenant.status === 'suspended') {
    return NextResponse.json({ message: new ReadOnlyTenantError().message }, { status: 403 })
  }

  const formData = await request.formData().catch(() => null)
  if (!formData) {
    return NextResponse.json({ message: 'Form data tidak valid.' }, { status: 400 })
  }

  const file = formData.get('file')
  const entityType = String(formData.get('entityType') ?? '')
  const entityId = String(formData.get('entityId') ?? '')

  if (!(file instanceof File) || !entityType || !entityId) {
    return NextResponse.json({ message: 'File, entityType, dan entityId wajib diisi.' }, { status: 400 })
  }

  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return NextResponse.json(
      { message: 'Tipe file tidak diizinkan. Gunakan gambar, PDF, Excel, atau CSV.' },
      { status: 400 },
    )
  }

  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json(
      { message: 'Ukuran file maksimal 10 MB.' },
      { status: 400 },
    )
  }

  const fileMb = Math.max(1, Math.ceil(file.size / (1024 * 1024)))
  const quotaMb = tenant.storageQuotaGb * 1024
  if (tenant.storageUsedMb + fileMb > quotaMb) {
    return NextResponse.json(
      {
        message: `Kuota storage perusahaan (${tenant.storageQuotaGb} GB) tidak mencukupi.`,
      },
      { status: 403 },
    )
  }

  const buffer = Buffer.from(await file.arrayBuffer())
  const storageKey = await storageProvider.save(tenant.slug, file.name, buffer)

  const created = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [row] = await tdb
      .insert(attachments)
      .values({
        entityType,
        entityId,
        fileName: file.name,
        mimeType: file.type,
        sizeBytes: file.size,
        storageKey,
        createdBy: session.userId,
      })
      .returning()

    await recordAuditTrail(tdb, {
      tableName: 'attachments',
      recordId: row.id,
      action: 'INSERT',
      actorId: session.userId,
      actorEmail: session.email,
      newValues: { fileName: file.name, sizeBytes: file.size, entityType, entityId },
    })

    return row
  })

  await db
    .update(tenants)
    .set({ storageUsedMb: tenant.storageUsedMb + fileMb })
    .where(eq(tenants.id, tenant.id))

  return NextResponse.json({ attachment: created }, { status: 201 })
}
