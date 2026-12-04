import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import type { Pool, PoolClient } from 'pg'
import { pool } from './index'
import { tenants } from './control/schema'
import { TENANT_MIGRATIONS } from './tenant/ddl'
import * as tenantSchema from './tenant/schema'

const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/

export type TenantDb = NodePgDatabase<typeof tenantSchema>

export interface TenantRef {
  id?: string
  slug: string
}

export function validateTenantSlug(slug: string): string {
  const normalized = slug.trim().toLowerCase()
  if (!SLUG_REGEX.test(normalized)) {
    throw new Error(
      `Slug tenant tidak valid: "${slug}". Hanya boleh huruf kecil, angka, dan tanda hubung (3-40 karakter).`,
    )
  }
  return normalized
}

export function getTenantSchemaName(slug: string): string {
  const valid = validateTenantSlug(slug)
  return `tenant_${valid.replace(/-/g, '_')}`
}

export function getTenantConnection(_tenant: TenantRef): Pool {
  return pool
}

/**
 * Menjalankan operasi database di dalam transaksi terisolasi pada schema tenant_<slug>.
 * SEMUA query data tenant WAJIB melalui helper ini.
 */
export async function withTenant<T>(
  tenant: TenantRef | string,
  fn: (db: TenantDb, client: PoolClient) => Promise<T>,
): Promise<T> {
  const ref: TenantRef = typeof tenant === 'string' ? { slug: tenant } : tenant
  const schemaName = getTenantSchemaName(ref.slug)
  const conn = getTenantConnection(ref)
  const client = await conn.connect()

  try {
    await client.query('BEGIN')
    await client.query(`SET LOCAL search_path TO "${schemaName}", public`)
    const tenantDb = drizzle(client, { schema: tenantSchema })
    const result = await fn(tenantDb, client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

/**
 * Membuat schema PostgreSQL baru untuk tenant dan menjalankan migrasi berversi
 * yang dicatat pada tabel schema_migrations di dalam schema tenant.
 */
export async function createTenantSchema(slug: string): Promise<string> {
  const schemaName = getTenantSchemaName(slug)
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(`CREATE SCHEMA IF NOT EXISTS "${schemaName}"`)
    await client.query(`SET LOCAL search_path TO "${schemaName}", public`)

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `)

    const appliedRes = await client.query<{ version: string }>(
      'SELECT version FROM schema_migrations',
    )
    const applied = new Set(appliedRes.rows.map((r) => r.version))

    for (const migration of TENANT_MIGRATIONS) {
      if (applied.has(migration.version)) continue
      await client.query(migration.sql)
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [
        migration.version,
      ])
    }

    await client.query('COMMIT')
    return schemaName
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}

/**
 * Menjalankan migrasi DDL tenant ke seluruh schema tenant yang terdaftar di public.tenants.
 */
export async function migrateAllTenants(): Promise<string[]> {
  const db = drizzle(pool)
  const allTenants = await db.select({ slug: tenants.slug }).from(tenants)
  const migrated: string[] = []

  for (const row of allTenants) {
    const schemaName = await createTenantSchema(row.slug)
    migrated.push(schemaName)
  }

  return migrated
}
