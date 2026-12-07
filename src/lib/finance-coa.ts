import { eq } from 'drizzle-orm'
import type { TenantDb } from '@/db/tenant-context'
import { tenantSettings } from '@/db/tenant/schema'
import { normalizeMoney, sumMoney, toNumber } from './decimal'

export type CoaCategory =
  | 'aset'
  | 'kewajiban'
  | 'ekuitas'
  | 'pendapatan'
  | 'beban_pokok'
  | 'beban_usaha'

export interface CoaTemplateItem {
  kode: string
  nama: string
  parentKode: string | null
  kategori: CoaCategory
  normalBalance: 'debit' | 'kredit'
  isHeader: boolean
}

/**
 * Template contoh COA perusahaan konstruksi.
 * Sesuaikan dengan akuntan / konsultan pajak perusahaan.
 */
export const CONSTRUCTION_COA_TEMPLATE: CoaTemplateItem[] = [
  // ASET
  { kode: '1-0000', nama: 'ASET', parentKode: null, kategori: 'aset', normalBalance: 'debit', isHeader: true },
  { kode: '1-1000', nama: 'Aset Lancar', parentKode: '1-0000', kategori: 'aset', normalBalance: 'debit', isHeader: true },
  { kode: '1-1100', nama: 'Kas Kecil Proyek', parentKode: '1-1000', kategori: 'aset', normalBalance: 'debit', isHeader: false },
  { kode: '1-1110', nama: 'Bank Operasional Utama', parentKode: '1-1000', kategori: 'aset', normalBalance: 'debit', isHeader: false },
  { kode: '1-1200', nama: 'Piutang Usaha', parentKode: '1-1000', kategori: 'aset', normalBalance: 'debit', isHeader: false },
  { kode: '1-1210', nama: 'Piutang Retensi Owner', parentKode: '1-1000', kategori: 'aset', normalBalance: 'debit', isHeader: false },
  { kode: '1-1220', nama: 'Aset Kontrak / Piutang Belum Ditagih', parentKode: '1-1000', kategori: 'aset', normalBalance: 'debit', isHeader: false },
  { kode: '1-1300', nama: 'Uang Muka Vendor', parentKode: '1-1000', kategori: 'aset', normalBalance: 'debit', isHeader: false },
  { kode: '1-1310', nama: 'Uang Muka Kerja (Cash Advance)', parentKode: '1-1000', kategori: 'aset', normalBalance: 'debit', isHeader: false },
  { kode: '1-1400', nama: 'Persediaan Material Konstruksi', parentKode: '1-1000', kategori: 'aset', normalBalance: 'debit', isHeader: false },
  { kode: '1-1410', nama: 'Pekerjaan Dalam Proses (WIP)', parentKode: '1-1000', kategori: 'aset', normalBalance: 'debit', isHeader: false },
  { kode: '1-1500', nama: 'PPN Masukan', parentKode: '1-1000', kategori: 'aset', normalBalance: 'debit', isHeader: false },

  // KEWAJIBAN
  { kode: '2-0000', nama: 'KEWAJIBAN', parentKode: null, kategori: 'kewajiban', normalBalance: 'kredit', isHeader: true },
  { kode: '2-1000', nama: 'Kewajiban Lancar', parentKode: '2-0000', kategori: 'kewajiban', normalBalance: 'kredit', isHeader: true },
  { kode: '2-1100', nama: 'Hutang Usaha Vendor', parentKode: '2-1000', kategori: 'kewajiban', normalBalance: 'kredit', isHeader: false },
  { kode: '2-1110', nama: 'Barang Diterima Belum Ditagih (GRNI)', parentKode: '2-1000', kategori: 'kewajiban', normalBalance: 'kredit', isHeader: false },
  { kode: '2-1120', nama: 'Hutang Retensi Subkontraktor', parentKode: '2-1000', kategori: 'kewajiban', normalBalance: 'kredit', isHeader: false },
  { kode: '2-1130', nama: 'Hutang Reimbursement Karyawan', parentKode: '2-1000', kategori: 'kewajiban', normalBalance: 'kredit', isHeader: false },
  { kode: '2-1200', nama: 'Uang Muka Diterima (Owner)', parentKode: '2-1000', kategori: 'kewajiban', normalBalance: 'kredit', isHeader: false },
  { kode: '2-1300', nama: 'PPN Keluaran', parentKode: '2-1000', kategori: 'kewajiban', normalBalance: 'kredit', isHeader: false },
  { kode: '2-1310', nama: 'Hutang PPh (23 / 4(2))', parentKode: '2-1000', kategori: 'kewajiban', normalBalance: 'kredit', isHeader: false },

  // EKUITAS
  { kode: '3-0000', nama: 'EKUITAS', parentKode: null, kategori: 'ekuitas', normalBalance: 'kredit', isHeader: true },
  { kode: '3-1100', nama: 'Modal Disetor', parentKode: '3-0000', kategori: 'ekuitas', normalBalance: 'kredit', isHeader: false },
  { kode: '3-1200', nama: 'Laba Ditahan', parentKode: '3-0000', kategori: 'ekuitas', normalBalance: 'kredit', isHeader: false },

  // PENDAPATAN
  { kode: '4-0000', nama: 'PENDAPATAN', parentKode: null, kategori: 'pendapatan', normalBalance: 'kredit', isHeader: true },
  { kode: '4-1100', nama: 'Pendapatan Jasa Konstruksi', parentKode: '4-0000', kategori: 'pendapatan', normalBalance: 'kredit', isHeader: false },
  { kode: '4-1200', nama: 'Pendapatan Lain-lain', parentKode: '4-0000', kategori: 'pendapatan', normalBalance: 'kredit', isHeader: false },

  // BEBAN POKOK PROYEK
  { kode: '5-0000', nama: 'BEBAN POKOK PROYEK', parentKode: null, kategori: 'beban_pokok', normalBalance: 'debit', isHeader: true },
  { kode: '5-1100', nama: 'Beban Material Proyek', parentKode: '5-0000', kategori: 'beban_pokok', normalBalance: 'debit', isHeader: false },
  { kode: '5-1200', nama: 'Beban Upah Lapangan', parentKode: '5-0000', kategori: 'beban_pokok', normalBalance: 'debit', isHeader: false },
  { kode: '5-1300', nama: 'Beban Alat & Sewa Peralatan', parentKode: '5-0000', kategori: 'beban_pokok', normalBalance: 'debit', isHeader: false },
  { kode: '5-1400', nama: 'Beban Subkontraktor', parentKode: '5-0000', kategori: 'beban_pokok', normalBalance: 'debit', isHeader: false },
  { kode: '5-1500', nama: 'Beban Overhead Proyek', parentKode: '5-0000', kategori: 'beban_pokok', normalBalance: 'debit', isHeader: false },
  { kode: '5-1900', nama: 'Selisih Persediaan & Opname', parentKode: '5-0000', kategori: 'beban_pokok', normalBalance: 'debit', isHeader: false },
  { kode: '5-1910', nama: 'Selisih Harga Pembelian (PPV)', parentKode: '5-0000', kategori: 'beban_pokok', normalBalance: 'debit', isHeader: false },

  // BEBAN USAHA
  { kode: '6-0000', nama: 'BEBAN USAHA & UMUM', parentKode: null, kategori: 'beban_usaha', normalBalance: 'debit', isHeader: true },
  { kode: '6-1100', nama: 'Beban Operasional Kantor', parentKode: '6-0000', kategori: 'beban_usaha', normalBalance: 'debit', isHeader: false },
]

