import { NextRequest, NextResponse } from 'next/server'

const PUBLIC_ASSET_PREFIXES = [
  '/_next',
  '/favicon.ico',
  '/krevia-logo.png',
  '/api',
  '/sw.js',
  '/manifest.webmanifest',
]

function isConsoleHost(hostHeader: string): boolean {
  const host = hostHeader.split(':')[0].trim().toLowerCase()
  const configured = (process.env.CONSOLE_HOST ?? 'console.localhost').split(':')[0].toLowerCase()
  return host === configured || host.startsWith('console.')
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl

  if (
    PUBLIC_ASSET_PREFIXES.some((prefix) => pathname.startsWith(prefix)) ||
    pathname === '/domain-not-found' ||
    pathname === '/service-unavailable'
  ) {
    return NextResponse.next()
  }

  const host = request.headers.get('host') ?? ''

  /* 1. Host Console Developer */
  if (isConsoleHost(host)) {
    if (pathname.startsWith('/console')) {
      return NextResponse.next()
    }
    const targetPath = pathname === '/' ? '/console/overview' : `/console${pathname}`
    const url = request.nextUrl.clone()
    url.pathname = targetPath
    url.search = search
    return NextResponse.rewrite(url)
  }

  /* 2. Host Tenant -> resolve dari DB control plane */
  try {
    const resolveUrl = new URL('/api/internal/resolve-tenant', request.nextUrl.origin)
    resolveUrl.searchParams.set('host', host)
    const res = await fetch(resolveUrl.toString(), { cache: 'no-store' })

    if (!res.ok) {
      return NextResponse.next()
    }

    const data = (await res.json()) as {
      found: boolean
      id?: string
      slug?: string
      status?: string
    }

    if (!data.found || !data.id || !data.slug) {
      const notFoundUrl = request.nextUrl.clone()
      notFoundUrl.pathname = '/domain-not-found'
      return NextResponse.rewrite(notFoundUrl)
    }

    if (data.status === 'dihentikan') {
      const stopUrl = request.nextUrl.clone()
      stopUrl.pathname = '/service-unavailable'
      return NextResponse.rewrite(stopUrl)
    }

    const requestHeaders = new Headers(request.headers)
    requestHeaders.set('x-tenant-id', data.id)
    requestHeaders.set('x-tenant-slug', data.slug)
    requestHeaders.set('x-tenant-status', data.status ?? 'aktif')

    if (pathname.startsWith('/tenant')) {
      return NextResponse.next({ request: { headers: requestHeaders } })
    }

    const targetPath = pathname === '/' ? '/tenant/login' : `/tenant${pathname}`
    const rewriteUrl = request.nextUrl.clone()
    rewriteUrl.pathname = targetPath
    rewriteUrl.search = search
    return NextResponse.rewrite(rewriteUrl, {
      request: { headers: requestHeaders },
    })
  } catch {
    const notFoundUrl = request.nextUrl.clone()
    notFoundUrl.pathname = '/domain-not-found'
    return NextResponse.rewrite(notFoundUrl)
  }
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
}
