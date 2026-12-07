import assert from 'node:assert/strict'
import { eq, sql } from 'drizzle-orm'
import { db, pool } from '../db'
import { tenants } from '../db/control/schema'
import { withTenant } from '../db/tenant-context'
import {
  accountingOutbox,
  accountingPeriods,
  chartOfAccounts,
  journalEntries,
  tenantUsers,
} from '../db/tenant/schema'
import { ReadOnlyTenantError, assertModuleAccess } from '../lib/access'
import { createAndPostJournal } from '../lib/journal-engine'
import { BusinessRuleError } from '../lib/mutate'
import { processSingleOutboxEvent } from '../lib/outbox-consumer'

async function runFase4Integration() {
  console.log('Menjalankan integration test Fase 4...')

  const [tenantA] = await db.select().from(tenants).where(eq(tenants.slug, 'bangunjaya')).limit(1)
  const [tenantB] = await db.select().from(tenants).where(eq(tenants.slug, 'nusamarga')).limit(1)
  assert.ok(tenantA && tenantB, 'Tenant seed bangunjaya & nusamarga wajib ada.')

  const [adminA] = await withTenant(tenantA.slug, async (tdb) =>
    tdb.select().from(tenantUsers).where(eq(tenantUsers.email, 'admin@bangunjaya.test')).limit(1)
  )
  assert.ok(adminA, 'User admin@bangunjaya.test wajib ada.')

  const { posted, acc1, acc2 } = await withTenant(tenantA.slug, async (tdb, client) => {
    // Pastikan minimal ada 2 akun posting untuk uji jurnal
    const [acc1] = await tdb
      .insert(chartOfAccounts)
      .values({
        kode: '1-9901',
        nama: 'Kas Uji Fase 4',
        kategori: 'aset',
        normalBalance: 'debit',
        isHeader: false,
      })
      .onConflictDoUpdate({ target: chartOfAccounts.kode, set: { isActive: true } })
      .returning()

    const [acc2] = await tdb
      .insert(chartOfAccounts)
      .values({
        kode: '3-9901',
        nama: 'Modal Uji Fase 4',
        kategori: 'ekuitas',
        normalBalance: 'kredit',
        isHeader: false,
      })
      .onConflictDoUpdate({ target: chartOfAccounts.kode, set: { isActive: true } })
      .returning()

    // 1. Uji posting jurnal & trigger DB immutability (UPDATE/DELETE langsung ditolak)
    const now = new Date()
    const curYear = now.getUTCFullYear()
    const curMonth = now.getUTCMonth() + 1
    await tdb
      .insert(accountingPeriods)
      .values({
        tahun: curYear,
        bulan: curMonth,
        nama: `Bulan ${curMonth} ${curYear}`,
        startDate: new Date(Date.UTC(curYear, curMonth - 1, 1)),
        endDate: new Date(Date.UTC(curYear, curMonth, 0, 23, 59, 59)),
        status: 'terbuka',
      })
      .onConflictDoNothing()

    const posted = await createAndPostJournal(tdb, client, {
      tanggal: now,
      sourceDocType: 'test_fase4',
      sourceDocId: `T4-${Date.now()}`,
      sourceDocNumber: 'T4-001',
      journalType: 'manual',
      deskripsi: 'Uji Immutability DB Trigger',
      lines: [
        { accountId: acc1.id, debit: '1000000.00', kredit: '0.00' },
        { accountId: acc2.id, debit: '0.00', kredit: '1000000.00' },
      ],
      actorId: adminA.id,
      actorEmail: adminA.email,
    })

    return { posted, acc1, acc2 }
  })

  await assert.rejects(
    () =>
      withTenant(tenantA.slug, async (_tdb, client) => {
        await client.query(`DELETE FROM journal_entries WHERE id = $1`, [posted.id])
      }),
    /immutable/i
  )
  await assert.rejects(
    () =>
      withTenant(tenantA.slug, async (_tdb, client) => {
        await client.query(`UPDATE journal_entries SET total_debit = 999 WHERE id = $1`, [
          posted.id,
        ])
      }),
    /immutable/i
  )
  console.log('✓ (1) Trigger DB menolak UPDATE/DELETE langsung pada jurnal terposting.')

  // 2. Uji posting ke periode tertutup ditolak
  await withTenant(tenantA.slug, async (tdb) => {
    await tdb
      .insert(accountingPeriods)
      .values({
        tahun: 2025,
        bulan: 1,
        nama: 'Januari 2025',
        startDate: new Date('2025-01-01T00:00:00Z'),
        endDate: new Date('2025-01-31T23:59:59Z'),
        status: 'tertutup',
      })
      .onConflictDoUpdate({
        target: [accountingPeriods.tahun, accountingPeriods.bulan],
        set: { status: 'tertutup' },
      })
  })

  await assert.rejects(
    () =>
      withTenant(tenantA.slug, async (tdb, client) =>
        createAndPostJournal(tdb, client, {
          tanggal: new Date('2025-01-15T00:00:00Z'),
          sourceDocType: 'test_closed',
          sourceDocId: 'CLOSED-1',
          sourceDocNumber: 'CLOSED-1',
          journalType: 'manual',
          deskripsi: 'Uji Periode Tertutup',
          lines: [
            { accountId: acc1.id, debit: '1000.00', kredit: '0.00' },
            { accountId: acc2.id, debit: '0.00', kredit: '1000.00' },
          ],
          actorId: adminA.id,
          actorEmail: adminA.email,
        })
      ),
    BusinessRuleError
  )
  console.log('✓ (2) Posting ke periode tertutup ditolak.')

  // 3. Isolasi jurnal lintas tenant
  const leaked = await withTenant(tenantB.slug, async (tdbB) =>
    tdbB.select().from(journalEntries).where(eq(journalEntries.id, posted.id))
  )
  assert.equal(leaked.length, 0, 'Jurnal Tenant A tidak boleh terlihat dari Tenant B.')
  console.log('✓ (3) Isolasi jurnal lintas tenant terverifikasi.')

  // 4. Outbox idempotency (jika diproses dua kali, jurnal hanya terbentuk sekali)
  const [outboxSample] = await withTenant(tenantA.slug, async (tdb) =>
    tdb.select().from(accountingOutbox).where(eq(accountingOutbox.status, 'processed')).limit(1)
  )
  if (outboxSample) {
    const res2 = await withTenant(tenantA.slug, async (tdb, client) =>
      processSingleOutboxEvent(tdb, client, outboxSample.id, {
        userId: adminA.id,
        email: adminA.email,
      })
    )
    assert.equal(res2.status, 'skipped')
    console.log('✓ (4) Outbox idempotent: event terproses di-skip saat retry.')
  }

  // 5. Tenant suspended tidak bisa memposting
  await db.update(tenants).set({ status: 'suspended' }).where(eq(tenants.id, tenantA.id))
  await assert.rejects(
    () => assertModuleAccess(tenantA.id, 'finance', adminA.id, 'create'),
    ReadOnlyTenantError
  )
  await db.update(tenants).set({ status: 'aktif' }).where(eq(tenants.id, tenantA.id))
  console.log('✓ (5) Tenant suspended ditolak saat mutasi Finance.')
}

runFase4Integration()
  .catch((err) => {
    console.error('Integration test Fase 4 gagal:', err)
    process.exit(1)
  })
  .finally(async () => {
    await pool.end()
  })