export const DEFAULT_ACCOUNT_MAPPING_DEFS: Array<{
  mappingKey: string
  label: string
  defaultCoaCode: string
}> = [
  { mappingKey: 'kas_default', label: 'Kas & Bank Utama', defaultCoaCode: '1-1110' },
  { mappingKey: 'kas_kecil', label: 'Kas Kecil Proyek', defaultCoaCode: '1-1100' },
  { mappingKey: 'piutang_usaha', label: 'Piutang Usaha', defaultCoaCode: '1-1200' },
  { mappingKey: 'piutang_retensi', label: 'Piutang Retensi Owner', defaultCoaCode: '1-1210' },
  { mappingKey: 'piutang_belum_ditagih', label: 'Aset Kontrak / Unbilled AR', defaultCoaCode: '1-1220' },
  { mappingKey: 'uang_muka_vendor', label: 'Uang Muka Vendor', defaultCoaCode: '1-1300' },
  { mappingKey: 'cash_advance', label: 'Uang Muka Kerja (Cash Advance)', defaultCoaCode: '1-1310' },
  { mappingKey: 'persediaan_material', label: 'Persediaan Material', defaultCoaCode: '1-1400' },
  { mappingKey: 'wip_proyek', label: 'Pekerjaan Dalam Proses (WIP)', defaultCoaCode: '1-1410' },
  { mappingKey: 'ppn_masukan', label: 'PPN Masukan', defaultCoaCode: '1-1500' },
  { mappingKey: 'hutang_usaha', label: 'Hutang Usaha Vendor', defaultCoaCode: '2-1100' },
  { mappingKey: 'grni', label: 'Barang Diterima Belum Ditagih (GRNI)', defaultCoaCode: '2-1110' },
  { mappingKey: 'hutang_retensi_subkon', label: 'Hutang Retensi Subkontraktor', defaultCoaCode: '2-1120' },
  { mappingKey: 'reimbursement_hutang', label: 'Hutang Reimbursement', defaultCoaCode: '2-1130' },
  { mappingKey: 'uang_muka_customer', label: 'Uang Muka Diterima Owner', defaultCoaCode: '2-1200' },
  { mappingKey: 'ppn_keluaran', label: 'PPN Keluaran', defaultCoaCode: '2-1300' },
  { mappingKey: 'hutang_pph', label: 'Hutang PPh Dipotong', defaultCoaCode: '2-1310' },
  { mappingKey: 'laba_ditahan', label: 'Laba Ditahan', defaultCoaCode: '3-1200' },
  { mappingKey: 'pendapatan_kontrak', label: 'Pendapatan Kontrak Konstruksi', defaultCoaCode: '4-1100' },
  { mappingKey: 'beban_material', label: 'Beban Pokok - Material', defaultCoaCode: '5-1100' },
  { mappingKey: 'beban_upah', label: 'Beban Pokok - Upah', defaultCoaCode: '5-1200' },
  { mappingKey: 'beban_alat', label: 'Beban Pokok - Alat', defaultCoaCode: '5-1300' },
  { mappingKey: 'beban_subkon', label: 'Beban Pokok - Subkontraktor', defaultCoaCode: '5-1400' },
  { mappingKey: 'beban_overhead', label: 'Beban Pokok - Overhead Proyek', defaultCoaCode: '5-1500' },
  { mappingKey: 'selisih_stok', label: 'Selisih Persediaan & Opname', defaultCoaCode: '5-1900' },
  { mappingKey: 'selisih_harga', label: 'Selisih Harga Pembelian (PPV)', defaultCoaCode: '5-1910' },
  { mappingKey: 'beban_usaha_umum', label: 'Beban Operasional Kantor', defaultCoaCode: '6-1100' },
]

