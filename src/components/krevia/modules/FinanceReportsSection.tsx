'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, FileDown, FileSpreadsheet, Lock } from 'lucide-react'
import { toast } from 'sonner'
import { KpiCard } from '@/components/krevia/KpiCard'
import { SimpleChart } from '@/components/krevia/SimpleChart'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatRupiah } from '@/lib/format'

interface ReportPayload {
  dashboard: {
    totalCashBank: number
    totalHutang: number
    totalPiutang: number
    labaBersih: number
    apDue7Days: number
    arDue7Days: number
    costByProjectChart: Array<{ name: string; biaya: number }>
    cashFlowChart: Array<{ name: string; nilai: number }>
  }
  balanceSheet: {
    aset: Array<{ kode: string; nama: string; saldo: number }>
    kewajiban: Array<{ kode: string; nama: string; saldo: number }>
    ekuitas: Array<{ kode: string; nama: string; saldo: number }>
    labaBerjalan: number
    totalAset: number
    totalKewajiban: number
    totalEkuitas: number
    isBalanced: boolean
  }
  incomeStatement: {
    pendapatan: Array<{ kode: string; nama: string; saldo: number }>
    bebanPokok: Array<{ kode: string; nama: string; saldo: number }>
    bebanUsaha: Array<{ kode: string; nama: string; saldo: number }>
    totalPendapatan: number
    totalBebanPokok: number
    labaKotor: number
    totalBebanUsaha: number
    labaBersih: number
  }
  cashFlow: {
    kasMasuk: number
    kasKeluar: number
    arusKasBersih: number
  }
  taxRecap: {
    ppnMasukan: Array<{ nomor: string; fakturPajak: string; dpp: number; ppn: number; pph: number }>
    ppnKeluaran: Array<{ nomor: string; fakturPajak: string; dpp: number; ppn: number }>
    totalPpnMasukan: number
    totalPpnKeluaran: number
    totalPphDipotong: number
  }
}

