import { and, eq } from 'drizzle-orm'
import type { TenantDb } from '@/db/tenant-context'
import { qcHoldPoints } from '@/db/tenant/schema'
import { toNumber } from './decimal'

export interface QcItemResultInput {
  isKritis: boolean
  hasil: 'lulus' | 'tidak_lulus' | 'na'
}

/**
 * Menentukan hasil akhir inspeksi QC otomatis:
 * - Jika ada item kritis tidak lulus -> 'ditolak'
 * - Jika ada item non-kritis tidak lulus -> 'diterima_bersyarat'
 * - Selainnya -> 'diterima'
 */
export function evaluateQcInspectionResult(
  items: QcItemResultInput[],
): 'diterima' | 'diterima_bersyarat' | 'ditolak' {
  const hasCriticalFail = items.some((i) => i.isKritis && i.hasil === 'tidak_lulus')
  if (hasCriticalFail) return 'ditolak'
  const hasNonCriticalFail = items.some((i) => !i.isKritis && i.hasil === 'tidak_lulus')
  if (hasNonCriticalFail) return 'diterima_bersyarat'
  return 'diterima'
}

export function evaluateMaterialTestPass(
  hasilNilai: string | number,
  syaratMinimum: string | number,
): 'lulus' | 'gagal' {
  return toNumber(hasilNilai) >= toNumber(syaratMinimum) ? 'lulus' : 'gagal'
}

export async function checkWbsHoldPoint(
  tdb: TenantDb,
  projectId: string,
  wbsItemId: string,
  targetProgressPct?: number,
): Promise<{
  blocked: boolean
  warning: string | null
}> {
  const hps = await tdb
    .select()
    .from(qcHoldPoints)
    .where(and(eq(qcHoldPoints.projectId, projectId), eq(qcHoldPoints.wbsItemId, wbsItemId)))

  for (const hp of hps) {
    if (hp.isPassed) continue
    const threshold = toNumber(hp.maxProgresTanpaQcPct)
    if (targetProgressPct !== undefined && targetProgressPct <= threshold) continue
    const msg = `Hold Point QC "${hp.judul}" belum lulus inspeksi QC.`
    if (hp.policy === 'block') {
      return { blocked: true, warning: msg }
    }
    return { blocked: false, warning: msg }
  }
  return { blocked: false, warning: null }
}
