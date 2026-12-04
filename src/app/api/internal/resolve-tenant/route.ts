import { NextRequest, NextResponse } from 'next/server'
import { resolveTenantByHost } from '@/lib/access'

export async function GET(request: NextRequest) {
  const host = request.nextUrl.searchParams.get('host')
  try {
    const tenant = await resolveTenantByHost(host)
    if (!tenant) {
      return NextResponse.json({ found: false }, { status: 200 })
    }
    return NextResponse.json(
      {
        found: true,
        id: tenant.id,
        slug: tenant.slug,
        nama: tenant.nama,
        status: tenant.status,
      },
      { status: 200 },
    )
  } catch (err) {
    console.error('Error resolving tenant:', err)
    return NextResponse.json({ found: false, error: 'db_error' }, { status: 500 })
  }
}
