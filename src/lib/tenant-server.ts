import { headers } from 'next/headers'
import { resolveTenantByHost, type ResolvedTenant } from './access'
import { getTenantSession, type TenantSession } from './auth'

/**
 * Mengambil informasi tenant aktif untuk request saat ini berdasarkan header Host.
 */
export async function getCurrentTenant(): Promise<ResolvedTenant | null> {
  const h = await headers()
  return resolveTenantByHost(h.get('host'))
}

/**
 * Mengambil tenant aktif + sesi pengguna yang terikat ke slug tenant tersebut.
 */
export async function getTenantAuthContext(): Promise<{
  tenant: ResolvedTenant | null
  session: TenantSession | null
}> {
  const tenant = await getCurrentTenant()
  if (!tenant) return { tenant: null, session: null }
  const session = await getTenantSession(tenant.slug)
  return { tenant, session }
}
