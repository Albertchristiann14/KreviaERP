import {
  boolean,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uuid,
  bigint,
} from 'drizzle-orm/pg-core'

/* -------------------------------------------------------------------------- */
/*  Enums Control Plane (schema: public)                                      */
/* -------------------------------------------------------------------------- */

export const moduleTypeEnum = pgEnum('module_type', ['standar', 'konstruksi'])

export const tenantStatusEnum = pgEnum('tenant_status', [
  'trial',
  'aktif',
  'jatuh_tempo',
  'suspended',
  'dihentikan',
])

export const moduleOverrideSourceEnum = pgEnum('module_override_source', [
  'plan',
  'override',
])

export const invoiceStatusEnum = pgEnum('invoice_status', [
  'draft',
  'terkirim',
  'lunas',
  'jatuh_tempo',
])

/* -------------------------------------------------------------------------- */
/*  Katalog Modul & Fitur                                                     */
/* -------------------------------------------------------------------------- */

export const modules = pgTable('modules', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  nama: text('nama').notNull(),
  kategori: text('kategori').notNull(),
  deskripsi: text('deskripsi').notNull(),
  ikon: text('ikon').notNull(),
  aktifGlobal: boolean('aktif_global').notNull().default(true),
  urutan: integer('urutan').notNull().default(0),
  tipe: moduleTypeEnum('tipe').notNull().default('standar'),
})

export const moduleFeatures = pgTable('module_features', {
  id: serial('id').primaryKey(),
  moduleId: integer('module_id')
    .notNull()
    .references(() => modules.id, { onDelete: 'cascade' }),
  slug: text('slug').notNull(),
  nama: text('nama').notNull(),
  urutan: integer('urutan').notNull().default(0),
})

/* -------------------------------------------------------------------------- */
/*  Paket (Plans)                                                             */
/* -------------------------------------------------------------------------- */

export const plans = pgTable('plans', {
  id: serial('id').primaryKey(),
  kode: text('kode').notNull().unique(),
  nama: text('nama').notNull(),
  hargaBulanan: bigint('harga_bulanan', { mode: 'number' }).notNull(),
  storageGb: integer('storage_gb').notNull(),
  maxUser: integer('max_user').notNull(),
  maxDomain: integer('max_domain').notNull().default(1),
})

export const planModules = pgTable(
  'plan_modules',
  {
    planId: integer('plan_id')
      .notNull()
      .references(() => plans.id, { onDelete: 'cascade' }),
    moduleId: integer('module_id')
      .notNull()
      .references(() => modules.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.planId, table.moduleId] })],
)

/* -------------------------------------------------------------------------- */
/*  Tenants, Domain, & Override Modul                                         */
/* -------------------------------------------------------------------------- */

export const tenants = pgTable('tenants', {
  id: uuid('id').defaultRandom().primaryKey(),
  nama: text('nama').notNull(),
  slug: text('slug').notNull().unique(),
  status: tenantStatusEnum('status').notNull().default('trial'),
  planId: integer('plan_id')
    .notNull()
    .references(() => plans.id),
  storageQuotaGb: integer('storage_quota_gb').notNull().default(10),
  storageUsedMb: integer('storage_used_mb').notNull().default(240),
  maxUser: integer('max_user').notNull().default(10),
  trialBerakhir: timestamp('trial_berakhir', { withTimezone: true }),
  langgananBerakhir: timestamp('langganan_berakhir', { withTimezone: true }),
  gracePeriodHari: integer('grace_period_hari').notNull().default(7),
  jenisUsaha: text('jenis_usaha').notNull().default('Konstruksi Umum'),
  tampilModulUpgrade: boolean('tampil_modul_upgrade').notNull().default(false),
  dibuatPada: timestamp('dibuat_pada', { withTimezone: true }).notNull().defaultNow(),
})

export const tenantDomains = pgTable('tenant_domains', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  domain: text('domain').notNull().unique(),
  isPrimary: boolean('is_primary').notNull().default(false),
  verified: boolean('verified').notNull().default(false),
  sslStatus: text('ssl_status').notNull().default('pending'),
  dibuatPada: timestamp('dibuat_pada', { withTimezone: true }).notNull().defaultNow(),
})

export const tenantModules = pgTable(
  'tenant_modules',
  {
    tenantId: uuid('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    moduleId: integer('module_id')
      .notNull()
      .references(() => modules.id, { onDelete: 'cascade' }),
    enabled: boolean('enabled').notNull().default(true),
    source: moduleOverrideSourceEnum('source').notNull().default('override'),
    catatan: text('catatan'),
  },
  (table) => [primaryKey({ columns: [table.tenantId, table.moduleId] })],
)

/* -------------------------------------------------------------------------- */
/*  Langganan, Tagihan, Console Users, & Audit Logs                           */
/* -------------------------------------------------------------------------- */

export const subscriptions = pgTable('subscriptions', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  planId: integer('plan_id')
    .notNull()
    .references(() => plans.id),
  periodeMulai: timestamp('periode_mulai', { withTimezone: true }).notNull(),
  periodeSelesai: timestamp('periode_selesai', { withTimezone: true }).notNull(),
  status: text('status').notNull().default('aktif'),
})

export const invoices = pgTable('invoices', {
  id: uuid('id').defaultRandom().primaryKey(),
  tenantId: uuid('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  nomor: text('nomor').notNull().unique(),
  jumlah: bigint('jumlah', { mode: 'number' }).notNull(),
  status: invoiceStatusEnum('status').notNull().default('terkirim'),
  jatuhTempo: timestamp('jatuh_tempo', { withTimezone: true }).notNull(),
  dibayarPada: timestamp('dibayar_pada', { withTimezone: true }),
})

export const consoleUsers = pgTable('console_users', {
  id: uuid('id').defaultRandom().primaryKey(),
  nama: text('nama').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull().default('developer'),
})

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actor: text('actor').notNull(),
  tenantId: uuid('tenant_id').references(() => tenants.id, { onDelete: 'set null' }),
  aksi: text('aksi').notNull(),
  detail: text('detail').notNull(),
  waktu: timestamp('waktu', { withTimezone: true }).notNull().defaultNow(),
})
