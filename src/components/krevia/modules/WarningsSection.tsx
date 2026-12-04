'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, CheckCircle2, FileSpreadsheet } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'

interface WarningItem {
  category: string
  severity: 'high' | 'medium'
  title: string
  detail: string
  link: string
}

export function WarningsSection() {
  const [warnings, setWarnings] = useState<WarningItem[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    fetch('/api/tenant/procurement/warnings')
      .then((r) => (r.ok ? r.json() : { warnings: [] }))
      .then((j) => {
        setWarnings(j.warnings ?? [])
        setLoading(false)
      })
  }, [])

  return (
    <div className="space-y-4">
      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-ink">
            Pusat Peringatan Dini Procurement &amp; Inventory
          </h3>
          <div className="flex flex-wrap gap-2">
            <a href="/api/tenant/procurement/reports?type=po_outstanding" target="_blank" rel="noreferrer">
              <Button size="sm" variant="outline">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                PO Outstanding
              </Button>
            </a>
            <a href="/api/tenant/procurement/reports?type=stock_valuation" target="_blank" rel="noreferrer">
              <Button size="sm" variant="outline">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Valuasi Stok
              </Button>
            </a>
            <a href="/api/tenant/procurement/reports?type=material_usage" target="_blank" rel="noreferrer">
              <Button size="sm" variant="outline">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Pemakaian Material
              </Button>
            </a>
            <a href="/api/tenant/procurement/reports?type=template_opening_balance" target="_blank" rel="noreferrer">
              <Button size="sm" variant="outline">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Template Saldo Awal
              </Button>
            </a>
          </div>
        </div>

        {loading ? (
          <p className="py-6 text-center text-sm text-muted">Memeriksa peringatan sistem…</p>
        ) : warnings.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-emerald-700">
            <CheckCircle2 className="h-5 w-5" />
            Tidak ada peringatan mendesak saat ini.
          </div>
        ) : (
          <div className="space-y-2">
            {warnings.map((w, idx) => (
              <div
                key={idx}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      w.severity === 'high' ? 'text-red-600' : 'text-amber-600'
                    }`}
                  />
                  <div>
                    <div className="font-medium text-ink">{w.title}</div>
                    <div className="text-xs text-muted">{w.detail}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={w.severity === 'high' ? 'danger' : 'warning'}>
                    {w.category}
                  </Badge>
                  <Link href={w.link}>
                    <Button size="sm" variant="outline">
                      Tindak Lanjut
                    </Button>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  )
}
