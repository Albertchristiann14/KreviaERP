import { eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/db'
import { modules } from '@/db/control/schema'
import { getConsoleSession } from '@/lib/auth'
import { logControlAudit } from '@/lib/audit'

export async function PATCH(request: NextRequest) {
  const session = await getConsoleSession()
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  const body = (await request.json().catch(() => ({}))) as {
    id?: number
    nama?: string
    kategori?: string
    aktifGlobal?: boolean
  }

  if (!body.id) {
    return NextResponse.json({ message: 'ID modul wajib diisi.' }, { status: 400 })
  }

  const updates: Partial<typeof modules.$inferInsert> = {}
  if (typeof body.nama === 'string' && body.nama.trim()) updates.nama = body.nama.trim()
  if (typeof body.kategori === 'string' && body.kategori.trim()) updates.kategori = body.kategori.trim()
  if (typeof body.aktifGlobal === 'boolean') updates.aktifGlobal = body.aktifGlobal

  const [updated] = await db
    .update(modules)
    .set(updates)
    .where(eq(modules.id, body.id))
    .returning()

  await logControlAudit({
    actor: session.email,
    aksi: 'UPDATE_GLOBAL_MODULE',
    detail: `Modul ${updated?.slug ?? body.id} diubah: ${JSON.stringify(updates)}`,
  })

  return NextResponse.json({ module: updated })
}