export interface FinanceConfig {
  fiscalYearStartMonth: number
  segregationOfDuties: boolean
  threeWayMatchTolerancePercent: string
  taxDisclaimerNote: string
}

export const DEFAULT_FINANCE_CONFIG: FinanceConfig = {
  fiscalYearStartMonth: 1,
  segregationOfDuties: true,
  threeWayMatchTolerancePercent: '2.00',
  taxDisclaimerNote: 'Perlu divalidasi akuntan/konsultan pajak perusahaan.',
}

export async function getFinanceConfig(tdb: TenantDb): Promise<FinanceConfig> {
  const [row] = await tdb
    .select()
    .from(tenantSettings)
    .where(eq(tenantSettings.key, 'finance_config'))
    .limit(1)
  if (!row) return DEFAULT_FINANCE_CONFIG
  try {
    return { ...DEFAULT_FINANCE_CONFIG, ...(JSON.parse(row.value) as Partial<FinanceConfig>) }
  } catch {
    return DEFAULT_FINANCE_CONFIG
  }
}

export function validateBalancedJournalLines(
  lines: Array<{ debit: string | number; kredit: string | number }>
): {
  balanced: boolean
  totalDebit: string
  totalKredit: string
  diff: number
} {
  const totalDebit = sumMoney(lines.map((l) => normalizeMoney(l.debit)))
  const totalKredit = sumMoney(lines.map((l) => normalizeMoney(l.kredit)))
  const dNum = toNumber(totalDebit)
  const kNum = toNumber(totalKredit)
  const diff = Number((dNum - kNum).toFixed(2))
  return {
    balanced: Math.abs(diff) <= 0.001 && dNum > 0,
    totalDebit,
    totalKredit,
    diff,
  }
}
