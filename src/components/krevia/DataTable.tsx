import { Card } from '@/components/ui/card'
import type { HubActivitySpec } from '@/lib/module-hub-data'
import { cn } from '@/lib/utils'

function statusClass(val: string): string {
  const s = val.toLowerCase()
  if (['selesai', 'disetujui', 'lunas', 'posted', 'terkirim', 'baik', 'beroperasi'].includes(s)) {
    return 'bg-emerald-50 text-status-success ring-emerald-200'
  }
  if (['dalam proses', 'maintenance', 'perlu perawatan'].includes(s)) {
    return 'bg-amber-50 text-status-warning ring-amber-200'
  }
  if (['terlambat', 'rusak'].includes(s)) {
    return 'bg-red-50 text-status-danger ring-red-200'
  }
  return 'bg-slate-100 text-slate-600 ring-slate-200'
}

const BADGE_COLS = new Set(['status', 'kondisi'])

export function DataTable({ spec }: { spec: HubActivitySpec }) {
  return (
    <Card className="overflow-hidden">
      <div className="border-b border-line px-5 py-4">
        <h3 className="text-sm font-semibold text-ink">{spec.title}</h3>
        <p className="mt-0.5 text-xs text-muted">{spec.subtitle}</p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[600px] text-left text-sm">
          <thead>
            <tr className="bg-page/70 text-[11px] font-semibold uppercase tracking-[0.04em] text-muted">
              {spec.columns.map((col) => (
                <th
                  key={col.key}
                  className={cn('px-5 py-3', col.align === 'right' && 'text-right')}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {spec.rows.map((row, idx) => (
              <tr key={idx} className="hover:bg-page/50">
                {spec.columns.map((col) => {
                  const cell = row[col.key] ?? '—'
                  const isBadge = BADGE_COLS.has(col.key)
                  return (
                    <td
                      key={col.key}
                      className={cn(
                        'px-5 py-3 text-[13px] text-ink',
                        col.align === 'right' && 'text-right',
                        col.key === 'tanggal' && 'whitespace-nowrap text-muted',
                      )}
                    >
                      {isBadge ? (
                        <span
                          className={cn(
                            'inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset',
                            statusClass(cell),
                          )}
                        >
                          {cell}
                        </span>
                      ) : (
                        cell
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
