import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { getTenantAuthContext } from '@/lib/tenant-server'

export default async function TenantProtectedLayout({ children }: { children: ReactNode }) {
  const { tenant, session } = await getTenantAuthContext()

  if (!tenant) {
    redirect('/domain-not-found')
  }

  if (tenant.status === 'dihentikan') {
    redirect('/service-unavailable')
  }

  if (!session) {
    redirect('/login')
  }

  return <>{children}</>
}
