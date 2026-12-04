import { eq } from 'drizzle-orm'
import type { TenantDb } from '@/db/tenant-context'
import { tenantSettings } from '@/db/tenant/schema'

export type LegalDocStatus = 'berlaku' | 'segera_berakhir' | 'kedaluwarsa' | 'tanpa_batas'

export interface ProcurementConfig {
  vendorBlockPolicy: 'block' | 'warn'
  budgetExceedPolicy: 'block' | 'warn'
  allowNonProjectOverheadPr: boolean
  grnTolerancePercent: string
  allowNegativeStock: boolean
  budgetAlertThresholdPercent: string
  segregationOfDuties: boolean
  vendorScoreWeights: {
    kualitas: number
    harga: number
    ketepatan: number
    pelayanan: number
  }
}

export const DEFAULT_PROCUREMENT_CONFIG: ProcurementConfig = {
  vendorBlockPolicy: 'block',
  budgetExceedPolicy: 'block',
  allowNonProjectOverheadPr: true,
  grnTolerancePercent: '0.00',
  allowNegativeStock: false,
  budgetAlertThresholdPercent: '90.00',
  segregationOfDuties: true,
  vendorScoreWeights: {
    kualitas: 30,
    harga: 25,
    ketepatan: 25,
    pelayanan: 20,
  },
}

export async function getProcurementConfig(tdb: TenantDb): Promise<ProcurementConfig> {
  const [row] = await tdb
    .select()
    .from(tenantSettings)
    .where(eq(tenantSettings.key, 'procurement_config'))
    .limit(1)

  if (!row) return DEFAULT_PROCUREMENT_CONFIG
  try {
    const parsed = JSON.parse(row.value) as Partial<ProcurementConfig>
    return {
      ...DEFAULT_PROCUREMENT_CONFIG,
      ...parsed,
      vendorScoreWeights: {
        ...DEFAULT_PROCUREMENT_CONFIG.vendorScoreWeights,
        ...(parsed.vendorScoreWeights ?? {}),
      },
    }
  } catch {
    return DEFAULT_PROCUREMENT_CONFIG
  }
}

export function computeLegalDocStatus(
  expiresAt: Date | string | null | undefined,
  now = new Date()
): { status: LegalDocStatus; daysRemaining: number | null } {
  if (!expiresAt) return { status: 'tanpa_batas', daysRemaining: null }
  const exp = expiresAt instanceof Date ? expiresAt : new Date(expiresAt)
  if (Number.isNaN(exp.getTime())) return { status: 'tanpa_batas', daysRemaining: null }

  const diffDays = Math.ceil((exp.getTime() - now.getTime()) / 86_400_000)
  if (diffDays < 0) {
    return { status: 'kedaluwarsa', daysRemaining: diffDays }
  }
  if (diffDays <= 30) {
    return { status: 'segera_berakhir', daysRemaining: diffDays }
  }
  return { status: 'berlaku', daysRemaining: diffDays }
}

export function calculateVendorWeightedScore(input: {
  skorKualitas: number
  skorHarga: number
  skorKetepatan: number
  skorPelayanan: number
  bobotKualitas: number
  bobotHarga: number
  bobotKetepatan: number
  bobotPelayanan: number
}): string {
  const totalWeight =
    input.bobotKualitas + input.bobotHarga + input.bobotKetepatan + input.bobotPelayanan
  if (totalWeight <= 0) return '0.00'

  const weighted =
    (input.skorKualitas * input.bobotKualitas +
      input.skorHarga * input.bobotHarga +
      input.skorKetepatan * input.bobotKetepatan +
      input.skorPelayanan * input.bobotPelayanan) /
    totalWeight

  return Math.max(0, Math.min(100, weighted)).toFixed(2)
}