export function FinanceReportsSection() {
  const [data, setData] = useState<ReportPayload | null>(null)
  const [checklist, setChecklist] = useState<{
    outboxClean: boolean
    pendingOutbox: number
    journalsClean: boolean
    draftJournals: number
  } | null>(null)
  const [closeYear, setCloseYear] = useState(new Date().getFullYear())

  const load = useCallback(async () => {
    const [rRes, cRes] = await Promise.all([
      fetch('/api/tenant/finance/reports'),
      fetch('/api/tenant/finance/period-close'),
    ])
    if (rRes.ok) setData(await rRes.json())
    if (cRes.ok) setChecklist(await cRes.json())
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function handleYearEndClose() {
    if (!window.confirm(`Jalankan Tutup Tahun ${closeYear}? Jurnal penutup akan memindahkan laba/rugi ke Laba Ditahan.`)) {
      return
    }
    const res = await fetch('/api/tenant/finance/period-close', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'close_year', tahun: closeYear }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal menutup tahun buku.')
      return
    }
    toast.success(`Tahun ${closeYear} berhasil ditutup.`)
    await load()
  }

  if (!data) return <p className="text-sm text-muted">Memuat laporan keuangan &amp; pajak…</p>

  const { dashboard, balanceSheet, incomeStatement, cashFlow, taxRecap } = data

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Kas & Bank" value={dashboard.totalCashBank} prefix="Rp" iconName="Landmark" />
        <KpiCard label="Total Hutang (AP)" value={dashboard.totalHutang} prefix="Rp" iconName="Receipt" />
        <KpiCard label="Total Piutang (AR)" value={dashboard.totalPiutang} prefix="Rp" iconName="Wallet" />
        <KpiCard label="Laba Bersih" value={dashboard.labaBersih} prefix="Rp" iconName="TrendingUp" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SimpleChart
          title="Arus Kas Langsung (Masuk vs Keluar)"
          type="bar"
          unit="currency"
          axisKey="name"
          data={dashboard.cashFlowChart}
          series={[{ key: 'nilai', label: 'Nominal (Rp)', color: '#0B1F4B' }]}
        />
        <SimpleChart
          title="Biaya Proyek dari Buku Besar"
          type="bar"
          unit="currency"
          axisKey="name"
          data={dashboard.costByProjectChart}
          series={[{ key: 'biaya', label: 'Biaya (Rp)', color: '#1D4ED8' }]}
        />
      </div>

      <div className="flex justify-end gap-2">
        <a href="/api/tenant/finance/reports?format=xlsx" target="_blank" rel="noreferrer">
          <Button size="sm" variant="outline">
            <FileSpreadsheet className="h-4 w-4" /> Ekspor Excel
          </Button>
        </a>
        <a href="/api/tenant/finance/reports?format=pdf" target="_blank" rel="noreferrer">
          <Button size="sm" variant="outline">
            <FileDown className="h-4 w-4" /> Cetak PDF Berkop
          </Button>
        </a>
      </div>

      <Tabs defaultValue="neraca">
        <TabsList>
          <TabsTrigger value="neraca">Neraca</TabsTrigger>
          <TabsTrigger value="labarugi">Laba Rugi</TabsTrigger>
          <TabsTrigger value="aruskas">Arus Kas</TabsTrigger>
          <TabsTrigger value="pajak">Rekap Pajak (PPN/PPh)</TabsTrigger>
          <TabsTrigger value="tutup">Penutupan Tahun</TabsTrigger>
        </TabsList>

        <TabsContent value="neraca" className="space-y-3 pt-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-ink">Neraca (Balance Sheet)</h3>
            <Badge variant={balanceSheet.isBalanced ? 'success' : 'danger'}>
              {balanceSheet.isBalanced ? 'Seimbang (Aset = Kewajiban + Ekuitas)' : 'Tidak Seimbang'}
            </Badge>
          </div>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card className="p-4 text-xs">
              <h4 className="mb-2 font-bold text-primary">ASET</h4>
              {balanceSheet.aset.map((r) => (
                <div key={r.kode} className="flex justify-between py-1 border-b border-border/50">
                  <span>{r.kode} {r.nama}</span>
                  <span>{formatRupiah(r.saldo)}</span>
                </div>
              ))}
              <div className="mt-2 flex justify-between font-bold text-ink">
                <span>TOTAL ASET</span>
                <span>{formatRupiah(balanceSheet.totalAset)}</span>
              </div>
            </Card>
            <Card className="p-4 text-xs">
              <h4 className="mb-2 font-bold text-primary">KEWAJIBAN &amp; EKUITAS</h4>
              {balanceSheet.kewajiban.map((r) => (
                <div key={r.kode} className="flex justify-between py-1 border-b border-border/50">
                  <span>{r.kode} {r.nama}</span>
                  <span>{formatRupiah(r.saldo)}</span>
                </div>
              ))}
              {balanceSheet.ekuitas.map((r) => (
                <div key={r.kode} className="flex justify-between py-1 border-b border-border/50">
                  <span>{r.kode} {r.nama}</span>
                  <span>{formatRupiah(r.saldo)}</span>
                </div>
              ))}
              <div className="flex justify-between py-1 border-b border-border/50">
                <span>Laba Tahun Berjalan</span>
                <span>{formatRupiah(balanceSheet.labaBerjalan)}</span>
              </div>
              <div className="mt-2 flex justify-between font-bold text-ink">
                <span>TOTAL KEWAJIBAN + EKUITAS</span>
                <span>{formatRupiah(balanceSheet.totalKewajiban + balanceSheet.totalEkuitas)}</span>
              </div>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="labarugi" className="pt-3">
          <Card className="space-y-2 p-4 text-xs">
            <div className="flex justify-between font-semibold">
              <span>Total Pendapatan</span>
              <span>{formatRupiah(incomeStatement.totalPendapatan)}</span>
            </div>
            <div className="flex justify-between">
              <span>Total Beban Pokok Proyek</span>
              <span>({formatRupiah(incomeStatement.totalBebanPokok)})</span>
            </div>
            <div className="flex justify-between border-t border-border pt-2 font-bold text-primary">
              <span>LABA KOTOR</span>
              <span>{formatRupiah(incomeStatement.labaKotor)}</span>
            </div>
            <div className="flex justify-between">
              <span>Total Beban Usaha</span>
              <span>({formatRupiah(incomeStatement.totalBebanUsaha)})</span>
            </div>
            <div className="flex justify-between border-t border-border pt-2 text-sm font-bold text-ink">
              <span>LABA BERSIH</span>
              <span>{formatRupiah(incomeStatement.labaBersih)}</span>
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="aruskas" className="pt-3">
          <Card className="space-y-2 p-4 text-xs">
            <div className="flex justify-between">
              <span>Arus Kas Masuk (Penerimaan Customer)</span>
              <span className="font-semibold text-emerald-700">{formatRupiah(cashFlow.kasMasuk)}</span>
            </div>
            <div className="flex justify-between">
              <span>Arus Kas Keluar (Pembayaran Vendor)</span>
              <span className="font-semibold text-red-600">({formatRupiah(cashFlow.kasKeluar)})</span>
            </div>
            <div className="flex justify-between border-t border-border pt-2 text-sm font-bold text-ink">
              <span>ARUS KAS BERSIH</span>
              <span>{formatRupiah(cashFlow.arusKasBersih)}</span>
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="pajak" className="space-y-3 pt-3">
          <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Rekap pembukuan pajak (bahan e-Faktur / e-Bupot). <strong>Perlu divalidasi akuntan/konsultan pajak</strong> sebelum pelaporan resmi DJP.
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Card className="p-3 text-xs">
              <div className="text-muted">Total PPN Masukan</div>
              <div className="mt-1 text-base font-bold text-ink">{formatRupiah(taxRecap.totalPpnMasukan)}</div>
            </Card>
            <Card className="p-3 text-xs">
              <div className="text-muted">Total PPN Keluaran</div>
              <div className="mt-1 text-base font-bold text-ink">{formatRupiah(taxRecap.totalPpnKeluaran)}</div>
            </Card>
            <Card className="p-3 text-xs">
              <div className="text-muted">Total PPh Dipotong</div>
              <div className="mt-1 text-base font-bold text-ink">{formatRupiah(taxRecap.totalPphDipotong)}</div>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="tutup" className="space-y-3 pt-3">
          <Card className="space-y-3 p-4 text-xs">
            <h3 className="text-sm font-semibold text-ink">Checklist Penutupan Periode &amp; Tutup Tahun</h3>
            {checklist && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className={`h-4 w-4 ${checklist.outboxClean ? 'text-emerald-600' : 'text-amber-600'}`} />
                  <span>Antrean Outbox bersih ({checklist.pendingOutbox} pending/gagal)</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className={`h-4 w-4 ${checklist.journalsClean ? 'text-emerald-600' : 'text-amber-600'}`} />
                  <span>Tidak ada jurnal draft menggantung ({checklist.draftJournals} draft)</span>
                </div>
                <div className="flex items-center gap-2">
                  <CheckCircle2 className={`h-4 w-4 ${balanceSheet.isBalanced ? 'text-emerald-600' : 'text-red-600'}`} />
                  <span>Neraca Seimbang</span>
                </div>
              </div>
            )}
            <div className="flex items-center gap-2 pt-2">
              <Input type="number" className="w-28" value={closeYear} onChange={(e) => setCloseYear(Number(e.target.value))} />
              <Button size="sm" onClick={handleYearEndClose}>
                <Lock className="h-3.5 w-3.5" /> Tutup Tahun Buku {closeYear}
              </Button>
            </div>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
