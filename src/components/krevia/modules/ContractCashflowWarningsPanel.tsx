'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, Download, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { SimpleChart } from '@/components/krevia/SimpleChart'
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

interface CashflowData {
  buckets: Array<{ bulan: string; kasMasuk: number; kasKeluar: number; netto: number }>
  summary: {
    totalTagihanOwner: string
    totalTerbayarOwner: string
    totalHutangSubkon: string
    retensiMasukSaldo: string
    retensiKeluarSaldo: string
    totalVoDisetujui: string
  }
}

interface WarningRow {
  severity: 'danger' | 'warning'
  kategori: string
  judul: string
  detail: string
  tautan: string
}

export function ContractCashflowWarningsPanel({
  subconContracts = [],
}: {
  subconContracts?: Array<{ id: string; nomor: string; judul: string }>
}) {
  const [cashflow, setCashflow] = useState<CashflowData | null>(null)
  const [warnings, setWarnings] = useState<WarningRow[]>([])
  const [loading, setLoading] = useState(true)

  // Modal saldo awal kontrak berjalan
  const [obOpen, setObOpen] = useState(false)
  const [obContractId, setObContractId] = useState('')
  const [obProg, setObProg] = useState('0')
  const [obPaid, setObPaid] = useState('0')
  const [obRet, setObRet] = useState('0')
  const [obDp, setObDp] = useState('0')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/tenant/contracts/overview')
      const json = await res.json()
      if (res.ok) {
        setCashflow(json.cashflow ?? null)
        setWarnings(json.warnings ?? [])
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const submitOpeningBalance = async () => {
    try {
      const res = await fetch('/api/tenant/subcon/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'opening_balance',
          contractId: obContractId,
          progresKumulatifNilai: Number(obProg),
          terminTerbayarNilai: Number(obPaid),
          retensiTertahanNilai: Number(obRet),
          uangMukaDipotongNilai: Number(obDp),
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal menyimpan saldo awal kontrak.')
      toast.success('Saldo awal kontrak berjalan berhasil dicatat.')
      setObOpen(false)
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan saldo awal.')
    }
  }

  if (loading) {
    return <Card className="p-6 text-center text-sm text-muted">Memuat cashflow &amp; peringatan dini...</Card>
  }

  return (
    <div className="space-y-4">
      {/* Toolbar Ekspor & Impor */}
      <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <h2 className="text-base font-semibold">Ekspor Excel Rekap &amp; Saldo Awal Kontrak Berjalan</h2>
          <p className="text-xs text-muted">
            Unduh rekap kontrak, opname, termin, tagihan owner, VO, dan cashflow, atau onboarding saldo kontrak berjalan.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setObOpen(true)}>
            <Upload className="mr-1.5 h-4 w-4" /> Saldo Awal Kontrak Berjalan
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => window.open('/api/tenant/contracts/export?type=subcon', '_blank')}
          >
            <Download className="mr-1.5 h-4 w-4" /> Excel Subkon
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => window.open('/api/tenant/contracts/export?type=owner', '_blank')}
          >
            <Download className="mr-1.5 h-4 w-4" /> Excel Termin Owner
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => window.open('/api/tenant/contracts/export?type=vo', '_blank')}
          >
            <Download className="mr-1.5 h-4 w-4" /> Excel VO
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => window.open('/api/tenant/contracts/export?type=cashflow', '_blank')}
          >
            <Download className="mr-1.5 h-4 w-4" /> Excel Cashflow
          </Button>
        </div>
      </Card>

      {/* Ringkasan Siklus Kontrak */}
      {cashflow && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Card className="p-3">
            <div className="text-xs text-muted">Tagihan Owner</div>
            <div className="mt-1 text-sm font-bold text-primary tabular-nums">
              {formatRupiah(Number(cashflow.summary.totalTagihanOwner))}
            </div>
          </Card>
          <Card className="p-3">
            <div className="text-xs text-muted">Terbayar Owner</div>
            <div className="mt-1 text-sm font-bold text-emerald-700 tabular-nums">
              {formatRupiah(Number(cashflow.summary.totalTerbayarOwner))}
            </div>
          </Card>
          <Card className="p-3">
            <div className="text-xs text-muted">Hutang Subkon</div>
            <div className="mt-1 text-sm font-bold text-ink tabular-nums">
              {formatRupiah(Number(cashflow.summary.totalHutangSubkon))}
            </div>
          </Card>
          <Card className="p-3">
            <div className="text-xs text-muted">Retensi Masuk (Owner)</div>
            <div className="mt-1 text-sm font-bold tabular-nums">
              {formatRupiah(Number(cashflow.summary.retensiMasukSaldo))}
            </div>
          </Card>
          <Card className="p-3">
            <div className="text-xs text-muted">Retensi Keluar (Subkon)</div>
            <div className="mt-1 text-sm font-bold tabular-nums">
              {formatRupiah(Number(cashflow.summary.retensiKeluarSaldo))}
            </div>
          </Card>
          <Card className="p-3">
            <div className="text-xs text-muted">VO Disetujui</div>
            <div className="mt-1 text-sm font-bold tabular-nums">
              {formatRupiah(Number(cashflow.summary.totalVoDisetujui))}
            </div>
          </Card>
        </div>
      )}

      {/* Grafik & Tabel Cashflow */}
      {cashflow && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SimpleChart
            title="Proyeksi Cashflow Kontrak Proyek"
            subtitle="Kas Masuk (Piutang Termin) vs Kas Keluar (Hutang Subkon/AP)"
            type="bar"
            unit="currency"
            axisKey="bulan"
            series={[
              { key: 'kasMasuk', label: 'Kas Masuk', color: '#0f2942' },
              { key: 'kasKeluar', label: 'Kas Keluar', color: '#d97706' },
            ]}
            data={cashflow.buckets}
          />
          <Card className="p-4">
            <h3 className="mb-2 text-sm font-semibold">Tabel Proyeksi Arus Kas per Bulan</h3>
            {cashflow.buckets.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted">
                Belum ada tagihan jatuh tempo pada proyeksi arus kas.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border text-muted uppercase">
                    <tr>
                      <th className="py-2 pr-3">Bulan</th>
                      <th className="py-2 pr-3 text-right">Kas Masuk</th>
                      <th className="py-2 pr-3 text-right">Kas Keluar</th>
                      <th className="py-2 text-right">Netto</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {cashflow.buckets.map((b) => (
                      <tr key={b.bulan}>
                        <td className="py-2 pr-3 font-medium">{b.bulan}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{formatRupiah(b.kasMasuk)}</td>
                        <td className="py-2 pr-3 text-right tabular-nums">{formatRupiah(b.kasKeluar)}</td>
                        <td className="py-2 text-right font-semibold tabular-nums">{formatRupiah(b.netto)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Peringatan Dini */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-600" />
          <h3 className="text-base font-semibold">Peringatan Dini &amp; Risiko Kontrak ({warnings.length})</h3>
        </div>
        {warnings.length === 0 ? (
          <div className="py-4 text-center text-xs text-muted">
            Tidak ada peringatan dini aktif saat ini.
          </div>
        ) : (
          <div className="space-y-2">
            {warnings.map((w, idx) => (
              <div
                key={idx}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <Badge variant={w.severity === 'danger' ? 'danger' : 'warning'}>{w.kategori}</Badge>
                    <span className="font-semibold text-ink">{w.judul}</span>
                  </div>
                  <div className="mt-1 text-muted">{w.detail}</div>
                </div>
                <Link href={w.tautan} className="text-xs font-medium text-primary hover:underline">
                  Buka →
                </Link>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Dialog Saldo Awal Kontrak Berjalan */}
      <Dialog open={obOpen} onOpenChange={setObOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Saldo Awal Kontrak Subkon Berjalan</DialogTitle>
            <DialogDescription>
              Untuk onboarding proyek yang sudah berjalan sebelum menggunakan Krevia ERP.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <select
              value={obContractId}
              onChange={(e) => setObContractId(e.target.value)}
              className="h-9 w-full rounded-md border bg-white px-2"
            >
              <option value="">-- Pilih Kontrak Subkon --</option>
              {subconContracts.map((c) => (
                <option key={c.id} value={c.id}>{c.nomor} - {c.judul}</option>
              ))}
            </select>
            <Input placeholder="Nilai Progres Kumulatif Sebelumnya (Rp)" value={obProg} onChange={(e) => setObProg(e.target.value)} />
            <Input placeholder="Termin Sudah Terbayar Sebelumnya (Rp)" value={obPaid} onChange={(e) => setObPaid(e.target.value)} />
            <Input placeholder="Retensi Tertahan Sebelumnya (Rp)" value={obRet} onChange={(e) => setObRet(e.target.value)} />
            <Input placeholder="Uang Muka Sudah Dipotong (Rp)" value={obDp} onChange={(e) => setObDp(e.target.value)} />
          </div>
          <DialogFooter>
            <Button onClick={submitOpeningBalance}>Simpan Saldo Awal</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
