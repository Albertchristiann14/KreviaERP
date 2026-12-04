import bcrypt from 'bcryptjs'
import { eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { db } from '@/db'
import { consoleUsers } from '@/db/control/schema'
import {
  CONSOLE_COOKIE,
  checkLoginRateLimit,
  clearLoginRateLimit,
  encodeSession,
} from '@/lib/auth'
import { logControlAudit } from '@/lib/audit'

const loginSchema = z.object({
  email: z.string().email('Format email tidak valid.'),
  password: z.string().min(6, 'Password minimal 6 karakter.'),
})

export async function POST(request: NextRequest) {
  const ip = request.headers.get('x-forwarded-for') ?? 'local'
  if (!checkLoginRateLimit(`console:${ip}`)) {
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

  const email = parsed.data.email.trim().toLowerCase()
  const [user] = await db
    .select()
    .from(consoleUsers)
    .where(eq(consoleUsers.email, email))
    .limit(1)

  if (!user) {
    return NextResponse.json({ message: 'Email atau password salah.' }, { status: 401 })
  }

  const valid = await bcrypt.compare(parsed.data.password, user.passwordHash)
  if (!valid) {
    return NextResponse.json({ message: 'Email atau password salah.' }, { status: 401 })
  }

  clearLoginRateLimit(`console:${ip}`)

  const token = encodeSession({
    userId: user.id,
    email: user.email,
    nama: user.nama,
    role: user.role,
    exp: Date.now() + 7 * 86_400_000,
  })

  await logControlAudit({
    actor: user.email,
    aksi: 'CONSOLE_LOGIN',
    detail: 'Developer masuk ke Krevia Console',
  })

  const response = NextResponse.json({ ok: true })
  response.cookies.set(CONSOLE_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 86_400,
  })
  return response
}
