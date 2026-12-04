import bcrypt from 'bcryptjs'
import { eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  tenantUserInvitations,
  tenantUserRoles,
  tenantUsers,
} from '@/db/tenant/schema'
import { getCurrentTenant } from '@/lib/tenant-server'

const acceptSchema = z.object({
  token: z.string().min(10),
  password: z.string().min(8, 'Password minimal 8 karakter.'),
})

export async function POST(request: NextRequest) {
  const tenant = await getCurrentTenant()
  if (!tenant) {
    return NextResponse.json({ message: 'Domain tenant tidak ditemukan.' }, { status: 404 })
  }

  const body = await request.json().catch(() => null)
  const parsed = acceptSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { message: parsed.error.issues[0]?.message ?? 'Input tidak valid.' },
      { status: 400 },
    )
  }

  const passwordHash = await bcrypt.hash(parsed.data.password, 10)

  const res = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [inv] = await tdb
      .select()
      .from(tenantUserInvitations)
      .where(eq(tenantUserInvitations.token, parsed.data.token))
      .limit(1)

    if (!inv || inv.acceptedAt || inv.expiresAt < new Date()) {
      return { valid: false as const }
    }

    const [user] = await tdb
      .insert(tenantUsers)
      .values({
        nama: inv.nama,
        email: inv.email,
        jabatan: inv.jabatan,
        passwordHash,
        status: 'aktif',
      })
      .returning()

    if (inv.roleId) {
      await tdb.insert(tenantUserRoles).values({
        userId: user.id,
        roleId: inv.roleId,
      })
    }

    await tdb
      .update(tenantUserInvitations)
      .set({ acceptedAt: new Date() })
      .where(eq(tenantUserInvitations.id, inv.id))

    return { valid: true as const }
  })

  if (!res.valid) {
    return NextResponse.json(
      { message: 'Tautan undangan tidak valid atau sudah kedaluwarsa.' },
      { status: 400 },
    )
  }

  return NextResponse.json({ ok: true })
}
