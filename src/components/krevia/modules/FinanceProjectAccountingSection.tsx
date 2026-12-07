'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Layers, Plus, TrendingUp } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { formatRupiah } from '@/lib/format'

export function FinanceProjectAccountingSection() {
  const [projects, setProjects] = useState<
    Array<{
      id: string
      kode: string
      nama: string
      nilaiKontrak: number
      ledgerCost: number
      subledgerCost: number
      costDiff: number
      recognizedRev: number
      grossProfit: number
      marginPct: number
      rabMarginPct: number
    }>
  >([])
  const [reconciliations, setReconciliations] = useState<
    Array<{ module: string; subledger: number; generalLedger: number; diff: number }>
  >([])
  const [recognitions, setRecognitions] = useState<
    Array<{
      id: string
      nomor: string
      periodeLabel: string
      metode: string
      persenProgres: string
      pendapatanPeriodeIni: string
      labaKotor: string
      status: string
    }>
  >([])

  const [revOpen, setRevOpen] = useState(false)
  const [revProjId, setRevProjId] = useState('')
  const [revPeriode, setRevPeriode] = useState('2026-12')
  const [revMetode, setRevMetode] = useState<'physical_progress' | 'cost_to_cost'>('physical_progress')

  const [ohOpen, setOhOpen] = useState(false)
  const [ohAmt, setOhAmt] = useState('')
  const [ohDesc, setOhDesc] = useState('')

  const load = useCallback(async () => {
    const res = await fetch('/api/tenant/finance/project-accounting')
    if (res.ok) {
      const j = await res.json()
      setProjects(j.projectSummaries ?? [])
      setReconciliations(j.reconciliations ?? [])
      setRecognitions(j.recognitions ?? [])
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function handleCreateRevenue(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/finance/project-accounting', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create_revenue_recognition',
        projectId: revProjId,
        periodeLabel: revPeriode,
        metode: revMetode,
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal menghitung pengakuan pendapatan.')
      return
    }
    toast.success(`Pengakuan pendapatan ${json.item?.nomor} dibuat (${json.approvalStatus}).`)
    setRevOpen(false)
    await load()
  }

  async function handleAllocateOverhead(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/finance/project-accounting', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'allocate_overhead',
        totalOverhead: Number(ohAmt),
        deskripsi: ohDesc,
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal mengalokasikan overhead.')
      return
    }
    toast.success('Alokasi overhead diposting ke jurnal proyek.')
    setOhOpen(false)
    await load()
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
        <span>
          <strong>Pengakuan Pendapatan (PSAK 72):</strong> Metode progres fisik &amp; cost-to-cost{' '}
          <em>perlu divalidasi akuntan / konsultan pajak perusahaan</em>.
        </span>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setOhOpen(true)}>
            <Layers className="h-3.5 w-3.5" /> Alokasi Overhead
          </Button>
          <Button size="sm" onClick={() => setRevOpen(true)}>
            <TrendingUp className="h-3.5 w-3.5" /> Akui Pendapatan Periodik
          </Button>
        </div>
      </div>

      <Card className="overflow-x-auto p-4">
        <h3 className="mb-3 text-sm font-semibold text-ink">
          Biaya Proyek, Laba Kotor, &amp; Perbandingan Margin RAB
        </h3>
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-border uppercase text-muted">
              <th className="py-2 pr-3">Proyek</th>
              <th className="py-2 pr-3 text-right">Biaya Buku Besar</th>
              <th className="py-2 pr-3 text-right">Biaya Cost Entries</th>
              <th className="py-2 pr-3 text-right">Selisih</th>
              <th className="py-2 pr-3 text-right">Pendapatan Diakui</th>
              <th className="py-2 pr-3 text-right">Laba Kotor</th>
              <th className="py-2 text-right">Margin / RAB</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {projects.map((p) => (
              <tr key={p.id}>
                <td className="py-2 pr-3 font-medium text-ink">
                  <span className="font-mono text-accent">{p.kode}</span> {p.nama}
                </td>
                <td className="py-2 pr-3 text-right">{formatRupiah(p.ledgerCost)}</td>
                <td className="py-2 pr-3 text-right">{formatRupiah(p.subledgerCost)}</td>
                <td className="py-2 pr-3 text-right font-semibold">
                  {Math.abs(p.costDiff) <= 0.01 ? (
                    <span className="text-emerald-700">Rp 0</span>
                  ) : (
                    <span className="text-red-600">{formatRupiah(p.costDiff)}</span>
                  )}
                </td>
                <td className="py-2 pr-3 text-right">{formatRupiah(p.recognizedRev)}</td>
                <td className="py-2 pr-3 text-right font-semibold">{formatRupiah(p.grossProfit)}</td>
                <td className="py-2 text-right">
                  {p.marginPct}% <span className="text-muted">(RAB {p.rabMarginPct}%)</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      <Card className="overflow-x-auto p-4">
        <h3 className="mb-3 text-sm font-semibold text-ink">Rekonsiliasi Antar Modul</h3>
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-border uppercase text-muted">
              <th className="py-2 pr-3">Rekonsiliasi</th>
              <th className="py-2 pr-3 text-right">Subledger</th>
              <th className="py-2 pr-3 text-right">Buku Besar</th>
              <th className="py-2 pr-3 text-right">Selisih</th>
              <th className="py-2 text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {reconciliations.map((r) => (
              <tr key={r.module}>
                <td className="py-2 pr-3 font-medium text-ink">{r.module}</td>
                <td className="py-2 pr-3 text-right">{formatRupiah(r.subledger)}</td>
                <td className="py-2 pr-3 text-right">{formatRupiah(r.generalLedger)}</td>
                <td className="py-2 pr-3 text-right font-semibold">{formatRupiah(r.diff)}</td>
                <td className="py-2 text-right">
                  {Math.abs(r.diff) <= 0.01 ? (
                    <Badge variant="success">
                      <CheckCircle2 className="mr-1 h-3 w-3" /> Cocok
                    </Badge>
                  ) : (
                    <Badge variant="warning">
                      <AlertTriangle className="mr-1 h-3 w-3" /> Cek Outbox/Jurnal
                    </Badge>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {recognitions.length > 0 && (
        <Card className="p-4">
          <h3 className="mb-2 text-sm font-semibold text-ink">Riwayat Pengakuan Pendapatan</h3>
          <div className="space-y-2">
            {recognitions.map((r) => (
              <div key={r.id} className="flex items-center justify-between rounded border border-border p-2.5 text-xs">
                <div>
                  <span className="font-mono font-semibold text-accent">{r.nomor}</span> · {r.periodeLabel} ({r.metode})
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold">{formatRupiah(Number(r.pendapatanPeriodeIni))}</span>
                  <Badge variant={r.status === 'posted' ? 'success' : 'default'}>{r.status}</Badge>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Dialog open={revOpen} onOpenChange={setRevOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Pengakuan Pendapatan Periodik (PSAK 72)</DialogTitle>
            <DialogDescription>
              Menghitung pendapatan periode ini secara otomatis dari progres fisik atau cost-to-cost.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateRevenue} className="space-y-3">
            <select className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs" value={revProjId} onChange={(e) => setRevProjId(e.target.value)} required>
              <option value="">Pilih Proyek *</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.kode} — {p.nama}</option>)}
            </select>
            <Input placeholder="Periode (mis. 2026-12)" value={revPeriode} onChange={(e) => setRevPeriode(e.target.value)} required />
            <select className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs" value={revMetode} onChange={(e) => setRevMetode(e.target.value as typeof revMetode)}>
              <option value="physical_progress">Metode 1: Progres Fisik Disetujui</option>
              <option value="cost_to_cost">Metode 2: Cost-to-Cost (Biaya Aktual / Estimasi)</option>
            </select>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRevOpen(false)}>Batal</Button>
              <Button type="submit">Hitung &amp; Ajukan</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={ohOpen} onOpenChange={setOhOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Alokasi Biaya Overhead Kantor ke Proyek</DialogTitle></DialogHeader>
          <form onSubmit={handleAllocateOverhead} className="space-y-3">
            <Input type="number" step="0.01" placeholder="Total Overhead (Rp)" value={ohAmt} onChange={(e) => setOhAmt(e.target.value)} required />
            <Input placeholder="Deskripsi Alokasi *" value={ohDesc} onChange={(e) => setOhDesc(e.target.value)} required />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOhOpen(false)}>Batal</Button>
              <Button type="submit">Posting Alokasi</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
