import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { isValidMasterEntity, MASTER_ENTITIES } from '@/lib/master-data-config'
import { executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ entity: string }> },
) {
  const { entity } = await context.params
  if (!isValidMasterEntity(entity)) {
    return NextResponse.json({ message: 'Entitas master data tidak dikenal.' }, { status: 404 })
  }

  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  try {
    await assertModuleAccess(tenant.id, 'master-data-management', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const cfg = MASTER_ENTITIES[entity]
  const sp = request.nextUrl.searchParams
  const page = Math.max(1, Number(sp.get('page') ?? '1'))
  const pageSize = Math.min(50, Math.max(5, Number(sp.get('pageSize') ?? '10')))
  const search = (sp.get('q') ?? '').trim()
  const activeFilter = sp.get('active') ?? 'ALL'

  const result = await withTenant({ id: tenant.id, slug: tenant.slug }, async (_tdb, client) => {
    const conditions: string[] = ['deleted_at IS NULL']
    const values: unknown[] = []

    if (activeFilter === 'true' || activeFilter === 'false') {
      values.push(activeFilter === 'true')
      conditions.push(`is_active = $${values.length}`)
    }

    if (search) {
      values.push(`%${search}%`)
      const idx = values.length
      const likes = cfg.searchCols.map((col) => `${col} ILIKE $${idx}`).join(' OR ')
      conditions.push(`(${likes})`)
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`
    const countRes = await client.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM ${cfg.tableName} ${whereClause}`,
      values,
    )
    const total = Number(countRes.rows[0]?.total ?? '0')

    const offset = (page - 1) * pageSize
    const rowsRes = await client.query<Record<string, unknown>>(
      `SELECT * FROM ${cfg.tableName} ${whereClause} ORDER BY created_at DESC LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
      [...values, pageSize, offset],
    )

    return { items: rowsRes.rows, total, page, pageSize }
  })

  return NextResponse.json(result)
}

const payloadSchema = z.object({
  id: z.string().uuid().optional(),
  data: z.record(z.string(), z.unknown()),
})

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ entity: string }> },
) {
  const { entity } = await context.params
  if (!isValidMasterEntity(entity)) {
    return NextResponse.json({ message: 'Entitas tidak dikenal.' }, { status: 404 })
  }

  const cfg = MASTER_ENTITIES[entity]
  const rawBody = await request.json().catch(() => null)

  return executeTenantMutation({
    moduleSlug: 'master-data-management',
    action: 'create',
    schema: payloadSchema,
    rawBody,
    handler: async ({ tdb, client, session, input, tenant }) => {
      const record: Record<string, unknown> = {}
      for (const field of cfg.fields) {
        const val = input.data[field.key]
        if (field.required && (val === undefined || val === null || String(val).trim() === '')) {
          throw new Error(`Kolom "${field.label}" wajib diisi.`)
        }
        if (val !== undefined) {
          record[field.key] = val === '' ? null : val
        }
      }

      if (!record.kode || String(record.kode).trim() === '') {
        record.kode = await nextDocumentNumber(client, {
          docType: cfg.docType,
          defaultPrefix: cfg.prefix,
          companyCode: tenant.slug.slice(0, 4),
        })
      }

      record.created_by = session.userId
      record.updated_by = session.userId

      const cols = Object.keys(record)
      const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ')
      const inserted = await client.query<Record<string, unknown>>(
        `INSERT INTO ${cfg.tableName} (${cols.join(', ')}) VALUES (${placeholders}) RETURNING *`,
        cols.map((c) => record[c]),
      )

      const row = inserted.rows[0]
      await recordAuditTrail(tdb, {
        tableName: cfg.tableName,
        recordId: String(row.id),
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        newValues: row,
      })

      return { item: row }
    },
  })
}

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ entity: string }> },
) {
  const { entity } = await context.params
  if (!isValidMasterEntity(entity)) {
    return NextResponse.json({ message: 'Entitas tidak dikenal.' }, { status: 404 })
  }

  const cfg = MASTER_ENTITIES[entity]
  const rawBody = await request.json().catch(() => null)

  return executeTenantMutation({
    moduleSlug: 'master-data-management',
    action: 'edit',
    schema: payloadSchema.extend({ id: z.string().uuid() }),
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const existingRes = await client.query<Record<string, unknown>>(
        `SELECT * FROM ${cfg.tableName} WHERE id = $1 AND deleted_at IS NULL`,
        [input.id],
      )
      const existing = existingRes.rows[0]
      if (!existing) throw new Error('Data tidak ditemukan.')

      const updates: Record<string, unknown> = {
        updated_at: new Date(),
        updated_by: session.userId,
      }
      for (const field of cfg.fields) {
        if (field.key in input.data) {
          const val = input.data[field.key]
          updates[field.key] = val === '' ? null : val
        }
      }

      const cols = Object.keys(updates)
      const sets = cols.map((col, idx) => `${col} = $${idx + 1}`).join(', ')
      const updatedRes = await client.query<Record<string, unknown>>(
        `UPDATE ${cfg.tableName} SET ${sets} WHERE id = $${cols.length + 1} RETURNING *`,
        [...cols.map((c) => updates[c]), input.id],
      )
      const updated = updatedRes.rows[0]

      await recordAuditTrail(tdb, {
        tableName: cfg.tableName,
        recordId: input.id,
        action: 'UPDATE',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: existing,
        newValues: updated,
      })

      return { item: updated }
    },
  })
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ entity: string }> },
) {
  const { entity } = await context.params
  if (!isValidMasterEntity(entity)) {
    return NextResponse.json({ message: 'Entitas tidak dikenal.' }, { status: 404 })
  }

  const cfg = MASTER_ENTITIES[entity]
  const id = request.nextUrl.searchParams.get('id')

  return executeTenantMutation({
    moduleSlug: 'master-data-management',
    action: 'delete',
    schema: z.object({ id: z.string().uuid() }),
    rawBody: { id },
    handler: async ({ tdb, client, session, input }) => {
      const res = await client.query<Record<string, unknown>>(
        `UPDATE ${cfg.tableName} SET deleted_at = NOW(), updated_at = NOW(), updated_by = $1 WHERE id = $2 AND deleted_at IS NULL RETURNING *`,
        [session.userId, input.id],
      )
      if (res.rows.length === 0) throw new Error('Data tidak ditemukan.')

      await recordAuditTrail(tdb, {
        tableName: cfg.tableName,
        recordId: input.id,
        action: 'DELETE',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: res.rows[0],
      })
      return { ok: true }
    },
  })
}
