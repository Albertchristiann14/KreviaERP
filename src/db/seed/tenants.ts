export interface SeedRoleDef {
  kode: string
  nama: string
  deskripsi: string
  /** '*' berarti akses penuh semua modul aktif */
  moduleSlugs: string[]
  canCreate: boolean
  canEdit: boolean
  canDelete: boolean
  canApprove: boolean
}

export const TENANT_ROLES: SeedRoleDef[] = [
  {
    kode: 'super_admin',
    nama: 'Super Admin Tenant',
    deskripsi: 'Akses penuh seluruh modul aktif dan pengaturan perusahaan',
    moduleSlugs: ['*'],
    canCreate: true,
    canEdit: true,
    canDelete: true,
    canApprove: true,
  },
  {
    kode: 'direktur',
    nama: 'Direktur',
    deskripsi: 'Monitoring eksekutif dan persetujuan akhir',
    moduleSlugs: ['*'],
    canCreate: false,
    canEdit: false,
    canDelete: false,
    canApprove: true,
  },
  {
    kode: 'manajer_proyek',
    nama: 'Manajer Proyek',
    deskripsi: 'Mengelola proyek, RAB, subkontraktor, VO, dan laporan lapangan',
    moduleSlugs: [
      'dashboard-reporting',
      'project-management',
      'rab-estimasi-biaya',
      'subkontraktor-opname',
      'termin-penagihan-owner',
      'laporan-harian-lapangan',
      'variation-order-addendum',
      'dokumen-proyek',
      'qc-lapangan',
      'k3-konstruksi',
      'manajemen-alat-berat',
    ],
    canCreate: true,
    canEdit: true,
    canDelete: false,
    canApprove: true,
  },
  {
    kode: 'site_manager',
    nama: 'Site Manager/Pelaksana',
    deskripsi: 'Pelaksanaan lapangan, laporan harian, dan koordinasi subkon',
    moduleSlugs: [
      'project-management',
      'laporan-harian-lapangan',
      'dokumen-proyek',
      'subkontraktor-opname',
      'qc-lapangan',
      'k3-konstruksi',
      'manajemen-alat-berat',
    ],
    canCreate: true,
    canEdit: true,
    canDelete: false,
    canApprove: false,
  },
  {
    kode: 'engineer_qs',
    nama: 'Engineer/QS',
    deskripsi: 'Estimasi RAB, BOQ, opname progres, dan variation order',
    moduleSlugs: [
      'project-management',
      'rab-estimasi-biaya',
      'subkontraktor-opname',
      'variation-order-addendum',
      'dokumen-proyek',
    ],
    canCreate: true,
    canEdit: true,
    canDelete: false,
    canApprove: false,
  },
  {
    kode: 'procurement',
    nama: 'Procurement',
    deskripsi: 'Pengadaan material, PO, dan evaluasi vendor/subkon',
    moduleSlugs: ['purchase-procurement', 'vendor-management-system', 'inventory'],
    canCreate: true,
    canEdit: true,
    canDelete: false,
    canApprove: true,
  },
  {
    kode: 'gudang_logistik',
    nama: 'Gudang/Logistik',
    deskripsi: 'Stok material, penerimaan barang, dan alat berat',
    moduleSlugs: ['inventory', 'asset', 'manajemen-alat-berat', 'warehouse-management'],
    canCreate: true,
    canEdit: true,
    canDelete: false,
    canApprove: false,
  },
  {
    kode: 'finance',
    nama: 'Finance',
    deskripsi: 'Keuangan, termin owner, pembayaran subkon, dan akuntansi',
    moduleSlugs: [
      'dashboard-reporting',
      'finance',
      'termin-penagihan-owner',
      'subkontraktor-opname',
      'budgeting-planning',
      'tax-management',
    ],
    canCreate: true,
    canEdit: true,
    canDelete: false,
    canApprove: true,
  },
  {
    kode: 'hrd',
    nama: 'HRD',
    deskripsi: 'Kepegawaian, absensi, payroll, dan general affair',
    moduleSlugs: ['hris', 'general-affair', 'employee-self-service'],
    canCreate: true,
    canEdit: true,
    canDelete: false,
    canApprove: true,
  },
  {
    kode: 'k3',
    nama: 'K3',
    deskripsi: 'Keselamatan kerja konstruksi dan inspeksi QC',
    moduleSlugs: ['k3-konstruksi', 'qc-lapangan', 'laporan-harian-lapangan'],
    canCreate: true,
    canEdit: true,
    canDelete: false,
    canApprove: false,
  },
  {
    kode: 'viewer',
    nama: 'Viewer',
    deskripsi: 'Akses lihat saja untuk laporan dan progres',
    moduleSlugs: ['dashboard-reporting', 'project-management', 'laporan-harian-lapangan'],
    canCreate: false,
    canEdit: false,
    canDelete: false,
    canApprove: false,
  },
]

export interface SeedTenantConfig {
  nama: string
  slug: string
  jenisUsaha: string
  planKode: 'starter' | 'professional' | 'enterprise'
  status: 'trial' | 'aktif' | 'jatuh_tempo' | 'suspended' | 'dihentikan'
  storageUsedMb: number
  overrideEnabledSlugs?: string[]
}

export const SEED_TENANTS: SeedTenantConfig[] = [
  {
    nama: 'PT Bangun Jaya Konstruksi',
    slug: 'bangunjaya',
    jenisUsaha: 'Konstruksi Gedung & Komersial',
    planKode: 'professional',
    status: 'aktif',
    storageUsedMb: 12_400,
  },
  {
    nama: 'PT Nusa Marga Persada',
    slug: 'nusamarga',
    jenisUsaha: 'Konstruksi Jalan & Jembatan',
    planKode: 'starter',
    status: 'trial',
    storageUsedMb: 2_150,
    overrideEnabledSlugs: ['manajemen-alat-berat'],
  },
  {
    nama: 'PT Mitra Teknik Utama',
    slug: 'mitrateknik',
    jenisUsaha: 'Mekanikal, Elektrikal & Plumbing (MEP)',
    planKode: 'enterprise',
    status: 'jatuh_tempo',
    storageUsedMb: 38_900,
  },
]
