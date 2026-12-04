'use client'

import { useEffect, useState } from 'react'
import { History } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { formatWaktu } from '@/lib/format'

interface AuditRecord {
  id: string
  action: string
  actorEmail: string
  changedFields: string[]
  oldValues: Record<string, unknown> | null
  newValues: Record<string, unknown> | null
  createdAt: string
}

export function AuditHistoryTab({
  tableName,
  recordId,
}: {
  tableName: string
  recordId: string
}) {
  const [history, setHistory] = useState<AuditRecord[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      const res = await fetch(
        `/api/tenant/audit?tableName=${encodeURIComponent(tableName)}&recordId=${encodeURIComponent(recordId)}`,
      )
      if (res.ok && active) {
        const data = (await res.json()) as { history: AuditRecord[] }
        setHistory(data.history)
      }
      if (active) setLoading(false)
    }
    void load()
    return () => {
      active = false
    }
  }, [tableName, recordId])

  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center gap-2">
        <History className="h-4 w-4 text-primary" />
        <h3 className="text-sm font-semibold text-ink">Riwayat Perubahan</h3>
      </div>

      {loading ? (
        <p className="text-xs text-muted">Memuat riwayat…</p>
      ) : history.length === 0 ? (
        <p className="text-xs text-muted">Belum ada catatan perubahan.</p>
      ) : (
        <div className="space-y-3">
          {history.map((item) => (
            <div key={item.id} className="rounded-[10px] border border-line bg-page/50 p-3.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge variant="default">{item.action}</Badge>
                  <span className="font-semibold text-ink">{item.actorEmail}</span>
                </div>
                <span className="text-muted">{formatWaktu(item.createdAt)}</span>
              </div>

              {item.changedFields.length > 0 && (
                <div className="mt-2 space-y-1 text-[11px] text-muted">
                  {item.changedFields.slice(0, 6).map((field) => (
                    <div key={field} className="flex flex-wrap gap-1.5">
                      <span className="font-semibold text-ink">{field}:</span>
                      {item.oldValues && (
                        <span className="line-through text-status-danger">
                          {String(item.oldValues[field] ?? '—')}
                        </span>
                      )}
                      {item.newValues && (
                        <span className="text-status-success">
                          → {String(item.newValues[field] ?? '—')}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}
