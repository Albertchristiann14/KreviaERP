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
  kategori: text('kategori').notNull().default('Material'),
  npwp: text('npwp'),
  alamat: text('alamat'),
  picNama: text('pic_nama'),
  picTelepon: text('pic_telepon'),
  picEmail: text('pic_email'),
  bankName: text('bank_name'),
  bankAccount: text('bank_account'),
  terminBayarHari: integer('termin_bayar_hari').notNull().default(30),
  /** calon | terverifikasi | aktif | ditangguhkan | blacklist */
  status: text('status').notNull().default('aktif'),
  blacklistReason: text('blacklist_reason'),
  legalDocNumber: text('legal_doc_number'),
  legalDocExpiresAt: timestamp('legal_doc_expires_at', { withTimezone: true }),
  isActive: boolean('is_active').notNull().default(true),
  isSample: boolean('is_sample').notNull().default(false),
  version: integer('version').notNull().default(1),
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
  isStockItem: boolean('is_stock_item').notNull().default(true),
  isSample: boolean('is_sample').notNull().default(false),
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











/* -------------------------------------------------------------------------- */
/*  Vendor Management System (Fase 3)                                         */
/* -------------------------------------------------------------------------- */

export const vendorLegalDocs = pgTable('vendor_legal_docs', {
  id: uuid('id').defaultRandom().primaryKey(),
  vendorId: uuid('vendor_id')
    .notNull()
    .references(() => masterVendors.id, { onDelete: 'cascade' }),
  /** NIB | SIUP | SBU | NPWP | AKTA | SERTIFIKAT | LAINNYA */
  docType: text('doc_type').notNull(),
  docNumber: text('doc_number').notNull(),
  issuedAt: timestamp('issued_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  attachmentId: uuid('attachment_id').references(() => attachments.id, { onDelete: 'set null' }),
  catatan: text('catatan'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})




export const vendorEvaluations = pgTable('vendor_evaluations', {
  id: uuid('id').defaultRandom().primaryKey(),
  vendorId: uuid('vendor_id')
    .notNull()
    .references(() => masterVendors.id, { onDelete: 'cascade' }),
  poId: uuid('po_id'),
  poNumber: text('po_number'),
  periodeLabel: text('periode_label').notNull(),
  skorKualitas: numeric('skor_kualitas', { precision: 5, scale: 2 }).notNull().default('0.00'),
  skorHarga: numeric('skor_harga', { precision: 5, scale: 2 }).notNull().default('0.00'),
  skorKetepatan: numeric('skor_ketepatan', { precision: 5, scale: 2 }).notNull().default('0.00'),
  skorPelayanan: numeric('skor_pelayanan', { precision: 5, scale: 2 }).notNull().default('0.00'),
  bobotKualitas: numeric('bobot_kualitas', { precision: 5, scale: 2 }).notNull().default('30.00'),
  bobotHarga: numeric('bobot_harga', { precision: 5, scale: 2 }).notNull().default('25.00'),
  bobotKetepatan: numeric('bobot_ketepatan', { precision: 5, scale: 2 }).notNull().default('25.00'),
  bobotPelayanan: numeric('bobot_pelayanan', { precision: 5, scale: 2 }).notNull().default('20.00'),
  skorTotal: numeric('skor_total', { precision: 5, scale: 2 }).notNull().default('0.00'),
  catatan: text('catatan'),
  evaluatedBy: uuid('evaluated_by'),
  evaluatedByEmail: text('evaluated_by_email').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

/* -------------------------------------------------------------------------- */
/*  Inventory, Gudang, Stock Movements (Immutable), & Valuasi (Fase 3)        */
/* -------------------------------------------------------------------------- */

export const warehouses = pgTable('warehouses', {
  id: uuid('id').defaultRandom().primaryKey(),
  kode: text('kode').notNull().unique(),
  nama: text('nama').notNull(),
  /** pusat | proyek */
  tipe: text('tipe').notNull().default('pusat'),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  alamat: text('alamat'),
  rakBin: text('rak_bin'),
  isActive: boolean('is_active').notNull().default(true),
  isSample: boolean('is_sample').notNull().default(false),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const warehouseUserAccess = pgTable(
  'warehouse_user_access',
  {
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => warehouses.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => tenantUsers.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.warehouseId, t.userId] })],
)

export const warehouseMinStocks = pgTable('warehouse_min_stocks', {
  id: uuid('id').defaultRandom().primaryKey(),
  warehouseId: uuid('warehouse_id')
    .notNull()
    .references(() => warehouses.id, { onDelete: 'cascade' }),
  materialId: uuid('material_id')
    .notNull()
    .references(() => masterMaterials.id, { onDelete: 'cascade' }),
  minStock: numeric('min_stock', { precision: 20, scale: 4 }).notNull().default('0.0000'),
})

export const stockMovements = pgTable('stock_movements', {
  id: uuid('id').defaultRandom().primaryKey(),
  warehouseId: uuid('warehouse_id')
    .notNull()
    .references(() => warehouses.id, { onDelete: 'restrict' }),
  materialId: uuid('material_id')
    .notNull()
    .references(() => masterMaterials.id, { onDelete: 'restrict' }),
  /** saldo_awal | grn | retur_vendor | pemakaian | transfer_keluar | transfer_masuk | opname_plus | opname_minus | reversal */
  movementType: text('movement_type').notNull(),
  refDocType: text('ref_doc_type').notNull(),
  refDocId: text('ref_doc_id').notNull(),
  refDocNumber: text('ref_doc_number').notNull(),
  qtyInput: numeric('qty_input', { precision: 20, scale: 4 }).notNull(),
  unitInput: text('unit_input').notNull(),
  conversionFactorUsed: numeric('conversion_factor_used', { precision: 20, scale: 4 })
    .notNull()
    .default('1.0000'),
  qtyBase: numeric('qty_base', { precision: 20, scale: 4 }).notNull(),
  unitCost: numeric('unit_cost', { precision: 20, scale: 2 }).notNull().default('0.00'),
  totalCost: numeric('total_cost', { precision: 20, scale: 2 }).notNull().default('0.00'),
  balanceQtyAfter: numeric('balance_qty_after', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  balanceValueAfter: numeric('balance_value_after', { precision: 20, scale: 2 }).notNull().default('0.00'),
  avgCostAfter: numeric('avg_cost_after', { precision: 20, scale: 2 }).notNull().default('0.00'),
  catatan: text('catatan'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})











export const stockFifoLayers = pgTable('stock_fifo_layers', {
  id: uuid('id').defaultRandom().primaryKey(),
  warehouseId: uuid('warehouse_id')
    .notNull()
    .references(() => warehouses.id, { onDelete: 'cascade' }),
  materialId: uuid('material_id')
    .notNull()
    .references(() => masterMaterials.id, { onDelete: 'cascade' }),
  movementId: uuid('movement_id')
    .notNull()
    .references(() => stockMovements.id, { onDelete: 'cascade' }),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  qtyInitial: numeric('qty_initial', { precision: 20, scale: 4 }).notNull(),
  qtyRemaining: numeric('qty_remaining', { precision: 20, scale: 4 }).notNull(),
  unitCost: numeric('unit_cost', { precision: 20, scale: 2 }).notNull(),
})

/* -------------------------------------------------------------------------- */
/*  Material Request, Purchase Request, & Budget Control (Fase 3)             */
/* -------------------------------------------------------------------------- */

export const materialRequests = pgTable('material_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  warehouseId: uuid('warehouse_id').references(() => warehouses.id, { onDelete: 'set null' }),
  tanggalDibutuhkan: timestamp('tanggal_dibutuhkan', { withTimezone: true }).notNull(),
  lokasiKirim: text('lokasi_kirim').notNull(),
  /** draft | diajukan | disetujui | ditolak | dikembalikan | dibatalkan */
  status: text('status').notNull().default('draft'),
  cancelReason: text('cancel_reason'),
  catatan: text('catatan'),
  isSample: boolean('is_sample').notNull().default(false),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})




export const materialRequestItems = pgTable('material_request_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  mrId: uuid('mr_id')
    .notNull()
    .references(() => materialRequests.id, { onDelete: 'cascade' }),
  materialId: uuid('material_id').references(() => masterMaterials.id, { onDelete: 'set null' }),
  wbsItemId: uuid('wbs_item_id').references(() => wbsItems.id, { onDelete: 'set null' }),
  rabItemId: uuid('rab_item_id').references(() => rabItems.id, { onDelete: 'set null' }),
  uraian: text('uraian').notNull(),
  satuan: text('satuan').notNull(),
  qty: numeric('qty', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  catatan: text('catatan'),
})

export const purchaseRequests = pgTable('purchase_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  mrId: uuid('mr_id').references(() => materialRequests.id, { onDelete: 'set null' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'restrict' }),
  isNonProjectOverhead: boolean('is_non_project_overhead').notNull().default(false),
  tanggalDibutuhkan: timestamp('tanggal_dibutuhkan', { withTimezone: true }).notNull(),
  totalEstimasi: numeric('total_estimasi', { precision: 20, scale: 2 }).notNull().default('0.00'),
  /** draft | diajukan | disetujui | ditolak | dikembalikan | dibatalkan */
  status: text('status').notNull().default('draft'),
  cancelReason: text('cancel_reason'),
  catatan: text('catatan'),
  isSample: boolean('is_sample').notNull().default(false),
  version: integer('version').notNull().default(1),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})




export const purchaseRequestItems = pgTable('purchase_request_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  prId: uuid('pr_id')
    .notNull()
    .references(() => purchaseRequests.id, { onDelete: 'cascade' }),
  materialId: uuid('material_id').references(() => masterMaterials.id, { onDelete: 'set null' }),
  rabItemId: uuid('rab_item_id').references(() => rabItems.id, { onDelete: 'set null' }),
  kategoriBiaya: text('kategori_biaya').notNull().default('material'),
  uraian: text('uraian').notNull(),
  satuan: text('satuan').notNull(),
  qty: numeric('qty', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  hargaEstimasi: numeric('harga_estimasi', { precision: 20, scale: 2 }).notNull().default('0.00'),
  subtotal: numeric('subtotal', { precision: 20, scale: 2 }).notNull().default('0.00'),
})

export const budgetExceptions = pgTable('budget_exceptions', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'cascade' }),
  rabItemId: uuid('rab_item_id').references(() => rabItems.id, { onDelete: 'set null' }),
  kategoriBiaya: text('kategori_biaya').notNull().default('material'),
  refDocType: text('ref_doc_type').notNull(),
  refDocId: text('ref_doc_id').notNull(),
  nominalKelebihan: numeric('nominal_kelebihan', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  alasan: text('alasan').notNull(),
  /** menunggu | disetujui | ditolak */
  status: text('status').notNull().default('menunggu'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})



/* -------------------------------------------------------------------------- */
/*  RFQ, Purchase Order, & Pembelian Non-PO (Fase 3)                          */
/* -------------------------------------------------------------------------- */

export const rfqs = pgTable('rfqs', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  prId: uuid('pr_id').references(() => purchaseRequests.id, { onDelete: 'set null' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  judul: text('judul').notNull(),
  batasPenawaran: timestamp('batas_penawaran', { withTimezone: true }).notNull(),
  /** draft | dikirim | selesai | dibatalkan */
  status: text('status').notNull().default('draft'),
  selectedVendorId: uuid('selected_vendor_id').references(() => masterVendors.id, {
    onDelete: 'set null',
  }),
  decisionReason: text('decision_reason'),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})

export const rfqQuotes = pgTable('rfq_quotes', {
  id: uuid('id').defaultRandom().primaryKey(),
  rfqId: uuid('rfq_id')
    .notNull()
    .references(() => rfqs.id, { onDelete: 'cascade' }),
  vendorId: uuid('vendor_id')
    .notNull()
    .references(() => masterVendors.id, { onDelete: 'restrict' }),
  terminBayarHari: integer('termin_bayar_hari').notNull().default(30),
  leadTimeHari: integer('lead_time_hari').notNull().default(7),
  totalPenawaran: numeric('total_penawaran', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  catatan: text('catatan'),
  isWinner: boolean('is_winner').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const rfqQuoteItems = pgTable('rfq_quote_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  quoteId: uuid('quote_id')
    .notNull()
    .references(() => rfqQuotes.id, { onDelete: 'cascade' }),
  prItemId: uuid('pr_item_id').references(() => purchaseRequestItems.id, {
    onDelete: 'set null',
  }),
  materialId: uuid('material_id').references(() => masterMaterials.id, {
    onDelete: 'set null',
  }),
  uraian: text('uraian').notNull(),
  satuan: text('satuan').notNull(),
  qty: numeric('qty', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  hargaSatuan: numeric('harga_satuan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  subtotal: numeric('subtotal', { precision: 20, scale: 2 }).notNull().default('0.00'),
  isWinner: boolean('is_winner').notNull().default(false),
})

export const purchaseOrders = pgTable('purchase_orders', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  rootPoId: uuid('root_po_id'),
  versionNumber: integer('version_number').notNull().default(1),
  prId: uuid('pr_id').references(() => purchaseRequests.id, { onDelete: 'set null' }),
  rfqId: uuid('rfq_id').references(() => rfqs.id, { onDelete: 'set null' }),
  vendorId: uuid('vendor_id')
    .notNull()
    .references(() => masterVendors.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'restrict' }),
  warehouseId: uuid('warehouse_id').references(() => warehouses.id, { onDelete: 'set null' }),
  isDirectToProject: boolean('is_direct_to_project').notNull().default(false),
  alamatKirim: text('alamat_kirim').notNull(),
  tanggalKirimJanji: timestamp('tanggal_kirim_janji', { withTimezone: true }).notNull(),
  terminBayarHari: integer('termin_bayar_hari').notNull().default(30),
  taxId: uuid('tax_id').references(() => masterTaxes.id, { onDelete: 'set null' }),
  ppnPercent: numeric('ppn_percent', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  pphPercent: numeric('pph_percent', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  diskon: numeric('diskon', { precision: 20, scale: 2 }).notNull().default('0.00'),
  ongkosKirim: numeric('ongkos_kirim', { precision: 20, scale: 2 }).notNull().default('0.00'),
  subtotal: numeric('subtotal', { precision: 20, scale: 2 }).notNull().default('0.00'),
  nilaiPpn: numeric('nilai_ppn', { precision: 20, scale: 2 }).notNull().default('0.00'),
  nilaiPph: numeric('nilai_pph', { precision: 20, scale: 2 }).notNull().default('0.00'),
  grandTotal: numeric('grand_total', { precision: 20, scale: 2 }).notNull().default('0.00'),
  /** draft | diajukan | disetujui | dikirim | diterima_sebagian | diterima_penuh | selesai | dibatalkan */
  status: text('status').notNull().default('draft'),
  cancelReason: text('cancel_reason'),
  revisionReason: text('revision_reason'),
  catatan: text('catatan'),
  syarat: text('syarat'),
  isSample: boolean('is_sample').notNull().default(false),
  version: integer('version').notNull().default(1),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})

export const purchaseOrderItems = pgTable('purchase_order_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  poId: uuid('po_id')
    .notNull()
    .references(() => purchaseOrders.id, { onDelete: 'cascade' }),
  materialId: uuid('material_id').references(() => masterMaterials.id, { onDelete: 'set null' }),
  rabItemId: uuid('rab_item_id').references(() => rabItems.id, { onDelete: 'set null' }),
  kategoriBiaya: text('kategori_biaya').notNull().default('material'),
  uraian: text('uraian').notNull(),
  satuan: text('satuan').notNull(),
  qtyOrdered: numeric('qty_ordered', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  qtyReceived: numeric('qty_received', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  hargaSatuan: numeric('harga_satuan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  subtotal: numeric('subtotal', { precision: 20, scale: 2 }).notNull().default('0.00'),
})

export const nonPoPurchases = pgTable('non_po_purchases', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'restrict' }),
  warehouseId: uuid('warehouse_id').references(() => warehouses.id, { onDelete: 'set null' }),
  vendorId: uuid('vendor_id').references(() => masterVendors.id, { onDelete: 'set null' }),
  isDirectToProject: boolean('is_direct_to_project').notNull().default(true),
  rabItemId: uuid('rab_item_id').references(() => rabItems.id, { onDelete: 'set null' }),
  kategoriBiaya: text('kategori_biaya').notNull().default('material'),
  materialId: uuid('material_id').references(() => masterMaterials.id, { onDelete: 'set null' }),
  uraian: text('uraian').notNull(),
  satuan: text('satuan').notNull().default('unit'),
  qty: numeric('qty', { precision: 20, scale: 4 }).notNull().default('1.0000'),
  hargaSatuan: numeric('harga_satuan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  totalNominal: numeric('total_nominal', { precision: 20, scale: 2 }).notNull().default('0.00'),
  alasan: text('alasan').notNull(),
  attachmentId: uuid('attachment_id').references(() => attachments.id, { onDelete: 'set null' }),
  /** draft | diajukan | disetujui | ditolak | dibatalkan */
  status: text('status').notNull().default('draft'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  chargeToSubconContractId: uuid('charge_to_subcon_contract_id'),
  chargedCertificateId: uuid('charged_certificate_id'),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})

/* -------------------------------------------------------------------------- */
/*  GRN, Retur Vendor, Pemakaian Material, Transfer, & Stock Opname (Fase 3)  */
/* -------------------------------------------------------------------------- */

export const goodsReceipts = pgTable('goods_receipts', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  poId: uuid('po_id')
    .notNull()
    .references(() => purchaseOrders.id, { onDelete: 'restrict' }),
  warehouseId: uuid('warehouse_id').references(() => warehouses.id, { onDelete: 'set null' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  isDirectToProject: boolean('is_direct_to_project').notNull().default(false),
  suratJalanNomor: text('surat_jalan_nomor').notNull(),
  tanggalTerima: timestamp('tanggal_terima', { withTimezone: true }).notNull().defaultNow(),
  /** draft | posted | reversed */
  status: text('status').notNull().default('draft'),
  reversalReason: text('reversal_reason'),
  reversedByGrnId: uuid('reversed_by_grn_id'),
  catatan: text('catatan'),
  isSample: boolean('is_sample').notNull().default(false),
  version: integer('version').notNull().default(1),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  postedBy: uuid('posted_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})

export const goodsReceiptItems = pgTable('goods_receipt_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  grnId: uuid('grn_id')
    .notNull()
    .references(() => goodsReceipts.id, { onDelete: 'cascade' }),
  poItemId: uuid('po_item_id')
    .notNull()
    .references(() => purchaseOrderItems.id, { onDelete: 'restrict' }),
  materialId: uuid('material_id').references(() => masterMaterials.id, { onDelete: 'set null' }),
  rabItemId: uuid('rab_item_id').references(() => rabItems.id, { onDelete: 'set null' }),
  kategoriBiaya: text('kategori_biaya').notNull().default('material'),
  uraian: text('uraian').notNull(),
  satuan: text('satuan').notNull(),
  qtyReceived: numeric('qty_received', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  qtyRejected: numeric('qty_rejected', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  rejectReason: text('reject_reason'),
  hargaSatuan: numeric('harga_satuan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  subtotal: numeric('subtotal', { precision: 20, scale: 2 }).notNull().default('0.00'),
})

export const vendorReturns = pgTable('vendor_returns', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  grnId: uuid('grn_id')
    .notNull()
    .references(() => goodsReceipts.id, { onDelete: 'restrict' }),
  vendorId: uuid('vendor_id')
    .notNull()
    .references(() => masterVendors.id, { onDelete: 'restrict' }),
  warehouseId: uuid('warehouse_id').references(() => warehouses.id, { onDelete: 'set null' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  alasan: text('alasan').notNull(),
  totalNilai: numeric('total_nilai', { precision: 20, scale: 2 }).notNull().default('0.00'),
  /** draft | posted */
  status: text('status').notNull().default('draft'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  chargeToSubconContractId: uuid('charge_to_subcon_contract_id'),
  chargedCertificateId: uuid('charged_certificate_id'),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})











export const vendorReturnItems = pgTable('vendor_return_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  returnId: uuid('return_id')
    .notNull()
    .references(() => vendorReturns.id, { onDelete: 'cascade' }),
  grnItemId: uuid('grn_item_id').references(() => goodsReceiptItems.id, { onDelete: 'set null' }),
  materialId: uuid('material_id').references(() => masterMaterials.id, { onDelete: 'set null' }),
  rabItemId: uuid('rab_item_id').references(() => rabItems.id, { onDelete: 'set null' }),
  kategoriBiaya: text('kategori_biaya').notNull().default('material'),
  uraian: text('uraian').notNull(),
  satuan: text('satuan').notNull(),
  qty: numeric('qty', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  hargaSatuan: numeric('harga_satuan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  subtotal: numeric('subtotal', { precision: 20, scale: 2 }).notNull().default('0.00'),
})

export const materialIssues = pgTable('material_issues', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  warehouseId: uuid('warehouse_id')
    .notNull()
    .references(() => warehouses.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  wbsItemId: uuid('wbs_item_id').references(() => wbsItems.id, { onDelete: 'set null' }),
  rabItemId: uuid('rab_item_id').references(() => rabItems.id, { onDelete: 'set null' }),
  tanggalKeluar: timestamp('tanggal_keluar', { withTimezone: true }).notNull().defaultNow(),
  catatan: text('catatan'),
  totalNilai: numeric('total_nilai', { precision: 20, scale: 2 }).notNull().default('0.00'),
  /** draft | diajukan | disetujui | posted */
  status: text('status').notNull().default('draft'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  chargeToSubconContractId: uuid('charge_to_subcon_contract_id'),
  chargedCertificateId: uuid('charged_certificate_id'),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})











export const materialIssueItems = pgTable('material_issue_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  issueId: uuid('issue_id')
    .notNull()
    .references(() => materialIssues.id, { onDelete: 'cascade' }),
  materialId: uuid('material_id')
    .notNull()
    .references(() => masterMaterials.id, { onDelete: 'restrict' }),
  rabItemId: uuid('rab_item_id').references(() => rabItems.id, { onDelete: 'set null' }),
  uraian: text('uraian').notNull(),
  satuan: text('satuan').notNull(),
  qty: numeric('qty', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  unitCost: numeric('unit_cost', { precision: 20, scale: 2 }).notNull().default('0.00'),
  totalCost: numeric('total_cost', { precision: 20, scale: 2 }).notNull().default('0.00'),
})

export const stockTransfers = pgTable('stock_transfers', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  fromWarehouseId: uuid('from_warehouse_id')
    .notNull()
    .references(() => warehouses.id, { onDelete: 'restrict' }),
  toWarehouseId: uuid('to_warehouse_id')
    .notNull()
    .references(() => warehouses.id, { onDelete: 'restrict' }),
  /** draft | dikirim | diterima */
  status: text('status').notNull().default('draft'),
  catatan: text('catatan'),
  shippedAt: timestamp('shipped_at', { withTimezone: true }),
  receivedAt: timestamp('received_at', { withTimezone: true }),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})











export const stockTransferItems = pgTable('stock_transfer_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  transferId: uuid('transfer_id')
    .notNull()
    .references(() => stockTransfers.id, { onDelete: 'cascade' }),
  materialId: uuid('material_id')
    .notNull()
    .references(() => masterMaterials.id, { onDelete: 'restrict' }),
  uraian: text('uraian').notNull(),
  satuan: text('satuan').notNull(),
  qtySent: numeric('qty_sent', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  qtyReceived: numeric('qty_received', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  unitCost: numeric('unit_cost', { precision: 20, scale: 2 }).notNull().default('0.00'),
  discrepancyNote: text('discrepancy_note'),
})

export const stockOpnames = pgTable('stock_opnames', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  warehouseId: uuid('warehouse_id')
    .notNull()
    .references(() => warehouses.id, { onDelete: 'restrict' }),
  tanggalOpname: timestamp('tanggal_opname', { withTimezone: true }).notNull().defaultNow(),
  /** draft | diajukan | disetujui | posted */
  status: text('status').notNull().default('draft'),
  catatan: text('catatan'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})











export const stockOpnameItems = pgTable('stock_opname_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  opnameId: uuid('opname_id')
    .notNull()
    .references(() => stockOpnames.id, { onDelete: 'cascade' }),
  materialId: uuid('material_id')
    .notNull()
    .references(() => masterMaterials.id, { onDelete: 'restrict' }),
  uraian: text('uraian').notNull(),
  satuan: text('satuan').notNull(),
  systemQty: numeric('system_qty', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  physicalQty: numeric('physical_qty', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  diffQty: numeric('diff_qty', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  unitCost: numeric('unit_cost', { precision: 20, scale: 2 }).notNull().default('0.00'),
  diffValue: numeric('diff_value', { precision: 20, scale: 2 }).notNull().default('0.00'),
  catatan: text('catatan'),
})

/* -------------------------------------------------------------------------- */
/*  Realisasi Biaya Proyek & Accounting Outbox (Fase 3 -> Jembatan Fase 4)    */
/* -------------------------------------------------------------------------- */

export const projectCostEntries = pgTable('project_cost_entries', {
  id: uuid('id').defaultRandom().primaryKey(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  rabItemId: uuid('rab_item_id').references(() => rabItems.id, { onDelete: 'set null' }),
  kategoriBiaya: text('kategori_biaya').notNull().default('material'),
  /** grn | grn_reversal | retur | pemakaian | non_po */
  sourceType: text('source_type').notNull(),
  sourceId: text('source_id').notNull(),
  sourceNumber: text('source_number').notNull(),
  jumlah: numeric('jumlah', { precision: 20, scale: 2 }).notNull(),
  tanggal: timestamp('tanggal', { withTimezone: true }).notNull().defaultNow(),
  catatan: text('catatan'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})











export const accountingOutbox = pgTable('accounting_outbox', {
  id: uuid('id').defaultRandom().primaryKey(),
  eventType: text('event_type').notNull(),
  sourceDocType: text('source_doc_type').notNull(),
  sourceDocId: text('source_doc_id').notNull(),
  sourceDocNumber: text('source_doc_number').notNull(),
  payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull(),
  /** pending | processed | failed */
  status: text('status').notNull().default('pending'),
  journalId: uuid('journal_id'),
  errorMessage: text('error_message'),
  retryCount: integer('retry_count').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  processedAt: timestamp('processed_at', { withTimezone: true }),
})

/* -------------------------------------------------------------------------- */
/*  Finance: COA, Pemetaan Akun, Periode Akuntansi, & Saldo Awal (Fase 4)     */
/* -------------------------------------------------------------------------- */

export const chartOfAccounts = pgTable('chart_of_accounts', {
  id: uuid('id').defaultRandom().primaryKey(),
  kode: text('kode').notNull().unique(),
  nama: text('nama').notNull(),
  parentId: uuid('parent_id'),
  /** aset | kewajiban | ekuitas | pendapatan | beban_pokok | beban_usaha */
  kategori: text('kategori').notNull(),
  /** debit | kredit */
  normalBalance: text('normal_balance').notNull(),
  isHeader: boolean('is_header').notNull().default(false),
  currency: text('currency').notNull().default('IDR'),
  isActive: boolean('is_active').notNull().default(true),
  isSample: boolean('is_sample').notNull().default(false),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const accountMappings = pgTable('account_mappings', {
  id: uuid('id').defaultRandom().primaryKey(),
  mappingKey: text('mapping_key').notNull().unique(),
  label: text('label').notNull(),
  accountId: uuid('account_id').references(() => chartOfAccounts.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})

export const accountingPeriods = pgTable('accounting_periods', {
  id: uuid('id').defaultRandom().primaryKey(),
  tahun: integer('tahun').notNull(),
  bulan: integer('bulan').notNull(),
  nama: text('nama').notNull(),
  startDate: timestamp('start_date', { withTimezone: true }).notNull(),
  endDate: timestamp('end_date', { withTimezone: true }).notNull(),
  /** terbuka | tertutup */
  status: text('status').notNull().default('terbuka'),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  closedBy: uuid('closed_by'),
  reopenedAt: timestamp('reopened_at', { withTimezone: true }),
  reopenedBy: uuid('reopened_by'),
  reopenReason: text('reopen_reason'),
})

export const financeOpeningBalances = pgTable('finance_opening_balances', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  tanggal: timestamp('tanggal', { withTimezone: true }).notNull(),
  /** draft | posted */
  status: text('status').notNull().default('draft'),
  totalDebit: numeric('total_debit', { precision: 20, scale: 2 }).notNull().default('0.00'),
  totalKredit: numeric('total_kredit', { precision: 20, scale: 2 }).notNull().default('0.00'),
  catatan: text('catatan'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  postedBy: uuid('posted_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})











export const financeOpeningBalanceLines = pgTable('finance_opening_balance_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  openingId: uuid('opening_id')
    .notNull()
    .references(() => financeOpeningBalances.id, { onDelete: 'cascade' }),
  accountId: uuid('account_id')
    .notNull()
    .references(() => chartOfAccounts.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  vendorId: uuid('vendor_id').references(() => masterVendors.id, { onDelete: 'set null' }),
  customerId: uuid('customer_id').references(() => masterCustomers.id, { onDelete: 'set null' }),
  debit: numeric('debit', { precision: 20, scale: 2 }).notNull().default('0.00'),
  kredit: numeric('kredit', { precision: 20, scale: 2 }).notNull().default('0.00'),
  catatan: text('catatan'),
})

/* -------------------------------------------------------------------------- */
/*  Finance: Mesin Jurnal Double-Entry & Buku Besar (Fase 4)                  */
/* -------------------------------------------------------------------------- */

export const journalEntries = pgTable('journal_entries', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  tanggal: timestamp('tanggal', { withTimezone: true }).notNull(),
  periodId: uuid('period_id').references(() => accountingPeriods.id, { onDelete: 'restrict' }),
  sourceDocType: text('source_doc_type').notNull().default('manual'),
  sourceDocId: text('source_doc_id').notNull().default('manual'),
  sourceDocNumber: text('source_doc_number').notNull().default('-'),
  /** manual | otomatis | reversal | penutup | berulang */
  journalType: text('journal_type').notNull().default('manual'),
  reversedJournalId: uuid('reversed_journal_id'),
  reversalReason: text('reversal_reason'),
  deskripsi: text('deskripsi').notNull(),
  totalDebit: numeric('total_debit', { precision: 20, scale: 2 }).notNull().default('0.00'),
  totalKredit: numeric('total_kredit', { precision: 20, scale: 2 }).notNull().default('0.00'),
  /** draft | diajukan | posted | reversed */
  status: text('status').notNull().default('draft'),
  isAccrualAutoReverse: boolean('is_accrual_auto_reverse').notNull().default(false),
  autoReverseDate: timestamp('auto_reverse_date', { withTimezone: true }),
  isSample: boolean('is_sample').notNull().default(false),
  version: integer('version').notNull().default(1),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  postedBy: uuid('posted_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})

export const journalLines = pgTable('journal_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  journalId: uuid('journal_id')
    .notNull()
    .references(() => journalEntries.id, { onDelete: 'cascade' }),
  accountId: uuid('account_id')
    .notNull()
    .references(() => chartOfAccounts.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  branchId: uuid('branch_id').references(() => masterBranches.id, { onDelete: 'set null' }),
  departmentId: uuid('department_id').references(() => masterDepartments.id, { onDelete: 'set null' }),
  vendorId: uuid('vendor_id').references(() => masterVendors.id, { onDelete: 'set null' }),
  customerId: uuid('customer_id').references(() => masterCustomers.id, { onDelete: 'set null' }),
  debit: numeric('debit', { precision: 20, scale: 2 }).notNull().default('0.00'),
  kredit: numeric('kredit', { precision: 20, scale: 2 }).notNull().default('0.00'),
  deskripsi: text('deskripsi'),
})

export const recurringJournals = pgTable('recurring_journals', {
  id: uuid('id').defaultRandom().primaryKey(),
  nama: text('nama').notNull(),
  frekuensi: text('frekuensi').notNull().default('bulanan'),
  nextRunDate: timestamp('next_run_date', { withTimezone: true }).notNull(),
  linesJson: jsonb('lines_json')
    .$type<Array<{ accountId: string; debit: string; kredit: string; deskripsi?: string }>>()
    .notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})











/* -------------------------------------------------------------------------- */
/*  Finance: Rekening Kas/Bank & Account Payable (Fase 4)                     */
/* -------------------------------------------------------------------------- */

export const cashBankAccounts = pgTable('cash_bank_accounts', {
  id: uuid('id').defaultRandom().primaryKey(),
  kode: text('kode').notNull().unique(),
  nama: text('nama').notNull(),
  /** kas | bank | kas_kecil */
  tipe: text('tipe').notNull().default('bank'),
  bankName: text('bank_name'),
  accountNumber: text('account_number'),
  coaAccountId: uuid('coa_account_id')
    .notNull()
    .references(() => chartOfAccounts.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  isActive: boolean('is_active').notNull().default(true),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const vendorInvoices = pgTable('vendor_invoices', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  vendorInvoiceNumber: text('vendor_invoice_number').notNull(),
  fakturPajakNomor: text('faktur_pajak_nomor'),
  vendorId: uuid('vendor_id')
    .notNull()
    .references(() => masterVendors.id, { onDelete: 'restrict' }),
  poId: uuid('po_id').references(() => purchaseOrders.id, { onDelete: 'set null' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  tanggalInvoice: timestamp('tanggal_invoice', { withTimezone: true }).notNull(),
  tanggalJatuhTempo: timestamp('tanggal_jatuh_tempo', { withTimezone: true }).notNull(),
  ppnPercent: numeric('ppn_percent', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  pphPercent: numeric('pph_percent', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  subtotal: numeric('subtotal', { precision: 20, scale: 2 }).notNull().default('0.00'),
  nilaiPpn: numeric('nilai_ppn', { precision: 20, scale: 2 }).notNull().default('0.00'),
  nilaiPph: numeric('nilai_pph', { precision: 20, scale: 2 }).notNull().default('0.00'),
  uangMukaDipotong: numeric('uang_muka_dipotong', { precision: 20, scale: 2 }).notNull().default('0.00'),
  priceVariance: numeric('price_variance', { precision: 20, scale: 2 }).notNull().default('0.00'),
  totalTagihan: numeric('total_tagihan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  paidAmount: numeric('paid_amount', { precision: 20, scale: 2 }).notNull().default('0.00'),
  sisaTagihan: numeric('sisa_tagihan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  /** cocok | selisih_dalam_toleransi | selisih_butuh_approval */
  matchingStatus: text('matching_status').notNull().default('cocok'),
  isRetentionSubkon: boolean('is_retention_subkon').notNull().default(false),
  /** draft | diajukan | disetujui | dibayar_sebagian | lunas | dibatalkan */
  status: text('status').notNull().default('draft'),
  journalId: uuid('journal_id').references(() => journalEntries.id, { onDelete: 'set null' }),
  cancelReason: text('cancel_reason'),
  isSample: boolean('is_sample').notNull().default(false),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})

export const vendorInvoiceGrns = pgTable(
  'vendor_invoice_grns',
  {
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => vendorInvoices.id, { onDelete: 'cascade' }),
    grnId: uuid('grn_id')
      .notNull()
      .references(() => goodsReceipts.id, { onDelete: 'restrict' }),
  },
  (t) => [primaryKey({ columns: [t.invoiceId, t.grnId] })]
)

export const vendorInvoiceItems = pgTable('vendor_invoice_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  invoiceId: uuid('invoice_id')
    .notNull()
    .references(() => vendorInvoices.id, { onDelete: 'cascade' }),
  grnItemId: uuid('grn_item_id').references(() => goodsReceiptItems.id, { onDelete: 'set null' }),
  uraian: text('uraian').notNull(),
  satuan: text('satuan').notNull(),
  qty: numeric('qty', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  hargaSatuan: numeric('harga_satuan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  subtotal: numeric('subtotal', { precision: 20, scale: 2 }).notNull().default('0.00'),
})

export const apPayments = pgTable('ap_payments', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  vendorId: uuid('vendor_id')
    .notNull()
    .references(() => masterVendors.id, { onDelete: 'restrict' }),
  cashBankAccountId: uuid('cash_bank_account_id')
    .notNull()
    .references(() => cashBankAccounts.id, { onDelete: 'restrict' }),
  tanggalBayar: timestamp('tanggal_bayar', { withTimezone: true }).notNull(),
  totalBayar: numeric('total_bayar', { precision: 20, scale: 2 }).notNull().default('0.00'),
  referensiBank: text('referensi_bank'),
  /** draft | diajukan | disetujui | posted | ditolak */
  status: text('status').notNull().default('draft'),
  journalId: uuid('journal_id').references(() => journalEntries.id, { onDelete: 'set null' }),
  isSample: boolean('is_sample').notNull().default(false),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})











export const apPaymentAllocations = pgTable('ap_payment_allocations', {
  id: uuid('id').defaultRandom().primaryKey(),
  paymentId: uuid('payment_id')
    .notNull()
    .references(() => apPayments.id, { onDelete: 'cascade' }),
  invoiceId: uuid('invoice_id')
    .notNull()
    .references(() => vendorInvoices.id, { onDelete: 'restrict' }),
  amountAllocated: numeric('amount_allocated', { precision: 20, scale: 2 }).notNull(),
})

export const vendorDebitNotes = pgTable('vendor_debit_notes', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  vendorId: uuid('vendor_id')
    .notNull()
    .references(() => masterVendors.id, { onDelete: 'restrict' }),
  returnId: uuid('return_id').references(() => vendorReturns.id, { onDelete: 'set null' }),
  invoiceId: uuid('invoice_id').references(() => vendorInvoices.id, { onDelete: 'set null' }),
  nominal: numeric('nominal', { precision: 20, scale: 2 }).notNull(),
  alasan: text('alasan').notNull(),
  journalId: uuid('journal_id').references(() => journalEntries.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})



/* -------------------------------------------------------------------------- */
/*  Finance: Kas & Bank, Cash Advance, Reimbursement, Rekonsiliasi (Fase 4)   */
/* -------------------------------------------------------------------------- */

export const cashBankTransactions = pgTable('cash_bank_transactions', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  /** masuk | keluar | transfer */
  tipe: text('tipe').notNull(),
  accountId: uuid('account_id')
    .notNull()
    .references(() => cashBankAccounts.id, { onDelete: 'restrict' }),
  toAccountId: uuid('to_account_id').references(() => cashBankAccounts.id, {
    onDelete: 'restrict',
  }),
  counterCoaId: uuid('counter_coa_id').references(() => chartOfAccounts.id, {
    onDelete: 'set null',
  }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  tanggal: timestamp('tanggal', { withTimezone: true }).notNull(),
  nominal: numeric('nominal', { precision: 20, scale: 2 }).notNull(),
  deskripsi: text('deskripsi').notNull(),
  attachmentId: uuid('attachment_id').references(() => attachments.id, { onDelete: 'set null' }),
  /** draft | diajukan | disetujui | posted | ditolak */
  status: text('status').notNull().default('draft'),
  journalId: uuid('journal_id').references(() => journalEntries.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const cashAdvances = pgTable('cash_advances', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  userId: uuid('user_id')
    .notNull()
    .references(() => tenantUsers.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  cashBankAccountId: uuid('cash_bank_account_id').references(() => cashBankAccounts.id, {
    onDelete: 'set null',
  }),
  tanggalPengajuan: timestamp('tanggal_pengajuan', { withTimezone: true }).notNull().defaultNow(),
  nominalPengajuan: numeric('nominal_pengajuan', { precision: 20, scale: 2 }).notNull(),
  nominalRealisasi: numeric('nominal_realisasi', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  selisih: numeric('selisih', { precision: 20, scale: 2 }).notNull().default('0.00'),
  keperluan: text('keperluan').notNull(),
  /** diajukan | disetujui | dicairkan | direalisasi | ditolak */
  status: text('status').notNull().default('diajukan'),
  disburseJournalId: uuid('disburse_journal_id').references(() => journalEntries.id, {
    onDelete: 'set null',
  }),
  realizeJournalId: uuid('realize_journal_id').references(() => journalEntries.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const reimbursements = pgTable('reimbursements', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  userId: uuid('user_id')
    .notNull()
    .references(() => tenantUsers.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  expenseCoaId: uuid('expense_coa_id')
    .notNull()
    .references(() => chartOfAccounts.id, { onDelete: 'restrict' }),
  tanggal: timestamp('tanggal', { withTimezone: true }).notNull().defaultNow(),
  nominal: numeric('nominal', { precision: 20, scale: 2 }).notNull(),
  deskripsi: text('deskripsi').notNull(),
  attachmentId: uuid('attachment_id').references(() => attachments.id, { onDelete: 'set null' }),
  /** diajukan | disetujui | posted | ditolak */
  status: text('status').notNull().default('diajukan'),
  journalId: uuid('journal_id').references(() => journalEntries.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const bankStatementLines = pgTable('bank_statement_lines', {
  id: uuid('id').defaultRandom().primaryKey(),
  cashBankAccountId: uuid('cash_bank_account_id')
    .notNull()
    .references(() => cashBankAccounts.id, { onDelete: 'cascade' }),
  tanggal: timestamp('tanggal', { withTimezone: true }).notNull(),
  referensi: text('referensi'),
  deskripsi: text('deskripsi').notNull(),
  debit: numeric('debit', { precision: 20, scale: 2 }).notNull().default('0.00'),
  kredit: numeric('kredit', { precision: 20, scale: 2 }).notNull().default('0.00'),
  matchedTxId: uuid('matched_tx_id').references(() => cashBankTransactions.id, {
    onDelete: 'set null',
  }),
  isReconciled: boolean('is_reconciled').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})



/* -------------------------------------------------------------------------- */
/*  Finance: Account Receivable (Piutang Usaha) (Fase 4)                      */
/* -------------------------------------------------------------------------- */

export const customerInvoices = pgTable('customer_invoices', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  fakturPajakKeluaran: text('faktur_pajak_keluaran'),
  customerId: uuid('customer_id')
    .notNull()
    .references(() => masterCustomers.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  tanggalInvoice: timestamp('tanggal_invoice', { withTimezone: true }).notNull(),
  tanggalJatuhTempo: timestamp('tanggal_jatuh_tempo', { withTimezone: true }).notNull(),
  ppnPercent: numeric('ppn_percent', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  subtotal: numeric('subtotal', { precision: 20, scale: 2 }).notNull().default('0.00'),
  nilaiPpn: numeric('nilai_ppn', { precision: 20, scale: 2 }).notNull().default('0.00'),
  totalTagihan: numeric('total_tagihan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  paidAmount: numeric('paid_amount', { precision: 20, scale: 2 }).notNull().default('0.00'),
  sisaTagihan: numeric('sisa_tagihan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  isRetentionOwner: boolean('is_retention_owner').notNull().default(false),
  /** draft | posted | dibayar_sebagian | lunas | dibatalkan */
  status: text('status').notNull().default('posted'),
  journalId: uuid('journal_id').references(() => journalEntries.id, { onDelete: 'set null' }),
  isSample: boolean('is_sample').notNull().default(false),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const customerInvoiceItems = pgTable('customer_invoice_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  invoiceId: uuid('invoice_id')
    .notNull()
    .references(() => customerInvoices.id, { onDelete: 'cascade' }),
  uraian: text('uraian').notNull(),
  satuan: text('satuan').notNull().default('unit'),
  qty: numeric('qty', { precision: 20, scale: 4 }).notNull().default('1.0000'),
  hargaSatuan: numeric('harga_satuan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  subtotal: numeric('subtotal', { precision: 20, scale: 2 }).notNull().default('0.00'),
})

export const arReceipts = pgTable('ar_receipts', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  customerId: uuid('customer_id')
    .notNull()
    .references(() => masterCustomers.id, { onDelete: 'restrict' }),
  cashBankAccountId: uuid('cash_bank_account_id')
    .notNull()
    .references(() => cashBankAccounts.id, { onDelete: 'restrict' }),
  tanggalTerima: timestamp('tanggal_terima', { withTimezone: true }).notNull(),
  totalDiterima: numeric('total_diterima', { precision: 20, scale: 2 }).notNull().default('0.00'),
  pphDipotongCustomer: numeric('pph_dipotong_customer', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  buktiPotongNomor: text('bukti_potong_nomor'),
  kelebihanBayar: numeric('kelebihan_bayar', { precision: 20, scale: 2 }).notNull().default('0.00'),
  journalId: uuid('journal_id').references(() => journalEntries.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const arReceiptAllocations = pgTable('ar_receipt_allocations', {
  id: uuid('id').defaultRandom().primaryKey(),
  receiptId: uuid('receipt_id')
    .notNull()
    .references(() => arReceipts.id, { onDelete: 'cascade' }),
  invoiceId: uuid('invoice_id')
    .notNull()
    .references(() => customerInvoices.id, { onDelete: 'restrict' }),
  amountAllocated: numeric('amount_allocated', { precision: 20, scale: 2 }).notNull(),
})

/* -------------------------------------------------------------------------- */
/*  Finance: Pengakuan Pendapatan Proyek PSAK 72 (Fase 4)                     */
/* -------------------------------------------------------------------------- */

export const revenueRecognitions = pgTable('revenue_recognitions', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  periodeLabel: text('periode_label').notNull(),
  /** physical_progress | cost_to_cost */
  metode: text('metode').notNull().default('physical_progress'),
  nilaiKontrak: numeric('nilai_kontrak', { precision: 20, scale: 2 }).notNull(),
  persenProgres: numeric('persen_progres', { precision: 10, scale: 4 }).notNull(),
  pendapatanKumulatif: numeric('pendapatan_kumulatif', { precision: 20, scale: 2 }).notNull(),
  pendapatanSebelumnya: numeric('pendapatan_sebelumnya', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  pendapatanPeriodeIni: numeric('pendapatan_periode_ini', { precision: 20, scale: 2 }).notNull(),
  biayaAktual: numeric('biaya_aktual', { precision: 20, scale: 2 }).notNull().default('0.00'),
  labaKotor: numeric('laba_kotor', { precision: 20, scale: 2 }).notNull().default('0.00'),
  /** diajukan | disetujui | posted | ditolak */
  status: text('status').notNull().default('diajukan'),
  journalId: uuid('journal_id').references(() => journalEntries.id, { onDelete: 'set null' }),
  catatan: text('catatan'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

/* -------------------------------------------------------------------------- */
/*  Subkontraktor, Kontrak & Jaminan (Fase 5 - Tahap 1)                       */
/* -------------------------------------------------------------------------- */

export const subconContracts = pgTable('subcon_contracts', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  vendorId: uuid('vendor_id')
    .notNull()
    .references(() => masterVendors.id, { onDelete: 'restrict' }),
  judul: text('judul').notNull(),
  ruangLingkup: text('ruang_lingkup').notNull().default(''),
  /** unit_price | lump_sum */
  jenisKontrak: text('jenis_kontrak').notNull().default('unit_price'),
  tanggalKontrak: timestamp('tanggal_kontrak', { withTimezone: true }).notNull().defaultNow(),
  tanggalMulai: timestamp('tanggal_mulai', { withTimezone: true }).notNull(),
  tanggalSelesai: timestamp('tanggal_selesai', { withTimezone: true }).notNull(),
  nilaiKontrakAwal: numeric('nilai_kontrak_awal', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  totalAddendum: numeric('total_addendum', { precision: 20, scale: 2 }).notNull().default('0.00'),
  nilaiKontrakEfektif: numeric('nilai_kontrak_efektif', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  uangMukaPct: numeric('uang_muka_pct', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  retensiPct: numeric('retensi_pct', { precision: 10, scale: 4 }).notNull().default('5.0000'),
  masaPemeliharaanHari: integer('masa_pemeliharaan_hari').notNull().default(180),
  dendaPerHariPct: numeric('denda_per_hari_pct', { precision: 10, scale: 4 })
    .notNull()
    .default('0.1000'),
  dendaMaxPct: numeric('denda_max_pct', { precision: 10, scale: 4 }).notNull().default('5.0000'),
  ppnTaxId: uuid('ppn_tax_id').references(() => masterTaxes.id, { onDelete: 'set null' }),
  ppnRatePct: numeric('ppn_rate_pct', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  pphTaxId: uuid('pph_tax_id').references(() => masterTaxes.id, { onDelete: 'set null' }),
  pphRatePct: numeric('pph_rate_pct', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  terminPembayaranDesc: text('termin_pembayaran_desc').notNull().default(''),
  /** draft | menunggu_approval | disetujui | berjalan | selesai | ditolak | dibatalkan */
  status: text('status').notNull().default('draft'),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  approvedBy: uuid('approved_by'),
  catatan: text('catatan'),
  isSample: boolean('is_sample').notNull().default(false),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const subconContractItems = pgTable('subcon_contract_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  contractId: uuid('contract_id')
    .notNull()
    .references(() => subconContracts.id, { onDelete: 'cascade' }),
  rabItemId: uuid('rab_item_id').references(() => rabItems.id, { onDelete: 'set null' }),
  wbsItemId: uuid('wbs_item_id').references(() => wbsItems.id, { onDelete: 'set null' }),
  kode: text('kode').notNull().default(''),
  uraian: text('uraian').notNull(),
  satuan: text('satuan').notNull().default('ls'),
  volumeAwal: numeric('volume_awal', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  volumeAddendum: numeric('volume_addendum', { precision: 20, scale: 4 })
    .notNull()
    .default('0.0000'),
  volumeEfektif: numeric('volume_efektif', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  hargaSatuan: numeric('harga_satuan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  subtotalAwal: numeric('subtotal_awal', { precision: 20, scale: 2 }).notNull().default('0.00'),
  subtotalEfektif: numeric('subtotal_efektif', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  sortOrder: integer('sort_order').notNull().default(0),
})

export const contractGuarantees = pgTable('contract_guarantees', {
  id: uuid('id').defaultRandom().primaryKey(),
  /** subcon | owner */
  contractType: text('contract_type').notNull().default('subcon'),
  contractId: uuid('contract_id').notNull(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  /** uang_muka | pelaksanaan | pemeliharaan */
  jenis: text('jenis').notNull(),
  nomor: text('nomor').notNull(),
  penerbit: text('penerbit').notNull(),
  nilai: numeric('nilai', { precision: 20, scale: 2 }).notNull().default('0.00'),
  tanggalTerbit: timestamp('tanggal_terbit', { withTimezone: true }).notNull(),
  berlakuSampai: timestamp('berlaku_sampai', { withTimezone: true }).notNull(),
  /** aktif | kedaluwarsa | dikembalikan | dicairkan */
  status: text('status').notNull().default('aktif'),
  catatan: text('catatan'),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})

/* -------------------------------------------------------------------------- */
/*  Opname Progres & Sertifikat Pembayaran Subkon (Fase 5 - Tahap 2)          */
/* -------------------------------------------------------------------------- */

export const subconOpnames = pgTable('subcon_opnames', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  contractId: uuid('contract_id')
    .notNull()
    .references(() => subconContracts.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  periodeLabel: text('periode_label').notNull(),
  tanggalOpname: timestamp('tanggal_opname', { withTimezone: true }).notNull().defaultNow(),
  nilaiKumulatif: numeric('nilai_kumulatif', { precision: 20, scale: 2 }).notNull().default('0.00'),
  nilaiSebelumnya: numeric('nilai_sebelumnya', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  nilaiPeriodeIni: numeric('nilai_periode_ini', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  persenKumulatif: numeric('persen_kumulatif', { precision: 10, scale: 4 })
    .notNull()
    .default('0.0000'),
  /** draft | diverifikasi_sm | menunggu_approval | disetujui | ditolak | dibatalkan */
  status: text('status').notNull().default('draft'),
  verifiedBy: uuid('verified_by'),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  approvedBy: uuid('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  isReversal: boolean('is_reversal').notNull().default(false),
  reversedOpnameId: uuid('reversed_opname_id'),
  reversalReason: text('reversal_reason'),
  catatan: text('catatan'),
  isSample: boolean('is_sample').notNull().default(false),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const subconOpnameItems = pgTable('subcon_opname_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  opnameId: uuid('opname_id')
    .notNull()
    .references(() => subconOpnames.id, { onDelete: 'cascade' }),
  contractItemId: uuid('contract_item_id')
    .notNull()
    .references(() => subconContractItems.id, { onDelete: 'restrict' }),
  volumeKontrakEfektif: numeric('volume_kontrak_efektif', { precision: 20, scale: 4 })
    .notNull()
    .default('0.0000'),
  volumeLalu: numeric('volume_lalu', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  volumePeriodeIni: numeric('volume_periode_ini', { precision: 20, scale: 4 })
    .notNull()
    .default('0.0000'),
  volumeKumulatif: numeric('volume_kumulatif', { precision: 20, scale: 4 })
    .notNull()
    .default('0.0000'),
  persenKumulatif: numeric('persen_kumulatif', { precision: 10, scale: 4 })
    .notNull()
    .default('0.0000'),
  hargaSatuan: numeric('harga_satuan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  nilaiKumulatif: numeric('nilai_kumulatif', { precision: 20, scale: 2 }).notNull().default('0.00'),
  nilaiPeriodeIni: numeric('nilai_periode_ini', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  catatan: text('catatan'),
})

export const subconPaymentCertificates = pgTable('subcon_payment_certificates', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  contractId: uuid('contract_id')
    .notNull()
    .references(() => subconContracts.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  vendorId: uuid('vendor_id')
    .notNull()
    .references(() => masterVendors.id, { onDelete: 'restrict' }),
  opnameId: uuid('opname_id').references(() => subconOpnames.id, { onDelete: 'restrict' }),
  terminKe: integer('termin_ke').notNull().default(1),
  tanggalSertifikat: timestamp('tanggal_sertifikat', { withTimezone: true }).notNull().defaultNow(),
  tanggalJatuhTempo: timestamp('tanggal_jatuh_tempo', { withTimezone: true }).notNull(),
  nilaiPekerjaanKumulatif: numeric('nilai_pekerjaan_kumulatif', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  nilaiPekerjaanSebelumnya: numeric('nilai_pekerjaan_sebelumnya', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  nilaiPekerjaanPeriodeIni: numeric('nilai_pekerjaan_periode_ini', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  potonganUangMuka: numeric('potongan_uang_muka', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  potonganRetensi: numeric('potongan_retensi', { precision: 20, scale: 2 }).notNull().default('0.00'),
  potonganDenda: numeric('potongan_denda', { precision: 20, scale: 2 }).notNull().default('0.00'),
  potonganMaterial: numeric('potongan_material', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  potonganLain: numeric('potongan_lain', { precision: 20, scale: 2 }).notNull().default('0.00'),
  dppPeriodeIni: numeric('dpp_periode_ini', { precision: 20, scale: 2 }).notNull().default('0.00'),
  ppnRatePct: numeric('ppn_rate_pct', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  nilaiPpn: numeric('nilai_ppn', { precision: 20, scale: 2 }).notNull().default('0.00'),
  pphRatePct: numeric('pph_rate_pct', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  nilaiPph: numeric('nilai_pph', { precision: 20, scale: 2 }).notNull().default('0.00'),
  nilaiDibayar: numeric('nilai_dibayar', { precision: 20, scale: 2 }).notNull().default('0.00'),
  vendorInvoiceId: uuid('vendor_invoice_id').references(() => vendorInvoices.id, {
    onDelete: 'set null',
  }),
  journalId: uuid('journal_id').references(() => journalEntries.id, { onDelete: 'set null' }),
  /** draft | menunggu_approval | disetujui | ditolak | dibatalkan */
  status: text('status').notNull().default('draft'),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  approvedBy: uuid('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  isReversal: boolean('is_reversal').notNull().default(false),
  reversedCertificateId: uuid('reversed_certificate_id'),
  reversalReason: text('reversal_reason'),
  catatan: text('catatan'),
  isSample: boolean('is_sample').notNull().default(false),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

/* -------------------------------------------------------------------------- */
/*  Retensi, Denda Keterlambatan & Free Issue Subkon (Fase 5 - Tahap 3)       */
/* -------------------------------------------------------------------------- */

export const subconRetentionReleases = pgTable('subcon_retention_releases', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  contractId: uuid('contract_id')
    .notNull()
    .references(() => subconContracts.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  vendorId: uuid('vendor_id')
    .notNull()
    .references(() => masterVendors.id, { onDelete: 'restrict' }),
  tanggalPencairan: timestamp('tanggal_pencairan', { withTimezone: true }).notNull().defaultNow(),
  tanggalJatuhTempo: timestamp('tanggal_jatuh_tempo', { withTimezone: true }).notNull(),
  nilaiPencairan: numeric('nilai_pencairan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  catatan: text('catatan'),
  vendorInvoiceId: uuid('vendor_invoice_id').references(() => vendorInvoices.id, {
    onDelete: 'set null',
  }),
  journalId: uuid('journal_id').references(() => journalEntries.id, { onDelete: 'set null' }),
  /** draft | menunggu_approval | disetujui | ditolak */
  status: text('status').notNull().default('draft'),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  approvedBy: uuid('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  isSample: boolean('is_sample').notNull().default(false),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const subconPenalties = pgTable('subcon_penalties', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  contractId: uuid('contract_id')
    .notNull()
    .references(() => subconContracts.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  vendorId: uuid('vendor_id')
    .notNull()
    .references(() => masterVendors.id, { onDelete: 'restrict' }),
  tanggalHitung: timestamp('tanggal_hitung', { withTimezone: true }).notNull().defaultNow(),
  tanggalRencanaSelesai: timestamp('tanggal_rencana_selesai', { withTimezone: true }).notNull(),
  tanggalRealisasi: timestamp('tanggal_realisasi', { withTimezone: true }).notNull(),
  hariTerlambat: integer('hari_terlambat').notNull().default(0),
  dendaOtomatis: numeric('denda_otomatis', { precision: 20, scale: 2 }).notNull().default('0.00'),
  dendaFinal: numeric('denda_final', { precision: 20, scale: 2 }).notNull().default('0.00'),
  isManualOverride: boolean('is_manual_override').notNull().default(false),
  alasanPenyesuaian: text('alasan_penyesuaian'),
  certificateId: uuid('certificate_id').references(() => subconPaymentCertificates.id, {
    onDelete: 'set null',
  }),
  /** draft | menunggu_approval | disetujui | ditolak */
  status: text('status').notNull().default('draft'),
  approvedBy: uuid('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})

/* -------------------------------------------------------------------------- */
/*  Kontrak Owner, Uang Muka & Berita Acara Progres (Fase 5 - Tahap 4)        */
/* -------------------------------------------------------------------------- */

export const ownerContracts = pgTable('owner_contracts', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  customerId: uuid('customer_id')
    .notNull()
    .references(() => masterCustomers.id, { onDelete: 'restrict' }),
  judul: text('judul').notNull(),
  /** progress | milestone */
  billingPattern: text('billing_pattern').notNull().default('progress'),
  /** close_unbilled_ar | direct_revenue */
  revenueModeRule: text('revenue_mode_rule').notNull().default('close_unbilled_ar'),
  tanggalKontrak: timestamp('tanggal_kontrak', { withTimezone: true }).notNull().defaultNow(),
  tanggalMulai: timestamp('tanggal_mulai', { withTimezone: true }).notNull(),
  tanggalSelesai: timestamp('tanggal_selesai', { withTimezone: true }).notNull(),
  nilaiKontrakAwal: numeric('nilai_kontrak_awal', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  totalAddendum: numeric('total_addendum', { precision: 20, scale: 2 }).notNull().default('0.00'),
  nilaiKontrakEfektif: numeric('nilai_kontrak_efektif', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  uangMukaPct: numeric('uang_muka_pct', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  retensiPct: numeric('retensi_pct', { precision: 10, scale: 4 }).notNull().default('5.0000'),
  masaPemeliharaanHari: integer('masa_pemeliharaan_hari').notNull().default(180),
  dendaPerHariPct: numeric('denda_per_hari_pct', { precision: 10, scale: 4 })
    .notNull()
    .default('0.1000'),
  dendaMaxPct: numeric('denda_max_pct', { precision: 10, scale: 4 }).notNull().default('5.0000'),
  ppnTaxId: uuid('ppn_tax_id').references(() => masterTaxes.id, { onDelete: 'set null' }),
  ppnRatePct: numeric('ppn_rate_pct', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  pphTaxId: uuid('pph_tax_id').references(() => masterTaxes.id, { onDelete: 'set null' }),
  pphRatePct: numeric('pph_rate_pct', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  /** draft | menunggu_approval | disetujui | berjalan | selesai | ditolak */
  status: text('status').notNull().default('draft'),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  approvedBy: uuid('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  catatan: text('catatan'),
  isSample: boolean('is_sample').notNull().default(false),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const ownerContractMilestones = pgTable('owner_contract_milestones', {
  id: uuid('id').defaultRandom().primaryKey(),
  contractId: uuid('contract_id')
    .notNull()
    .references(() => ownerContracts.id, { onDelete: 'cascade' }),
  terminKe: integer('termin_ke').notNull().default(1),
  nama: text('nama').notNull(),
  persenTagihan: numeric('persen_tagihan', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  nilaiTagihan: numeric('nilai_tagihan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  targetTanggal: timestamp('target_tanggal', { withTimezone: true }).notNull(),
  /** rencana | ditagih | lunas */
  status: text('status').notNull().default('rencana'),
})

export const ownerDownPayments = pgTable('owner_down_payments', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  contractId: uuid('contract_id')
    .notNull()
    .references(() => ownerContracts.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  customerId: uuid('customer_id')
    .notNull()
    .references(() => masterCustomers.id, { onDelete: 'restrict' }),
  tanggalTerima: timestamp('tanggal_terima', { withTimezone: true }).notNull().defaultNow(),
  nilaiUangMuka: numeric('nilai_uang_muka', { precision: 20, scale: 2 }).notNull().default('0.00'),
  nilaiTerpakai: numeric('nilai_terpakai', { precision: 20, scale: 2 }).notNull().default('0.00'),
  cashBankAccountId: uuid('cash_bank_account_id').references(() => cashBankAccounts.id, {
    onDelete: 'set null',
  }),
  journalId: uuid('journal_id').references(() => journalEntries.id, { onDelete: 'set null' }),
  /** draft | menunggu_approval | disetujui | ditolak */
  status: text('status').notNull().default('draft'),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  approvedBy: uuid('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  catatan: text('catatan'),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})

export const ownerBaps = pgTable('owner_baps', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  contractId: uuid('contract_id')
    .notNull()
    .references(() => ownerContracts.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  customerId: uuid('customer_id')
    .notNull()
    .references(() => masterCustomers.id, { onDelete: 'restrict' }),
  periodeLabel: text('periode_label').notNull(),
  tanggalBap: timestamp('tanggal_bap', { withTimezone: true }).notNull().defaultNow(),
  persenProgresProject: numeric('persen_progres_project', { precision: 10, scale: 4 })
    .notNull()
    .default('0.0000'),
  persenKumulatif: numeric('persen_kumulatif', { precision: 10, scale: 4 })
    .notNull()
    .default('0.0000'),
  nilaiPrestasiKumulatif: numeric('nilai_prestasi_kumulatif', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  nilaiPrestasiSebelumnya: numeric('nilai_prestasi_sebelumnya', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  nilaiPrestasiPeriodeIni: numeric('nilai_prestasi_periode_ini', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  isAdjusted: boolean('is_adjusted').notNull().default(false),
  alasanPenyesuaian: text('alasan_penyesuaian'),
  ownerSignerName: text('owner_signer_name'),
  signedByOwnerAt: timestamp('signed_by_owner_at', { withTimezone: true }),
  /** draft | menunggu_approval | disetujui | ditolak */
  status: text('status').notNull().default('draft'),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  approvedBy: uuid('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  catatan: text('catatan'),
  isSample: boolean('is_sample').notNull().default(false),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const ownerBapItems = pgTable('owner_bap_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  bapId: uuid('bap_id')
    .notNull()
    .references(() => ownerBaps.id, { onDelete: 'cascade' }),
  rabItemId: uuid('rab_item_id').references(() => rabItems.id, { onDelete: 'set null' }),
  kode: text('kode').notNull().default(''),
  uraian: text('uraian').notNull(),
  satuan: text('satuan').notNull().default('ls'),
  nilaiItem: numeric('nilai_item', { precision: 20, scale: 2 }).notNull().default('0.00'),
  persenKumulatif: numeric('persen_kumulatif', { precision: 10, scale: 4 })
    .notNull()
    .default('0.0000'),
  nilaiKumulatif: numeric('nilai_kumulatif', { precision: 20, scale: 2 }).notNull().default('0.00'),
  nilaiPeriodeIni: numeric('nilai_periode_ini', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
})

/* -------------------------------------------------------------------------- */
/*  Faktur Termin Owner, Retensi Owner & Serah Terima PHO/FHO (Fase 5 Tahap 5)*/
/* -------------------------------------------------------------------------- */

export const ownerProgressBillings = pgTable('owner_progress_billings', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  contractId: uuid('contract_id')
    .notNull()
    .references(() => ownerContracts.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  customerId: uuid('customer_id')
    .notNull()
    .references(() => masterCustomers.id, { onDelete: 'restrict' }),
  bapId: uuid('bap_id').references(() => ownerBaps.id, { onDelete: 'restrict' }),
  milestoneId: uuid('milestone_id').references(() => ownerContractMilestones.id, {
    onDelete: 'set null',
  }),
  terminKe: integer('termin_ke').notNull().default(1),
  fakturPajakNomor: text('faktur_pajak_nomor'),
  tanggalFaktur: timestamp('tanggal_faktur', { withTimezone: true }).notNull().defaultNow(),
  tanggalJatuhTempo: timestamp('tanggal_jatuh_tempo', { withTimezone: true }).notNull(),
  nilaiPrestasiKumulatif: numeric('nilai_prestasi_kumulatif', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  nilaiTagihanSebelumnya: numeric('nilai_tagihan_sebelumnya', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  nilaiTagihanPeriodeIni: numeric('nilai_tagihan_periode_ini', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  potonganUangMuka: numeric('potongan_uang_muka', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  potonganRetensi: numeric('potongan_retensi', { precision: 20, scale: 2 }).notNull().default('0.00'),
  potonganLain: numeric('potongan_lain', { precision: 20, scale: 2 }).notNull().default('0.00'),
  dppPeriodeIni: numeric('dpp_periode_ini', { precision: 20, scale: 2 }).notNull().default('0.00'),
  ppnRatePct: numeric('ppn_rate_pct', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  nilaiPpn: numeric('nilai_ppn', { precision: 20, scale: 2 }).notNull().default('0.00'),
  pphRatePct: numeric('pph_rate_pct', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  nilaiPph: numeric('nilai_pph', { precision: 20, scale: 2 }).notNull().default('0.00'),
  jumlahHarusDibayar: numeric('jumlah_harus_dibayar', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  customerInvoiceId: uuid('customer_invoice_id').references(() => customerInvoices.id, {
    onDelete: 'set null',
  }),
  journalId: uuid('journal_id').references(() => journalEntries.id, { onDelete: 'set null' }),
  /** draft | menunggu_approval | disetujui | terkirim | ditolak */
  status: text('status').notNull().default('draft'),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  approvedBy: uuid('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  isReversal: boolean('is_reversal').notNull().default(false),
  reversedBillingId: uuid('reversed_billing_id'),
  reversalReason: text('reversal_reason'),
  catatan: text('catatan'),
  isSample: boolean('is_sample').notNull().default(false),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const ownerRetentionReleases = pgTable('owner_retention_releases', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  contractId: uuid('contract_id')
    .notNull()
    .references(() => ownerContracts.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  customerId: uuid('customer_id')
    .notNull()
    .references(() => masterCustomers.id, { onDelete: 'restrict' }),
  tanggalTagih: timestamp('tanggal_tagih', { withTimezone: true }).notNull().defaultNow(),
  tanggalJatuhTempo: timestamp('tanggal_jatuh_tempo', { withTimezone: true }).notNull(),
  nilaiPencairan: numeric('nilai_pencairan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  customerInvoiceId: uuid('customer_invoice_id').references(() => customerInvoices.id, {
    onDelete: 'set null',
  }),
  journalId: uuid('journal_id').references(() => journalEntries.id, { onDelete: 'set null' }),
  catatan: text('catatan'),
  /** draft | menunggu_approval | disetujui | ditolak */
  status: text('status').notNull().default('draft'),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  approvedBy: uuid('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const projectHandovers = pgTable('project_handovers', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  contractId: uuid('contract_id')
    .notNull()
    .references(() => ownerContracts.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  customerId: uuid('customer_id')
    .notNull()
    .references(() => masterCustomers.id, { onDelete: 'restrict' }),
  /** PHO | FHO */
  jenis: text('jenis').notNull().default('PHO'),
  tanggalSerahTerima: timestamp('tanggal_serah_terima', { withTimezone: true })
    .notNull()
    .defaultNow(),
  tanggalRetensiCair: timestamp('tanggal_retensi_cair', { withTimezone: true }),
  catatanPemeriksaan: text('catatan_pemeriksaan'),
  /** draft | menunggu_approval | disetujui | ditolak */
  status: text('status').notNull().default('draft'),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  approvedBy: uuid('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})

/* -------------------------------------------------------------------------- */
/*  Variation Order (VO) & Addendum Kontrak Owner/Subkon (Fase 5 - Tahap 6)   */
/* -------------------------------------------------------------------------- */

export const variationOrders = pgTable('variation_orders', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  ownerContractId: uuid('owner_contract_id').references(() => ownerContracts.id, {
    onDelete: 'set null',
  }),
  judul: text('judul').notNull(),
  /** permintaan_owner | perubahan_desain | kondisi_lapangan | kesalahan_data */
  pemicu: text('pemicu').notNull().default('permintaan_owner'),
  /** owner_and_internal | owner_only | internal_only */
  tipeVo: text('tipe_vo').notNull().default('owner_and_internal'),
  uraian: text('uraian').notNull().default(''),
  tanggalPengajuan: timestamp('tanggal_pengajuan', { withTimezone: true }).notNull().defaultNow(),
  dampakWaktuHari: integer('dampak_waktu_hari').notNull().default(0),
  deltaNilaiOwner: numeric('delta_nilai_owner', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  deltaBiayaRab: numeric('delta_biaya_rab', { precision: 20, scale: 2 }).notNull().default('0.00'),
  deltaMargin: numeric('delta_margin', { precision: 20, scale: 2 }).notNull().default('0.00'),
  nilaiDisepakati: numeric('nilai_disepakati', { precision: 20, scale: 2 }),
  isWorkStarted: boolean('is_work_started').notNull().default(false),
  /** draft | dievaluasi | diajukan_internal | disetujui_internal | diajukan_owner | negosiasi | disetujui_owner | ditolak_owner | addendum_diterbitkan */
  status: text('status').notNull().default('draft'),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  approvedInternalBy: uuid('approved_internal_by'),
  approvedInternalAt: timestamp('approved_internal_at', { withTimezone: true }),
  approvedOwnerAt: timestamp('approved_owner_at', { withTimezone: true }),
  catatan: text('catatan'),
  isSample: boolean('is_sample').notNull().default(false),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const variationOrderItems = pgTable('variation_order_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  voId: uuid('vo_id')
    .notNull()
    .references(() => variationOrders.id, { onDelete: 'cascade' }),
  rabItemId: uuid('rab_item_id').references(() => rabItems.id, { onDelete: 'set null' }),
  wbsItemId: uuid('wbs_item_id').references(() => wbsItems.id, { onDelete: 'set null' }),
  /** tambah | kurang | ubah */
  jenisPerubahan: text('jenis_perubahan').notNull().default('tambah'),
  kode: text('kode').notNull().default(''),
  uraian: text('uraian').notNull(),
  satuan: text('satuan').notNull().default('ls'),
  volumePerubahan: numeric('volume_perubahan', { precision: 20, scale: 4 })
    .notNull()
    .default('0.0000'),
  hargaSatuanOwner: numeric('harga_satuan_owner', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  hargaSatuanBiaya: numeric('harga_satuan_biaya', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  subtotalOwner: numeric('subtotal_owner', { precision: 20, scale: 2 }).notNull().default('0.00'),
  subtotalBiaya: numeric('subtotal_biaya', { precision: 20, scale: 2 }).notNull().default('0.00'),
})

export const variationOrderNegotiations = pgTable('variation_order_negotiations', {
  id: uuid('id').defaultRandom().primaryKey(),
  voId: uuid('vo_id')
    .notNull()
    .references(() => variationOrders.id, { onDelete: 'cascade' }),
  tanggal: timestamp('tanggal', { withTimezone: true }).notNull().defaultNow(),
  nilaiUsulanOwner: numeric('nilai_usulan_owner', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  nilaiDisepakati: numeric('nilai_disepakati', { precision: 20, scale: 2 }),
  catatan: text('catatan').notNull(),
  actorEmail: text('actor_email').notNull(),
})

export const ownerAddendums = pgTable('owner_addendums', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  contractId: uuid('contract_id')
    .notNull()
    .references(() => ownerContracts.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  voId: uuid('vo_id').references(() => variationOrders.id, { onDelete: 'set null' }),
  addendumKe: integer('addendum_ke').notNull().default(1),
  tanggalAddendum: timestamp('tanggal_addendum', { withTimezone: true }).notNull().defaultNow(),
  nilaiPerubahan: numeric('nilai_perubahan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  nilaiKontrakEfektifBaru: numeric('nilai_kontrak_efektif_baru', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  tambahanHari: integer('tambahan_hari').notNull().default(0),
  tanggalSelesaiBaru: timestamp('tanggal_selesai_baru', { withTimezone: true }).notNull(),
  draftRabId: uuid('draft_rab_id').references(() => rabDocuments.id, { onDelete: 'set null' }),
  /** draft | menunggu_approval | disetujui | ditolak */
  status: text('status').notNull().default('draft'),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  approvedBy: uuid('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  catatan: text('catatan'),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})

export const subconAddendums = pgTable('subcon_addendums', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  contractId: uuid('contract_id')
    .notNull()
    .references(() => subconContracts.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  voId: uuid('vo_id').references(() => variationOrders.id, { onDelete: 'set null' }),
  addendumKe: integer('addendum_ke').notNull().default(1),
  tanggalAddendum: timestamp('tanggal_addendum', { withTimezone: true }).notNull().defaultNow(),
  nilaiPerubahan: numeric('nilai_perubahan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  nilaiKontrakEfektifBaru: numeric('nilai_kontrak_efektif_baru', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
  tambahanHari: integer('tambahan_hari').notNull().default(0),
  tanggalSelesaiBaru: timestamp('tanggal_selesai_baru', { withTimezone: true }).notNull(),
  alasan: text('alasan').notNull().default(''),
  /** draft | menunggu_approval | disetujui | ditolak */
  status: text('status').notNull().default('draft'),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  approvedBy: uuid('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
})

export const subconAddendumItems = pgTable('subcon_addendum_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  addendumId: uuid('addendum_id')
    .notNull()
    .references(() => subconAddendums.id, { onDelete: 'cascade' }),
  contractItemId: uuid('contract_item_id').references(() => subconContractItems.id, {
    onDelete: 'set null',
  }),
  uraian: text('uraian').notNull(),
  volumePerubahan: numeric('volume_perubahan', { precision: 20, scale: 4 })
    .notNull()
    .default('0.0000'),
  hargaSatuan: numeric('harga_satuan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  subtotalPerubahan: numeric('subtotal_perubahan', { precision: 20, scale: 2 })
    .notNull()
    .default('0.00'),
})

/* -------------------------------------------------------------------------- */
/*  PWA Lapangan Offline-First & Sync Queue (Fase 6 - Tahap 1)                */
/* -------------------------------------------------------------------------- */

export const pwaSyncLogs = pgTable('pwa_sync_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  clientId: uuid('client_id').notNull().unique(),
  entityType: text('entity_type').notNull(),
  entityId: uuid('entity_id'),
  /** create | update | upload_photo */
  action: text('action').notNull().default('create'),
  deviceTimestamp: timestamp('device_timestamp', { withTimezone: true }).notNull(),
  /** synced | conflict | failed */
  status: text('status').notNull().default('synced'),
  conflictReason: text('conflict_reason'),
  payloadJson: jsonb('payload_json').$type<Record<string, unknown>>(),
  actorId: uuid('actor_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const pwaOfflineSettings = pgTable('pwa_offline_settings', {
  id: uuid('id').defaultRandom().primaryKey(),
  offlineSessionMaxDays: integer('offline_session_max_days').notNull().default(7),
  dataSaverDefault: boolean('data_saver_default').notNull().default(true),
  maxPhotoWidthPx: integer('max_photo_width_px').notNull().default(1280),
  photoQuality: numeric('photo_quality', { precision: 4, scale: 2 }).notNull().default('0.72'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

/* -------------------------------------------------------------------------- */
/*  Laporan Harian & Mingguan Lapangan (Fase 6 - Tahap 2)                     */
/* -------------------------------------------------------------------------- */

export const dailyReports = pgTable('daily_reports', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  tanggal: timestamp('tanggal', { withTimezone: true }).notNull().defaultNow(),
  tanggalStr: text('tanggal_str').notNull(),
  /** cerah | mendung | hujan_ringan | hujan_lebat */
  cuacaPagi: text('cuaca_pagi').notNull().default('cerah'),
  cuacaSiang: text('cuaca_siang').notNull().default('cerah'),
  cuacaSore: text('cuaca_sore').notNull().default('cerah'),
  jamKerjaEfektif: numeric('jam_kerja_efektif', { precision: 6, scale: 2 })
    .notNull()
    .default('8.00'),
  kendalaCuaca: text('kendala_cuaca'),
  totalPekerja: integer('total_pekerja').notNull().default(0),
  totalManHours: numeric('total_man_hours', { precision: 10, scale: 2 }).notNull().default('0.00'),
  kendala: text('kendala'),
  instruksiOwner: text('instruksi_owner'),
  tamuKunjungan: text('tamu_kunjungan'),
  kejadianPenting: text('kejadian_penting'),
  rencanaBesok: text('rencana_besok'),
  /** draft | menunggu_verifikasi | disetujui | revisi */
  status: text('status').notNull().default('draft'),
  verifiedBy: uuid('verified_by'),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  isRevision: boolean('is_revision').notNull().default(false),
  parentReportId: uuid('parent_report_id'),
  revisionReason: text('revision_reason'),
  clientId: uuid('client_id').unique(),
  isSample: boolean('is_sample').notNull().default(false),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  updatedBy: uuid('updated_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const dailyReportLabors = pgTable('daily_report_labors', {
  id: uuid('id').defaultRandom().primaryKey(),
  reportId: uuid('report_id')
    .notNull()
    .references(() => dailyReports.id, { onDelete: 'cascade' }),
  /** mandor | tukang | pekerja | staf */
  kategori: text('kategori').notNull().default('pekerja'),
  vendorId: uuid('vendor_id').references(() => masterVendors.id, { onDelete: 'set null' }),
  jumlah: integer('jumlah').notNull().default(0),
  jamKerja: numeric('jam_kerja', { precision: 6, scale: 2 }).notNull().default('8.00'),
  jamLembur: numeric('jam_lembur', { precision: 6, scale: 2 }).notNull().default('0.00'),
})

export const dailyReportEquipments = pgTable('daily_report_equipments', {
  id: uuid('id').defaultRandom().primaryKey(),
  reportId: uuid('report_id')
    .notNull()
    .references(() => dailyReports.id, { onDelete: 'cascade' }),
  equipmentId: uuid('equipment_id'),
  namaAlat: text('nama_alat').notNull(),
  jamOperasi: numeric('jam_operasi', { precision: 6, scale: 2 }).notNull().default('0.00'),
  /** baik | standby | rusak */
  kondisi: text('kondisi').notNull().default('baik'),
})

export const dailyReportActivities = pgTable('daily_report_activities', {
  id: uuid('id').defaultRandom().primaryKey(),
  reportId: uuid('report_id')
    .notNull()
    .references(() => dailyReports.id, { onDelete: 'cascade' }),
  wbsItemId: uuid('wbs_item_id').references(() => wbsItems.id, { onDelete: 'set null' }),
  rabItemId: uuid('rab_item_id').references(() => rabItems.id, { onDelete: 'set null' }),
  uraian: text('uraian').notNull(),
  lokasi: text('lokasi').notNull().default(''),
  satuan: text('satuan').notNull().default('ls'),
  volumeHarian: numeric('volume_harian', { precision: 20, scale: 4 }).notNull().default('0.0000'),
  persenKemajuanHarian: numeric('persen_kemajuan_harian', { precision: 10, scale: 4 })
    .notNull()
    .default('0.0000'),
})

export const dailyReportPhotos = pgTable('daily_report_photos', {
  id: uuid('id').defaultRandom().primaryKey(),
  reportId: uuid('report_id').references(() => dailyReports.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  wbsItemId: uuid('wbs_item_id').references(() => wbsItems.id, { onDelete: 'set null' }),
  attachmentId: uuid('attachment_id').references(() => attachments.id, { onDelete: 'set null' }),
  caption: text('caption').notNull().default(''),
  lokasi: text('lokasi').notNull().default(''),
  /** before | progress | after */
  phaseTag: text('phase_tag').notNull().default('progress'),
  capturedAt: timestamp('captured_at', { withTimezone: true }).notNull().defaultNow(),
  gpsLat: text('gps_lat'),
  gpsLng: text('gps_lng'),
})

export const weeklyReports = pgTable('weekly_reports', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  mingguKe: integer('minggu_ke').notNull().default(1),
  startDate: timestamp('start_date', { withTimezone: true }).notNull(),
  endDate: timestamp('end_date', { withTimezone: true }).notNull(),
  totalPekerjaHari: integer('total_pekerja_hari').notNull().default(0),
  totalJamEfektif: numeric('total_jam_efektif', { precision: 10, scale: 2 })
    .notNull()
    .default('0.00'),
  progresRencanaPct: numeric('progres_rencana_pct', { precision: 10, scale: 4 })
    .notNull()
    .default('0.0000'),
  progresRealisasiPct: numeric('progres_realisasi_pct', { precision: 10, scale: 4 })
    .notNull()
    .default('0.0000'),
  ringkasanKegiatan: text('ringkasan_kegiatan').notNull().default(''),
  ringkasanKendala: text('ringkasan_kendala').notNull().default(''),
  rencanaMingguDepan: text('rencana_minggu_depan').notNull().default(''),
  /** draft | disetujui */
  status: text('status').notNull().default('draft'),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

/* -------------------------------------------------------------------------- */
/*  Dokumen Proyek: Gambar, Transmittal, RFI, Submittal, Notulen (Tahap 3)    */
/* -------------------------------------------------------------------------- */

export const projectDrawings = pgTable('project_drawings', {
  id: uuid('id').defaultRandom().primaryKey(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  nomorGambar: text('nomor_gambar').notNull(),
  judul: text('judul').notNull(),
  disiplin: text('disiplin').notNull().default('struktur'),
  skala: text('skala').notNull().default('1:100'),
  revisi: text('revisi').notNull().default('0'),
  /** for_review | ifc | superseded */
  status: text('status').notNull().default('for_review'),
  isCurrent: boolean('is_current').notNull().default(true),
  fileHash: text('file_hash'),
  attachmentId: uuid('attachment_id').references(() => attachments.id, { onDelete: 'set null' }),
  acknowledgedByEmails: jsonb('acknowledged_by_emails').$type<string[]>().notNull().default([]),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
})

export const projectTransmittals = pgTable('project_transmittals', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  tujuanPihak: text('tujuan_pihak').notNull().default('owner'),
  namaPenerima: text('nama_penerima').notNull(),
  maksud: text('maksud').notNull().default('persetujuan'),
  daftarDokumen: jsonb('daftar_dokumen').$type<string[]>().notNull().default([]),
  tanggalKirim: timestamp('tanggal_kirim', { withTimezone: true }).notNull().defaultNow(),
  batasRespons: timestamp('batas_respons', { withTimezone: true }),
  tandaTerima: text('tanda_terima'),
  status: text('status').notNull().default('dikirim'),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const projectRfis = pgTable('project_rfis', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  drawingId: uuid('drawing_id').references(() => projectDrawings.id, { onDelete: 'set null' }),
  wbsItemId: uuid('wbs_item_id').references(() => wbsItems.id, { onDelete: 'set null' }),
  judul: text('judul').notNull(),
  pertanyaan: text('pertanyaan').notNull(),
  tanggalDiajukan: timestamp('tanggal_diajukan', { withTimezone: true }).notNull().defaultNow(),
  tenggatJawaban: timestamp('tenggat_jawaban', { withTimezone: true }).notNull(),
  penjawab: text('penjawab'),
  jawaban: text('jawaban'),
  answeredAt: timestamp('answered_at', { withTimezone: true }),
  hasCostTimeImpact: boolean('has_cost_time_impact').notNull().default(false),
  voId: uuid('vo_id').references(() => variationOrders.id, { onDelete: 'set null' }),
  /** terbuka | dijawab | ditutup */
  status: text('status').notNull().default('terbuka'),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const projectSubmittals = pgTable('project_submittals', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  rabItemId: uuid('rab_item_id').references(() => rabItems.id, { onDelete: 'set null' }),
  jenis: text('jenis').notNull().default('material'),
  judul: text('judul').notNull(),
  revisiKe: integer('revisi_ke').notNull().default(0),
  tenggatReview: timestamp('tenggat_review', { withTimezone: true }).notNull(),
  catatanReview: text('catatan_review'),
  /** diajukan | direview | disetujui | disetujui_catatan | ditolak */
  status: text('status').notNull().default('diajukan'),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const projectMeetingMinutes = pgTable('project_meeting_minutes', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  jenisRapat: text('jenis_rapat').notNull().default('mingguan'),
  judul: text('judul').notNull(),
  tanggalRapat: timestamp('tanggal_rapat', { withTimezone: true }).notNull().defaultNow(),
  peserta: text('peserta').notNull().default(''),
  agenda: text('agenda').notNull().default(''),
  keputusan: text('keputusan').notNull().default(''),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const projectMeetingActions = pgTable('project_meeting_actions', {
  id: uuid('id').defaultRandom().primaryKey(),
  meetingId: uuid('meeting_id')
    .notNull()
    .references(() => projectMeetingMinutes.id, { onDelete: 'cascade' }),
  uraian: text('uraian').notNull(),
  picEmail: text('pic_email').notNull(),
  tenggat: timestamp('tenggat', { withTimezone: true }).notNull(),
  status: text('status').notNull().default('terbuka'),
})

export const projectCorrespondences = pgTable('project_correspondences', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  arah: text('arah').notNull().default('masuk'),
  tanggalSurat: timestamp('tanggal_surat', { withTimezone: true }).notNull().defaultNow(),
  pihak: text('pihak').notNull(),
  perihal: text('perihal').notNull(),
  statusTindakLanjut: text('status_tindak_lanjut').notNull().default('terbuka'),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

/* -------------------------------------------------------------------------- */
/*  QC Lapangan: Checklist, Inspeksi, Hold Point, Punch List, NCR (Tahap 4)   */
/* -------------------------------------------------------------------------- */

export const qcChecklistTemplates = pgTable('qc_checklist_templates', {
  id: uuid('id').defaultRandom().primaryKey(),
  kode: text('kode').notNull().unique(),
  nama: text('nama').notNull(),
  jenisPekerjaan: text('jenis_pekerjaan').notNull().default('umum'),
  versi: integer('versi').notNull().default(1),
  isSample: boolean('is_sample').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const qcChecklistTemplateItems = pgTable('qc_checklist_template_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  templateId: uuid('template_id')
    .notNull()
    .references(() => qcChecklistTemplates.id, { onDelete: 'cascade' }),
  uraian: text('uraian').notNull(),
  kriteria: text('kriteria').notNull().default(''),
  tipeJawaban: text('tipe_jawaban').notNull().default('ya_tidak'),
  nilaiMin: numeric('nilai_min', { precision: 12, scale: 4 }),
  nilaiMax: numeric('nilai_max', { precision: 12, scale: 4 }),
  isKritis: boolean('is_kritis').notNull().default(false),
  urutan: integer('urutan').notNull().default(0),
})

export const qcInspections = pgTable('qc_inspections', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  wbsItemId: uuid('wbs_item_id').references(() => wbsItems.id, { onDelete: 'set null' }),
  templateId: uuid('template_id').references(() => qcChecklistTemplates.id, {
    onDelete: 'set null',
  }),
  lokasi: text('lokasi').notNull().default(''),
  tanggalInspeksi: timestamp('tanggal_inspeksi', { withTimezone: true }).notNull().defaultNow(),
  /** diterima | diterima_bersyarat | ditolak */
  hasilAkhir: text('hasil_akhir').notNull().default('diterima'),
  /** draft | menunggu_approval | disetujui | ditolak */
  status: text('status').notNull().default('draft'),
  approvedBy: uuid('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  lockedAt: timestamp('locked_at', { withTimezone: true }),
  clientId: uuid('client_id').unique(),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const qcInspectionItems = pgTable('qc_inspection_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  inspectionId: uuid('inspection_id')
    .notNull()
    .references(() => qcInspections.id, { onDelete: 'cascade' }),
  templateItemId: uuid('template_item_id').references(() => qcChecklistTemplateItems.id, {
    onDelete: 'set null',
  }),
  uraian: text('uraian').notNull(),
  isKritis: boolean('is_kritis').notNull().default(false),
  /** lulus | tidak_lulus | na */
  hasil: text('hasil').notNull().default('lulus'),
  ukuranAktual: numeric('ukuran_aktual', { precision: 12, scale: 4 }),
  catatan: text('catatan'),
})

export const qcHoldPoints = pgTable('qc_hold_points', {
  id: uuid('id').defaultRandom().primaryKey(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  wbsItemId: uuid('wbs_item_id')
    .notNull()
    .references(() => wbsItems.id, { onDelete: 'cascade' }),
  judul: text('judul').notNull(),
  maxProgresTanpaQcPct: numeric('max_progres_tanpa_qc_pct', { precision: 10, scale: 4 })
    .notNull()
    .default('0.0000'),
  /** block | warn */
  policy: text('policy').notNull().default('block'),
  isPassed: boolean('is_passed').notNull().default(false),
  passedInspectionId: uuid('passed_inspection_id').references(() => qcInspections.id, {
    onDelete: 'set null',
  }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const qcPunchLists = pgTable('qc_punch_lists', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  wbsItemId: uuid('wbs_item_id').references(() => wbsItems.id, { onDelete: 'set null' }),
  lokasi: text('lokasi').notNull().default(''),
  uraian: text('uraian').notNull(),
  picVendorId: uuid('pic_vendor_id').references(() => masterVendors.id, { onDelete: 'set null' }),
  picEmail: text('pic_email'),
  tenggat: timestamp('tenggat', { withTimezone: true }).notNull(),
  /** terbuka | dikerjakan | diverifikasi | ditutup */
  status: text('status').notNull().default('terbuka'),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const qcNcrs = pgTable('qc_ncrs', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  vendorId: uuid('vendor_id').references(() => masterVendors.id, { onDelete: 'set null' }),
  sumber: text('sumber').notNull().default('inspeksi'),
  uraian: text('uraian').notNull(),
  tingkatKeparahan: text('tingkat_keparahan').notNull().default('sedang'),
  akarMasalah: text('akar_masalah'),
  capaTindakan: text('capa_tindakan'),
  tenggat: timestamp('tenggat', { withTimezone: true }).notNull(),
  estimasiBiaya: numeric('estimasi_biaya', { precision: 20, scale: 2 }).notNull().default('0.00'),
  /** terbuka | dalam_perbaikan | diverifikasi | ditutup */
  status: text('status').notNull().default('terbuka'),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const qcMaterialTests = pgTable('qc_material_tests', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomorSampel: text('nomor_sampel').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  wbsItemId: uuid('wbs_item_id').references(() => wbsItems.id, { onDelete: 'set null' }),
  grnId: uuid('grn_id').references(() => goodsReceipts.id, { onDelete: 'set null' }),
  jenisUji: text('jenis_uji').notNull().default('beton_kuat_tekan_28'),
  tanggalUji: timestamp('tanggal_uji', { withTimezone: true }).notNull().defaultNow(),
  hasilNilai: numeric('hasil_nilai', { precision: 12, scale: 4 }).notNull().default('0.0000'),
  syaratMinimum: numeric('syarat_minimum', { precision: 12, scale: 4 }).notNull().default('0.0000'),
  satuan: text('satuan').notNull().default('MPa'),
  /** lulus | gagal */
  statusLulus: text('status_lulus').notNull().default('lulus'),
  catatan: text('catatan'),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

/* -------------------------------------------------------------------------- */
/*  K3 Konstruksi (HSE): Insiden, Inspeksi, PTW, Pekerja, TBM (Tahap 5)       */
/* -------------------------------------------------------------------------- */

export const hseIncidents = pgTable('hse_incidents', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  vendorId: uuid('vendor_id').references(() => masterVendors.id, { onDelete: 'set null' }),
  /** near_miss | first_aid | medical_treatment | lost_time_injury | kerusakan_properti | kebakaran | lingkungan | fatalitas */
  jenis: text('jenis').notNull().default('near_miss'),
  waktuKejadian: timestamp('waktu_kejadian', { withTimezone: true }).notNull().defaultNow(),
  lokasi: text('lokasi').notNull().default(''),
  kronologi: text('kronologi').notNull(),
  korbanNama: text('korban_nama'),
  bagianTubuhCedera: text('bagian_tubuh_cedera'),
  tingkatCedera: text('tingkat_cedera'),
  hariKerjaHilang: integer('hari_kerja_hilang').notNull().default(0),
  akarMasalah: text('akar_masalah'),
  capaTindakan: text('capa_tindakan'),
  tenggatCapa: timestamp('tenggat_capa', { withTimezone: true }),
  status: text('status').notNull().default('dilaporkan'),
  clientId: uuid('client_id').unique(),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const hseInspections = pgTable('hse_inspections', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  kategori: text('kategori').notNull().default('apd'),
  skorPct: numeric('skor_pct', { precision: 6, scale: 2 }).notNull().default('100.00'),
  temuan: text('temuan'),
  capaTindakan: text('capa_tindakan'),
  status: text('status').notNull().default('terbuka'),
  clientId: uuid('client_id').unique(),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const hseWorkPermits = pgTable('hse_work_permits', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  jenisKerja: text('jenis_kerja').notNull().default('kerja_panas'),
  lokasi: text('lokasi').notNull().default(''),
  berlakuMulai: timestamp('berlaku_mulai', { withTimezone: true }).notNull(),
  berlakuSampai: timestamp('berlaku_sampai', { withTimezone: true }).notNull(),
  pekerjaDanPengawas: text('pekerja_dan_pengawas').notNull().default(''),
  jsaLangkahRisiko: jsonb('jsa_langkah_risiko').$type<Array<{ langkah: string; bahaya: string; kendali: string }>>().notNull().default([]),
  persyaratanApd: text('persyaratan_apd').notNull().default(''),
  /** diajukan | disetujui | ditolak | kedaluwarsa | ditutup */
  status: text('status').notNull().default('diajukan'),
  approvedBy: uuid('approved_by'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  closedAt: timestamp('closed_at', { withTimezone: true }),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const hseSiteWorkers = pgTable('hse_site_workers', {
  id: uuid('id').defaultRandom().primaryKey(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  vendorId: uuid('vendor_id').references(() => masterVendors.id, { onDelete: 'set null' }),
  nama: text('nama').notNull(),
  jabatan: text('jabatan').notNull().default('Pekerja'),
  nomorIdentitas: text('nomor_identitas'),
  nomorSertifikat: text('nomor_sertifikat'),
  sertifikatBerlakuSampai: timestamp('sertifikat_berlaku_sampai', { withTimezone: true }),
  tanggalInduksi: timestamp('tanggal_induksi', { withTimezone: true }).notNull().defaultNow(),
  induksiBerlakuSampai: timestamp('induksi_berlaku_sampai', { withTimezone: true }),
  bolehMasukSite: boolean('boleh_masuk_site').notNull().default(true),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const hseToolboxMeetings = pgTable('hse_toolbox_meetings', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  tanggal: timestamp('tanggal', { withTimezone: true }).notNull().defaultNow(),
  topik: text('topik').notNull(),
  pembicara: text('pembicara').notNull().default(''),
  jumlahPeserta: integer('jumlah_peserta').notNull().default(0),
  daftarPeserta: jsonb('daftar_peserta').$type<string[]>().notNull().default([]),
  clientId: uuid('client_id').unique(),
  isSample: boolean('is_sample').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const hsePpeDistributions = pgTable('hse_ppe_distributions', {
  id: uuid('id').defaultRandom().primaryKey(),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  workerId: uuid('worker_id').references(() => hseSiteWorkers.id, { onDelete: 'set null' }),
  namaApd: text('nama_apd').notNull(),
  jumlah: integer('jumlah').notNull().default(1),
  tanggalSerah: timestamp('tanggal_serah', { withTimezone: true }).notNull().defaultNow(),
  jadwalPeriksa: timestamp('jadwal_periksa', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

// --- FASE 6 TAHAP 6: MANAJEMEN ALAT BERAT ---

export const heavyEquipments = pgTable('heavy_equipments', {
  id: uuid('id').defaultRandom().primaryKey(),
  kode: text('kode').notNull().unique(),
  nama: text('nama').notNull(),
  kategori: text('kategori').notNull(),
  merek: text('merek'),
  tipe: text('tipe'),
  nomorSeri: text('nomor_seri'),
  nomorPolisi: text('nomor_polisi'),
  tahunBeli: integer('tahun_beli'),
  kepemilikan: text('kepemilikan').notNull().default('milik_sendiri'),
  vendorId: uuid('vendor_id').references(() => masterVendors.id, { onDelete: 'set null' }),
  tarifSewaJam: numeric('tarif_sewa_jam', { precision: 20, scale: 2 }).notNull().default('0.00'),
  tarifSewaHari: numeric('tarif_sewa_hari', { precision: 20, scale: 2 }).notNull().default('0.00'),
  kapasitasTangki: numeric('kapasitas_tangki', { precision: 12, scale: 2 }).notNull().default('0.00'),
  hmSaatIni: numeric('hm_saat_ini', { precision: 14, scale: 2 }).notNull().default('0.00'),
  kmSaatIni: numeric('km_saat_ini', { precision: 14, scale: 2 }).notNull().default('0.00'),
  intervalServisHm: numeric('interval_servis_hm', { precision: 12, scale: 2 }).notNull().default('250.00'),
  hmServisTerakhir: numeric('hm_servis_terakhir', { precision: 14, scale: 2 }).notNull().default('0.00'),
  batasKonsumsiBbm: numeric('batas_konsumsi_bbm', { precision: 10, scale: 2 }).notNull().default('0.00'),
  lokasiProjectId: uuid('lokasi_project_id').references(() => projects.id, { onDelete: 'set null' }),
  status: text('status').notNull().default('tersedia'),
  dokumenStnkExp: timestamp('dokumen_stnk_exp', { withTimezone: true }),
  dokumenKirExp: timestamp('dokumen_kir_exp', { withTimezone: true }),
  dokumenSioAlatExp: timestamp('dokumen_sio_alat_exp', { withTimezone: true }),
  fotoUrl: text('foto_url'),
  version: integer('version').notNull().default(1),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const equipmentAssignments = pgTable('equipment_assignments', {
  id: uuid('id').defaultRandom().primaryKey(),
  equipmentId: uuid('equipment_id')
    .notNull()
    .references(() => heavyEquipments.id, { onDelete: 'cascade' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  tanggalMulai: timestamp('tanggal_mulai', { withTimezone: true }).notNull().defaultNow(),
  tanggalSelesai: timestamp('tanggal_selesai', { withTimezone: true }),
  status: text('status').notNull().default('aktif'),
  catatan: text('catatan'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const equipmentOperators = pgTable('equipment_operators', {
  id: uuid('id').defaultRandom().primaryKey(),
  kode: text('kode').notNull().unique(),
  nama: text('nama').notNull(),
  nik: text('nik'),
  noHp: text('no_hp'),
  nomorSio: text('nomor_sio'),
  jenisAlatSio: text('jenis_alat_sio'),
  sioBerlakuSampai: timestamp('sio_berlaku_sampai', { withTimezone: true }),
  status: text('status').notNull().default('aktif'),
  assignedEquipmentId: uuid('assigned_equipment_id').references(() => heavyEquipments.id, {
    onDelete: 'set null',
  }),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const equipmentOperationLogs = pgTable('equipment_operation_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  clientId: text('client_id').unique(),
  equipmentId: uuid('equipment_id')
    .notNull()
    .references(() => heavyEquipments.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  operatorId: uuid('operator_id').references(() => equipmentOperators.id, { onDelete: 'set null' }),
  wbsItemId: uuid('wbs_item_id').references(() => wbsItems.id, { onDelete: 'set null' }),
  tanggal: timestamp('tanggal', { withTimezone: true }).notNull().defaultNow(),
  hmAwal: numeric('hm_awal', { precision: 14, scale: 2 }).notNull().default('0.00'),
  hmAkhir: numeric('hm_akhir', { precision: 14, scale: 2 }).notNull().default('0.00'),
  jamKerja: numeric('jam_kerja', { precision: 10, scale: 2 }).notNull().default('0.00'),
  jamStandby: numeric('jam_standby', { precision: 10, scale: 2 }).notNull().default('0.00'),
  jamBreakdown: numeric('jam_breakdown', { precision: 10, scale: 2 }).notNull().default('0.00'),
  kmAwal: numeric('km_awal', { precision: 14, scale: 2 }).notNull().default('0.00'),
  kmAkhir: numeric('km_akhir', { precision: 14, scale: 2 }).notNull().default('0.00'),
  pekerjaan: text('pekerjaan').notNull(),
  fotoHourmeterUrl: text('foto_hourmeter_url'),
  anomaliHm: boolean('anomali_hm').notNull().default(false),
  status: text('status').notNull().default('dicatat'),
  catatan: text('catatan'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const equipmentFuelLogs = pgTable('equipment_fuel_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  clientId: text('client_id').unique(),
  nomor: text('nomor').notNull().unique(),
  equipmentId: uuid('equipment_id')
    .notNull()
    .references(() => heavyEquipments.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  warehouseId: uuid('warehouse_id').references(() => warehouses.id, { onDelete: 'set null' }),
  materialId: uuid('material_id').references(() => masterMaterials.id, { onDelete: 'set null' }),
  materialIssueId: uuid('material_issue_id').references(() => materialIssues.id, { onDelete: 'set null' }),
  tanggal: timestamp('tanggal', { withTimezone: true }).notNull().defaultNow(),
  liter: numeric('liter', { precision: 12, scale: 2 }).notNull().default('0.00'),
  hmSaatIsi: numeric('hm_saat_isi', { precision: 14, scale: 2 }).notNull().default('0.00'),
  konsumsiLiterPerHm: numeric('konsumsi_liter_per_hm', { precision: 10, scale: 2 }).notNull().default('0.00'),
  isAnomali: boolean('is_anomali').notNull().default(false),
  biayaBbm: numeric('biaya_bbm', { precision: 20, scale: 2 }).notNull().default('0.00'),
  fotoDispenserUrl: text('foto_dispenser_url'),
  catatan: text('catatan'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const equipmentMaintenances = pgTable('equipment_maintenances', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  equipmentId: uuid('equipment_id')
    .notNull()
    .references(() => heavyEquipments.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id').references(() => projects.id, { onDelete: 'set null' }),
  jenis: text('jenis').notNull().default('preventive'),
  tanggalLapor: timestamp('tanggal_lapor', { withTimezone: true }).notNull().defaultNow(),
  tanggalSelesai: timestamp('tanggal_selesai', { withTimezone: true }),
  hmSaatServis: numeric('hm_saat_servis', { precision: 14, scale: 2 }).notNull().default('0.00'),
  deskripsi: text('deskripsi').notNull(),
  vendorId: uuid('vendor_id').references(() => masterVendors.id, { onDelete: 'set null' }),
  warehouseId: uuid('warehouse_id').references(() => warehouses.id, { onDelete: 'set null' }),
  sparePartMaterialId: uuid('spare_part_material_id').references(() => masterMaterials.id, {
    onDelete: 'set null',
  }),
  sparePartQty: numeric('spare_part_qty', { precision: 14, scale: 4 }).notNull().default('0.0000'),
  materialIssueId: uuid('material_issue_id').references(() => materialIssues.id, { onDelete: 'set null' }),
  biayaJasa: numeric('biaya_jasa', { precision: 20, scale: 2 }).notNull().default('0.00'),
  biayaSparepart: numeric('biaya_sparepart', { precision: 20, scale: 2 }).notNull().default('0.00'),
  totalBiaya: numeric('total_biaya', { precision: 20, scale: 2 }).notNull().default('0.00'),
  status: text('status').notNull().default('terbuka'),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

// --- FASE 6 TAHAP 7: BIAYA ALAT & SEWA INTERNAL ---

export const equipmentRateHistories = pgTable('equipment_rate_histories', {
  id: uuid('id').defaultRandom().primaryKey(),
  equipmentId: uuid('equipment_id')
    .notNull()
    .references(() => heavyEquipments.id, { onDelete: 'cascade' }),
  tarifJam: numeric('tarif_jam', { precision: 20, scale: 2 }).notNull().default('0.00'),
  tarifHari: numeric('tarif_hari', { precision: 20, scale: 2 }).notNull().default('0.00'),
  berlakuMulai: timestamp('berlaku_mulai', { withTimezone: true }).notNull().defaultNow(),
  catatan: text('catatan'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const equipmentPeriodicCharges = pgTable('equipment_periodic_charges', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  equipmentId: uuid('equipment_id')
    .notNull()
    .references(() => heavyEquipments.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  periodeMulai: timestamp('periode_mulai', { withTimezone: true }).notNull(),
  periodeSelesai: timestamp('periode_selesai', { withTimezone: true }).notNull(),
  totalJamKerja: numeric('total_jam_kerja', { precision: 12, scale: 2 }).notNull().default('0.00'),
  tarifJam: numeric('tarif_jam', { precision: 20, scale: 2 }).notNull().default('0.00'),
  totalBiaya: numeric('total_biaya', { precision: 20, scale: 2 }).notNull().default('0.00'),
  status: text('status').notNull().default('draft'),
  approvalRequestId: uuid('approval_request_id'),
  postedAt: timestamp('posted_at', { withTimezone: true }),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})

export const equipmentVendorRentals = pgTable('equipment_vendor_rentals', {
  id: uuid('id').defaultRandom().primaryKey(),
  nomor: text('nomor').notNull().unique(),
  equipmentId: uuid('equipment_id')
    .notNull()
    .references(() => heavyEquipments.id, { onDelete: 'restrict' }),
  vendorId: uuid('vendor_id')
    .notNull()
    .references(() => masterVendors.id, { onDelete: 'restrict' }),
  projectId: uuid('project_id')
    .notNull()
    .references(() => projects.id, { onDelete: 'restrict' }),
  nomorKontrakSewa: text('nomor_kontrak_sewa'),
  tanggalMulai: timestamp('tanggal_mulai', { withTimezone: true }).notNull(),
  tanggalSelesai: timestamp('tanggal_selesai', { withTimezone: true }),
  tarifSewa: numeric('tarif_sewa', { precision: 20, scale: 2 }).notNull().default('0.00'),
  satuanSewa: text('satuan_sewa').notNull().default('jam'),
  totalPemakaian: numeric('total_pemakaian', { precision: 12, scale: 2 }).notNull().default('0.00'),
  totalTagihan: numeric('total_tagihan', { precision: 20, scale: 2 }).notNull().default('0.00'),
  status: text('status').notNull().default('aktif'),
  catatan: text('catatan'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  createdBy: uuid('created_by'),
})
