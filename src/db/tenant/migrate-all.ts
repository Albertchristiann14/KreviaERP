import { migrateAllTenants } from '../tenant-context'
import { pool } from '../index'

async function main() {
  console.log('Menjalankan migrasi ke seluruh schema tenant...')
  const schemas = await migrateAllTenants()
  console.log(`Selesai migrasi ${schemas.length} schema tenant:`, schemas.join(', '))
}

main()
  .catch((err) => {
    console.error('Gagal migrasi tenant:', err)
    process.exit(1)
  })
  .finally(async () => {
    await pool.end()
  })
