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
  {
    version: '007_vendor_management',
    sql: `
ALTER TABLE master_vendors
  ADD COLUMN IF NOT EXISTS alamat TEXT,
  ADD COLUMN IF NOT EXISTS pic_nama TEXT,
  ADD COLUMN IF NOT EXISTS pic_telepon TEXT,
  ADD COLUMN IF NOT EXISTS pic_email TEXT,
  ADD COLUMN IF NOT EXISTS termin_bayar_hari INTEGER NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'aktif',
  ADD COLUMN IF NOT EXISTS blacklist_reason TEXT,
  ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS is_sample BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS vendor_legal_docs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id UUID NOT NULL REFERENCES master_vendors(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL,
  doc_number TEXT NOT NULL,
  issued_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  attachment_id UUID REFERENCES attachments(id) ON DELETE SET NULL,
  catatan TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

CREATE TABLE IF NOT EXISTS vendor_evaluations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vendor_id UUID NOT NULL REFERENCES master_vendors(id) ON DELETE CASCADE,
  po_id UUID,
  po_number TEXT,
  periode_label TEXT NOT NULL,
  skor_kualitas NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
  skor_harga NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
  skor_ketepatan NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
  skor_pelayanan NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
  bobot_kualitas NUMERIC(5, 2) NOT NULL DEFAULT 30.00,
  bobot_harga NUMERIC(5, 2) NOT NULL DEFAULT 25.00,
  bobot_ketepatan NUMERIC(5, 2) NOT NULL DEFAULT 25.00,
  bobot_pelayanan NUMERIC(5, 2) NOT NULL DEFAULT 20.00,
  skor_total NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
  catatan TEXT,
  evaluated_by UUID,
  evaluated_by_email TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`,
  },
  {
    version: '008_inventory_ledger',
    sql: `
ALTER TABLE master_materials
  ADD COLUMN IF NOT EXISTS is_stock_item BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS is_sample BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS warehouses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  tipe TEXT NOT NULL DEFAULT 'pusat',
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  alamat TEXT,
  rak_bin TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS warehouse_user_access (
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (warehouse_id, user_id)
);

CREATE TABLE IF NOT EXISTS warehouse_min_stocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  material_id UUID NOT NULL REFERENCES master_materials(id) ON DELETE CASCADE,
  min_stock NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  UNIQUE (warehouse_id, material_id)
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  material_id UUID NOT NULL REFERENCES master_materials(id) ON DELETE RESTRICT,
  movement_type TEXT NOT NULL,
  ref_doc_type TEXT NOT NULL,
  ref_doc_id TEXT NOT NULL,
  ref_doc_number TEXT NOT NULL,
  qty_input NUMERIC(20, 4) NOT NULL,
  unit_input TEXT NOT NULL,
  conversion_factor_used NUMERIC(20, 4) NOT NULL DEFAULT 1.0000,
  qty_base NUMERIC(20, 4) NOT NULL,
  unit_cost NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  total_cost NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  balance_qty_after NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  balance_value_after NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  avg_cost_after NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  catatan TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE INDEX IF NOT EXISTS idx_stock_movements_wh_mat ON stock_movements (warehouse_id, material_id, created_at);

CREATE TABLE IF NOT EXISTS stock_fifo_layers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  material_id UUID NOT NULL REFERENCES master_materials(id) ON DELETE CASCADE,
  movement_id UUID NOT NULL REFERENCES stock_movements(id) ON DELETE CASCADE,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  qty_initial NUMERIC(20, 4) NOT NULL,
  qty_remaining NUMERIC(20, 4) NOT NULL,
  unit_cost NUMERIC(20, 2) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_fifo_layers_open ON stock_fifo_layers (warehouse_id, material_id, received_at) WHERE qty_remaining > 0;
`,
  },
  {
    version: '009_mr_pr_budget_control',
    sql: `
CREATE TABLE IF NOT EXISTS material_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  warehouse_id UUID REFERENCES warehouses(id) ON DELETE SET NULL,
  tanggal_dibutuhkan TIMESTAMPTZ NOT NULL,
  lokasi_kirim TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  cancel_reason TEXT,
  catatan TEXT,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

CREATE TABLE IF NOT EXISTS material_request_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mr_id UUID NOT NULL REFERENCES material_requests(id) ON DELETE CASCADE,
  material_id UUID REFERENCES master_materials(id) ON DELETE SET NULL,
  wbs_item_id UUID REFERENCES wbs_items(id) ON DELETE SET NULL,
  rab_item_id UUID REFERENCES rab_items(id) ON DELETE SET NULL,
  uraian TEXT NOT NULL,
  satuan TEXT NOT NULL,
  qty NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  catatan TEXT
);

CREATE TABLE IF NOT EXISTS purchase_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  mr_id UUID REFERENCES material_requests(id) ON DELETE SET NULL,
  project_id UUID REFERENCES projects(id) ON DELETE RESTRICT,
  is_non_project_overhead BOOLEAN NOT NULL DEFAULT FALSE,
  tanggal_dibutuhkan TIMESTAMPTZ NOT NULL,
  total_estimasi NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'draft',
  cancel_reason TEXT,
  catatan TEXT,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  locked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

CREATE TABLE IF NOT EXISTS purchase_request_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pr_id UUID NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE,
  material_id UUID REFERENCES master_materials(id) ON DELETE SET NULL,
  rab_item_id UUID REFERENCES rab_items(id) ON DELETE SET NULL,
  kategori_biaya TEXT NOT NULL DEFAULT 'material',
  uraian TEXT NOT NULL,
  satuan TEXT NOT NULL,
  qty NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  harga_estimasi NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  subtotal NUMERIC(20, 2) NOT NULL DEFAULT 0.00
);

CREATE TABLE IF NOT EXISTS budget_exceptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  rab_item_id UUID REFERENCES rab_items(id) ON DELETE SET NULL,
  kategori_biaya TEXT NOT NULL DEFAULT 'material',
  ref_doc_type TEXT NOT NULL,
  ref_doc_id TEXT NOT NULL,
  nominal_kelebihan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  alasan TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'menunggu',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);
`,
  },
  {
    version: '010_rfq_po_nonpo',
    sql: `
CREATE TABLE IF NOT EXISTS rfqs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  pr_id UUID REFERENCES purchase_requests(id) ON DELETE SET NULL,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  judul TEXT NOT NULL,
  batas_penawaran TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  selected_vendor_id UUID REFERENCES master_vendors(id) ON DELETE SET NULL,
  decision_reason TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

CREATE TABLE IF NOT EXISTS rfq_quotes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rfq_id UUID NOT NULL REFERENCES rfqs(id) ON DELETE CASCADE,
  vendor_id UUID NOT NULL REFERENCES master_vendors(id) ON DELETE RESTRICT,
  termin_bayar_hari INTEGER NOT NULL DEFAULT 30,
  lead_time_hari INTEGER NOT NULL DEFAULT 7,
  total_penawaran NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  catatan TEXT,
  is_winner BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rfq_quote_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id UUID NOT NULL REFERENCES rfq_quotes(id) ON DELETE CASCADE,
  pr_item_id UUID REFERENCES purchase_request_items(id) ON DELETE SET NULL,
  material_id UUID REFERENCES master_materials(id) ON DELETE SET NULL,
  uraian TEXT NOT NULL,
  satuan TEXT NOT NULL,
  qty NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  harga_satuan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  subtotal NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  is_winner BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  root_po_id UUID,
  version_number INTEGER NOT NULL DEFAULT 1,
  pr_id UUID REFERENCES purchase_requests(id) ON DELETE SET NULL,
  rfq_id UUID REFERENCES rfqs(id) ON DELETE SET NULL,
  vendor_id UUID NOT NULL REFERENCES master_vendors(id) ON DELETE RESTRICT,
  project_id UUID REFERENCES projects(id) ON DELETE RESTRICT,
  warehouse_id UUID REFERENCES warehouses(id) ON DELETE SET NULL,
  is_direct_to_project BOOLEAN NOT NULL DEFAULT FALSE,
  alamat_kirim TEXT NOT NULL,
  tanggal_kirim_janji TIMESTAMPTZ NOT NULL,
  termin_bayar_hari INTEGER NOT NULL DEFAULT 30,
  tax_id UUID REFERENCES master_taxes(id) ON DELETE SET NULL,
  ppn_percent NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  pph_percent NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  diskon NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  ongkos_kirim NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  subtotal NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_ppn NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_pph NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  grand_total NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'draft',
  cancel_reason TEXT,
  revision_reason TEXT,
  catatan TEXT,
  syarat TEXT,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  locked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

CREATE TABLE IF NOT EXISTS purchase_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  po_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  material_id UUID REFERENCES master_materials(id) ON DELETE SET NULL,
  rab_item_id UUID REFERENCES rab_items(id) ON DELETE SET NULL,
  kategori_biaya TEXT NOT NULL DEFAULT 'material',
  uraian TEXT NOT NULL,
  satuan TEXT NOT NULL,
  qty_ordered NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  qty_received NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  harga_satuan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  subtotal NUMERIC(20, 2) NOT NULL DEFAULT 0.00
);

CREATE TABLE IF NOT EXISTS non_po_purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID REFERENCES projects(id) ON DELETE RESTRICT,
  warehouse_id UUID REFERENCES warehouses(id) ON DELETE SET NULL,
  vendor_id UUID REFERENCES master_vendors(id) ON DELETE SET NULL,
  is_direct_to_project BOOLEAN NOT NULL DEFAULT TRUE,
  rab_item_id UUID REFERENCES rab_items(id) ON DELETE SET NULL,
  kategori_biaya TEXT NOT NULL DEFAULT 'material',
  material_id UUID REFERENCES master_materials(id) ON DELETE SET NULL,
  uraian TEXT NOT NULL,
  satuan TEXT NOT NULL DEFAULT 'unit',
  qty NUMERIC(20, 4) NOT NULL DEFAULT 1.0000,
  harga_satuan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  total_nominal NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  alasan TEXT NOT NULL,
  attachment_id UUID REFERENCES attachments(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  posted_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);
`,
  },
  {
    version: '011_grn_retur_transfer_issue_opname',
    sql: `
CREATE TABLE IF NOT EXISTS goods_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  po_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE RESTRICT,
  warehouse_id UUID REFERENCES warehouses(id) ON DELETE SET NULL,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  is_direct_to_project BOOLEAN NOT NULL DEFAULT FALSE,
  surat_jalan_nomor TEXT NOT NULL,
  tanggal_terima TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'draft',
  reversal_reason TEXT,
  reversed_by_grn_id UUID,
  catatan TEXT,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  posted_at TIMESTAMPTZ,
  posted_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

CREATE TABLE IF NOT EXISTS goods_receipt_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  grn_id UUID NOT NULL REFERENCES goods_receipts(id) ON DELETE CASCADE,
  po_item_id UUID NOT NULL REFERENCES purchase_order_items(id) ON DELETE RESTRICT,
  material_id UUID REFERENCES master_materials(id) ON DELETE SET NULL,
  rab_item_id UUID REFERENCES rab_items(id) ON DELETE SET NULL,
  kategori_biaya TEXT NOT NULL DEFAULT 'material',
  uraian TEXT NOT NULL,
  satuan TEXT NOT NULL,
  qty_received NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  qty_rejected NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  reject_reason TEXT,
  harga_satuan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  subtotal NUMERIC(20, 2) NOT NULL DEFAULT 0.00
);

CREATE TABLE IF NOT EXISTS vendor_returns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  grn_id UUID NOT NULL REFERENCES goods_receipts(id) ON DELETE RESTRICT,
  vendor_id UUID NOT NULL REFERENCES master_vendors(id) ON DELETE RESTRICT,
  warehouse_id UUID REFERENCES warehouses(id) ON DELETE SET NULL,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  alasan TEXT NOT NULL,
  total_nilai NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'draft',
  posted_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS vendor_return_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  return_id UUID NOT NULL REFERENCES vendor_returns(id) ON DELETE CASCADE,
  grn_item_id UUID REFERENCES goods_receipt_items(id) ON DELETE SET NULL,
  material_id UUID REFERENCES master_materials(id) ON DELETE SET NULL,
  rab_item_id UUID REFERENCES rab_items(id) ON DELETE SET NULL,
  kategori_biaya TEXT NOT NULL DEFAULT 'material',
  uraian TEXT NOT NULL,
  satuan TEXT NOT NULL,
  qty NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  harga_satuan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  subtotal NUMERIC(20, 2) NOT NULL DEFAULT 0.00
);

CREATE TABLE IF NOT EXISTS material_issues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  wbs_item_id UUID REFERENCES wbs_items(id) ON DELETE SET NULL,
  rab_item_id UUID REFERENCES rab_items(id) ON DELETE SET NULL,
  tanggal_keluar TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  catatan TEXT,
  total_nilai NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'draft',
  posted_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS material_issue_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  issue_id UUID NOT NULL REFERENCES material_issues(id) ON DELETE CASCADE,
  material_id UUID NOT NULL REFERENCES master_materials(id) ON DELETE RESTRICT,
  rab_item_id UUID REFERENCES rab_items(id) ON DELETE SET NULL,
  uraian TEXT NOT NULL,
  satuan TEXT NOT NULL,
  qty NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  unit_cost NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  total_cost NUMERIC(20, 2) NOT NULL DEFAULT 0.00
);

CREATE TABLE IF NOT EXISTS stock_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  from_warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  to_warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'draft',
  catatan TEXT,
  shipped_at TIMESTAMPTZ,
  received_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS stock_transfer_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_id UUID NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
  material_id UUID NOT NULL REFERENCES master_materials(id) ON DELETE RESTRICT,
  uraian TEXT NOT NULL,
  satuan TEXT NOT NULL,
  qty_sent NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  qty_received NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  unit_cost NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  discrepancy_note TEXT
);

CREATE TABLE IF NOT EXISTS stock_opnames (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  warehouse_id UUID NOT NULL REFERENCES warehouses(id) ON DELETE RESTRICT,
  tanggal_opname TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'draft',
  catatan TEXT,
  posted_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS stock_opname_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opname_id UUID NOT NULL REFERENCES stock_opnames(id) ON DELETE CASCADE,
  material_id UUID NOT NULL REFERENCES master_materials(id) ON DELETE RESTRICT,
  uraian TEXT NOT NULL,
  satuan TEXT NOT NULL,
  system_qty NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  physical_qty NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  diff_qty NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  unit_cost NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  diff_value NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  catatan TEXT
);
`,
  },
  {
    version: '012_cost_entries_and_outbox',
    sql: `
CREATE TABLE IF NOT EXISTS project_cost_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  rab_item_id UUID REFERENCES rab_items(id) ON DELETE SET NULL,
  kategori_biaya TEXT NOT NULL DEFAULT 'material',
  source_type TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_number TEXT NOT NULL,
  jumlah NUMERIC(20, 2) NOT NULL,
  tanggal TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  catatan TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE INDEX IF NOT EXISTS idx_project_cost_entries_proj ON project_cost_entries (project_id, kategori_biaya);

CREATE TABLE IF NOT EXISTS accounting_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type TEXT NOT NULL,
  source_doc_type TEXT NOT NULL,
  source_doc_id TEXT NOT NULL,
  source_doc_number TEXT NOT NULL,
  payload_json JSONB NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);
`,
  },
  {
    version: '013_finance_coa_periods_opening',
    sql: `
CREATE TABLE IF NOT EXISTS chart_of_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  parent_id UUID,
  kategori TEXT NOT NULL,
  normal_balance TEXT NOT NULL,
  is_header BOOLEAN NOT NULL DEFAULT FALSE,
  currency TEXT NOT NULL DEFAULT 'IDR',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS account_mappings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  mapping_key TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL,
  account_id UUID REFERENCES chart_of_accounts(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

CREATE TABLE IF NOT EXISTS accounting_periods (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tahun INTEGER NOT NULL,
  bulan INTEGER NOT NULL,
  nama TEXT NOT NULL,
  start_date TIMESTAMPTZ NOT NULL,
  end_date TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'terbuka',
  closed_at TIMESTAMPTZ,
  closed_by UUID,
  reopened_at TIMESTAMPTZ,
  reopened_by UUID,
  reopen_reason TEXT,
  UNIQUE (tahun, bulan)
);

CREATE TABLE IF NOT EXISTS finance_opening_balances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  tanggal TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  total_debit NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  total_kredit NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  catatan TEXT,
  posted_at TIMESTAMPTZ,
  posted_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS finance_opening_balance_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opening_id UUID NOT NULL REFERENCES finance_opening_balances(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES chart_of_accounts(id) ON DELETE RESTRICT,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  vendor_id UUID REFERENCES master_vendors(id) ON DELETE SET NULL,
  customer_id UUID REFERENCES master_customers(id) ON DELETE SET NULL,
  debit NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  kredit NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  catatan TEXT
);
`,
  },
  {
    version: '014_journal_engine',
    sql: `
CREATE TABLE IF NOT EXISTS journal_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  tanggal TIMESTAMPTZ NOT NULL,
  period_id UUID REFERENCES accounting_periods(id) ON DELETE RESTRICT,
  source_doc_type TEXT NOT NULL DEFAULT 'manual',
  source_doc_id TEXT NOT NULL DEFAULT 'manual',
  source_doc_number TEXT NOT NULL DEFAULT '-',
  journal_type TEXT NOT NULL DEFAULT 'manual',
  reversed_journal_id UUID,
  reversal_reason TEXT,
  deskripsi TEXT NOT NULL,
  total_debit NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  total_kredit NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'draft',
  is_accrual_auto_reverse BOOLEAN NOT NULL DEFAULT FALSE,
  auto_reverse_date TIMESTAMPTZ,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  posted_at TIMESTAMPTZ,
  posted_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

CREATE INDEX IF NOT EXISTS idx_journal_entries_source ON journal_entries (source_doc_type, source_doc_id);
CREATE INDEX IF NOT EXISTS idx_journal_entries_tanggal ON journal_entries (tanggal);

CREATE TABLE IF NOT EXISTS journal_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_id UUID NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES chart_of_accounts(id) ON DELETE RESTRICT,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  branch_id UUID REFERENCES master_branches(id) ON DELETE SET NULL,
  department_id UUID REFERENCES master_departments(id) ON DELETE SET NULL,
  vendor_id UUID REFERENCES master_vendors(id) ON DELETE SET NULL,
  customer_id UUID REFERENCES master_customers(id) ON DELETE SET NULL,
  debit NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  kredit NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  deskripsi TEXT
);

CREATE INDEX IF NOT EXISTS idx_journal_lines_account ON journal_lines (account_id);
CREATE INDEX IF NOT EXISTS idx_journal_lines_project ON journal_lines (project_id);

CREATE TABLE IF NOT EXISTS recurring_journals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nama TEXT NOT NULL,
  frekuensi TEXT NOT NULL DEFAULT 'bulanan',
  next_run_date TIMESTAMPTZ NOT NULL,
  lines_json JSONB NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE OR REPLACE FUNCTION fn_enforce_journal_immutability()
RETURNS TRIGGER AS $$
DECLARE
  v_sum_debit NUMERIC(20,2);
  v_sum_kredit NUMERIC(20,2);
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status IN ('posted', 'reversed') THEN
      RAISE EXCEPTION 'Jurnal yang sudah diposting bersifat immutable dan tidak boleh dihapus.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.status IN ('posted', 'reversed') THEN
      -- Hanya izinkan transisi status posted -> reversed tanpa mengubah angka/deskripsi
      IF OLD.status = 'posted' AND NEW.status = 'reversed'
         AND NEW.total_debit = OLD.total_debit
         AND NEW.total_kredit = OLD.total_kredit
         AND NEW.tanggal = OLD.tanggal THEN
        RETURN NEW;
      END IF;
      RAISE EXCEPTION 'Jurnal yang sudah diposting bersifat immutable. Gunakan jurnal pembalik (reversal).';
    END IF;

    IF NEW.status = 'posted' THEN
      SELECT COALESCE(SUM(debit), 0), COALESCE(SUM(kredit), 0)
        INTO v_sum_debit, v_sum_kredit
        FROM journal_lines
        WHERE journal_id = NEW.id;
      IF v_sum_debit <= 0 OR v_sum_debit <> v_sum_kredit OR NEW.total_debit <> v_sum_debit OR NEW.total_kredit <> v_sum_kredit THEN
        RAISE EXCEPTION 'Jurnal tidak seimbang (Debit=% Kredit=%). Posting ditolak database.', v_sum_debit, v_sum_kredit;
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_journal_entries_immutable ON journal_entries;
CREATE TRIGGER trg_journal_entries_immutable
  BEFORE UPDATE OR DELETE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION fn_enforce_journal_immutability();

CREATE OR REPLACE FUNCTION fn_enforce_journal_lines_immutability()
RETURNS TRIGGER AS $$
DECLARE
  v_status TEXT;
BEGIN
  SELECT status INTO v_status FROM journal_entries WHERE id = COALESCE(OLD.journal_id, NEW.journal_id);
  IF v_status IN ('posted', 'reversed') THEN
    RAISE EXCEPTION 'Baris jurnal yang sudah diposting tidak boleh diubah atau dihapus.';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_journal_lines_immutable ON journal_lines;
CREATE TRIGGER trg_journal_lines_immutable
  BEFORE INSERT OR UPDATE OR DELETE ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION fn_enforce_journal_lines_immutability();
`,
  },
  {
    version: '015_outbox_consumer',
    sql: `
ALTER TABLE accounting_outbox
  ADD COLUMN IF NOT EXISTS journal_id UUID REFERENCES journal_entries(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS error_message TEXT,
  ADD COLUMN IF NOT EXISTS retry_count INTEGER NOT NULL DEFAULT 0;
`,
  },
  {
    version: '016_account_payable',
    sql: `
CREATE TABLE IF NOT EXISTS cash_bank_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  tipe TEXT NOT NULL DEFAULT 'bank',
  bank_name TEXT,
  account_number TEXT,
  coa_account_id UUID NOT NULL REFERENCES chart_of_accounts(id) ON DELETE RESTRICT,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS vendor_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  vendor_invoice_number TEXT NOT NULL,
  faktur_pajak_nomor TEXT,
  vendor_id UUID NOT NULL REFERENCES master_vendors(id) ON DELETE RESTRICT,
  po_id UUID REFERENCES purchase_orders(id) ON DELETE SET NULL,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  tanggal_invoice TIMESTAMPTZ NOT NULL,
  tanggal_jatuh_tempo TIMESTAMPTZ NOT NULL,
  ppn_percent NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  pph_percent NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  subtotal NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_ppn NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_pph NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  uang_muka_dipotong NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  price_variance NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  total_tagihan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  paid_amount NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  sisa_tagihan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  matching_status TEXT NOT NULL DEFAULT 'cocok',
  is_retention_subkon BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'draft',
  journal_id UUID REFERENCES journal_entries(id) ON DELETE SET NULL,
  cancel_reason TEXT,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

CREATE TABLE IF NOT EXISTS vendor_invoice_grns (
  invoice_id UUID NOT NULL REFERENCES vendor_invoices(id) ON DELETE CASCADE,
  grn_id UUID NOT NULL REFERENCES goods_receipts(id) ON DELETE RESTRICT,
  PRIMARY KEY (invoice_id, grn_id)
);

CREATE TABLE IF NOT EXISTS vendor_invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES vendor_invoices(id) ON DELETE CASCADE,
  grn_item_id UUID REFERENCES goods_receipt_items(id) ON DELETE SET NULL,
  uraian TEXT NOT NULL,
  satuan TEXT NOT NULL,
  qty NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  harga_satuan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  subtotal NUMERIC(20, 2) NOT NULL DEFAULT 0.00
);

CREATE TABLE IF NOT EXISTS ap_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  vendor_id UUID NOT NULL REFERENCES master_vendors(id) ON DELETE RESTRICT,
  cash_bank_account_id UUID NOT NULL REFERENCES cash_bank_accounts(id) ON DELETE RESTRICT,
  tanggal_bayar TIMESTAMPTZ NOT NULL,
  total_bayar NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  referensi_bank TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  journal_id UUID REFERENCES journal_entries(id) ON DELETE SET NULL,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS ap_payment_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES ap_payments(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL REFERENCES vendor_invoices(id) ON DELETE RESTRICT,
  amount_allocated NUMERIC(20, 2) NOT NULL
);

CREATE TABLE IF NOT EXISTS vendor_debit_notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  vendor_id UUID NOT NULL REFERENCES master_vendors(id) ON DELETE RESTRICT,
  return_id UUID REFERENCES vendor_returns(id) ON DELETE SET NULL,
  invoice_id UUID REFERENCES vendor_invoices(id) ON DELETE SET NULL,
  nominal NUMERIC(20, 2) NOT NULL,
  alasan TEXT NOT NULL,
  journal_id UUID REFERENCES journal_entries(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);
`,
  },
  {
    version: '017_cash_bank_advance_reconcile',
    sql: `
CREATE TABLE IF NOT EXISTS cash_bank_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  tipe TEXT NOT NULL,
  account_id UUID NOT NULL REFERENCES cash_bank_accounts(id) ON DELETE RESTRICT,
  to_account_id UUID REFERENCES cash_bank_accounts(id) ON DELETE RESTRICT,
  counter_coa_id UUID REFERENCES chart_of_accounts(id) ON DELETE SET NULL,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  tanggal TIMESTAMPTZ NOT NULL,
  nominal NUMERIC(20, 2) NOT NULL,
  deskripsi TEXT NOT NULL,
  attachment_id UUID REFERENCES attachments(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  journal_id UUID REFERENCES journal_entries(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS cash_advances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  cash_bank_account_id UUID REFERENCES cash_bank_accounts(id) ON DELETE SET NULL,
  tanggal_pengajuan TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  nominal_pengajuan NUMERIC(20, 2) NOT NULL,
  nominal_realisasi NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  selisih NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  keperluan TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'diajukan',
  disburse_journal_id UUID REFERENCES journal_entries(id) ON DELETE SET NULL,
  realize_journal_id UUID REFERENCES journal_entries(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS reimbursements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  expense_coa_id UUID NOT NULL REFERENCES chart_of_accounts(id) ON DELETE RESTRICT,
  tanggal TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  nominal NUMERIC(20, 2) NOT NULL,
  deskripsi TEXT NOT NULL,
  attachment_id UUID REFERENCES attachments(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'diajukan',
  journal_id UUID REFERENCES journal_entries(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS bank_statement_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cash_bank_account_id UUID NOT NULL REFERENCES cash_bank_accounts(id) ON DELETE CASCADE,
  tanggal TIMESTAMPTZ NOT NULL,
  referensi TEXT,
  deskripsi TEXT NOT NULL,
  debit NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  kredit NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  matched_tx_id UUID REFERENCES cash_bank_transactions(id) ON DELETE SET NULL,
  is_reconciled BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`,
  },
  {
    version: '018_account_receivable',
    sql: `
CREATE TABLE IF NOT EXISTS customer_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  faktur_pajak_keluaran TEXT,
  customer_id UUID NOT NULL REFERENCES master_customers(id) ON DELETE RESTRICT,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  tanggal_invoice TIMESTAMPTZ NOT NULL,
  tanggal_jatuh_tempo TIMESTAMPTZ NOT NULL,
  ppn_percent NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  subtotal NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_ppn NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  total_tagihan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  paid_amount NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  sisa_tagihan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  is_retention_owner BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'posted',
  journal_id UUID REFERENCES journal_entries(id) ON DELETE SET NULL,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS customer_invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES customer_invoices(id) ON DELETE CASCADE,
  uraian TEXT NOT NULL,
  satuan TEXT NOT NULL DEFAULT 'unit',
  qty NUMERIC(20, 4) NOT NULL DEFAULT 1.0000,
  harga_satuan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  subtotal NUMERIC(20, 2) NOT NULL DEFAULT 0.00
);

CREATE TABLE IF NOT EXISTS ar_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES master_customers(id) ON DELETE RESTRICT,
  cash_bank_account_id UUID NOT NULL REFERENCES cash_bank_accounts(id) ON DELETE RESTRICT,
  tanggal_terima TIMESTAMPTZ NOT NULL,
  total_diterima NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  pph_dipotong_customer NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  bukti_potong_nomor TEXT,
  kelebihan_bayar NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  journal_id UUID REFERENCES journal_entries(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS ar_receipt_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id UUID NOT NULL REFERENCES ar_receipts(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL REFERENCES customer_invoices(id) ON DELETE RESTRICT,
  amount_allocated NUMERIC(20, 2) NOT NULL
);
`,
  },
  {
    version: '019_revenue_recognition',
    sql: `
CREATE TABLE IF NOT EXISTS revenue_recognitions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  periode_label TEXT NOT NULL,
  metode TEXT NOT NULL DEFAULT 'physical_progress',
  nilai_kontrak NUMERIC(20, 2) NOT NULL,
  persen_progres NUMERIC(10, 4) NOT NULL,
  pendapatan_kumulatif NUMERIC(20, 2) NOT NULL,
  pendapatan_sebelumnya NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  pendapatan_periode_ini NUMERIC(20, 2) NOT NULL,
  biaya_aktual NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  laba_kotor NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'diajukan',
  journal_id UUID REFERENCES journal_entries(id) ON DELETE SET NULL,
  catatan TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);
`,
  },
  {
    version: '020_subcon_contracts_guarantees',
    sql: `
CREATE TABLE IF NOT EXISTS subcon_contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  vendor_id UUID NOT NULL REFERENCES master_vendors(id) ON DELETE RESTRICT,
  judul TEXT NOT NULL,
  ruang_lingkup TEXT NOT NULL DEFAULT '',
  jenis_kontrak TEXT NOT NULL DEFAULT 'unit_price',
  tanggal_kontrak TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  tanggal_mulai TIMESTAMPTZ NOT NULL,
  tanggal_selesai TIMESTAMPTZ NOT NULL,
  nilai_kontrak_awal NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  total_addendum NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_kontrak_efektif NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  uang_muka_pct NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  retensi_pct NUMERIC(10, 4) NOT NULL DEFAULT 5.0000,
  masa_pemeliharaan_hari INTEGER NOT NULL DEFAULT 180,
  denda_per_hari_pct NUMERIC(10, 4) NOT NULL DEFAULT 0.1000,
  denda_max_pct NUMERIC(10, 4) NOT NULL DEFAULT 5.0000,
  ppn_tax_id UUID REFERENCES master_taxes(id) ON DELETE SET NULL,
  ppn_rate_pct NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  pph_tax_id UUID REFERENCES master_taxes(id) ON DELETE SET NULL,
  pph_rate_pct NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  termin_pembayaran_desc TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  locked_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ,
  approved_by UUID,
  catatan TEXT,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_subcon_contracts_project ON subcon_contracts (project_id);
CREATE INDEX IF NOT EXISTS idx_subcon_contracts_vendor ON subcon_contracts (vendor_id);

CREATE TABLE IF NOT EXISTS subcon_contract_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id UUID NOT NULL REFERENCES subcon_contracts(id) ON DELETE CASCADE,
  rab_item_id UUID REFERENCES rab_items(id) ON DELETE SET NULL,
  wbs_item_id UUID REFERENCES wbs_items(id) ON DELETE SET NULL,
  kode TEXT NOT NULL DEFAULT '',
  uraian TEXT NOT NULL,
  satuan TEXT NOT NULL DEFAULT 'ls',
  volume_awal NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  volume_addendum NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  volume_efektif NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  harga_satuan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  subtotal_awal NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  subtotal_efektif NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_subcon_contract_items_contract ON subcon_contract_items (contract_id);
CREATE INDEX IF NOT EXISTS idx_subcon_contract_items_rab ON subcon_contract_items (rab_item_id);

CREATE TABLE IF NOT EXISTS contract_guarantees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_type TEXT NOT NULL DEFAULT 'subcon',
  contract_id UUID NOT NULL,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  jenis TEXT NOT NULL,
  nomor TEXT NOT NULL,
  penerbit TEXT NOT NULL,
  nilai NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  tanggal_terbit TIMESTAMPTZ NOT NULL,
  berlaku_sampai TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'aktif',
  catatan TEXT,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

CREATE INDEX IF NOT EXISTS idx_contract_guarantees_ref ON contract_guarantees (contract_type, contract_id);
CREATE INDEX IF NOT EXISTS idx_contract_guarantees_expiry ON contract_guarantees (berlaku_sampai);
`,
  },
  {
    version: '021_subcon_opname_termin',
    sql: `
CREATE TABLE IF NOT EXISTS subcon_opnames (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  contract_id UUID NOT NULL REFERENCES subcon_contracts(id) ON DELETE RESTRICT,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  periode_label TEXT NOT NULL,
  tanggal_opname TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  nilai_kumulatif NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_sebelumnya NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_periode_ini NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  persen_kumulatif NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  status TEXT NOT NULL DEFAULT 'draft',
  verified_by UUID,
  verified_at TIMESTAMPTZ,
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  locked_at TIMESTAMPTZ,
  is_reversal BOOLEAN NOT NULL DEFAULT FALSE,
  reversed_opname_id UUID,
  reversal_reason TEXT,
  catatan TEXT,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_subcon_opnames_contract ON subcon_opnames (contract_id);

CREATE TABLE IF NOT EXISTS subcon_opname_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opname_id UUID NOT NULL REFERENCES subcon_opnames(id) ON DELETE CASCADE,
  contract_item_id UUID NOT NULL REFERENCES subcon_contract_items(id) ON DELETE RESTRICT,
  volume_kontrak_efektif NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  volume_lalu NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  volume_periode_ini NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  volume_kumulatif NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  persen_kumulatif NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  harga_satuan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_kumulatif NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_periode_ini NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  catatan TEXT
);

CREATE INDEX IF NOT EXISTS idx_subcon_opname_items_opname ON subcon_opname_items (opname_id);

CREATE TABLE IF NOT EXISTS subcon_payment_certificates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  contract_id UUID NOT NULL REFERENCES subcon_contracts(id) ON DELETE RESTRICT,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  vendor_id UUID NOT NULL REFERENCES master_vendors(id) ON DELETE RESTRICT,
  opname_id UUID REFERENCES subcon_opnames(id) ON DELETE RESTRICT,
  termin_ke INTEGER NOT NULL DEFAULT 1,
  tanggal_sertifikat TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  tanggal_jatuh_tempo TIMESTAMPTZ NOT NULL,
  nilai_pekerjaan_kumulatif NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_pekerjaan_sebelumnya NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_pekerjaan_periode_ini NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  potongan_uang_muka NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  potongan_retensi NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  potongan_denda NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  potongan_material NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  potongan_lain NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  dpp_periode_ini NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  ppn_rate_pct NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  nilai_ppn NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  pph_rate_pct NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  nilai_pph NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_dibayar NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  vendor_invoice_id UUID REFERENCES vendor_invoices(id) ON DELETE SET NULL,
  journal_id UUID REFERENCES journal_entries(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  locked_at TIMESTAMPTZ,
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  is_reversal BOOLEAN NOT NULL DEFAULT FALSE,
  reversed_certificate_id UUID,
  reversal_reason TEXT,
  catatan TEXT,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_subcon_cert_contract ON subcon_payment_certificates (contract_id);
`,
  },
  {
    version: '022_subcon_retention_penalty_freeissue',
    sql: `
CREATE TABLE IF NOT EXISTS subcon_retention_releases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  contract_id UUID NOT NULL REFERENCES subcon_contracts(id) ON DELETE RESTRICT,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  vendor_id UUID NOT NULL REFERENCES master_vendors(id) ON DELETE RESTRICT,
  tanggal_pencairan TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  tanggal_jatuh_tempo TIMESTAMPTZ NOT NULL,
  nilai_pencairan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  catatan TEXT,
  vendor_invoice_id UUID REFERENCES vendor_invoices(id) ON DELETE SET NULL,
  journal_id UUID REFERENCES journal_entries(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  locked_at TIMESTAMPTZ,
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_subcon_ret_rel_contract ON subcon_retention_releases (contract_id);

CREATE TABLE IF NOT EXISTS subcon_penalties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  contract_id UUID NOT NULL REFERENCES subcon_contracts(id) ON DELETE RESTRICT,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  vendor_id UUID NOT NULL REFERENCES master_vendors(id) ON DELETE RESTRICT,
  tanggal_hitung TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  tanggal_rencana_selesai TIMESTAMPTZ NOT NULL,
  tanggal_realisasi TIMESTAMPTZ NOT NULL,
  hari_terlambat INTEGER NOT NULL DEFAULT 0,
  denda_otomatis NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  denda_final NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  is_manual_override BOOLEAN NOT NULL DEFAULT FALSE,
  alasan_penyesuaian TEXT,
  certificate_id UUID REFERENCES subcon_payment_certificates(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

CREATE INDEX IF NOT EXISTS idx_subcon_penalties_contract ON subcon_penalties (contract_id);

ALTER TABLE material_issues
  ADD COLUMN IF NOT EXISTS charge_to_subcon_contract_id UUID REFERENCES subcon_contracts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS charged_certificate_id UUID REFERENCES subcon_payment_certificates(id) ON DELETE SET NULL;
`,
  },
  {
    version: '023_owner_contracts_dp_bap',
    sql: `
CREATE TABLE IF NOT EXISTS owner_contracts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL REFERENCES master_customers(id) ON DELETE RESTRICT,
  judul TEXT NOT NULL,
  billing_pattern TEXT NOT NULL DEFAULT 'progress',
  revenue_mode_rule TEXT NOT NULL DEFAULT 'close_unbilled_ar',
  tanggal_kontrak TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  tanggal_mulai TIMESTAMPTZ NOT NULL,
  tanggal_selesai TIMESTAMPTZ NOT NULL,
  nilai_kontrak_awal NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  total_addendum NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_kontrak_efektif NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  uang_muka_pct NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  retensi_pct NUMERIC(10, 4) NOT NULL DEFAULT 5.0000,
  masa_pemeliharaan_hari INTEGER NOT NULL DEFAULT 180,
  denda_per_hari_pct NUMERIC(10, 4) NOT NULL DEFAULT 0.1000,
  denda_max_pct NUMERIC(10, 4) NOT NULL DEFAULT 5.0000,
  ppn_tax_id UUID REFERENCES master_taxes(id) ON DELETE SET NULL,
  ppn_rate_pct NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  pph_tax_id UUID REFERENCES master_taxes(id) ON DELETE SET NULL,
  pph_rate_pct NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  status TEXT NOT NULL DEFAULT 'draft',
  locked_at TIMESTAMPTZ,
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  catatan TEXT,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_owner_contracts_project ON owner_contracts (project_id);

CREATE TABLE IF NOT EXISTS owner_contract_milestones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id UUID NOT NULL REFERENCES owner_contracts(id) ON DELETE CASCADE,
  termin_ke INTEGER NOT NULL DEFAULT 1,
  nama TEXT NOT NULL,
  persen_tagihan NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  nilai_tagihan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  target_tanggal TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'rencana'
);

CREATE TABLE IF NOT EXISTS owner_down_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  contract_id UUID NOT NULL REFERENCES owner_contracts(id) ON DELETE RESTRICT,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL REFERENCES master_customers(id) ON DELETE RESTRICT,
  tanggal_terima TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  nilai_uang_muka NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_terpakai NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  cash_bank_account_id UUID REFERENCES cash_bank_accounts(id) ON DELETE SET NULL,
  journal_id UUID REFERENCES journal_entries(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  locked_at TIMESTAMPTZ,
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  catatan TEXT,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

CREATE TABLE IF NOT EXISTS owner_baps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  contract_id UUID NOT NULL REFERENCES owner_contracts(id) ON DELETE RESTRICT,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL REFERENCES master_customers(id) ON DELETE RESTRICT,
  periode_label TEXT NOT NULL,
  tanggal_bap TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  persen_progres_project NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  persen_kumulatif NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  nilai_prestasi_kumulatif NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_prestasi_sebelumnya NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_prestasi_periode_ini NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  is_adjusted BOOLEAN NOT NULL DEFAULT FALSE,
  alasan_penyesuaian TEXT,
  owner_signer_name TEXT,
  signed_by_owner_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'draft',
  locked_at TIMESTAMPTZ,
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  catatan TEXT,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS owner_bap_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bap_id UUID NOT NULL REFERENCES owner_baps(id) ON DELETE CASCADE,
  rab_item_id UUID REFERENCES rab_items(id) ON DELETE SET NULL,
  kode TEXT NOT NULL DEFAULT '',
  uraian TEXT NOT NULL,
  satuan TEXT NOT NULL DEFAULT 'ls',
  nilai_item NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  persen_kumulatif NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  nilai_kumulatif NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_periode_ini NUMERIC(20, 2) NOT NULL DEFAULT 0.00
);
`,
  },
  {
    version: '024_owner_billing_retention_handover',
    sql: `
CREATE TABLE IF NOT EXISTS owner_progress_billings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  contract_id UUID NOT NULL REFERENCES owner_contracts(id) ON DELETE RESTRICT,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL REFERENCES master_customers(id) ON DELETE RESTRICT,
  bap_id UUID REFERENCES owner_baps(id) ON DELETE RESTRICT,
  milestone_id UUID REFERENCES owner_contract_milestones(id) ON DELETE SET NULL,
  termin_ke INTEGER NOT NULL DEFAULT 1,
  faktur_pajak_nomor TEXT,
  tanggal_faktur TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  tanggal_jatuh_tempo TIMESTAMPTZ NOT NULL,
  nilai_prestasi_kumulatif NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_tagihan_sebelumnya NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_tagihan_periode_ini NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  potongan_uang_muka NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  potongan_retensi NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  potongan_lain NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  dpp_periode_ini NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  ppn_rate_pct NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  nilai_ppn NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  pph_rate_pct NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  nilai_pph NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  jumlah_harus_dibayar NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  customer_invoice_id UUID REFERENCES customer_invoices(id) ON DELETE SET NULL,
  journal_id UUID REFERENCES journal_entries(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  locked_at TIMESTAMPTZ,
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  is_reversal BOOLEAN NOT NULL DEFAULT FALSE,
  reversed_billing_id UUID,
  reversal_reason TEXT,
  catatan TEXT,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_owner_billings_contract ON owner_progress_billings (contract_id);

CREATE TABLE IF NOT EXISTS owner_retention_releases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  contract_id UUID NOT NULL REFERENCES owner_contracts(id) ON DELETE RESTRICT,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL REFERENCES master_customers(id) ON DELETE RESTRICT,
  tanggal_tagih TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  tanggal_jatuh_tempo TIMESTAMPTZ NOT NULL,
  nilai_pencairan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  customer_invoice_id UUID REFERENCES customer_invoices(id) ON DELETE SET NULL,
  journal_id UUID REFERENCES journal_entries(id) ON DELETE SET NULL,
  catatan TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  locked_at TIMESTAMPTZ,
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS project_handovers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  contract_id UUID NOT NULL REFERENCES owner_contracts(id) ON DELETE RESTRICT,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  customer_id UUID NOT NULL REFERENCES master_customers(id) ON DELETE RESTRICT,
  jenis TEXT NOT NULL DEFAULT 'PHO',
  tanggal_serah_terima TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  tanggal_retensi_cair TIMESTAMPTZ,
  catatan_pemeriksaan TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  locked_at TIMESTAMPTZ,
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);
`,
  },
  {
    version: '025_variation_orders_addendums',
    sql: `
CREATE TABLE IF NOT EXISTS variation_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  owner_contract_id UUID REFERENCES owner_contracts(id) ON DELETE SET NULL,
  judul TEXT NOT NULL,
  pemicu TEXT NOT NULL DEFAULT 'permintaan_owner',
  tipe_vo TEXT NOT NULL DEFAULT 'owner_and_internal',
  uraian TEXT NOT NULL DEFAULT '',
  tanggal_pengajuan TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  dampak_waktu_hari INTEGER NOT NULL DEFAULT 0,
  delta_nilai_owner NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  delta_biaya_rab NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  delta_margin NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_disepakati NUMERIC(20, 2),
  is_work_started BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'draft',
  locked_at TIMESTAMPTZ,
  approved_internal_by UUID,
  approved_internal_at TIMESTAMPTZ,
  approved_owner_at TIMESTAMPTZ,
  catatan TEXT,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_vo_project ON variation_orders (project_id);

CREATE TABLE IF NOT EXISTS variation_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vo_id UUID NOT NULL REFERENCES variation_orders(id) ON DELETE CASCADE,
  rab_item_id UUID REFERENCES rab_items(id) ON DELETE SET NULL,
  wbs_item_id UUID REFERENCES wbs_items(id) ON DELETE SET NULL,
  jenis_perubahan TEXT NOT NULL DEFAULT 'tambah',
  kode TEXT NOT NULL DEFAULT '',
  uraian TEXT NOT NULL,
  satuan TEXT NOT NULL DEFAULT 'ls',
  volume_perubahan NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  harga_satuan_owner NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  harga_satuan_biaya NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  subtotal_owner NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  subtotal_biaya NUMERIC(20, 2) NOT NULL DEFAULT 0.00
);

CREATE TABLE IF NOT EXISTS variation_order_negotiations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vo_id UUID NOT NULL REFERENCES variation_orders(id) ON DELETE CASCADE,
  tanggal TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  nilai_usulan_owner NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_disepakati NUMERIC(20, 2),
  catatan TEXT NOT NULL,
  actor_email TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS owner_addendums (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  contract_id UUID NOT NULL REFERENCES owner_contracts(id) ON DELETE RESTRICT,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  vo_id UUID REFERENCES variation_orders(id) ON DELETE SET NULL,
  addendum_ke INTEGER NOT NULL DEFAULT 1,
  tanggal_addendum TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  nilai_perubahan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_kontrak_efektif_baru NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  tambahan_hari INTEGER NOT NULL DEFAULT 0,
  tanggal_selesai_baru TIMESTAMPTZ NOT NULL,
  draft_rab_id UUID REFERENCES rab_documents(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'draft',
  locked_at TIMESTAMPTZ,
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  catatan TEXT,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

CREATE TABLE IF NOT EXISTS subcon_addendums (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  contract_id UUID NOT NULL REFERENCES subcon_contracts(id) ON DELETE RESTRICT,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  vo_id UUID REFERENCES variation_orders(id) ON DELETE SET NULL,
  addendum_ke INTEGER NOT NULL DEFAULT 1,
  tanggal_addendum TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  nilai_perubahan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  nilai_kontrak_efektif_baru NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  tambahan_hari INTEGER NOT NULL DEFAULT 0,
  tanggal_selesai_baru TIMESTAMPTZ NOT NULL,
  alasan TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  locked_at TIMESTAMPTZ,
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID
);

CREATE TABLE IF NOT EXISTS subcon_addendum_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  addendum_id UUID NOT NULL REFERENCES subcon_addendums(id) ON DELETE CASCADE,
  contract_item_id UUID REFERENCES subcon_contract_items(id) ON DELETE SET NULL,
  uraian TEXT NOT NULL,
  volume_perubahan NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  harga_satuan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  subtotal_perubahan NUMERIC(20, 2) NOT NULL DEFAULT 0.00
);
`,
  },
  {
    version: '026_pwa_sync_and_offline',
    sql: `
CREATE TABLE IF NOT EXISTS pwa_sync_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id UUID NOT NULL UNIQUE,
  entity_type TEXT NOT NULL,
  entity_id UUID,
  action TEXT NOT NULL DEFAULT 'create',
  device_timestamp TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'synced',
  conflict_reason TEXT,
  payload_json JSONB,
  actor_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pwa_sync_entity ON pwa_sync_logs (entity_type, entity_id);

CREATE TABLE IF NOT EXISTS pwa_offline_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  offline_session_max_days INTEGER NOT NULL DEFAULT 7,
  data_saver_default BOOLEAN NOT NULL DEFAULT TRUE,
  max_photo_width_px INTEGER NOT NULL DEFAULT 1280,
  photo_quality NUMERIC(4, 2) NOT NULL DEFAULT 0.72,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`,
  },
  {
    version: '027_daily_weekly_reports',
    sql: `
CREATE TABLE IF NOT EXISTS daily_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  tanggal TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  tanggal_str TEXT NOT NULL,
  cuaca_pagi TEXT NOT NULL DEFAULT 'cerah',
  cuaca_siang TEXT NOT NULL DEFAULT 'cerah',
  cuaca_sore TEXT NOT NULL DEFAULT 'cerah',
  jam_kerja_efektif NUMERIC(6, 2) NOT NULL DEFAULT 8.00,
  kendala_cuaca TEXT,
  total_pekerja INTEGER NOT NULL DEFAULT 0,
  total_man_hours NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  kendala TEXT,
  instruksi_owner TEXT,
  tamu_kunjungan TEXT,
  kejadian_penting TEXT,
  rencana_besok TEXT,
  status TEXT NOT NULL DEFAULT 'draft',
  verified_by UUID,
  verified_at TIMESTAMPTZ,
  locked_at TIMESTAMPTZ,
  is_revision BOOLEAN NOT NULL DEFAULT FALSE,
  parent_report_id UUID,
  revision_reason TEXT,
  client_id UUID UNIQUE,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_daily_reports_proj_date ON daily_reports (project_id, tanggal_str);

CREATE TABLE IF NOT EXISTS daily_report_labors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL REFERENCES daily_reports(id) ON DELETE CASCADE,
  kategori TEXT NOT NULL DEFAULT 'pekerja',
  vendor_id UUID REFERENCES master_vendors(id) ON DELETE SET NULL,
  jumlah INTEGER NOT NULL DEFAULT 0,
  jam_kerja NUMERIC(6, 2) NOT NULL DEFAULT 8.00,
  jam_lembur NUMERIC(6, 2) NOT NULL DEFAULT 0.00
);

CREATE TABLE IF NOT EXISTS daily_report_equipments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL REFERENCES daily_reports(id) ON DELETE CASCADE,
  equipment_id UUID,
  nama_alat TEXT NOT NULL,
  jam_operasi NUMERIC(6, 2) NOT NULL DEFAULT 0.00,
  kondisi TEXT NOT NULL DEFAULT 'baik'
);

CREATE TABLE IF NOT EXISTS daily_report_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID NOT NULL REFERENCES daily_reports(id) ON DELETE CASCADE,
  wbs_item_id UUID REFERENCES wbs_items(id) ON DELETE SET NULL,
  rab_item_id UUID REFERENCES rab_items(id) ON DELETE SET NULL,
  uraian TEXT NOT NULL,
  lokasi TEXT NOT NULL DEFAULT '',
  satuan TEXT NOT NULL DEFAULT 'ls',
  volume_harian NUMERIC(20, 4) NOT NULL DEFAULT 0.0000,
  persen_kemajuan_harian NUMERIC(10, 4) NOT NULL DEFAULT 0.0000
);

CREATE TABLE IF NOT EXISTS daily_report_photos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id UUID REFERENCES daily_reports(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  wbs_item_id UUID REFERENCES wbs_items(id) ON DELETE SET NULL,
  attachment_id UUID REFERENCES attachments(id) ON DELETE SET NULL,
  caption TEXT NOT NULL DEFAULT '',
  lokasi TEXT NOT NULL DEFAULT '',
  phase_tag TEXT NOT NULL DEFAULT 'progress',
  captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  gps_lat TEXT,
  gps_lng TEXT
);

CREATE TABLE IF NOT EXISTS weekly_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  minggu_ke INTEGER NOT NULL DEFAULT 1,
  start_date TIMESTAMPTZ NOT NULL,
  end_date TIMESTAMPTZ NOT NULL,
  total_pekerja_hari INTEGER NOT NULL DEFAULT 0,
  total_jam_efektif NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  progres_rencana_pct NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  progres_realisasi_pct NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  ringkasan_kegiatan TEXT NOT NULL DEFAULT '',
  ringkasan_kendala TEXT NOT NULL DEFAULT '',
  rencana_minggu_depan TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);
`,
  },
  {
    version: '028_project_documents_hub',
    sql: `
CREATE TABLE IF NOT EXISTS project_drawings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  nomor_gambar TEXT NOT NULL,
  judul TEXT NOT NULL,
  disiplin TEXT NOT NULL DEFAULT 'struktur',
  skala TEXT NOT NULL DEFAULT '1:100',
  revisi TEXT NOT NULL DEFAULT '0',
  status TEXT NOT NULL DEFAULT 'for_review',
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  file_hash TEXT,
  attachment_id UUID REFERENCES attachments(id) ON DELETE SET NULL,
  acknowledged_by_emails JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID,
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_proj_drawings_num ON project_drawings (project_id, nomor_gambar);

CREATE TABLE IF NOT EXISTS project_transmittals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  tujuan_pihak TEXT NOT NULL DEFAULT 'owner',
  nama_penerima TEXT NOT NULL,
  maksud TEXT NOT NULL DEFAULT 'persetujuan',
  daftar_dokumen JSONB NOT NULL DEFAULT '[]'::jsonb,
  tanggal_kirim TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  batas_respons TIMESTAMPTZ,
  tanda_terima TEXT,
  status TEXT NOT NULL DEFAULT 'dikirim',
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS project_rfis (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  drawing_id UUID REFERENCES project_drawings(id) ON DELETE SET NULL,
  wbs_item_id UUID REFERENCES wbs_items(id) ON DELETE SET NULL,
  judul TEXT NOT NULL,
  pertanyaan TEXT NOT NULL,
  tanggal_diajukan TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  tenggat_jawaban TIMESTAMPTZ NOT NULL,
  penjawab TEXT,
  jawaban TEXT,
  answered_at TIMESTAMPTZ,
  has_cost_time_impact BOOLEAN NOT NULL DEFAULT FALSE,
  vo_id UUID REFERENCES variation_orders(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'terbuka',
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS project_submittals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  rab_item_id UUID REFERENCES rab_items(id) ON DELETE SET NULL,
  jenis TEXT NOT NULL DEFAULT 'material',
  judul TEXT NOT NULL,
  revisi_ke INTEGER NOT NULL DEFAULT 0,
  tenggat_review TIMESTAMPTZ NOT NULL,
  catatan_review TEXT,
  status TEXT NOT NULL DEFAULT 'diajukan',
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS project_meeting_minutes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  jenis_rapat TEXT NOT NULL DEFAULT 'mingguan',
  judul TEXT NOT NULL,
  tanggal_rapat TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  peserta TEXT NOT NULL DEFAULT '',
  agenda TEXT NOT NULL DEFAULT '',
  keputusan TEXT NOT NULL DEFAULT '',
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS project_meeting_actions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id UUID NOT NULL REFERENCES project_meeting_minutes(id) ON DELETE CASCADE,
  uraian TEXT NOT NULL,
  pic_email TEXT NOT NULL,
  tenggat TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'terbuka'
);

CREATE TABLE IF NOT EXISTS project_correspondences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  arah TEXT NOT NULL DEFAULT 'masuk',
  tanggal_surat TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  pihak TEXT NOT NULL,
  perihal TEXT NOT NULL,
  status_tindak_lanjut TEXT NOT NULL DEFAULT 'terbuka',
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);
`,
  },
  {
    version: '029_qc_lapangan',
    sql: `
CREATE TABLE IF NOT EXISTS qc_checklist_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  jenis_pekerjaan TEXT NOT NULL DEFAULT 'umum',
  versi INTEGER NOT NULL DEFAULT 1,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS qc_checklist_template_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id UUID NOT NULL REFERENCES qc_checklist_templates(id) ON DELETE CASCADE,
  uraian TEXT NOT NULL,
  kriteria TEXT NOT NULL DEFAULT '',
  tipe_jawaban TEXT NOT NULL DEFAULT 'ya_tidak',
  nilai_min NUMERIC(12, 4),
  nilai_max NUMERIC(12, 4),
  is_kritis BOOLEAN NOT NULL DEFAULT FALSE,
  urutan INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS qc_inspections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  wbs_item_id UUID REFERENCES wbs_items(id) ON DELETE SET NULL,
  template_id UUID REFERENCES qc_checklist_templates(id) ON DELETE SET NULL,
  lokasi TEXT NOT NULL DEFAULT '',
  tanggal_inspeksi TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  hasil_akhir TEXT NOT NULL DEFAULT 'diterima',
  status TEXT NOT NULL DEFAULT 'draft',
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  locked_at TIMESTAMPTZ,
  client_id UUID UNIQUE,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS qc_inspection_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  inspection_id UUID NOT NULL REFERENCES qc_inspections(id) ON DELETE CASCADE,
  template_item_id UUID REFERENCES qc_checklist_template_items(id) ON DELETE SET NULL,
  uraian TEXT NOT NULL,
  is_kritis BOOLEAN NOT NULL DEFAULT FALSE,
  hasil TEXT NOT NULL DEFAULT 'lulus',
  ukuran_aktual NUMERIC(12, 4),
  catatan TEXT
);

CREATE TABLE IF NOT EXISTS qc_hold_points (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  wbs_item_id UUID NOT NULL REFERENCES wbs_items(id) ON DELETE CASCADE,
  judul TEXT NOT NULL,
  max_progres_tanpa_qc_pct NUMERIC(10, 4) NOT NULL DEFAULT 0.0000,
  policy TEXT NOT NULL DEFAULT 'block',
  is_passed BOOLEAN NOT NULL DEFAULT FALSE,
  passed_inspection_id UUID REFERENCES qc_inspections(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS qc_punch_lists (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  wbs_item_id UUID REFERENCES wbs_items(id) ON DELETE SET NULL,
  lokasi TEXT NOT NULL DEFAULT '',
  uraian TEXT NOT NULL,
  pic_vendor_id UUID REFERENCES master_vendors(id) ON DELETE SET NULL,
  pic_email TEXT,
  tenggat TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'terbuka',
  closed_at TIMESTAMPTZ,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS qc_ncrs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  vendor_id UUID REFERENCES master_vendors(id) ON DELETE SET NULL,
  sumber TEXT NOT NULL DEFAULT 'inspeksi',
  uraian TEXT NOT NULL,
  tingkat_keparahan TEXT NOT NULL DEFAULT 'sedang',
  akar_masalah TEXT,
  capa_tindakan TEXT,
  tenggat TIMESTAMPTZ NOT NULL,
  estimasi_biaya NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'terbuka',
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS qc_material_tests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor_sampel TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  wbs_item_id UUID REFERENCES wbs_items(id) ON DELETE SET NULL,
  grn_id UUID REFERENCES goods_receipts(id) ON DELETE SET NULL,
  jenis_uji TEXT NOT NULL DEFAULT 'beton_kuat_tekan_28',
  tanggal_uji TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  hasil_nilai NUMERIC(12, 4) NOT NULL DEFAULT 0.0000,
  syarat_minimum NUMERIC(12, 4) NOT NULL DEFAULT 0.0000,
  satuan TEXT NOT NULL DEFAULT 'MPa',
  status_lulus TEXT NOT NULL DEFAULT 'lulus',
  catatan TEXT,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);
`,
  },
  {
    version: '030_hse_k3_konstruksi',
    sql: `
CREATE TABLE IF NOT EXISTS hse_incidents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  vendor_id UUID REFERENCES master_vendors(id) ON DELETE SET NULL,
  jenis TEXT NOT NULL DEFAULT 'near_miss',
  waktu_kejadian TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  lokasi TEXT NOT NULL DEFAULT '',
  kronologi TEXT NOT NULL,
  korban_nama TEXT,
  bagian_tubuh_cedera TEXT,
  tingkat_cedera TEXT,
  hari_kerja_hilang INTEGER NOT NULL DEFAULT 0,
  akar_masalah TEXT,
  capa_tindakan TEXT,
  tenggat_capa TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'dilaporkan',
  client_id UUID UNIQUE,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS hse_inspections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  kategori TEXT NOT NULL DEFAULT 'apd',
  skor_pct NUMERIC(6, 2) NOT NULL DEFAULT 100.00,
  temuan TEXT,
  capa_tindakan TEXT,
  status TEXT NOT NULL DEFAULT 'terbuka',
  client_id UUID UNIQUE,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS hse_work_permits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  jenis_kerja TEXT NOT NULL DEFAULT 'kerja_panas',
  lokasi TEXT NOT NULL DEFAULT '',
  berlaku_mulai TIMESTAMPTZ NOT NULL,
  berlaku_sampai TIMESTAMPTZ NOT NULL,
  pekerja_dan_pengawas TEXT NOT NULL DEFAULT '',
  jsa_langkah_risiko JSONB NOT NULL DEFAULT '[]'::jsonb,
  persyaratan_apd TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'diajukan',
  approved_by UUID,
  approved_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS hse_site_workers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  vendor_id UUID REFERENCES master_vendors(id) ON DELETE SET NULL,
  nama TEXT NOT NULL,
  jabatan TEXT NOT NULL DEFAULT 'Pekerja',
  nomor_identitas TEXT,
  nomor_sertifikat TEXT,
  sertifikat_berlaku_sampai TIMESTAMPTZ,
  tanggal_induksi TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  induksi_berlaku_sampai TIMESTAMPTZ,
  boleh_masuk_site BOOLEAN NOT NULL DEFAULT TRUE,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS hse_toolbox_meetings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  tanggal TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  topik TEXT NOT NULL,
  pembicara TEXT NOT NULL DEFAULT '',
  jumlah_peserta INTEGER NOT NULL DEFAULT 0,
  daftar_peserta JSONB NOT NULL DEFAULT '[]'::jsonb,
  client_id UUID UNIQUE,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS hse_ppe_distributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  worker_id UUID REFERENCES hse_site_workers(id) ON DELETE SET NULL,
  nama_apd TEXT NOT NULL,
  jumlah INTEGER NOT NULL DEFAULT 1,
  tanggal_serah TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  jadwal_periksa TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
`,
  },
  {
    version: '031_heavy_equipment',
    sql: `
CREATE TABLE IF NOT EXISTS heavy_equipments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  kategori TEXT NOT NULL,
  merek TEXT,
  tipe TEXT,
  nomor_seri TEXT,
  nomor_polisi TEXT,
  tahun_beli INTEGER,
  kepemilikan TEXT NOT NULL DEFAULT 'milik_sendiri',
  vendor_id UUID REFERENCES master_vendors(id) ON DELETE SET NULL,
  tarif_sewa_jam NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  tarif_sewa_hari NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  kapasitas_tangki NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  hm_saat_ini NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  km_saat_ini NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  interval_servis_hm NUMERIC(12, 2) NOT NULL DEFAULT 250.00,
  hm_servis_terakhir NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  batas_konsumsi_bbm NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  lokasi_project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'tersedia',
  dokumen_stnk_exp TIMESTAMPTZ,
  dokumen_kir_exp TIMESTAMPTZ,
  dokumen_sio_alat_exp TIMESTAMPTZ,
  foto_url TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS equipment_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  equipment_id UUID NOT NULL REFERENCES heavy_equipments(id) ON DELETE CASCADE,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  tanggal_mulai TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  tanggal_selesai TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'aktif',
  catatan TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS equipment_operators (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  nik TEXT,
  no_hp TEXT,
  nomor_sio TEXT,
  jenis_alat_sio TEXT,
  sio_berlaku_sampai TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'aktif',
  assigned_equipment_id UUID REFERENCES heavy_equipments(id) ON DELETE SET NULL,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS equipment_operation_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id TEXT UNIQUE,
  equipment_id UUID NOT NULL REFERENCES heavy_equipments(id) ON DELETE RESTRICT,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  operator_id UUID REFERENCES equipment_operators(id) ON DELETE SET NULL,
  wbs_item_id UUID REFERENCES wbs_items(id) ON DELETE SET NULL,
  tanggal TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  hm_awal NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  hm_akhir NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  jam_kerja NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  jam_standby NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  jam_breakdown NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  km_awal NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  km_akhir NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  pekerjaan TEXT NOT NULL,
  foto_hourmeter_url TEXT,
  anomali_hm BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'dicatat',
  catatan TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS equipment_fuel_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id TEXT UNIQUE,
  nomor TEXT NOT NULL UNIQUE,
  equipment_id UUID NOT NULL REFERENCES heavy_equipments(id) ON DELETE RESTRICT,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  warehouse_id UUID REFERENCES warehouses(id) ON DELETE SET NULL,
  material_id UUID REFERENCES master_materials(id) ON DELETE SET NULL,
  material_issue_id UUID REFERENCES material_issues(id) ON DELETE SET NULL,
  tanggal TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  liter NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  hm_saat_isi NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  konsumsi_liter_per_hm NUMERIC(10, 2) NOT NULL DEFAULT 0.00,
  is_anomali BOOLEAN NOT NULL DEFAULT FALSE,
  biaya_bbm NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  foto_dispenser_url TEXT,
  catatan TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS equipment_maintenances (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  equipment_id UUID NOT NULL REFERENCES heavy_equipments(id) ON DELETE RESTRICT,
  project_id UUID REFERENCES projects(id) ON DELETE SET NULL,
  jenis TEXT NOT NULL DEFAULT 'preventive',
  tanggal_lapor TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  tanggal_selesai TIMESTAMPTZ,
  hm_saat_servis NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
  deskripsi TEXT NOT NULL,
  vendor_id UUID REFERENCES master_vendors(id) ON DELETE SET NULL,
  warehouse_id UUID REFERENCES warehouses(id) ON DELETE SET NULL,
  spare_part_material_id UUID REFERENCES master_materials(id) ON DELETE SET NULL,
  spare_part_qty NUMERIC(14, 4) NOT NULL DEFAULT 0.0000,
  material_issue_id UUID REFERENCES material_issues(id) ON DELETE SET NULL,
  biaya_jasa NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  biaya_sparepart NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  total_biaya NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'terbuka',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);
`,
  },
  {
    version: '032_equipment_cost_billing',
    sql: `
CREATE TABLE IF NOT EXISTS equipment_rate_histories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  equipment_id UUID NOT NULL REFERENCES heavy_equipments(id) ON DELETE CASCADE,
  tarif_jam NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  tarif_hari NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  berlaku_mulai TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  catatan TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS equipment_periodic_charges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  equipment_id UUID NOT NULL REFERENCES heavy_equipments(id) ON DELETE RESTRICT,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  periode_mulai TIMESTAMPTZ NOT NULL,
  periode_selesai TIMESTAMPTZ NOT NULL,
  total_jam_kerja NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  tarif_jam NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  total_biaya NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'draft',
  approval_request_id UUID,
  posted_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);

CREATE TABLE IF NOT EXISTS equipment_vendor_rentals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nomor TEXT NOT NULL UNIQUE,
  equipment_id UUID NOT NULL REFERENCES heavy_equipments(id) ON DELETE RESTRICT,
  vendor_id UUID NOT NULL REFERENCES master_vendors(id) ON DELETE RESTRICT,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
  nomor_kontrak_sewa TEXT,
  tanggal_mulai TIMESTAMPTZ NOT NULL,
  tanggal_selesai TIMESTAMPTZ,
  tarif_sewa NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  satuan_sewa TEXT NOT NULL DEFAULT 'jam',
  total_pemakaian NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  total_tagihan NUMERIC(20, 2) NOT NULL DEFAULT 0.00,
  status TEXT NOT NULL DEFAULT 'aktif',
  catatan TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID
);
`,
  },
]

export const TENANT_SCHEMA_DDL = TENANT_MIGRATIONS.map((m) => m.sql).join('\n')
