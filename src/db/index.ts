import { drizzle } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import * as controlSchema from './control/schema'

const connectionString =
  process.env.DATABASE_URL ?? 'postgresql://krevia:krevia_secret@localhost:5432/krevia_erp'

const globalForPg = globalThis as unknown as {
  kreviaPool?: Pool
}

export const pool =
  globalForPg.kreviaPool ??
  new Pool({
    connectionString,
    max: 15,
  })

if (process.env.NODE_ENV !== 'production') {
  globalForPg.kreviaPool = pool
}

/** Koneksi Drizzle untuk control plane (schema public) */
export const db = drizzle(pool, { schema: controlSchema })
export type ControlDb = typeof db
