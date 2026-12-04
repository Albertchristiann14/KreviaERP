'use client'

import { useEffect, useState } from 'react'
import { CheckCircle2, AlertTriangle } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { formatRupiah, formatTanggal } from '@/lib/format'

interface ReconciliationPayload {
  isConsistent: boolean
  checks: Array<{
    label: string
    ledgerTotal: number
    sourceTotal: number
    diff: number
  }>
  outbox: Array<{
    id: string
    eventType: string
    sourceDocNumber: string
    status: string
    createdAt: string
  }>
}

export function ReconciliationSection() {
  const [data, setData] = useState<ReconciliationPayload | null>(null)

  useEffect(() => {
    fetch('/api/tenant/procurement/reconciliation')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setData(j))
  }, [])

  if (!data) return <p className="text-sm text-muted">Memuat rekonsiliasi biaya…</p>

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-ink">
            Rekonsiliasi Konsistensi `project_cost_entries` vs Dokumen Sumber
          </h3>
          {data.isConsistent ? (
            <Badge variant="success">
              <CheckCircle2 className="mr-1 h-3 w-3" />
              Konsisten (Selisih Rp 0)
            </Badge>
          ) : (
            <Badge variant="danger">
              <AlertTriangle className="mr-1 h-3 w-3" />
              Ada Selisih
            </Badge>
          )}
        </div>
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-border uppercase text-muted">
              <th className="py-2 pr-3">Sumber Biaya</th>
              <th className="py-2 pr-3 text-right">Total Ledger</th>
              <th className="py-2 pr-3 text-right">Total Dokumen Sumber</th>
              <th className="py-2 text-right">Selisih</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {data.checks.map((c) => (
              <tr key={c.label}>
                <td className="py-2 pr-3 font-medium text-ink">{c.label}</td>
                <td className="py-2 pr-3 text-right">{formatRupiah(c.ledgerTotal)}</td>
                <td className="py-2 pr-3 text-right">{formatRupiah(c.sourceTotal)}</td>
                <td className="py-2 text-right font-semibold">{formatRupiah(c.diff)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card className="p-4">
        <h3 className="mb-3 text-sm font-semibold text-ink">
          Accounting Outbox Events (Siap Dikonsumsi Fase 4 Finance)
        </h3>
        <div className="space-y-2">
          {data.outbox.length === 0 ? (
            <p className="text-xs text-muted">Belum ada event outbox tercatat.</p>
          ) : (
            data.outbox.map((ev) => (
              <div
                key={ev.id}
                className="flex items-center justify-between rounded border border-border p-2.5 text-xs"
              >
                <div>
                  <span className="font-mono font-semibold text-accent">{ev.eventType}</span> ·{' '}
                  <span className="font-mono text-ink">{ev.sourceDocNumber}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-muted">{formatTanggal(ev.createdAt)}</span>
                  <Badge variant={ev.status === 'processed' ? 'success' : 'warning'}>
                    {ev.status}
                  </Badge>
                </div>
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  )
}
