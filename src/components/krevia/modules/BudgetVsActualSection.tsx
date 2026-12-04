'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import { KpiCard } from '@/components/krevia/KpiCard'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { formatRupiah } from '@/lib/format'

interface BudgetVsActualData {
  hasActiveRab: boolean
  rabNomor: string | null
  summary: {
    budget: number
    committed: number
    realisasi: number
    sisa: number
  }
  categories: Array<{
    kategori: string
    budget: number
    committed: number
    realisasi: number
    sisa: number
    persenTerpakai: number
  }>
  items: Array<{
    id: string
    kode: string
    uraian: string
    kategoriBiaya: string
    budget: number
    committed: number
    realisasi: number
    sisa: number
    persenTerpakai: number
    statusAlert: 'normal' | 'warning' | 'over'
  }>
}

export function BudgetVsActualSection({ projectId }: { projectId: string }) {
  const [data, setData] = useState<BudgetVsActualData | null>(null)

  useEffect(() => {
    fetch(`/api/tenant/projects/${projectId}/budget-vs-actual`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setData(j))
  }, [projectId])

  if (!data) return <p className="text-sm text-muted">Memuat data Budget vs Realisasi…</p>
  if (!data.hasActiveRab) {
    return (
      <Card className="p-6 text-center text-sm text-muted">
        Proyek ini belum memiliki RAB berstatus Disetujui (Budget Aktif). Setujui RAB di modul RAB &amp; Estimasi Biaya untuk mengaktifkan kontrol anggaran.
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted">
          Mengacu pada Budget Terkunci: <span className="font-mono font-semibold text-accent">{data.rabNomor}</span>
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Budget RAB" value={data.summary.budget} prefix="Rp" iconName="Calculator" />
        <KpiCard label="Committed (PO)" value={data.summary.committed} prefix="Rp" iconName="ShoppingCart" />
        <KpiCard label="Realisasi Biaya" value={data.summary.realisasi} prefix="Rp" iconName="Wallet" />
        <KpiCard label="Sisa Budget" value={data.summary.sisa} prefix="Rp" iconName="CheckCircle2" />
      </div>

      <Card className="p-4">
        <h3 className="mb-3 text-sm font-semibold text-ink">Rekap per Kategori Biaya</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border uppercase text-muted">
                <th className="py-2 pr-3">Kategori</th>
                <th className="py-2 pr-3 text-right">Budget</th>
                <th className="py-2 pr-3 text-right">Committed</th>
                <th className="py-2 pr-3 text-right">Realisasi</th>
                <th className="py-2 pr-3 text-right">Sisa</th>
                <th className="py-2 text-right">% Terpakai</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.categories.map((c) => (
                <tr key={c.kategori}>
                  <td className="py-2 pr-3 font-semibold text-ink">{c.kategori}</td>
                  <td className="py-2 pr-3 text-right">{formatRupiah(c.budget)}</td>
                  <td className="py-2 pr-3 text-right text-amber-700">{formatRupiah(c.committed)}</td>
                  <td className="py-2 pr-3 text-right text-primary">{formatRupiah(c.realisasi)}</td>
                  <td className="py-2 pr-3 text-right font-semibold">{formatRupiah(c.sisa)}</td>
                  <td className="py-2 text-right">{c.persenTerpakai}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="p-4">
        <h3 className="mb-3 text-sm font-semibold text-ink">Rincian per Item RAB</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border uppercase text-muted">
                <th className="py-2 pr-3">Kode</th>
                <th className="py-2 pr-3">Uraian</th>
                <th className="py-2 pr-3 text-right">Budget</th>
                <th className="py-2 pr-3 text-right">Committed</th>
                <th className="py-2 pr-3 text-right">Realisasi</th>
                <th className="py-2 pr-3 text-right">Sisa</th>
                <th className="py-2 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.items.map((it) => (
                <tr key={it.id}>
                  <td className="py-2 pr-3 font-mono text-accent">{it.kode}</td>
                  <td className="py-2 pr-3 font-medium text-ink">{it.uraian}</td>
                  <td className="py-2 pr-3 text-right">{formatRupiah(it.budget)}</td>
                  <td className="py-2 pr-3 text-right">{formatRupiah(it.committed)}</td>
                  <td className="py-2 pr-3 text-right">{formatRupiah(it.realisasi)}</td>
                  <td className="py-2 pr-3 text-right font-semibold">{formatRupiah(it.sisa)}</td>
                  <td className="py-2 text-right">
                    {it.statusAlert === 'over' ? (
                      <Badge variant="danger">
                        <AlertTriangle className="mr-1 h-3 w-3" />
                        Over ({it.persenTerpakai}%)
                      </Badge>
                    ) : it.statusAlert === 'warning' ? (
                      <Badge variant="warning">
                        <AlertTriangle className="mr-1 h-3 w-3" />
                        {it.persenTerpakai}%
                      </Badge>
                    ) : (
                      <Badge variant="success">
                        <CheckCircle2 className="mr-1 h-3 w-3" />
                        {it.persenTerpakai}%
                      </Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
