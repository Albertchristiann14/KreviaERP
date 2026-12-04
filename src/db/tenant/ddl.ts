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
]

export const TENANT_SCHEMA_DDL = TENANT_MIGRATIONS.map((m) => m.sql).join('\n')
