import { eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/db'
import { planModules, plans } from '@/db/control/schema'
import { getConsoleSession } from '@/lib/auth'
import { logControlAudit } from '@/lib/audit'

export async function PATCH(request: NextRequest) {
  const session = await getConsoleSession()
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  const body = (await request.json().catch(() => ({}))) as {
    id?: number
    hargaBulanan?: number
    storageGb?: number
    maxUser?: number
    maxDomain?: number
    moduleIds?: number[]
  }

  if (!body.id) return NextResponse.json({ message: 'ID paket wajib diisi.' }, { status: 400 })

  const [updated] = await db
    .update(plans)
    .set({
      ...(typeof body.hargaBulanan === 'number' ? { hargaBulanan: body.hargaBulanan } : {}),
      ...(typeof body.storageGb === 'number' ? { storageGb: body.storageGb } : {}),
      ...(typeof body.maxUser === 'number' ? { maxUser: body.maxUser } : {}),
      ...(typeof body.maxDomain === 'number' ? { maxDomain: body.maxDomain } : {}),
    })
    .where(eq(plans.id, body.id))
    .returning()

  if (Array.isArray(body.moduleIds)) {
    await db.delete(planModules).where(eq(planModules.planId, body.id))
    if (body.moduleIds.length > 0) {
      await db.insert(planModules).values(
        body.moduleIds.map((moduleId) => ({ planId: body.id!, moduleId })),
      )
    }
  }

  await logControlAudit({
    actor: session.email,
    aksi: 'UPDATE_PLAN',
    detail: `Paket ${updated?.nama ?? body.id} diperbarui`,
  })

  return NextResponse.json({ plan: updated })
}
