import {
  bigint,
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core'

/* -------------------------------------------------------------------------- */
/*  Migrasi per Schema Tenant                                                 */
/* -------------------------------------------------------------------------- */

export const tenantSchemaMigrations = pgTable('schema_migrations', {
  version: text('version').primaryKey(),
  appliedAt: timestamp('applied_at', { withTimezone: true }).notNull().defaultNow(),
})

/* -------------------------------------------------------------------------- */
/*  Pengguna, Role, & Izin                                                    */
/* -------------------------------------------------------------------------- */

export const tenantUsers = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  nama: text('nama').notNull(),
  email: text('email').notNull().unique(),
  username: text('username'),
  telepon: text('telepon'),
  jabatan: text('jabatan'),
  passwordHash: text('password_hash').notNull(),
  /** aktif | menunggu_persetujuan | nonaktif */
  status: text('status').notNull().default('aktif'),
  mustChangePassword: boolean('must_change_password').notNull().default(false),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  dibuatPada: timestamp('dibuat_pada', { withTimezone: true }).notNull().defaultNow(),
})

export const tenantRoles = pgTable('roles', {
  id: serial('id').primaryKey(),
  kode: text('kode').notNull().unique(),
  nama: text('nama').notNull(),
  deskripsi: text('deskripsi'),
  isSystem: boolean('is_system').notNull().default(true),
})

export const tenantPermissions = pgTable('permissions', {
  id: serial('id').primaryKey(),
  roleId: integer('role_id')
    .notNull()
    .references(() => tenantRoles.id, { onDelete: 'cascade' }),
  /** '*' untuk akses semua modul, atau slug modul tertentu */
  moduleSlug: text('module_slug').notNull(),
  canView: boolean('can_view').notNull().default(true),
  canCreate: boolean('can_create').notNull().default(false),
  canEdit: boolean('can_edit').notNull().default(false),
  canDelete: boolean('can_delete').notNull().default(false),
  canApprove: boolean('can_approve').notNull().default(false),
  canExport: boolean('can_export').notNull().default(false),
})

export const tenantUserRoles = pgTable(
  'user_roles',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => tenantUsers.id, { onDelete: 'cascade' }),
    roleId: integer('role_id')
      .notNull()
      .references(() => tenantRoles.id, { onDelete: 'cascade' }),
  },
  (table) => [primaryKey({ columns: [table.userId, table.roleId] })],
)

