import { beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

const mockGetTenantAuthContext = vi.fn()
const mockAssertModuleAccess = vi.fn()
const mockWithTenant = vi.fn()

vi.mock('@/lib/tenant-server', () => ({
  getTenantAuthContext: (...args: unknown[]) => mockGetTenantAuthContext(...args),
}))

vi.mock('@/lib/access', async () => {
  const actual = await vi.importActual<typeof import('@/lib/access')>('@/lib/access')
  return {
    ...actual,
    assertModuleAccess: (...args: unknown[]) => mockAssertModuleAccess(...args),
  }
})

vi.mock('@/db/tenant-context', () => ({
  withTenant: (...args: unknown[]) => mockWithTenant(...args),
}))

import { AccessDeniedError, ReadOnlyTenantError } from '@/lib/access'
import { BusinessRuleError, OptimisticLockError, executeTenantMutation } from '@/lib/mutate'

describe('executeTenantMutation security, lock, and business rules', () => {
  const schema = z.object({ nama: z.string().min(1) })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('menolak user tanpa sesi dengan 401', async () => {
    mockGetTenantAuthContext.mockResolvedValue({ tenant: null, session: null })
    const res = await executeTenantMutation({
      moduleSlug: 'project-management',
      action: 'create',
      schema,
      rawBody: { nama: 'Proyek A' },
      handler: async () => ({ ok: true }),
    })
    expect(res.status).toBe(401)
  })

  it('menolak user tanpa izin aksi di server dengan 403', async () => {
    mockGetTenantAuthContext.mockResolvedValue({
      tenant: { id: 't1', slug: 'bangunjaya', status: 'aktif' },
      session: { userId: 'u1', email: 'staff@bangunjaya.test' },
    })
    mockAssertModuleAccess.mockRejectedValue(new AccessDeniedError('Izin ditolak'))

    const res = await executeTenantMutation({
      moduleSlug: 'rab-estimasi-biaya',
      action: 'approve',
      schema,
      rawBody: { nama: 'RAB-1' },
      handler: async () => ({ ok: true }),
    })
    expect(res.status).toBe(403)
  })

  it('menolak mutasi saat tenant berstatus suspended dengan 403', async () => {
    mockGetTenantAuthContext.mockResolvedValue({
      tenant: { id: 't1', slug: 'bangunjaya', status: 'suspended' },
      session: { userId: 'u1', email: 'admin@bangunjaya.test' },
    })
    mockAssertModuleAccess.mockRejectedValue(new ReadOnlyTenantError())

    const res = await executeTenantMutation({
      moduleSlug: 'project-management',
      action: 'edit',
      schema,
      rawBody: { nama: 'Proyek A' },
      handler: async () => ({ ok: true }),
    })
    expect(res.status).toBe(403)
  })

  it('mengembalikan 409 saat OptimisticLockError dilempar', async () => {
    mockGetTenantAuthContext.mockResolvedValue({
      tenant: { id: 't1', slug: 'bangunjaya', status: 'aktif' },
      session: { userId: 'u1', email: 'admin@bangunjaya.test' },
    })
    mockAssertModuleAccess.mockResolvedValue(undefined)
    mockWithTenant.mockRejectedValue(new OptimisticLockError())

    const res = await executeTenantMutation({
      moduleSlug: 'rab-estimasi-biaya',
      action: 'edit',
      schema,
      rawBody: { nama: 'RAB-1' },
      handler: async () => ({ ok: true }),
    })
    expect(res.status).toBe(409)
  })

  it('mengembalikan 422 saat RAB terkunci (BusinessRuleError)', async () => {
    mockGetTenantAuthContext.mockResolvedValue({
      tenant: { id: 't1', slug: 'bangunjaya', status: 'aktif' },
      session: { userId: 'u1', email: 'admin@bangunjaya.test' },
    })
    mockAssertModuleAccess.mockResolvedValue(undefined)
    mockWithTenant.mockRejectedValue(
      new BusinessRuleError('RAB sudah disetujui dan terkunci. Buat Revisi RAB untuk mengubahnya.')
    )

    const res = await executeTenantMutation({
      moduleSlug: 'rab-estimasi-biaya',
      action: 'edit',
      schema,
      rawBody: { nama: 'RAB-1' },
      handler: async () => ({ ok: true }),
    })
    expect(res.status).toBe(422)
  })
})
