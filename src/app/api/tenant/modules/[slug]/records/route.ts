import { eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import { tenantDummyRecords } from '@/db/tenant/schema'
import {
  AccessDeniedError,
  ReadOnlyTenantError,
  assertModuleAccess,
} from '@/lib/access'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createSchema = z.object({
  judul: z.string().min(2),
  referensi: z.string().min(2),
  nilai: z.string().optional(),
})

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  try {
    await assertModuleAccess(tenant.id, slug, session.userId, 'view')
    const rows = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
      return tdb
        .select()
        .from(tenantDummyRecords)
        .where(eq(tenantDummyRecords.moduleSlug, slug))
    })
    return NextResponse.json({ records: rows })
  } catch (err) {
    if (err instanceof AccessDeniedError || err instanceof ReadOnlyTenantError) {
      return NextResponse.json({ message: err.message }, { status: 403 })
    }
    return NextResponse.json({ message: 'Terjadi kesalahan.' }, { status: 500 })
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  try {
    await assertModuleAccess(tenant.id, slug, session.userId, 'create')
  } catch (err) {
    if (err instanceof AccessDeniedError || err instanceof ReadOnlyTenantError) {
      return NextResponse.json({ message: err.message }, { status: 403 })
    }
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const body = await request.json().catch(() => null)
  const parsed = createSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ message: 'Data tidak valid.' }, { status: 400 })
  }

  const created = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [row] = await tdb
      .insert(tenantDummyRecords)
      .values({
        moduleSlug: slug,
        judul: parsed.data.judul.trim(),
        referensi: parsed.data.referensi.trim(),
        nilai: parsed.data.nilai?.trim() ?? null,
      })
      .returning()
    return row
  })

  return NextResponse.json({ record: created }, { status: 201 })
}
