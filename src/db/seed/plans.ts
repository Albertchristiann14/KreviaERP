export interface SeedPlan {
  kode: string
  nama: string
  hargaBulanan: number
  storageGb: number
  maxUser: number
  maxDomain: number
  moduleSlugs: string[]
}

const STARTER_MODULES = [
  'dashboard-reporting',
  'user-security',
  'workflow-approval',
  'project-management',
  'rab-estimasi-biaya',
  'purchase-procurement',
  'inventory',
  'laporan-harian-lapangan',
  'dokumen-proyek',
]

const PROFESSIONAL_MODULES = [
  ...STARTER_MODULES,
  'finance',
  'asset',
  'hris',
  'subkontraktor-opname',
  'termin-penagihan-owner',
  'variation-order-addendum',
  'qc-lapangan',
  'k3-konstruksi',
  'manajemen-alat-berat',
  'vendor-management-system',
  'general-affair',
]

const ENTERPRISE_EXTRA = [
  'budgeting-planning',
  'treasury-cash-management',
  'tax-management',
  'cost-accounting-profitability',
  'crm',
  'contract-management',
  'warehouse-management',
  'fleet-logistics',
  'risk-management',
  'internal-audit-compliance',
  'business-intelligence',
  'master-data-management',
  'notifikasi-integrasi',
  'plo',
  'lms',
]

export const SEED_PLANS: SeedPlan[] = [
  {
    kode: 'starter',
    nama: 'Starter',
    hargaBulanan: 1_500_000,
    storageGb: 10,
    maxUser: 10,
    maxDomain: 1,
    moduleSlugs: STARTER_MODULES,
  },
  {
    kode: 'professional',
    nama: 'Professional',
    hargaBulanan: 4_500_000,
    storageGb: 40,
    maxUser: 50,
    maxDomain: 2,
    moduleSlugs: PROFESSIONAL_MODULES,
  },
  {
    kode: 'enterprise',
    nama: 'Enterprise',
    hargaBulanan: 12_000_000,
    storageGb: 100,
    maxUser: 200,
    maxDomain: 10,
    moduleSlugs: [...PROFESSIONAL_MODULES, ...ENTERPRISE_EXTRA],
  },
]
