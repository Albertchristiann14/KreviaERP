'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, CreditCard, FileSpreadsheet, Plus } from 'lucide-react'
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

export function FinanceApSection() {
  const [invoices, setInvoices] = useState<
    Array<{
      id: string
      nomor: string
      vendorInvoiceNumber: string
      vendorName: string
      tanggalJatuhTempo: string
      totalTagihan: string
      sisaTagihan: string
      matchingStatus: string
      status: string
      agingBucket: string
    }>
  >([])
  const [aging, setAging] = useState({
    belum_jatuh_tempo: 0,
    '0_30': 0,
    '31_60': 0,
    '61_90': 0,
    gt_90: 0,
  })
  const [vendors, setVendors] = useState<Array<{ id: string; nama: string }>>([])
  const [taxes, setTaxes] = useState<Array<{ id: string; nama: string; jenis: string; ratePercent: string }>>([])
  const [grns, setGrns] = useState<
    Array<{
      id: string
      nomor: string
      projectId: string | null
      lines: Array<{ id: string; uraian: string; satuan: string; qtyReceived: string; hargaSatuan: string }>
    }>
  >([])

  const [payments, setPayments] = useState<
    Array<{
      id: string
      nomor: string
      vendorName: string
      cashBankName: string
      tanggalBayar: string
      totalBayar: string
      status: string
    }>
  >([])
  const [cbAccounts, setCbAccounts] = useState<Array<{ id: string; kode: string; nama: string }>>([])
  const [openInvoices, setOpenInvoices] = useState<
    Array<{ id: string; nomor: string; vendorId: string; vendorName: string; sisaTagihan: string }>
  >([])

  const [invOpen, setInvOpen] = useState(false)
  const [invVendorId, setInvVendorId] = useState('')
  const [invGrnId, setInvGrnId] = useState('')
  const [invRef, setInvRef] = useState('')
  const [invFaktur, setInvFaktur] = useState('')
  const [invDate, setInvDate] = useState(new Date().toISOString().slice(0, 10))
  const [invDue, setInvDue] = useState(new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10))
  const [invPpnId, setInvPpnId] = useState('')
  const [invPphId, setInvPphId] = useState('')
  const [invUraian, setInvUraian] = useState('')
  const [invQty, setInvQty] = useState('1')
  const [invHarga, setInvHarga] = useState('0')

  const [payOpen, setPayOpen] = useState(false)
  const [payInvId, setPayInvId] = useState('')
  const [payCbId, setPayCbId] = useState('')
  const [payAmt, setPayAmt] = useState('')
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10))

  const load = useCallback(async () => {
    const [iRes, pRes] = await Promise.all([
      fetch('/api/tenant/finance/ap/invoices'),
      fetch('/api/tenant/finance/ap/payments'),
    ])
    if (iRes.ok) {
      const ij = await iRes.json()
      setInvoices(ij.items ?? [])
      setAging(ij.aging ?? { belum_jatuh_tempo: 0, '0_30': 0, '31_60': 0, '61_90': 0, gt_90: 0 })
      setVendors(ij.vendors ?? [])
      setTaxes(ij.taxes ?? [])
      setGrns(ij.postedGrns ?? [])
    }
    if (pRes.ok) {
      const pj = await pRes.json()
      setPayments(pj.items ?? [])
      setCbAccounts(pj.cashBankAccounts ?? [])
      setOpenInvoices(pj.openInvoices ?? [])
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function handleCreateInvoice(e: React.FormEvent) {
    e.preventDefault()
    const g = grns.find((x) => x.id === invGrnId)
    const items =
      g && g.lines.length > 0
        ? g.lines.map((l) => ({
            grnItemId: l.id,
            uraian: l.uraian,
            satuan: l.satuan,
            qty: Number(l.qtyReceived),
            hargaSatuan: Number(l.hargaSatuan),
          }))
        : [{ uraian: invUraian, satuan: 'unit', qty: Number(invQty), hargaSatuan: Number(invHarga) }]

    const res = await fetch('/api/tenant/finance/ap/invoices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vendorId: invVendorId,
        projectId: g?.projectId ?? null,
        grnIds: invGrnId ? [invGrnId] : [],
        vendorInvoiceNumber: invRef,
        fakturPajakNomor: invFaktur || null,
        tanggalInvoice: invDate,
        tanggalJatuhTempo: invDue,
        ppnTaxId: invPpnId || null,
        pphTaxId: invPphId || null,
        items,
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal menyimpan invoice vendor.')
      return
    }
    toast.success(`Invoice ${json.item?.nomor} dibuat (${json.match?.matchingStatus}).`)
    setInvOpen(false)
    await load()
  }

  async function handlePostInvoice(id: string) {
    const res = await fetch('/api/tenant/finance/ap/invoices', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'post', id }),
    })
    if (res.ok) {
      toast.success('Jurnal invoice AP diposting.')
      await load()
    }
  }

  async function handleCreatePayment(e: React.FormEvent) {
    e.preventDefault()
    const inv = openInvoices.find((i) => i.id === payInvId)
    if (!inv) return
    const res = await fetch('/api/tenant/finance/ap/payments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vendorId: inv.vendorId,
        cashBankAccountId: payCbId,
        tanggalBayar: payDate,
        allocations: [{ invoiceId: inv.id, amountAllocated: Number(payAmt) }],
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal membuat pembayaran.')
      return
    }
    toast.success(`Pembayaran ${json.item?.nomor} dibuat (${json.approvalStatus}).`)
    setPayOpen(false)
    await load()
  }

  async function handlePostPayment(id: string) {
    const res = await fetch('/api/tenant/finance/ap/payments', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    })
    if (res.ok) {
      toast.success('Pembayaran diposting ke Buku Besar.')
      await load()
    }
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
            <TabsTrigger value="invoices">Invoice Vendor ({invoices.length})</TabsTrigger>
            <TabsTrigger value="payments">Pembayaran Hutang ({payments.length})</TabsTrigger>
          </TabsList>
          <div className="flex gap-2">
            <a href="/api/tenant/finance/ap/payments?format=csv" target="_blank" rel="noreferrer">
              <Button size="sm" variant="outline">
                <FileSpreadsheet className="h-4 w-4" /> Batch Transfer CSV
              </Button>
            </a>
            <Button size="sm" variant="outline" onClick={() => setPayOpen(true)}>
              <CreditCard className="h-4 w-4" /> Bayar Invoice
            </Button>
            <Button size="sm" onClick={() => setInvOpen(true)}>
              <Plus className="h-4 w-4" /> Catat Invoice Vendor
            </Button>
          </div>
        </div>

        <TabsContent value="invoices" className="pt-3">
          <Card className="overflow-x-auto p-4">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border uppercase text-muted">
                  <th className="py-2 pr-3">No. Sistem / Ref Vendor</th>
                  <th className="py-2 pr-3">Vendor</th>
                  <th className="py-2 pr-3">Jatuh Tempo</th>
                  <th className="py-2 pr-3">3-Way Match</th>
                  <th className="py-2 pr-3 text-right">Total</th>
                  <th className="py-2 pr-3 text-right">Sisa</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="py-2 pr-3">
                      <span className="font-mono font-semibold text-accent">{inv.nomor}</span>
                      <div className="text-[11px] text-muted">{inv.vendorInvoiceNumber}</div>
                    </td>
                    <td className="py-2 pr-3 font-medium text-ink">{inv.vendorName}</td>
                    <td className="py-2 pr-3 text-muted">{formatTanggal(inv.tanggalJatuhTempo)}</td>
                    <td className="py-2 pr-3">
                      <Badge variant={inv.matchingStatus === 'cocok' ? 'success' : 'warning'}>
                        {inv.matchingStatus}
                      </Badge>
                    </td>
                    <td className="py-2 pr-3 text-right">{formatRupiah(Number(inv.totalTagihan))}</td>
                    <td className="py-2 pr-3 text-right font-semibold">{formatRupiah(Number(inv.sisaTagihan))}</td>
                    <td className="py-2 pr-3"><Badge>{inv.status}</Badge></td>
                    <td className="py-2 text-right">
                      {inv.status === 'disetujui' && (
                        <Button size="sm" variant="outline" onClick={() => handlePostInvoice(inv.id)}>
                          <CheckCircle2 className="h-3.5 w-3.5" /> Posting
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="payments" className="pt-3">
          <Card className="overflow-x-auto p-4">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border uppercase text-muted">
                  <th className="py-2 pr-3">No. Pembayaran</th>
                  <th className="py-2 pr-3">Vendor</th>
                  <th className="py-2 pr-3">Rekening Sumber</th>
                  <th className="py-2 pr-3">Tanggal</th>
                  <th className="py-2 pr-3 text-right">Total Bayar</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2 pr-3 font-mono font-semibold text-accent">{p.nomor}</td>
                    <td className="py-2 pr-3 text-ink">{p.vendorName}</td>
                    <td className="py-2 pr-3 text-muted">{p.cashBankName}</td>
                    <td className="py-2 pr-3 text-muted">{formatTanggal(p.tanggalBayar)}</td>
                    <td className="py-2 pr-3 text-right font-semibold">{formatRupiah(Number(p.totalBayar))}</td>
                    <td className="py-2 pr-3"><Badge variant={p.status === 'posted' ? 'success' : 'default'}>{p.status}</Badge></td>
                    <td className="py-2 text-right">
                      {p.status === 'disetujui' && (
                        <Button size="sm" onClick={() => handlePostPayment(p.id)}>Posting</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={invOpen} onOpenChange={setInvOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader><DialogTitle>Catat Invoice Vendor (Three-Way Matching)</DialogTitle></DialogHeader>
          <form onSubmit={handleCreateInvoice} className="space-y-3">
            <select className="h-9 w-full rounded-md border border-border bg-card px-3 text-xs" value={invVendorId} onChange={(e) => setInvVendorId(e.target.value)} required>
              <option value="">Pilih Vendor *</option>
              {vendors.map((v) => <option key={v.id} value={v.id}>{v.nama}</option>)}
            </select>
            <select className="h-9 w-full rounded-md border border-border bg-card px-3 text-xs" value={invGrnId} onChange={(e) => setInvGrnId(e.target.value)}>
              <option value="">Tarik dari GRN Posted (opsional)…</option>
              {grns.map((g) => <option key={g.id} value={g.id}>{g.nomor}</option>)}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <Input placeholder="No. Invoice Vendor *" value={invRef} onChange={(e) => setInvRef(e.target.value)} required />
              <Input placeholder="No. Faktur Pajak" value={invFaktur} onChange={(e) => setInvFaktur(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input type="date" value={invDate} onChange={(e) => setInvDate(e.target.value)} required />
              <Input type="date" value={invDue} onChange={(e) => setInvDue(e.target.value)} required />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select className="h-9 rounded-md border border-border bg-card px-2 text-xs" value={invPpnId} onChange={(e) => setInvPpnId(e.target.value)}>
                <option value="">PPN (Master Pajak)…</option>
                {taxes.filter((t) => t.jenis.toUpperCase() === 'PPN').map((t) => <option key={t.id} value={t.id}>{t.nama} ({Number(t.ratePercent)}%)</option>)}
              </select>
              <select className="h-9 rounded-md border border-border bg-card px-2 text-xs" value={invPphId} onChange={(e) => setInvPphId(e.target.value)}>
                <option value="">PPh Dipotong…</option>
                {taxes.filter((t) => t.jenis.toUpperCase() === 'PPH').map((t) => <option key={t.id} value={t.id}>{t.nama} ({Number(t.ratePercent)}%)</option>)}
              </select>
            </div>
            {!invGrnId && (
              <div className="grid grid-cols-3 gap-2">
                <Input placeholder="Uraian" value={invUraian} onChange={(e) => setInvUraian(e.target.value)} required />
                <Input type="number" placeholder="Qty" value={invQty} onChange={(e) => setInvQty(e.target.value)} required />
                <Input type="number" placeholder="Harga" value={invHarga} onChange={(e) => setInvHarga(e.target.value)} required />
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setInvOpen(false)}>Batal</Button>
              <Button type="submit">Simpan &amp; Match</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={payOpen} onOpenChange={setPayOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Buat Pembayaran Hutang (AP)</DialogTitle></DialogHeader>
          <form onSubmit={handleCreatePayment} className="space-y-3">
            <select
              className="h-9 w-full rounded-md border border-border bg-card px-3 text-xs"
              value={payInvId}
              onChange={(e) => {
                setPayInvId(e.target.value)
                const found = openInvoices.find((i) => i.id === e.target.value)
                if (found) setPayAmt(found.sisaTagihan)
              }}
              required
            >
              <option value="">Pilih Invoice Belum Lunas…</option>
              {openInvoices.map((i) => (
                <option key={i.id} value={i.id}>{i.nomor} — {i.vendorName} (Sisa {formatRupiah(Number(i.sisaTagihan))})</option>
              ))}
            </select>
            <select className="h-9 w-full rounded-md border border-border bg-card px-3 text-xs" value={payCbId} onChange={(e) => setPayCbId(e.target.value)} required>
              <option value="">Pilih Rekening Kas / Bank…</option>
              {cbAccounts.map((c) => <option key={c.id} value={c.id}>{c.kode} — {c.nama}</option>)}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <Input type="number" step="0.01" placeholder="Nominal Bayar" value={payAmt} onChange={(e) => setPayAmt(e.target.value)} required />
              <Input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} required />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPayOpen(false)}>Batal</Button>
              <Button type="submit">Ajukan Pembayaran</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