export const tenantUserInvitations = pgTable('user_invitations', {
  id: uuid('id').defaultRandom().primaryKey(),
  email: text('email').notNull(),
  nama: text('nama').notNull(),
  jabatan: text('jabatan'),
  roleId: integer('role_id').references(() => tenantRoles.id, { onDelete: 'set null' }),
  token: text('token').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const tenantLoginHistory = pgTable('login_history', {
  id: serial('id').primaryKey(),
  userId: uuid('user_id').references(() => tenantUsers.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  loggedInAt: timestamp('logged_in_at', { withTimezone: true }).notNull().defaultNow(),
})

/* -------------------------------------------------------------------------- */
/*  Pengaturan Tenant, Penomoran, Audit Trail, Lampiran, Notifikasi           */
/* -------------------------------------------------------------------------- */

export const tenantSettings = pgTable('tenant_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export interface PrintConfig {
  preset: 'ringkas' | 'rinci'
  showCode: boolean
  showUnit: boolean
  showVolume: boolean
  showUnitPrice: boolean
  showAnalysisBreakdown: boolean
  showTerbilang: boolean
  showPageNumbers: boolean
  showLetterhead: boolean
  signersOrder: string[]
}

export interface RabConfig {
  defaultOverheadPercent: string
  defaultProfitPercent: string
  defaultPpnPercent: string
  roundingMode: 'none' | 'hundred' | 'thousand'
  sectionOrder: string[]
}

export const tenantProfiles = pgTable('tenant_profiles', {
  id: uuid('id').defaultRandom().primaryKey(),
  companyName: text('company_name').notNull(),
  companyCode: text('company_code').notNull().default('KRV'),
  npwp: text('npwp'),
  address: text('address'),
  phone: text('phone'),
  email: text('email'),
  logoUrl: text('logo_url'),
  currency: text('currency').notNull().default('IDR'),
  fiscalYearStart: integer('fiscal_year_start').notNull().default(1),
  printConfig: jsonb('print_config').$type<PrintConfig>().notNull(),
  rabConfig: jsonb('rab_config').$type<RabConfig>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})

export const documentSequences = pgTable('document_sequences', {
  id: uuid('id').defaultRandom().primaryKey(),
  docType: text('doc_type').notNull().unique(),
  prefix: text('prefix').notNull(),
  format: text('format').notNull().default('{KODE}/{PERUSAHAAN}/{TAHUN}/{BULAN}/{URUT:4}'),
  resetPeriod: text('reset_period').notNull().default('monthly'),
  currentYear: integer('current_year').notNull().default(2026),
  currentMonth: integer('current_month').notNull().default(1),
  lastNumber: integer('last_number').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const auditTrails = pgTable('audit_trails', {
  id: uuid('id').defaultRandom().primaryKey(),
  tableName: text('table_name').notNull(),
  recordId: text('record_id').notNull(),
  action: text('action').notNull(),
  actorId: uuid('actor_id'),
  actorEmail: text('actor_email').notNull(),
  oldValues: jsonb('old_values').$type<Record<string, unknown> | null>(),
  newValues: jsonb('new_values').$type<Record<string, unknown> | null>(),
  changedFields: jsonb('changed_fields').$type<string[]>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const attachments = pgTable('attachments', {
  id: uuid('id').defaultRandom().primaryKey(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: bigint('size_bytes', { mode: 'number' }).notNull(),
  storageKey: text('storage_key').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const tenantNotifications = pgTable('notifications', {
  id: serial('id').primaryKey(),
  userId: uuid('user_id').references(() => tenantUsers.id, { onDelete: 'cascade' }),
  judul: text('judul').notNull(),
  pesan: text('pesan').notNull(),
  tautan: text('tautan'),
  dibaca: boolean('dibaca').notNull().default(false),
  dibuatPada: timestamp('dibuat_pada', { withTimezone: true }).notNull().defaultNow(),
})

export const tenantAuditLogs = pgTable('audit_logs_tenant', {
  id: serial('id').primaryKey(),
  actorEmail: text('actor_email').notNull(),
  aksi: text('aksi').notNull(),
  detail: text('detail').notNull(),
  waktu: timestamp('waktu', { withTimezone: true }).notNull().defaultNow(),
})

export const tenantDummyRecords = pgTable('dummy_module_records', {
  id: serial('id').primaryKey(),
  moduleSlug: text('module_slug').notNull(),
  judul: text('judul').notNull(),
  referensi: text('referensi').notNull(),
  status: text('status').notNull().default('Aktif'),
  nilai: text('nilai'),
  dibuatPada: timestamp('dibuat_pada', { withTimezone: true }).notNull().defaultNow(),
})

/* -------------------------------------------------------------------------- */
/*  Approval Engine & Akses Per Proyek                                        */
/* -------------------------------------------------------------------------- */

export const approvalFlows = pgTable('approval_flows', {
  id: uuid('id').defaultRandom().primaryKey(),
  docType: text('doc_type').notNull().unique(),
  nama: text('nama').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const approvalFlowSteps = pgTable('approval_flow_steps', {
  id: uuid('id').defaultRandom().primaryKey(),
  flowId: uuid('flow_id')
    .notNull()
    .references(() => approvalFlows.id, { onDelete: 'cascade' }),
  stepOrder: integer('step_order').notNull(),
  /** 'role' | 'user' */
  approverType: text('approver_type').notNull().default('role'),
  roleId: integer('role_id').references(() => tenantRoles.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').references(() => tenantUsers.id, { onDelete: 'cascade' }),
  minAmount: numeric('min_amount', { precision: 20, scale: 2 }).notNull().default('0.00'),
  maxAmount: numeric('max_amount', { precision: 20, scale: 2 }),
})

export const approvalDelegations = pgTable('approval_delegations', {
  id: uuid('id').defaultRandom().primaryKey(),
  delegatorId: uuid('delegator_id')
    .notNull()
    .references(() => tenantUsers.id, { onDelete: 'cascade' }),
  delegateId: uuid('delegate_id')
    .notNull()
    .references(() => tenantUsers.id, { onDelete: 'cascade' }),
  startDate: timestamp('start_date', { withTimezone: true }).notNull(),
  endDate: timestamp('end_date', { withTimezone: true }).notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const approvalRequests = pgTable('approval_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  flowId: uuid('flow_id').references(() => approvalFlows.id, { onDelete: 'set null' }),
  docType: text('doc_type').notNull(),
  entityId: text('entity_id').notNull(),
  docNumber: text('doc_number').notNull(),
  title: text('title').notNull(),
  amount: numeric('amount', { precision: 20, scale: 2 }).notNull().default('0.00'),
  currentStep: integer('current_step').notNull().default(1),
  /** menunggu | disetujui | ditolak | dikembalikan */
  status: text('status').notNull().default('menunggu'),
  requestedBy: uuid('requested_by').references(() => tenantUsers.id, { onDelete: 'set null' }),
  requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp('completed_at', { withTimezone: true }),
})

export const approvalActions = pgTable('approval_actions', {
  id: uuid('id').defaultRandom().primaryKey(),
  requestId: uuid('request_id')
    .notNull()
    .references(() => approvalRequests.id, { onDelete: 'cascade' }),
  stepOrder: integer('step_order').notNull(),
  actorId: uuid('actor_id').references(() => tenantUsers.id, { onDelete: 'set null' }),
  actorEmail: text('actor_email').notNull(),
  /** setuju | tolak | kembalikan */
  action: text('action').notNull(),
  comment: text('comment'),
  actedAt: timestamp('acted_at', { withTimezone: true }).notNull().defaultNow(),
})

export const projectUserAccess = pgTable(
  'project_user_access',
  {
    projectId: uuid('project_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => tenantUsers.id, { onDelete: 'cascade' }),
    roleLabel: text('role_label').notNull().default('Anggota Proyek'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.userId] })],
)

/* -------------------------------------------------------------------------- */
/*  Master Data Management (Fase 2)                                           */
/* -------------------------------------------------------------------------- */

export const masterBranches = pgTable('master_branches', {
  id: uuid('id').defaultRandom().primaryKey(),
  kode: text('kode').notNull().unique(),
  nama: text('nama').notNull(),
  alamat: text('alamat'),
  telepon: text('telepon'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const masterDepartments = pgTable('master_departments', {
  id: uuid('id').defaultRandom().primaryKey(),
  kode: text('kode').notNull().unique(),
  nama: text('nama').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const masterPositions = pgTable('master_positions', {
  id: uuid('id').defaultRandom().primaryKey(),
  kode: text('kode').notNull().unique(),
  nama: text('nama').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const masterCustomers = pgTable('master_customers', {
  id: uuid('id').defaultRandom().primaryKey(),
  kode: text('kode').notNull().unique(),
  nama: text('nama').notNull(),
  npwp: text('npwp'),
  alamat: text('alamat'),
  pic: text('pic'),
  telepon: text('telepon'),
  terminBayarHari: integer('termin_bayar_hari').notNull().default(30),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const masterVendors = pgTable('master_vendors', {
  id: uuid('id').defaultRandom().primaryKey(),
  kode: text('kode').notNull().unique(),
  nama: text('nama').notNull(),
  kategori: text('kategori').notNull().default('Supplier'),
  npwp: text('npwp'),
  bankName: text('bank_name'),
  bankAccount: text('bank_account'),
  legalDocNumber: text('legal_doc_number'),
  legalDocExpiresAt: timestamp('legal_doc_expires_at', { withTimezone: true }),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const masterUnits = pgTable('master_units', {
  id: uuid('id').defaultRandom().primaryKey(),
  kode: text('kode').notNull().unique(),
  nama: text('nama').notNull(),
  baseUnitCode: text('base_unit_code'),
  conversionFactor: numeric('conversion_factor', { precision: 20, scale: 4 })
    .notNull()
    .default('1.0000'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const masterMaterials = pgTable('master_materials', {
  id: uuid('id').defaultRandom().primaryKey(),
  kode: text('kode').notNull().unique(),
  nama: text('nama').notNull(),
  kategori: text('kategori').notNull().default('Material'),
  baseUnit: text('base_unit').notNull().default('Unit'),
  conversionUnit: text('conversion_unit'),
  conversionFactor: numeric('conversion_factor', { precision: 20, scale: 4 })
    .notNull()
    .default('1.0000'),
  specification: text('specification'),
  refPrice: numeric('ref_price', { precision: 20, scale: 2 }).notNull().default('0.00'),
  minStock: numeric('min_stock', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const masterCostCategories = pgTable('master_cost_categories', {
  id: uuid('id').defaultRandom().primaryKey(),
  kode: text('kode').notNull().unique(),
  nama: text('nama').notNull(),
  /** material | upah | alat | subkon | overhead */
  jenis: text('jenis').notNull().default('material'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const masterTaxes = pgTable('master_taxes', {
  id: uuid('id').defaultRandom().primaryKey(),
  kode: text('kode').notNull().unique(),
  nama: text('nama').notNull(),
  /** PPN | PPh */
  jenis: text('jenis').notNull().default('PPN'),
  ratePercent: numeric('rate_percent', { precision: 10, scale: 4 }).notNull().default('11.0000'),
  isDefault: boolean('is_default').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const masterBankAccounts = pgTable('master_bank_accounts', {
  id: uuid('id').defaultRandom().primaryKey(),
  kode: text('kode').notNull().unique(),
  bankName: text('bank_name').notNull(),
  accountNumber: text('account_number').notNull(),
  accountHolder: text('account_holder').notNull(),
  currency: text('currency').notNull().default('IDR'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

/* -------------------------------------------------------------------------- */
/*  Project Management (Fase 2)                                               */
/* -------------------------------------------------------------------------- */

export const projects = pgTable('projects', {
  id: uuid('id').defaultRandom().primaryKey(),
  kode: text('kode').notNull().unique(),
  nama: text('nama').notNull(),
  ownerId: uuid('owner_id').references(() => masterCustomers.id, { onDelete: 'set null' }),
  lokasi: text('lokasi').notNull(),
  jenis: text('jenis').notNull().default('Gedung'),
  nilaiKontrak: numeric('nilai_kontrak', { precision: 20, scale: 2 }).notNull().default('0.00'),
  tanggalMulai: timestamp('tanggal_mulai', { withTimezone: true }).notNull(),
  tanggalSelesai: timestamp('tanggal_selesai', { withTimezone: true }).notNull(),
  masaPemeliharaanHari: integer('masa_pemeliharaan_hari').notNull().default(180),
  retensiPercent: numeric('retensi_percent', { precision: 10, scale: 4 }).notNull().default('5.0000'),
  uangMukaPercent: numeric('uang_muka_percent', { precision: 10, scale: 4 }).notNull().default('15.0000'),
  ppnPercent: numeric('ppn_percent', { precision: 10, scale: 4 }).notNull().default('11.0000'),
  pmUserId: uuid('pm_user_id').references(() => tenantUsers.id, { onDelete: 'set null' }),
  /** persiapan | berjalan | selesai | serah_terima | pemeliharaan | ditutup */
  status: text('status').notNull().default('persiapan'),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const wbsItems = pgTable('wbs_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  parentId: uuid('parent_id'),
  kodeWbs: text('kode_wbs').notNull(),
  nama: text('nama').notNull(),
  bobotPercent: numeric('bobot_percent', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  tanggalMulaiRencana: timestamp('tanggal_mulai_rencana', { withTimezone: true }).notNull(),
  tanggalSelesaiRencana: timestamp('tanggal_selesai_rencana', { withTimezone: true }).notNull(),
  baselineMulai: timestamp('baseline_mulai', { withTimezone: true }),
  baselineSelesai: timestamp('baseline_selesai', { withTimezone: true }),
  dependensiId: uuid('dependensi_id'),
  picUserId: uuid('pic_user_id').references(() => tenantUsers.id, { onDelete: 'set null' }),
  urutan: integer('urutan').notNull().default(0),
  progresAktual: numeric('progres_aktual', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})

export const projectProgressEntries = pgTable('project_progress_entries', {
  id: uuid('id').defaultRandom().primaryKey(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  wbsItemId: uuid('wbs_item_id')
    .notNull()
    .references(() => wbsItems.id, { onDelete: 'cascade' }),
  periodeLabel: text('periode_label').notNull(),
  tanggalPeriode: timestamp('tanggal_periode', { withTimezone: true }).notNull(),
  progresRencana: numeric('progres_rencana', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  progresAktual: numeric('progres_aktual', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  /** draft | diajukan | disetujui | ditolak */
  status: text('status').notNull().default('draft'),
  catatan: text('catatan'),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})

export const projectMilestones = pgTable('project_milestones', {
  id: uuid('id').defaultRandom().primaryKey(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  nama: text('nama').notNull(),
  targetTanggal: timestamp('target_tanggal', { withTimezone: true }).notNull(),
  aktualTanggal: timestamp('aktual_tanggal', { withTimezone: true }),
  /** rencana | tercapai | terlambat */
  status: text('status').notNull().default('rencana'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

/* -------------------------------------------------------------------------- */
/*  RAB & Estimasi Biaya (Fase 2)                                             */
/* -------------------------------------------------------------------------- */

export const masterBasicPrices = pgTable('master_basic_prices', {
  id: uuid('id').defaultRandom().primaryKey(),
  kode: text('kode').notNull().unique(),
  nama: text('nama').notNull(),
  /** material | upah | alat | subkon */
  kategori: text('kategori').notNull().default('material'),
  satuan: text('satuan').notNull(),
  harga: numeric('harga', { precision: 20, scale: 2 }).notNull().default('0.00'),
  periodeBerlaku: text('periode_berlaku').notNull().default('2026-Q4'),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const basicPriceHistories = pgTable('basic_price_histories', {
  id: serial('id').primaryKey(),
  basicPriceId: uuid('basic_price_id')
    .notNull()
    .references(() => masterBasicPrices.id, { onDelete: 'cascade' }),
  hargaLama: numeric('harga_lama', { precision: 20, scale: 2 }).notNull(),
  hargaBaru: numeric('harga_baru', { precision: 20, scale: 2 }).notNull(),
  diubahPada: timestamp('diubah_pada', { withTimezone: true }).notNull().defaultNow(),
  diubahOleh: text('diubah_oleh').notNull(),
})

export const ahspItems = pgTable('ahsp_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  kode: text('kode').notNull().unique(),
  uraian: text('uraian').notNull(),
  satuan: text('satuan').notNull(),
  sumberReferensi: text('sumber_referensi').notNull().default('Internal'),
  tahun: integer('tahun').notNull().default(2026),
  isVerified: boolean('is_verified').notNull().default(false),
  isSample: boolean('is_sample').notNull().default(false),
  verifiedBy: text('verified_by'),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  totalHarga: numeric('total_harga', { precision: 20, scale: 2 }).notNull().default('0.00'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const ahspComponents = pgTable('ahsp_components', {
  id: uuid('id').defaultRandom().primaryKey(),
  ahspId: uuid('ahsp_id')
    .notNull()
    .references(() => ahspItems.id, { onDelete: 'cascade' }),
  basicPriceId: uuid('basic_price_id').references(() => masterBasicPrices.id, {
    onDelete: 'set null',
  }),
  /** material | upah | alat | subkon */
  kategori: text('kategori').notNull().default('material'),
  uraian: text('uraian').notNull(),
  satuan: text('satuan').notNull(),
  koefisien: numeric('koefisien', { precision: 20, scale: 4 }).notNull().default('1.0000'),
  hargaDasar: numeric('harga_dasar', { precision: 20, scale: 2 }).notNull().default('0.00'),
  subtotal: numeric('subtotal', { precision: 20, scale: 2 }).notNull().default('0.00'),
})

export const rabDocuments = pgTable('rab_documents', {
  id: uuid('id').defaultRandom().primaryKey(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  nomor: text('nomor').notNull().unique(),
  judul: text('judul').notNull(),
  versionNumber: integer('version_number').notNull().default(1),
  /** draft | diajukan | disetujui | ditolak | dikembalikan */
  status: text('status').notNull().default('draft'),
  isActiveBudget: boolean('is_active_budget').notNull().default(false),
  overheadPercent: numeric('overhead_percent', { precision: 10, scale: 4 })
    .notNull()
    .default('10.0000'),
  profitPercent: numeric('profit_percent', { precision: 10, scale: 4 })
    .notNull()
    .default('5.0000'),
  ppnPercent: numeric('ppn_percent', { precision: 10, scale: 4 }).notNull().default('11.0000'),
  roundingMode: text('rounding_mode').notNull().default('thousand'),
  subtotalLangsung: numeric('subtotal_langsung', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  nilaiOverheadProfit: numeric('nilai_overhead_profit', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  nilaiPpn: numeric('nilai_ppn', { precision: 20, scale: 2 }).notNull().default('0.00'),
  grandTotal: numeric('grand_total', { precision: 20, scale: 2 }).notNull().default('0.00'),
  revisionReason: text('revision_reason'),
  version: integer('version').notNull().default(1),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})

export const rabItems = pgTable('rab_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  rabId: uuid('rab_id')
    .notNull()
    .references(() => rabDocuments.id, { onDelete: 'cascade' }),
  wbsItemId: uuid('wbs_item_id').references(() => wbsItems.id, { onDelete: 'set null' }),
  sectionTitle: text('section_title'),
  kode: text('kode').notNull(),
  uraian: text('uraian').notNull(),
  satuan: text('satuan').notNull().default('-'),
  kategoriBiaya: text('kategori_biaya').notNull().default('material'),
  ahspId: uuid('ahsp_id').references(() => ahspItems.id, { onDelete: 'set null' }),
  volume: numeric('volume', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  hargaSatuan: numeric('harga_satuan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  jumlah: numeric('jumlah', { precision: 20, scale: 2 }).notNull().default('0.00'),
  bobotPercent: numeric('bobot_percent', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  isSectionHeader: boolean('is_section_header').notNull().default(false),
  urutan: integer('urutan').notNull().default(0),
})

export const importMappingTemplates = pgTable('import_mapping_templates', {
  id: uuid('id').defaultRandom().primaryKey(),
  nama: text('nama').notNull(),
  /** boq_rab | ahsp */
  targetType: text('target_type').notNull(),
  mappingJson: jsonb('mapping_json').$type<Record<string, string>>().notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})
