import { NextResponse } from 'next/server'
import { CONSOLE_COOKIE } from '@/lib/auth'

export async function POST() {
  const response = NextResponse.json({ ok: true })
  response.cookies.delete(CONSOLE_COOKIE)
  return response
}
