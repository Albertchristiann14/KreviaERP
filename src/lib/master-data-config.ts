export type MasterEntityKey =
  | 'branches'
  | 'departments'
  | 'positions'
  | 'customers'
  | 'vendors'
  | 'units'
  | 'materials'
  | 'cost-categories'
  | 'taxes'
  | 'bank-accounts'

export interface MasterFieldDef {
  key: string
  label: string
  type: 'text' | 'number' | 'select' | 'boolean' | 'date'
  required?: boolean
  options?: string[]
  inTable?: boolean
}

export interface MasterEntityConfig {
  key: MasterEntityKey
  label: string
  tableName: string
  docType: string
  prefix: string
  searchCols: string[]
  fields: MasterFieldDef[]
}

export const MASTER_ENTITIES: Record<MasterEntityKey, MasterEntityConfig> = {
  branches: {
    key: 'branches',
    label: 'Perusahaan / Cabang',
    tableName: 'master_branches',
    docType: 'CAB',
    prefix: 'CAB',
    searchCols: ['kode', 'nama', 'alamat'],
    fields: [
      { key: 'kode', label: 'Kode', type: 'text', inTable: true },
      { key: 'nama', label: 'Nama Cabang', type: 'text', required: true, inTable: true },
      { key: 'alamat', label: 'Alamat', type: 'text', inTable: true },
      { key: 'telepon', label: 'Telepon', type: 'text', inTable: true },
      { key: 'is_active', label: 'Aktif', type: 'boolean', inTable: true },
    ],
  },
  departments: {
    key: 'departments',
    label: 'Departemen',
    tableName: 'master_departments',
    docType: 'DEPT',
    prefix: 'DEPT',
    searchCols: ['kode', 'nama'],
    fields: [
      { key: 'kode', label: 'Kode', type: 'text', inTable: true },
      { key: 'nama', label: 'Nama Departemen', type: 'text', required: true, inTable: true },
      { key: 'is_active', label: 'Aktif', type: 'boolean', inTable: true },
    ],
  },
  positions: {
    key: 'positions',
    label: 'Jabatan',
    tableName: 'master_positions',
    docType: 'JBT',
    prefix: 'JBT',
    searchCols: ['kode', 'nama'],
    fields: [
      { key: 'kode', label: 'Kode', type: 'text', inTable: true },
      { key: 'nama', label: 'Nama Jabatan', type: 'text', required: true, inTable: true },
      { key: 'is_active', label: 'Aktif', type: 'boolean', inTable: true },
    ],
  },
  customers: {
    key: 'customers',
    label: 'Customer / Owner',
    tableName: 'master_customers',
    docType: 'OWN',
    prefix: 'OWN',
    searchCols: ['kode', 'nama', 'npwp', 'pic'],
    fields: [
      { key: 'kode', label: 'Kode', type: 'text', inTable: true },
      { key: 'nama', label: 'Nama Owner / Klien', type: 'text', required: true, inTable: true },
      { key: 'npwp', label: 'NPWP', type: 'text', inTable: true },
      { key: 'pic', label: 'PIC', type: 'text', inTable: true },
      { key: 'telepon', label: 'Telepon', type: 'text' },
      { key: 'alamat', label: 'Alamat', type: 'text' },
      { key: 'termin_bayar_hari', label: 'Termin Bayar (Hari)', type: 'number', inTable: true },
      { key: 'is_active', label: 'Aktif', type: 'boolean', inTable: true },
    ],
  },
  vendors: {
    key: 'vendors',
    label: 'Vendor / Subkon',
    tableName: 'master_vendors',
    docType: 'VND',
    prefix: 'VND',
    searchCols: ['kode', 'nama', 'kategori', 'npwp'],
    fields: [
      { key: 'kode', label: 'Kode', type: 'text', inTable: true },
      { key: 'nama', label: 'Nama Vendor / Subkon', type: 'text', required: true, inTable: true },
      {
        key: 'kategori',
        label: 'Kategori',
        type: 'select',
        options: ['Supplier', 'Subkontraktor', 'Mandor', 'Rental Alat'],
        required: true,
        inTable: true,
      },
      { key: 'npwp', label: 'NPWP', type: 'text' },
      { key: 'bank_name', label: 'Bank', type: 'text', inTable: true },
      { key: 'bank_account', label: 'No. Rekening', type: 'text' },
      { key: 'legal_doc_number', label: 'No. Legal / SBU', type: 'text' },
      { key: 'legal_doc_expires_at', label: 'Berlaku s/d', type: 'date', inTable: true },
      { key: 'is_active', label: 'Aktif', type: 'boolean', inTable: true },
    ],
  },
  units: {
    key: 'units',
    label: 'Satuan & Konversi',
    tableName: 'master_units',
    docType: 'SAT',
    prefix: 'SAT',
    searchCols: ['kode', 'nama'],
    fields: [
      { key: 'kode', label: 'Kode Satuan', type: 'text', required: true, inTable: true },
      { key: 'nama', label: 'Nama Satuan', type: 'text', required: true, inTable: true },
      { key: 'base_unit_code', label: 'Satuan Dasar', type: 'text', inTable: true },
      { key: 'conversion_factor', label: 'Faktor Konversi', type: 'number', inTable: true },
      { key: 'is_active', label: 'Aktif', type: 'boolean', inTable: true },
    ],
  },
  materials: {
    key: 'materials',
    label: 'Barang / Material',
    tableName: 'master_materials',
    docType: 'MAT',
    prefix: 'MAT',
    searchCols: ['kode', 'nama', 'kategori', 'specification'],
    fields: [
      { key: 'kode', label: 'Kode', type: 'text', inTable: true },
      { key: 'nama', label: 'Nama Material', type: 'text', required: true, inTable: true },
      { key: 'kategori', label: 'Kategori', type: 'text', required: true, inTable: true },
      { key: 'base_unit', label: 'Satuan Dasar', type: 'text', required: true, inTable: true },
      { key: 'conversion_unit', label: 'Satuan Konversi', type: 'text' },
      { key: 'conversion_factor', label: 'Faktor Konversi', type: 'number' },
      { key: 'specification', label: 'Spesifikasi', type: 'text' },
      { key: 'ref_price', label: 'Harga Acuan (Rp)', type: 'number', inTable: true },
      { key: 'min_stock', label: 'Stok Minimum', type: 'number' },
      { key: 'is_active', label: 'Aktif', type: 'boolean', inTable: true },
    ],
  },
  'cost-categories': {
    key: 'cost-categories',
    label: 'Kategori Biaya',
    tableName: 'master_cost_categories',
    docType: 'KTB',
    prefix: 'KTB',
    searchCols: ['kode', 'nama', 'jenis'],
    fields: [
      { key: 'kode', label: 'Kode', type: 'text', inTable: true },
      { key: 'nama', label: 'Nama Kategori', type: 'text', required: true, inTable: true },
      {
        key: 'jenis',
        label: 'Jenis Biaya',
        type: 'select',
        options: ['material', 'upah', 'alat', 'subkon', 'overhead'],
        required: true,
        inTable: true,
      },
      { key: 'is_active', label: 'Aktif', type: 'boolean', inTable: true },
    ],
  },
  taxes: {
    key: 'taxes',
    label: 'Pajak',
    tableName: 'master_taxes',
    docType: 'PJK',
    prefix: 'PJK',
    searchCols: ['kode', 'nama', 'jenis'],
    fields: [
      { key: 'kode', label: 'Kode', type: 'text', inTable: true },
      { key: 'nama', label: 'Nama Pajak', type: 'text', required: true, inTable: true },
      {
        key: 'jenis',
        label: 'Jenis',
        type: 'select',
        options: ['PPN', 'PPh'],
        required: true,
        inTable: true,
      },
      { key: 'rate_percent', label: 'Tarif (%)', type: 'number', required: true, inTable: true },
      { key: 'is_default', label: 'Default', type: 'boolean', inTable: true },
      { key: 'is_active', label: 'Aktif', type: 'boolean', inTable: true },
    ],
  },
  'bank-accounts': {
    key: 'bank-accounts',
    label: 'Rekening Bank Perusahaan',
    tableName: 'master_bank_accounts',
    docType: 'BNK',
    prefix: 'BNK',
    searchCols: ['kode', 'bank_name', 'account_number', 'account_holder'],
    fields: [
      { key: 'kode', label: 'Kode', type: 'text', inTable: true },
      { key: 'bank_name', label: 'Nama Bank', type: 'text', required: true, inTable: true },
      { key: 'account_number', label: 'No. Rekening', type: 'text', required: true, inTable: true },
      { key: 'account_holder', label: 'Atas Nama', type: 'text', required: true, inTable: true },
      { key: 'currency', label: 'Mata Uang', type: 'text', inTable: true },
      { key: 'is_active', label: 'Aktif', type: 'boolean', inTable: true },
    ],
  },
}

export function isValidMasterEntity(entity: string): entity is MasterEntityKey {
  return entity in MASTER_ENTITIES
}
