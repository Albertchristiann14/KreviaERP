import { eq } from 'drizzle-orm'
import { db, pool } from '../index'
import { tenants } from '../control/schema'
import { withTenant } from '../tenant-context'
import {
  accountMappings,
  accountingPeriods,
  cashBankAccounts,
  chartOfAccounts,
  journalEntries,
  tenantUsers,
} from '../tenant/schema'
import {
  CONSTRUCTION_COA_TEMPLATE,
  DEFAULT_ACCOUNT_MAPPING_DEFS,
} from '../../lib/finance-coa'
import { createAndPostJournal } from '../../lib/journal-engine'
import { processOutboxQueue } from '../../lib/outbox-consumer'

async function seedFase4Sample() {
  console.log('Menjalankan seed contoh Finance Fase 4 untuk tenant bangunjaya...')

  const [tenant] = await db.select().from(tenants).where(eq(tenants.slug, 'bangunjaya')).limit(1)
  if (!tenant) {
    console.log('Tenant seed bangunjaya tidak ditemukan.')
    return
  }

  await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb, client) => {
    const [admin] = await tdb
      .select()
      .from(tenantUsers)
      .where(eq(tenantUsers.email, 'admin@bangunjaya.test'))
      .limit(1)
    if (!admin) return

    // 1. Install COA template & Account Mappings
    const codeToId = new Map<string, string>()
    for (const item of CONSTRUCTION_COA_TEMPLATE) {
      const parentId = item.parentKode ? codeToId.get(item.parentKode) ?? null : null
      const [existing] = await tdb
        .select()
        .from(chartOfAccounts)
        .where(eq(chartOfAccounts.kode, item.kode))
        .limit(1)
      if (existing) {
        codeToId.set(item.kode, existing.id)
      } else {
        const [created] = await tdb
          .insert(chartOfAccounts)
          .values({
            kode: item.kode,
            nama: item.nama,
            parentId,
            kategori: item.kategori,
            normalBalance: item.normalBalance,
            isHeader: item.isHeader,
            isSample: true,
            createdBy: admin.id,
          })
          .returning()
        codeToId.set(item.kode, created.id)
      }
    }

    for (const def of DEFAULT_ACCOUNT_MAPPING_DEFS) {
      const accountId = codeToId.get(def.defaultCoaCode) ?? null
      await tdb
        .insert(accountMappings)
        .values({ mappingKey: def.mappingKey, label: def.label, accountId })
        .onConflictDoNothing()
    }

    // 2. Periode Akuntansi 2026
    for (let m = 1; m <= 12; m++) {
      await tdb
        .insert(accountingPeriods)
        .values({
          tahun: 2026,
          bulan: m,
          nama: `Bulan ${m} 2026`,
          startDate: new Date(Date.UTC(2026, m - 1, 1)),
          endDate: new Date(Date.UTC(2026, m, 0, 23, 59, 59)),
          status: 'terbuka',
        })
        .onConflictDoNothing()
    }

    // 3. Rekening Kas & Bank Contoh
    const bankCoa = codeToId.get('1-1110')
    const kasCoa = codeToId.get('1-1100')
    if (bankCoa) {
      await tdb
        .insert(cashBankAccounts)
        .values({
          kode: 'BNK-CTH-BCA',
          nama: 'Bank BCA Operasional [Contoh]',
          tipe: 'bank',
          bankName: 'BCA',
          accountNumber: '8800123456',
          coaAccountId: bankCoa,
          isSample: true,
          createdBy: admin.id,
        })
        .onConflictDoNothing()
    }
    if (kasCoa) {
      await tdb
        .insert(cashBankAccounts)
        .values({
          kode: 'KAS-CTH-PRJ',
          nama: 'Kas Kecil Proyek [Contoh]',
          tipe: 'kas_kecil',
          coaAccountId: kasCoa,
          isSample: true,
          createdBy: admin.id,
        })
        .onConflictDoNothing()
    }

    // 4. Jurnal Saldo Awal Contoh (idempotent)
    const modalCoa = codeToId.get('3-1100')
    if (bankCoa && modalCoa) {
      const existingOb = await tdb
        .select()
        .from(journalEntries)
        .where(eq(journalEntries.sourceDocNumber, 'SA-CTH-2026'))
      if (existingOb.length === 0) {
        await createAndPostJournal(tdb, client, {
          tanggal: new Date('2026-01-02T00:00:00Z'),
          sourceDocType: 'opening_balance',
          sourceDocId: 'SA-CTH-2026',
          sourceDocNumber: 'SA-CTH-2026',
          journalType: 'manual',
          deskripsi: 'Saldo Awal Modal & Bank [Contoh]',
          lines: [
            { accountId: bankCoa, debit: '1500000000.00', kredit: '0.00' },
            { accountId: modalCoa, debit: '0.00', kredit: '1500000000.00' },
          ],
          actorId: admin.id,
          actorEmail: admin.email,
          isSample: true,
        })
      }
    }

    // 5. Proses outbox Fase 3 menjadi jurnal otomatis
    const outboxRes = await processOutboxQueue(tdb, client, {
      mode: 'pending',
      actor: { userId: admin.id, email: admin.email },
    })
    console.log('Outbox diproses:', outboxRes)
  })

  console.log('Seed contoh Finance Fase 4 selesai.')
}

seedFase4Sample()
  .catch((err) => {
    console.error('Seed contoh Fase 4 gagal:', err)
    process.exit(1)
  })
  .finally(async () => {
    await pool.end()
  })
