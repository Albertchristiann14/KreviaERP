import { NextResponse } from 'next/server'
import { TENANT_COOKIE } from '@/lib/auth'

export async function POST() {
  const response = NextResponse.json({ ok: true })
  response.cookies.delete(TENANT_COOKIE)
  return response
}
