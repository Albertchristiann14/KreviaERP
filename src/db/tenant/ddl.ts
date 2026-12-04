export interface TenantMigration {
  version: string
  sql: string
}

/**
 * Daftar migrasi berversi untuk setiap schema tenant (tenant_<slug>).
 * Bersifat idempoten dan dicatat di tabel schema_migrations.
 */
export const TENANT_MIGRATIONS: TenantMigration[] = [
  {
    version: '001_init_tenant',
    sql: `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nama TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  username TEXT,
  telepon TEXT,
  jabatan TEXT,
  password_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'aktif',
  must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
  last_login_at TIMESTAMPTZ,
  dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS roles (
  id SERIAL PRIMARY KEY,
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  deskripsi TEXT,
  is_system BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS permissions (
  id SERIAL PRIMARY KEY,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  module_slug TEXT NOT NULL,
  can_view BOOLEAN NOT NULL DEFAULT TRUE,
  can_create BOOLEAN NOT NULL DEFAULT FALSE,
  can_edit BOOLEAN NOT NULL DEFAULT FALSE,
  can_delete BOOLEAN NOT NULL DEFAULT FALSE,
  can_approve BOOLEAN NOT NULL DEFAULT FALSE,
  can_export BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (role_id, module_slug)
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS tenant_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  judul TEXT NOT NULL,
  pesan TEXT NOT NULL,
  tautan TEXT,
  dibaca BOOLEAN NOT NULL DEFAULT FALSE,
  dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs_tenant (
  id SERIAL PRIMARY KEY,
  actor_email TEXT NOT NULL,
  aksi TEXT NOT NULL,
  detail TEXT NOT NULL,
  waktu TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS dummy_module_records (
  id SERIAL PRIMARY KEY,
  module_slug TEXT NOT NULL,
  judul TEXT NOT NULL,
  referensi TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Aktif',
  nilai TEXT,
  dibuat_pada TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`,
  },
  {
    version: '002_shared_services',
    sql: `
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
ALTER TABLE permissions ADD COLUMN IF NOT EXISTS can_export BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS user_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  nama TEXT NOT NULL,
  jabatan TEXT,
  role_id INTEGER REFERENCES roles(id) ON DELETE SET NULL,
  token TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  accepted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS login_history (
  id SERIAL PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  ip_address TEXT,
  user_agent TEXT,
  logged_in_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tenant_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name TEXT NOT NULL,
  company_code TEXT NOT NULL DEFAULT 'KRV',
  npwp TEXT,
  address TEXT,
  phone TEXT,
  email TEXT,
  logo_url TEXT,
  currency TEXT NOT NULL DEFAULT 'IDR',
  fiscal_year_start INTEGER NOT NULL DEFAULT 1,
  print_config JSONB NOT NULL DEFAULT '{"preset":"ringkas","showCode":true,"showUnit":true,"showVolume":true,"showUnitPrice":true,"showAnalysisBreakdown":false,"showTerbilang":true,"showPageNumbers":true,"showLetterhead":true,"signersOrder":["Disusun Oleh","Diperiksa Oleh","Disetujui Oleh"]}'::jsonb,
  rab_config JSONB NOT NULL DEFAULT '{"defaultOverheadPercent":"10.00","defaultProfitPercent":"5.00","defaultPpnPercent":"11.00","roundingMode":"thousand","sectionOrder":[]}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

CREATE TABLE IF NOT EXISTS document_sequences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_type TEXT NOT NULL UNIQUE,
  prefix TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT '{KODE}/{PERUSAHAAN}/{TAHUN}/{BULAN}/{URUT:4}',
  reset_period TEXT NOT NULL DEFAULT 'monthly',
  current_year INTEGER NOT NULL DEFAULT 2026,
  current_month INTEGER NOT NULL DEFAULT 1,
  last_number INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_trails (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  table_name TEXT NOT NULL,
  record_id TEXT NOT NULL,
  action TEXT NOT NULL,
  actor_id UUID,
  actor_email TEXT NOT NULL,
  old_values JSONB,
  new_values JSONB,
  changed_fields JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_trails_record ON audit_trails (table_name, record_id, created_at DESC);

CREATE TABLE IF NOT EXISTS attachments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  storage_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE INDEX IF NOT EXISTS idx_attachments_entity ON attachments (entity_type, entity_id);
`,
  },
  {
    version: '003_approval_and_rbac',
    sql: `
CREATE TABLE IF NOT EXISTS approval_flows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_type TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS approval_flow_steps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_id UUID NOT NULL REFERENCES approval_flows(id) ON DELETE CASCADE,
  step_order INTEGER NOT NULL,
  approver_type TEXT NOT NULL DEFAULT 'role',
  role_id INTEGER REFERENCES roles(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  min_amount NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  max_amount NUMERIC(20, 2)
);

CREATE TABLE IF NOT EXISTS approval_delegations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delegator_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  delegate_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  start_date TIMESTAMPTZ NOT NULL,
  end_date TIMESTAMPTZ NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS approval_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_id UUID REFERENCES approval_flows(id) ON DELETE SET NULL,
  doc_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  doc_number TEXT NOT NULL,
  title TEXT NOT NULL,
  amount NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  current_step INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'menunggu',
  requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS approval_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id UUID NOT NULL REFERENCES approval_requests(id) ON DELETE CASCADE,
  step_order INTEGER NOT NULL,
  actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  comment TEXT,
  acted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS project_user_access (
  project_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_label TEXT NOT NULL DEFAULT 'Anggota Proyek',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (project_id, user_id)
);
`,
  },
  {
    version: '004_master_data',
    sql: `
CREATE TABLE IF NOT EXISTS master_branches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  alamat TEXT,
  telepon TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS master_departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS master_positions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS master_customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  npwp TEXT,
  alamat TEXT,
  pic TEXT,
  telepon TEXT,
  termin_bayar_hari INTEGER NOT NULL DEFAULT 30,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS master_vendors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  kategori TEXT NOT NULL DEFAULT 'Supplier',
  npwp TEXT,
  bank_name TEXT,
  bank_account TEXT,
  legal_doc_number TEXT,
  legal_doc_expires_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS master_units (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  base_unit_code TEXT,
  conversion_factor NUMERIC(20, 4) NOT NULL DEFAULT 1.0000,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS master_materials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  kategori TEXT NOT NULL DEFAULT 'Material',
  base_unit TEXT NOT NULL DEFAULT 'Unit',
  conversion_unit TEXT,
  conversion_factor NUMERIC(20, 4) NOT NULL DEFAULT 1.0000,
  specification TEXT,
  ref_price NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  min_stock NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS master_cost_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  jenis TEXT NOT NULL DEFAULT 'material',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS master_taxes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  jenis TEXT NOT NULL DEFAULT 'PPN',
  rate_percent NUMERIC(10, 4) NOT NULL DEFAULT 11.0000,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS master_bank_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  bank_name TEXT NOT NULL,
  account_number TEXT NOT NULL,
  account_holder TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'IDR',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);
`,
  },
  {
    version: '005_project_management',
    sql: `
CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  owner_id UUID REFERENCES master_customers(id) ON DELETE SET NULL,
  lokasi TEXT NOT NULL,
  jenis TEXT NOT NULL DEFAULT 'Gedung',
  nilai_kontrak NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  tanggal_mulai TIMESTAMPTZ NOT NULL,
  tanggal_selesai TIMESTAMPTZ NOT NULL,
  masa_pemeliharaan_hari INTEGER NOT NULL DEFAULT 180,
  retensi_percent NUMERIC(10, 4) NOT NULL DEFAULT 5.0000,
  uang_muka_percent NUMERIC(10, 4) NOT NULL DEFAULT 15.0000,
  ppn_percent NUMERIC(10, 4) NOT NULL DEFAULT 11.0000,
  pm_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'persiapan',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS wbs_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  parent_id UUID,
  kode_wbs TEXT NOT NULL,
  nama TEXT NOT NULL,
  bobot_percent NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  tanggal_mulai_rencana TIMESTAMPTZ NOT NULL,
  tanggal_selesai_rencana TIMESTAMPTZ NOT NULL,
  baseline_mulai TIMESTAMPTZ,
  baseline_selesai TIMESTAMPTZ,
  dependensi_id UUID,
  pic_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  urutan INTEGER NOT NULL DEFAULT 0,
  progres_aktual NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

CREATE TABLE IF NOT EXISTS project_progress_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  wbs_item_id UUID NOT NULL REFERENCES wbs_items(id) ON DELETE CASCADE,
  periode_label TEXT NOT NULL,
  tanggal_periode TIMESTAMPTZ NOT NULL,
  progres_rencana NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  progres_aktual NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  status TEXT NOT NULL DEFAULT 'draft',
  catatan TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

CREATE TABLE IF NOT EXISTS project_milestones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  nama TEXT NOT NULL,
  target_tanggal TIMESTAMPTZ NOT NULL,
  aktual_tanggal TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'rencana',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);
`,
  },
  {
    version: '006_rab_estimasi',
    sql: `
CREATE TABLE IF NOT EXISTS master_basic_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  kategori TEXT NOT NULL DEFAULT 'material',
  satuan TEXT NOT NULL,
  harga NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  periode_berlaku TEXT NOT NULL DEFAULT '2026-Q4',
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS basic_price_histories (
  id SERIAL PRIMARY KEY,
  basic_price_id UUID NOT NULL REFERENCES master_basic_prices(id) ON DELETE CASCADE,
  harga_lama NUMERIC(20, 2) NOT NULL,
  harga_baru NUMERIC(20, 2) NOT NULL,
  diubah_pada TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  diubah_oleh TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ahsp_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  uraian TEXT NOT NULL,
  satuan TEXT NOT NULL,
  sumber_referensi TEXT NOT NULL DEFAULT 'Internal',
  tahun INTEGER NOT NULL DEFAULT 2026,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  verified_by TEXT,
  verified_at TIMESTAMPTZ,
  total_harga NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS ahsp_components (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ahsp_id UUID NOT NULL REFERENCES ahsp_items(id) ON DELETE CASCADE,
  basic_price_id UUID REFERENCES master_basic_prices(id) ON DELETE SET NULL,
  kategori TEXT NOT NULL DEFAULT 'material',
  uraian TEXT NOT NULL,
  satuan TEXT NOT NULL,
  koefisien NUMERIC(20, 4) NOT NULL DEFAULT 1.0000,
  harga_dasar NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  subtotal NUMERIC(20, 2) NOT NULL DEFAULT 0.00
);

CREATE TABLE IF NOT EXISTS rab_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  nomor TEXT NOT NULL UNIQUE,
  judul TEXT NOT NULL,
  version_number INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'draft',
  is_active_budget BOOLEAN NOT NULL DEFAULT FALSE,
  overhead_percent NUMERIC(10, 4) NOT NULL DEFAULT 10.0000,
  profit_percent NUMERIC(10, 4) NOT NULL DEFAULT 5.0000,
  ppn_percent NUMERIC(10, 4) NOT NULL DEFAULT 11.0000,
  rounding_mode TEXT NOT NULL DEFAULT 'thousand',
  subtotal_langsung NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_overhead_profit NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_ppn NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  grand_total NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  revision_reason TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  locked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

CREATE TABLE IF NOT EXISTS rab_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rab_id UUID NOT NULL REFERENCES rab_documents(id) ON DELETE CASCADE,
  wbs_item_id UUID REFERENCES wbs_items(id) ON DELETE SET NULL,
  section_title TEXT,
  kode TEXT NOT NULL,
  uraian TEXT NOT NULL,
  satuan TEXT NOT NULL DEFAULT '-',
  kategori_biaya TEXT NOT NULL DEFAULT 'material',
  ahsp_id UUID REFERENCES ahsp_items(id) ON DELETE SET NULL,
  volume NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  harga_satuan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  jumlah NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  bobot_percent NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  is_section_header BOOLEAN NOT NULL DEFAULT FALSE,
  urutan INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS import_mapping_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nama TEXT NOT NULL,
  target_type TEXT NOT NULL,
  mapping_json JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);
`,
  },
]

export const TENANT_SCHEMA_DDL = TENANT_MIGRATIONS.map((m) => m.sql).join('\n')
