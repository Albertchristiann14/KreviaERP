import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import { dailyReports, pwaSyncLogs, tenantProfiles } from '@/db/tenant/schema'
import { ReadOnlyTenantError } from '@/lib/access'
import { nextDocumentNumber } from '@/lib/numbering'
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

  const result = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb, client) => {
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

    let createdEntityId: string | null = null

    if (input.entityType === 'daily_report') {
      const p = input.payload as {
        projectId?: string
        tanggalStr?: string
        cuacaPagi?: string
        kendala?: string
        rencanaBesok?: string
        totalPekerja?: number
      }
      if (p.projectId && p.tanggalStr) {
        const [lockedReport] = await tdb
          .select()
          .from(dailyReports)
          .where(
            and(
              eq(dailyReports.projectId, p.projectId),
              eq(dailyReports.tanggalStr, p.tanggalStr),
              isNull(dailyReports.deletedAt),
            ),
          )
          .limit(1)

        if (lockedReport && (lockedReport.lockedAt || lockedReport.status === 'disetujui')) {
          return {
            statusCode: 409,
            body: {
              status: 'conflict',
              message: `Laporan harian ${lockedReport.nomor} (${p.tanggalStr}) sudah dikunci/disetujui di server.`,
            },
          }
        }

        if (!lockedReport) {
          const [profile] = await tdb.select().from(tenantProfiles).limit(1)
          const nomor = await nextDocumentNumber(client, {
            docType: 'daily_report',
            defaultPrefix: 'LHL',
            companyCode: profile?.companyCode ?? 'KRV',
          })
          const [dr] = await tdb
            .insert(dailyReports)
            .values({
              nomor,
              projectId: p.projectId,
              tanggal: new Date(input.deviceTimestamp),
              tanggalStr: p.tanggalStr,
              cuacaPagi: p.cuacaPagi ?? 'cerah',
              totalPekerja: Number(p.totalPekerja ?? 0),
              kendala: p.kendala ?? null,
              rencanaBesok: p.rencanaBesok ?? null,
              status: 'draft',
              clientId: input.clientId,
              createdBy: session.userId,
              updatedBy: session.userId,
            })
            .returning()
          createdEntityId = dr.id
        }
      }
    }

    const [created] = await tdb
      .insert(pwaSyncLogs)
      .values({
        clientId: input.clientId,
        entityType: input.entityType,
        entityId: createdEntityId,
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
        entityId: createdEntityId,
        syncLogId: created.id,
      },
    }
  })

  return NextResponse.json(result.body, { status: result.statusCode })
}
