import { AlertTriangle, Clock, ShieldAlert } from 'lucide-react'
import { daysUntil } from '@/lib/format'

interface SubscriptionBannerProps {
  status: 'trial' | 'aktif' | 'jatuh_tempo' | 'suspended' | 'dihentikan'
  trialBerakhir: Date | string | null
  langgananBerakhir: Date | string | null
  gracePeriodHari: number
  impersonatedBy?: string
}

export function SubscriptionBanner({
  status,
  trialBerakhir,
  langgananBerakhir,
  gracePeriodHari,
  impersonatedBy,
}: SubscriptionBannerProps) {
  const trialDays = daysUntil(trialBerakhir)
  const dueDays = daysUntil(langgananBerakhir)
  const graceRemaining =
    dueDays !== null ? Math.max(0, gracePeriodHari + dueDays) : gracePeriodHari

  return (
    <div className="space-y-2.5">
      {impersonatedBy && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-[10px] border border-red-300 bg-red-600 px-4 py-2.5 text-xs font-semibold text-white"
        >
          <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Mode Impersonasi Developer ({impersonatedBy}) — Semua aktivitas tercatat di audit log.
          </span>
        </div>
      )}

      {status === 'suspended' && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-[10px] border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-status-danger"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Akun dalam mode baca saja.</strong> Perubahan data dinonaktifkan sementara
            hingga langganan diaktifkan kembali.
          </span>
        </div>
      )}

      {status === 'trial' && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-[10px] border border-line bg-tint/70 px-4 py-2.5 text-xs font-medium text-primary"
        >
          <Clock className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
          <span>
            Masa percobaan (Trial) tersisa{' '}
            <strong>{trialDays !== null ? Math.max(0, trialDays) : 14} hari</strong>.
          </span>
        </div>
      )}

      {status === 'jatuh_tempo' && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-[10px] border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-status-warning"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Tagihan langganan telah jatuh tempo. Sisa masa tenggang (grace period):{' '}
            <strong>{graceRemaining} hari</strong> sebelum akun masuk mode baca saja.
          </span>
        </div>
      )}
    </div>
  )
}
