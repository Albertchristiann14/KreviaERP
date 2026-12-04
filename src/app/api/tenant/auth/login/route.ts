import bcrypt from 'bcryptjs'
import { eq, or } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import { tenantLoginHistory, tenantUsers } from '@/db/tenant/schema'
import {
  TENANT_COOKIE,
  checkLoginRateLimit,
  clearLoginRateLimit,
  encodeSession,
} from '@/lib/auth'
import { logTenantAudit } from '@/lib/audit'
import { getCurrentTenant } from '@/lib/tenant-server'

const loginSchema = z.object({
  identity: z.string().min(3, 'Email atau username minimal 3 karakter.'),
  password: z.string().min(6, 'Password minimal 6 karakter.'),
  remember: z.boolean().optional(),
})

export async function POST(request: NextRequest) {
  const tenant = await getCurrentTenant()
  if (!tenant) {
    return NextResponse.json({ message: 'Domain tenant tidak ditemukan.' }, { status: 404 })
  }

  if (tenant.status === 'dihentikan') {
    return NextResponse.json(
      { message: 'Layanan perusahaan ini telah dihentikan.' },
      { status: 403 },
    )
  }

  const ip = request.headers.get('x-forwarded-for') ?? 'local'
  const rateKey = `tenant:${tenant.slug}:${ip}`
  if (!checkLoginRateLimit(rateKey)) {
    return NextResponse.json(
      { message: 'Terlalu banyak percobaan login. Coba lagi dalam 1 menit.' },
      { status: 429 },
    )
  }

  const body = await request.json().catch(() => null)
  const parsed = loginSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { message: parsed.error.issues[0]?.message ?? 'Input tidak valid.' },
      { status: 400 },
    )
  }

  const identity = parsed.data.identity.trim().toLowerCase()

  const user = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const rows = await tdb
      .select()
      .from(tenantUsers)
      .where(or(eq(tenantUsers.email, identity), eq(tenantUsers.username, identity)))
      .limit(1)
    return rows[0] ?? null
  })

  if (!user) {
    return NextResponse.json({ message: 'Email/username atau password salah.' }, { status: 401 })
  }

  const valid = await bcrypt.compare(parsed.data.password, user.passwordHash)
  if (!valid) {
    return NextResponse.json({ message: 'Email/username atau password salah.' }, { status: 401 })
  }

  if (user.status === 'menunggu_persetujuan') {
    return NextResponse.json(
      { message: 'Akun Anda masih menunggu persetujuan administrator perusahaan.' },
      { status: 403 },
    )
  }

  if (user.status !== 'aktif') {
    return NextResponse.json(
      { message: 'Akun Anda tidak aktif. Hubungi administrator perusahaan.' },
      { status: 403 },
    )
  }

  clearLoginRateLimit(rateKey)

  await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    await tdb
      .update(tenantUsers)
      .set({ lastLoginAt: new Date() })
      .where(eq(tenantUsers.id, user.id))
    await tdb.insert(tenantLoginHistory).values({
      userId: user.id,
      email: user.email,
      ipAddress: ip,
      userAgent: request.headers.get('user-agent') ?? null,
    })
  })

  const maxAgeDays = parsed.data.remember ? 14 : 1
  const token = encodeSession({
    userId: user.id,
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
    email: user.email,
    nama: user.nama,
    exp: Date.now() + maxAgeDays * 86_400_000,
  })

  await logTenantAudit(tenant.slug, {
    actorEmail: user.email,
    aksi: 'LOGIN',
    detail: 'Pengguna masuk ke aplikasi tenant',
  })

  const response = NextResponse.json({ ok: true })
  response.cookies.set(TENANT_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeDays * 86_400,
  })
  return response
}
