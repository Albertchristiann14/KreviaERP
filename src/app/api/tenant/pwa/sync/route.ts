import { NextRequest, NextResponse } from 'next/server'
import { desc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import { pwaSyncLogs } from '@/db/tenant/schema'
import { ReadOnlyTenantError } from '@/lib/access'
import { getTenantAuthContext } from '@/lib/tenant-server'

const syncSchema = z.object({
  clientId: z.string().uuid('clientId wajib UUID valid.'),
  entityType: z.enum([
    'daily_report',
    'progress_photo',
    'qc_inspection',
    'punch_list',
    'hse_inspection',
    'hse_incident',
    'toolbox_meeting',
    'equipment_log',
    'fuel_log',
  ]),
  action: z.enum(['create', 'update', 'upload_photo']).default('create'),
  deviceTimestamp: z.string().datetime(),
  payload: z.record(z.unknown()).default({}),
})

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  const rows = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) =>
    tdb.select().from(pwaSyncLogs).orderBy(desc(pwaSyncLogs.createdAt)).limit(50),
  )

  return NextResponse.json({ rows })
}

export async function POST(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Sesi tidak valid. Silakan login kembali.' }, { status: 401 })
  }

  if (tenant.status === 'suspended') {
    return NextResponse.json(
      { message: `${new ReadOnlyTenantError().message} Sinkronisasi offline ditolak.` },
      { status: 403 },
    )
  }

  const raw = await req.json().catch(() => null)
  const parsed = syncSchema.safeParse(raw)
  if (!parsed.success) {
    return NextResponse.json(
      { message: parsed.error.issues[0]?.message ?? 'Payload sinkronisasi tidak valid.' },
      { status: 400 },
    )
  }

  const input = parsed.data

  const result = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    // Cek idempotensi berdasarkan client_id (mencegah data ganda saat retry)
    const [existing] = await tdb
      .select()
      .from(pwaSyncLogs)
      .where(eq(pwaSyncLogs.clientId, input.clientId))
      .limit(1)

    if (existing) {
      return {
        statusCode: 200,
        body: {
          status: 'duplicate_skipped',
          clientId: input.clientId,
          entityId: existing.entityId,
          message: 'Aksi offline sudah pernah disinkronkan sebelumnya (idempotent).',
        },
      }
    }

    // Catat log sinkronisasi (handler spesifik per modul ditambahkan pada Tahap 2-6)
    const [created] = await tdb
      .insert(pwaSyncLogs)
      .values({
        clientId: input.clientId,
        entityType: input.entityType,
        entityId: null,
        action: input.action,
        deviceTimestamp: new Date(input.deviceTimestamp),
        status: 'synced',
        payloadJson: input.payload,
        actorId: session.userId,
      })
      .returning()

    return {
      statusCode: 201,
      body: {
        status: 'synced',
        clientId: input.clientId,
        syncLogId: created.id,
      },
    }
  })

  return NextResponse.json(result.body, { status: result.statusCode })
}
