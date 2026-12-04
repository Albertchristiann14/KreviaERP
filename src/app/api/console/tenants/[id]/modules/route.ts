import { and, eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/db'
import { tenantModules, tenants } from '@/db/control/schema'
import { getConsoleSession } from '@/lib/auth'
import { logControlAudit } from '@/lib/audit'

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getConsoleSession()
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  const { id } = await context.params
  const body = (await request.json().catch(() => ({}))) as {
    action?: 'toggle' | 'reset'
    moduleId?: number
    enabled?: boolean
    catatan?: string
  }

  const [tenant] = await db.select().from(tenants).where(eq(tenants.id, id)).limit(1)
  if (!tenant) return NextResponse.json({ message: 'Tenant tidak ditemukan' }, { status: 404 })

  if (body.action === 'reset') {
    await db.delete(tenantModules).where(eq(tenantModules.tenantId, id))
    await logControlAudit({
      actor: session.email,
      tenantId: id,
      aksi: 'RESET_TENANT_MODULES',
      detail: `Reset semua override modul tenant ${tenant.slug} ke default paket`,
    })
    return NextResponse.json({ ok: true })
  }

  if (!body.moduleId || typeof body.enabled !== 'boolean') {
    return NextResponse.json({ message: 'moduleId dan enabled wajib diisi.' }, { status: 400 })
  }

  const [existing] = await db
    .select()
    .from(tenantModules)
    .where(and(eq(tenantModules.tenantId, id), eq(tenantModules.moduleId, body.moduleId)))
    .limit(1)

  if (existing) {
    await db
      .update(tenantModules)
      .set({
        enabled: body.enabled,
        source: 'override',
        catatan: body.catatan ?? 'Diubah via Krevia Console',
      })
      .where(and(eq(tenantModules.tenantId, id), eq(tenantModules.moduleId, body.moduleId)))
  } else {
    await db.insert(tenantModules).values({
      tenantId: id,
      moduleId: body.moduleId,
      enabled: body.enabled,
      source: 'override',
      catatan: body.catatan ?? 'Diubah via Krevia Console',
    })
  }

  await logControlAudit({
    actor: session.email,
    tenantId: id,
    aksi: 'OVERRIDE_TENANT_MODULE',
    detail: `Modul #${body.moduleId} pada ${tenant.slug} diatur ${body.enabled ? 'AKTIF' : 'NONAKTIF'}`,
  })

  return NextResponse.json({ ok: true })
}
