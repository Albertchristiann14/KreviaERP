import crypto from 'node:crypto'
import { cookies } from 'next/headers'

const AUTH_SECRET =
  process.env.AUTH_SECRET ?? 'krevia-dev-secret-change-in-production-32chars'

export const CONSOLE_COOKIE = 'krevia_console_session'
export const TENANT_COOKIE = 'krevia_tenant_session'

export interface ConsoleSession {
  userId: string
  email: string
  nama: string
  role: string
  exp: number
}

export interface TenantSession {
  userId: string
  tenantId: string
  tenantSlug: string
  email: string
  nama: string
  impersonatedBy?: string
  exp: number
}

function sign(payloadB64: string): string {
  return crypto
    .createHmac('sha256', AUTH_SECRET)
    .update(payloadB64)
    .digest('base64url')
}

export function encodeSession<T extends { exp: number }>(data: T): string {
  const payload = Buffer.from(JSON.stringify(data), 'utf8').toString('base64url')
  const signature = sign(payload)
  return `${payload}.${signature}`
}

export function decodeSession<T extends { exp: number }>(token?: string | null): T | null {
  if (!token) return null
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [payload, sig] = parts
  const expected = sign(payload)

  const sigBuf = Buffer.from(sig)
  const expBuf = Buffer.from(expected)
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as T
    if (!parsed.exp || parsed.exp < Date.now()) return null
    return parsed
  } catch {
    return null
  }
}

export async function getConsoleSession(): Promise<ConsoleSession | null> {
  const store = await cookies()
  return decodeSession<ConsoleSession>(store.get(CONSOLE_COOKIE)?.value)
}

export async function getTenantSession(expectedSlug?: string): Promise<TenantSession | null> {
  const store = await cookies()
  const session = decodeSession<TenantSession>(store.get(TENANT_COOKIE)?.value)
  if (!session) return null
  if (expectedSlug && session.tenantSlug !== expectedSlug) return null
  return session
}

/* -------------------------------------------------------------------------- */
/*  Rate Limiter Login Sederhana (in-memory per proses)                       */
/* -------------------------------------------------------------------------- */

const attempts = new Map<string, { count: number; resetAt: number }>()

export function checkLoginRateLimit(key: string, maxAttempts = 10, windowMs = 60_000): boolean {
  const now = Date.now()
  const entry = attempts.get(key)
  if (!entry || entry.resetAt < now) {
    attempts.set(key, { count: 1, resetAt: now + windowMs })
    return true
  }
  if (entry.count >= maxAttempts) {
    return false
  }
  entry.count += 1
  return true
}

export function clearLoginRateLimit(key: string): void {
  attempts.delete(key)
}
