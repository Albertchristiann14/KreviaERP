'use client'

import { useCallback, useEffect, useState } from 'react'
import { Banknote, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { KpiCard } from '@/components/krevia/KpiCard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatRupiah, formatTanggal } from '@/lib/format'

export function FinanceArSection() {
  const [invoices, setInvoices] = useState<
    Array<{
      id: string
      nomor: string
      customerId: string
      customerName: string
      fakturPajakKeluaran: string | null
      tanggalJatuhTempo: string
      totalTagihan: string
      sisaTagihan: string
      status: string
    }>
  >([])
  const [receipts, setReceipts] = useState<
    Array<{
      id: string
      nomor: string
      customerName: string
      tanggalTerima: string
      totalDiterima: string
      kelebihanBayar: string
    }>
  >([])
  const [aging, setAging] = useState({
    belum_jatuh_tempo: 0,
    '0_30': 0,
    '31_60': 0,
    '61_90': 0,
    gt_90: 0,
  })
  const [customers, setCustomers] = useState<Array<{ id: string; nama: string }>>([])
  const [projects, setProjects] = useState<Array<{ id: string; kode: string; nama: string }>>([])
  const [taxes, setTaxes] = useState<Array<{ id: string; nama: string; jenis: string; ratePercent: string }>>([])
  const [cbAccounts, setCbAccounts] = useState<Array<{ id: string; kode: string; nama: string }>>([])

  const [invOpen, setInvOpen] = useState(false)
  const [custId, setCustId] = useState('')
  const [projId, setProjId] = useState('')
  const [faktur, setFaktur] = useState('')
  const [invDate, setInvDate] = useState(new Date().toISOString().slice(0, 10))
  const [invDue, setInvDue] = useState(new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10))
  const [ppnId, setPpnId] = useState('')
  const [uraian, setUraian] = useState('')
  const [qty, setQty] = useState('1')
  const [harga, setHarga] = useState('0')

  const [rcvOpen, setRcvOpen] = useState(false)
  const [rcvInvId, setRcvInvId] = useState('')
  const [rcvCbId, setRcvCbId] = useState('')
  const [rcvDate, setRcvDate] = useState(new Date().toISOString().slice(0, 10))
  const [rcvAmt, setRcvAmt] = useState('')
  const [rcvPph, setRcvPph] = useState('0')

  const load = useCallback(async () => {
    const res = await fetch('/api/tenant/finance/ar')
    if (res.ok) {
      const j = await res.json()
      setInvoices(j.invoices ?? [])
      setReceipts(j.receipts ?? [])
      setAging(j.aging ?? { belum_jatuh_tempo: 0, '0_30': 0, '31_60': 0, '61_90': 0, gt_90: 0 })
      setCustomers(j.customers ?? [])
      setProjects(j.projects ?? [])
      setTaxes(j.taxes ?? [])
      setCbAccounts(j.cashBankAccounts ?? [])
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function handleCreateInvoice(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/finance/ar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create_invoice',
        customerId: custId,
        projectId: projId || null,
        fakturPajakKeluaran: faktur || null,
        tanggalInvoice: invDate,
        tanggalJatuhTempo: invDue,
        ppnTaxId: ppnId || null,
        items: [{ uraian, satuan: 'unit', qty: Number(qty), hargaSatuan: Number(harga) }],
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal membuat invoice AR.')
      return
    }
    toast.success(`Invoice ${json.item?.nomor} diposting.`)
    setInvOpen(false)
    await load()
  }

  async function handleCreateReceipt(e: React.FormEvent) {
    e.preventDefault()
    const inv = invoices.find((i) => i.id === rcvInvId)
    if (!inv) return
    const res = await fetch('/api/tenant/finance/ar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create_receipt',
        customerId: inv.customerId,
        cashBankAccountId: rcvCbId,
        tanggalTerima: rcvDate,
        totalDiterima: Number(rcvAmt),
        pphDipotongCustomer: Number(rcvPph) || 0,
        allocations: [
          {
            invoiceId: inv.id,
            amountAllocated: Math.min(Number(inv.sisaTagihan), Number(rcvAmt) + (Number(rcvPph) || 0)),
          },
        ],
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal mencatat penerimaan.')
      return
    }
    toast.success(`Penerimaan ${json.item?.nomor} diposting.`)
    setRcvOpen(false)
    await load()
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Belum Jatuh Tempo" value={aging.belum_jatuh_tempo} prefix="Rp" iconName="Clock" />
        <KpiCard label="Aging 0–30 Hari" value={aging['0_30']} prefix="Rp" iconName="AlertTriangle" />
        <KpiCard label="Aging 31–90 Hari" value={aging['31_60'] + aging['61_90']} prefix="Rp" iconName="AlertTriangle" />
        <KpiCard label="Aging > 90 Hari" value={aging.gt_90} prefix="Rp" iconName="Ban" />
      </div>

      <Tabs defaultValue="invoices">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList>
            <TabsTrigger value="invoices">Invoice Customer ({invoices.length})</TabsTrigger>
            <TabsTrigger value="receipts">Penerimaan ({receipts.length})</TabsTrigger>
          </TabsList>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setRcvOpen(true)}>
              <Banknote className="h-4 w-4" /> Terima Pembayaran
            </Button>
            <Button size="sm" onClick={() => setInvOpen(true)}>
              <Plus className="h-4 w-4" /> Buat Invoice Customer
            </Button>
          </div>
        </div>

        <TabsContent value="invoices" className="pt-3">
          <Card className="overflow-x-auto p-4">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border uppercase text-muted">
                  <th className="py-2 pr-3">No. Invoice</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3">Faktur Pajak</th>
                  <th className="py-2 pr-3">Jatuh Tempo</th>
                  <th className="py-2 pr-3 text-right">Total</th>
                  <th className="py-2 pr-3 text-right">Sisa</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="py-2 pr-3 font-mono font-semibold text-accent">{inv.nomor}</td>
                    <td className="py-2 pr-3 font-medium text-ink">{inv.customerName}</td>
                    <td className="py-2 pr-3 font-mono text-muted">{inv.fakturPajakKeluaran || '-'}</td>
                    <td className="py-2 pr-3 text-muted">{formatTanggal(inv.tanggalJatuhTempo)}</td>
                    <td className="py-2 pr-3 text-right">{formatRupiah(Number(inv.totalTagihan))}</td>
                    <td className="py-2 pr-3 text-right font-semibold">{formatRupiah(Number(inv.sisaTagihan))}</td>
                    <td className="py-2"><Badge variant={inv.status === 'lunas' ? 'success' : 'default'}>{inv.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="receipts" className="pt-3">
          <Card className="overflow-x-auto p-4">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border uppercase text-muted">
                  <th className="py-2 pr-3">No. Penerimaan</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3">Tanggal</th>
                  <th className="py-2 pr-3 text-right">Diterima</th>
                  <th className="py-2 text-right">Uang Muka (Lebih Bayar)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {receipts.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 pr-3 font-mono font-semibold text-accent">{r.nomor}</td>
                    <td className="py-2 pr-3 text-ink">{r.customerName}</td>
                    <td className="py-2 pr-3 text-muted">{formatTanggal(r.tanggalTerima)}</td>
                    <td className="py-2 pr-3 text-right font-semibold">{formatRupiah(Number(r.totalDiterima))}</td>
                    <td className="py-2 text-right text-muted">{formatRupiah(Number(r.kelebihanBayar))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={invOpen} onOpenChange={setInvOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Buat Invoice Customer</DialogTitle></DialogHeader>
          <form onSubmit={handleCreateInvoice} className="space-y-3">
            <select className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs" value={custId} onChange={(e) => setCustId(e.target.value)} required>
              <option value="">Pilih Customer *</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.nama}</option>)}
            </select>
            <select className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs" value={projId} onChange={(e) => setProjId(e.target.value)}>
              <option value="">Proyek (opsional)…</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.kode} — {p.nama}</option>)}
            </select>
            <Input placeholder="No. Faktur Pajak Keluaran" value={faktur} onChange={(e) => setFaktur(e.target.value)} />
            <div className="grid grid-cols-2 gap-2">
              <Input type="date" value={invDate} onChange={(e) => setInvDate(e.target.value)} required />
              <Input type="date" value={invDue} onChange={(e) => setInvDue(e.target.value)} required />
            </div>
            <select className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs" value={ppnId} onChange={(e) => setPpnId(e.target.value)}>
              <option value="">PPN (Master Pajak)…</option>
              {taxes.filter((t) => t.jenis.toUpperCase() === 'PPN').map((t) => <option key={t.id} value={t.id}>{t.nama} ({Number(t.ratePercent)}%)</option>)}
            </select>
            <div className="grid grid-cols-3 gap-2">
              <Input placeholder="Uraian *" value={uraian} onChange={(e) => setUraian(e.target.value)} required />
              <Input type="number" placeholder="Qty" value={qty} onChange={(e) => setQty(e.target.value)} required />
              <Input type="number" placeholder="Harga" value={harga} onChange={(e) => setHarga(e.target.value)} required />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setInvOpen(false)}>Batal</Button>
              <Button type="submit">Posting Invoice</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={rcvOpen} onOpenChange={setRcvOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Terima Pembayaran Piutang</DialogTitle></DialogHeader>
          <form onSubmit={handleCreateReceipt} className="space-y-3">
            <select
              className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs"
              value={rcvInvId}
              onChange={(e) => {
                setRcvInvId(e.target.value)
                const found = invoices.find((i) => i.id === e.target.value)
                if (found) setRcvAmt(found.sisaTagihan)
              }}
              required
            >
              <option value="">Pilih Invoice Belum Lunas…</option>
              {invoices.filter((i) => Number(i.sisaTagihan) > 0).map((i) => (
                <option key={i.id} value={i.id}>{i.nomor} — {i.customerName} (Sisa {formatRupiah(Number(i.sisaTagihan))})</option>
              ))}
            </select>
            <select className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs" value={rcvCbId} onChange={(e) => setRcvCbId(e.target.value)} required>
              <option value="">Rekening Kas / Bank Tujuan *</option>
              {cbAccounts.map((c) => <option key={c.id} value={c.id}>{c.kode} — {c.nama}</option>)}
            </select>
            <div className="grid grid-cols-3 gap-2">
              <Input type="date" value={rcvDate} onChange={(e) => setRcvDate(e.target.value)} required />
              <Input type="number" step="0.01" placeholder="Kas Diterima" value={rcvAmt} onChange={(e) => setRcvAmt(e.target.value)} required />
              <Input type="number" step="0.01" placeholder="Potong PPh" value={rcvPph} onChange={(e) => setRcvPph(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRcvOpen(false)}>Batal</Button>
              <Button type="submit">Posting Penerimaan</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
