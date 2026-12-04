import { eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/db'
import { tenantDomains } from '@/db/control/schema'
import { getConsoleSession } from '@/lib/auth'
import { logControlAudit } from '@/lib/audit'

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getConsoleSession()
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  const { id } = await context.params
  const body = (await request.json().catch(() => ({}))) as { domain?: string }
  const domain = body.domain?.trim().toLowerCase()

  if (!domain || domain.length < 4) {
    return NextResponse.json({ message: 'Format domain tidak valid.' }, { status: 400 })
  }

  const [created] = await db
    .insert(tenantDomains)
    .values({
      tenantId: id,
      domain,
      isPrimary: false,
      verified: false,
      sslStatus: 'pending',
    })
    .returning()

  await logControlAudit({
    actor: session.email,
    tenantId: id,
    aksi: 'ADD_DOMAIN',
    detail: `Menambahkan domain ${domain}`,
  })

  return NextResponse.json({ domain: created }, { status: 201 })
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getConsoleSession()
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  const { id } = await context.params
  const body = (await request.json().catch(() => ({}))) as {
    domainId: string
    action: 'verify' | 'primary'
  }

  if (body.action === 'verify') {
    await db
      .update(tenantDomains)
      .set({ verified: true, sslStatus: 'active' })
      .where(eq(tenantDomains.id, body.domainId))
  } else if (body.action === 'primary') {
    await db
      .update(tenantDomains)
      .set({ isPrimary: false })
      .where(eq(tenantDomains.tenantId, id))
    await db
      .update(tenantDomains)
      .set({ isPrimary: true })
      .where(eq(tenantDomains.id, body.domainId))
  }

  return NextResponse.json({ ok: true })
}
