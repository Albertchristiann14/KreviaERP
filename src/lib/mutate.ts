import { NextResponse } from 'next/server'
import type { PoolClient } from 'pg'
import type { z } from 'zod'
import { withTenant, type TenantDb } from '@/db/tenant-context'
import {
  AccessDeniedError,
  ReadOnlyTenantError,
  assertModuleAccess,
  type ModuleAction,
  type ResolvedTenant,
} from './access'
import { getTenantAuthContext } from './tenant-server'
import type { TenantSession } from './auth'

export class OptimisticLockError extends Error {
  status = 409
  constructor(message = 'Data telah diubah oleh pengguna lain. Muat ulang halaman lalu coba lagi.') {
    super(message)
    this.name = 'OptimisticLockError'
  }
}

export class BusinessRuleError extends Error {
  status = 422
  constructor(message: string) {
    super(message)
    this.name = 'BusinessRuleError'
  }
}

export interface MutationContext<TInput> {
  tenant: ResolvedTenant
  session: TenantSession
  input: TInput
  tdb: TenantDb
  client: PoolClient
}

/**
 * Wrapper wajib untuk seluruh mutasi tenant di server:
 * 1. Cek autentikasi tenant
 * 2. assertModuleAccess (cek aktif_global, paket/override, izin role, status suspended)
 * 3. Validasi payload dengan Zod
 * 4. Transaksi terisolasi schema via withTenant()
 */
export async function executeTenantMutation<TSchema extends z.ZodTypeAny, TResult>(options: {
  moduleSlug: string
  action: ModuleAction
  schema: TSchema
  rawBody: unknown
  handler: (ctx: MutationContext<z.infer<TSchema>>) => Promise<TResult>
}): Promise<NextResponse> {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Sesi tidak valid. Silakan login kembali.' }, { status: 401 })
  }

  try {
    await assertModuleAccess(tenant.id, options.moduleSlug, session.userId, options.action)
  } catch (err) {
    if (err instanceof AccessDeniedError || err instanceof ReadOnlyTenantError) {
      return NextResponse.json({ message: err.message }, { status: 403 })
    }
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const parsed = options.schema.safeParse(options.rawBody)
  if (!parsed.success) {
    return NextResponse.json(
      {
        message: parsed.error.issues[0]?.message ?? 'Validasi input gagal.',
        issues: parsed.error.issues,
      },
      { status: 400 },
    )
  }

  try {
    const result = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb, client) =>
      options.handler({
        tenant,
        session,
        input: parsed.data,
        tdb,
        client,
      }),
    )
    return NextResponse.json(result, { status: 200 })
  } catch (err) {
    if (err instanceof OptimisticLockError) {
      return NextResponse.json({ message: err.message }, { status: 409 })
    }
    if (err instanceof BusinessRuleError) {
      return NextResponse.json({ message: err.message }, { status: 422 })
    }
    console.error('Tenant mutation error:', err)
    return NextResponse.json(
      { message: err instanceof Error ? err.message : 'Terjadi kesalahan pada server.' },
      { status: 500 },
    )
  }
}
