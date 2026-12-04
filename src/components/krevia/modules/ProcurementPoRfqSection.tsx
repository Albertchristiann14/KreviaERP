'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  Award,
  FileDown,
  FileSpreadsheet,
  GitBranch,
  Plus,
  Send,
  Zap,
} from 'lucide-react'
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
import { formatRupiah, formatTanggal } from '@/lib/format'

interface PoRow {
  id: string
  nomor: string
  versionNumber: number
  vendorName: string
  projectName: string
  warehouseName: string
  tanggalKirimJanji: string
  grandTotal: string
  status: string
  version: number
  lockedAt: string | null
  lines: Array<{
    materialId: string | null
    rabItemId: string | null
    kategoriBiaya: 'material' | 'upah' | 'alat' | 'subkon' | 'overhead'
    uraian: string
    satuan: string
    qtyOrdered: string
    hargaSatuan: string
  }>
}

interface RfqRow {
  id: string
  nomor: string
  judul: string
  projectName: string
  batasPenawaran: string
  status: string
  decisionReason: string | null
  quotes: Array<{
    id: string
    vendorId: string
    vendorName: string
    terminBayarHari: number
    leadTimeHari: number
    totalPenawaran: string
    isWinner: boolean
  }>
}

export function ProcurementPoRfqSection({ mode }: { mode: 'rfq' | 'po' | 'non-po' }) {
  const [pos, setPos] = useState<PoRow[]>([])
  const [poChart, setPoChart] = useState<Array<{ name: string; nilai: number }>>([])
  const [vendors, setVendors] = useState<
    Array<{ id: string; kode: string; nama: string; status: string; terminBayarHari: number }>
  >([])
  const [taxes, setTaxes] = useState<Array<{ id: string; nama: string; jenis: string; ratePercent: string }>>([])
  const [projects, setProjects] = useState<Array<{ id: string; kode: string; nama: string; lokasi: string }>>([])
  const [warehouses, setWarehouses] = useState<Array<{ id: string; kode: string; nama: string }>>([])

  const [rfqs, setRfqs] = useState<RfqRow[]>([])
  const [approvedPrs, setApprovedPrs] = useState<
    Array<{
      id: string
      nomor: string
      projectId: string | null
      lines: Array<{
        id: string
        materialId: string | null
        rabItemId: string | null
        uraian: string
        satuan: string
        qty: string
        hargaEstimasi: string
      }>
    }>
  >([])

  const [nonPos, setNonPos] = useState<
    Array<{
      id: string
      nomor: string
      uraian: string
      totalNominal: string
      alasan: string
      status: string
      createdAt: string
    }>
  >([])

  // Dialog states
  const [poOpen, setPoOpen] = useState(false)
  const [poVendorId, setPoVendorId] = useState('')
  const [poProjectId, setPoProjectId] = useState('')
  const [poWhId, setPoWhId] = useState('')
  const [poDirect, setPoDirect] = useState(false)
  const [poAlamat, setPoAlamat] = useState('')
  const [poDate, setPoDate] = useState(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10))
  const [poTaxId, setPoTaxId] = useState('')
  const [poDiskon, setPoDiskon] = useState('0')
  const [poOngkir, setPoOngkir] = useState('0')
  const [poUraian, setPoUraian] = useState('')
  const [poSatuan, setPoSatuan] = useState('unit')
  const [poQty, setPoQty] = useState('1')
  const [poHarga, setPoHarga] = useState('0')

  const [rfqOpen, setRfqOpen] = useState(false)
  const [rfqJudul, setRfqJudul] = useState('')
  const [rfqPrId, setRfqPrId] = useState('')
  const [rfqDeadline, setRfqDeadline] = useState(new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10))

  const [quoteOpenFor, setQuoteOpenFor] = useState<string | null>(null)
  const [qVendorId, setQVendorId] = useState('')
  const [qTermin, setQTermin] = useState('30')
  const [qLead, setQLead] = useState('7')
  const [qUraian, setQUraian] = useState('Material Penawaran')
  const [qSatuan, setQSatuan] = useState('unit')
  const [qQty, setQQty] = useState('1')
  const [qHarga, setQHarga] = useState('0')

  const [npoOpen, setNpoOpen] = useState(false)
  const [npoProjectId, setNpoProjectId] = useState('')
  const [npoUraian, setNpoUraian] = useState('')
  const [npoQty, setNpoQty] = useState('1')
  const [npoHarga, setNpoHarga] = useState('0')
  const [npoAlasan, setNpoAlasan] = useState('')

  const load = useCallback(async () => {
    const [poRes, rfqRes, npoRes] = await Promise.all([
      fetch('/api/tenant/procurement/po'),
      fetch('/api/tenant/procurement/rfq'),
      fetch('/api/tenant/procurement/non-po'),
    ])
    if (poRes.ok) {
      const pj = await poRes.json()
      setPos(pj.items ?? [])
      setPoChart(pj.chartByCategory ?? [])
      setVendors(pj.vendors ?? [])
      setTaxes(pj.taxes ?? [])
      setProjects(pj.projects ?? [])
      setWarehouses(pj.warehouses ?? [])
    }
    if (rfqRes.ok) {
      const rj = await rfqRes.json()
      setRfqs(rj.items ?? [])
      setApprovedPrs(rj.approvedPrs ?? [])
    }
    if (npoRes.ok) {
      const nj = await npoRes.json()
      setNonPos(nj.items ?? [])
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function handleCreatePo(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/procurement/po', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        vendorId: poVendorId,
        projectId: poProjectId || null,
        warehouseId: poDirect ? null : poWhId || null,
        isDirectToProject: poDirect,
        alamatKirim: poAlamat,
        tanggalKirimJanji: poDate,
        taxId: poTaxId || null,
        diskon: Number(poDiskon) || 0,
        ongkosKirim: Number(poOngkir) || 0,
        items: [
          {
            kategoriBiaya: 'material',
            uraian: poUraian,
            satuan: poSatuan,
            qtyOrdered: Number(poQty),
            hargaSatuan: Number(poHarga),
          },
        ],
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal membuat PO.')
      return
    }
    if (json.vendorWarning) toast.warning(json.vendorWarning)
    toast.success(`PO ${json.item?.nomor} dibuat.`)
    setPoOpen(false)
    await load()
  }

  async function handlePoAction(po: PoRow, action: 'submit' | 'send' | 'revise' | 'cancel') {
    let payload: Record<string, unknown> = { action, id: po.id, version: po.version }
    if (action === 'revise') {
      const reason = window.prompt(`Alasan revisi PO ${po.nomor}:`)
      if (!reason) return
      payload = {
        action: 'revise',
        id: po.id,
        reason,
        items: po.lines.map((l) => ({
          materialId: l.materialId,
          rabItemId: l.rabItemId,
          kategoriBiaya: l.kategoriBiaya,
          uraian: l.uraian,
          satuan: l.satuan,
          qtyOrdered: Number(l.qtyOrdered),
          hargaSatuan: Number(l.hargaSatuan),
        })),
      }
    } else if (action === 'cancel') {
      const reason = window.prompt(`Alasan pembatalan PO ${po.nomor}:`)
      if (!reason) return
      payload = { action: 'cancel', id: po.id, version: po.version, reason }
    }

    const res = await fetch('/api/tenant/procurement/po', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Aksi PO gagal.')
      return
    }
    toast.success(`PO ${json.item?.nomor ?? po.nomor} diperbarui (${json.item?.status}).`)
    await load()
  }

  async function handleCreateRfq(e: React.FormEvent) {
    e.preventDefault()
    const pr = approvedPrs.find((p) => p.id === rfqPrId)
    const res = await fetch('/api/tenant/procurement/rfq', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        judul: rfqJudul,
        prId: rfqPrId || null,
        projectId: pr?.projectId ?? null,
        batasPenawaran: rfqDeadline,
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal membuat RFQ.')
      return
    }
    toast.success(`RFQ ${json.item?.nomor} dibuat.`)
    setRfqOpen(false)
    setRfqJudul('')
    await load()
  }

  async function handleAddQuote(e: React.FormEvent) {
    e.preventDefault()
    if (!quoteOpenFor) return
    const res = await fetch('/api/tenant/procurement/rfq', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'add_quote',
        rfqId: quoteOpenFor,
        vendorId: qVendorId,
        terminBayarHari: Number(qTermin),
        leadTimeHari: Number(qLead),
        items: [
          {
            uraian: qUraian,
            satuan: qSatuan,
            qty: Number(qQty),
            hargaSatuan: Number(qHarga),
          },
        ],
      }),
    })
    if (res.ok) {
      toast.success('Penawaran vendor ditambahkan.')
      setQuoteOpenFor(null)
      await load()
    }
  }

  async function handleSelectWinner(rfqId: string, quoteId: string) {
    const reason = window.prompt('Alasan memilih pemenang penawaran:')
    if (!reason) return
    const res = await fetch('/api/tenant/procurement/rfq', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'select_winner', rfqId, quoteId, reason }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal memilih pemenang.')
      return
    }
    toast.success('Pemenang penawaran ditetapkan.')
    await load()
  }

  async function handleCreateNonPo(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/procurement/non-po', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: npoProjectId || null,
        uraian: npoUraian,
        qty: Number(npoQty),
        hargaSatuan: Number(npoHarga),
        alasan: npoAlasan,
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal menyimpan pembelian non-PO.')
      return
    }
    toast.success(`Pembelian Non-PO ${json.item?.nomor} dikirim (${json.item?.status}).`)
    setNpoOpen(false)
    setNpoUraian('')
    setNpoAlasan('')
    await load()
  }

  if (mode === 'rfq') {
    return (
      <div className="space-y-4">
        <div className="flex justify-end">
          <Button size="sm" onClick={() => setRfqOpen(true)}>
            <Plus className="h-4 w-4" />
            Buat RFQ
          </Button>
        </div>

        {rfqs.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted">
            Belum ada RFQ. Buat RFQ untuk membandingkan penawaran beberapa vendor.
          </p>
        ) : (
          rfqs.map((rfq) => (
            <Card key={rfq.id} className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <div>
                  <span className="font-mono text-xs font-semibold text-accent">{rfq.nomor}</span>{' '}
                  <span className="font-semibold text-ink">{rfq.judul}</span>
                  <div className="text-xs text-muted">
                    {rfq.projectName} · Batas: {formatTanggal(rfq.batasPenawaran)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={rfq.status === 'selesai' ? 'success' : 'default'}>
                    {rfq.status}
                  </Badge>
                  {rfq.status !== 'selesai' && (
                    <Button size="sm" variant="outline" onClick={() => setQuoteOpenFor(rfq.id)}>
                      Input Penawaran Vendor
                    </Button>
                  )}
                </div>
              </div>

              {rfq.quotes.length > 0 && (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="text-muted">
                        <th className="py-1.5 pr-3">Vendor</th>
                        <th className="py-1.5 pr-3">Termin</th>
                        <th className="py-1.5 pr-3">Lead Time</th>
                        <th className="py-1.5 pr-3 text-right">Total Penawaran</th>
                        <th className="py-1.5 text-right">Keputusan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {rfq.quotes.map((q) => (
                        <tr key={q.id}>
                          <td className="py-2 pr-3 font-medium text-ink">{q.vendorName}</td>
                          <td className="py-2 pr-3 text-muted">{q.terminBayarHari} hari</td>
                          <td className="py-2 pr-3 text-muted">{q.leadTimeHari} hari</td>
                          <td className="py-2 pr-3 text-right font-semibold text-ink">
                            {formatRupiah(Number(q.totalPenawaran))}
                          </td>
                          <td className="py-2 text-right">
                            {q.isWinner ? (
                              <Badge variant="success">
                                <Award className="mr-1 h-3 w-3" />
                                Pemenang
                              </Badge>
                            ) : (
                              rfq.status !== 'selesai' && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleSelectWinner(rfq.id, q.id)}
                                >
                                  Pilih Pemenang
                                </Button>
                              )
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {rfq.decisionReason && (
                <p className="mt-2 text-xs text-muted">Alasan pemenang: {rfq.decisionReason}</p>
              )}
            </Card>
          ))
        )}

        <Dialog open={rfqOpen} onOpenChange={setRfqOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Buat RFQ Baru</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleCreateRfq} className="space-y-3">
              <Input
                placeholder="Judul Permintaan Penawaran *"
                value={rfqJudul}
                onChange={(e) => setRfqJudul(e.target.value)}
                required
              />
              <select
                className="h-9 w-full rounded-md border border-border bg-card px-3 text-sm text-ink"
                value={rfqPrId}
                onChange={(e) => setRfqPrId(e.target.value)}
              >
                <option value="">Referensi PR Disetujui (opsional)…</option>
                {approvedPrs.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nomor}
                  </option>
                ))}
              </select>
              <Input
                type="date"
                value={rfqDeadline}
                onChange={(e) => setRfqDeadline(e.target.value)}
                required
              />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setRfqOpen(false)}>
                  Batal
                </Button>
                <Button type="submit">Buat RFQ</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>

        <Dialog open={Boolean(quoteOpenFor)} onOpenChange={(o) => !o && setQuoteOpenFor(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Input Penawaran Vendor</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleAddQuote} className="space-y-3">
              <select
                className="h-9 w-full rounded-md border border-border bg-card px-3 text-sm text-ink"
                value={qVendorId}
                onChange={(e) => setQVendorId(e.target.value)}
                required
              >
                <option value="">Pilih Vendor…</option>
                {vendors
                  .filter((v) => v.status !== 'blacklist')
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.kode} — {v.nama}
                    </option>
                  ))}
              </select>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  type="number"
                  placeholder="Termin (hari)"
                  value={qTermin}
                  onChange={(e) => setQTermin(e.target.value)}
                />
                <Input
                  type="number"
                  placeholder="Lead Time (hari)"
                  value={qLead}
                  onChange={(e) => setQLead(e.target.value)}
                />
              </div>
              <Input
                placeholder="Uraian Item"
                value={qUraian}
                onChange={(e) => setQUraian(e.target.value)}
                required
              />
              <div className="grid grid-cols-3 gap-2">
                <Input placeholder="Satuan" value={qSatuan} onChange={(e) => setQSatuan(e.target.value)} />
                <Input type="number" placeholder="Qty" value={qQty} onChange={(e) => setQQty(e.target.value)} />
                <Input
                  type="number"
                  placeholder="Harga Satuan"
                  value={qHarga}
                  onChange={(e) => setQHarga(e.target.value)}
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setQuoteOpenFor(null)}>
                  Batal
                </Button>
                <Button type="submit">Simpan Penawaran</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    )
  }

  if (mode === 'non-po') {
    return (
      <div className="space-y-4">
        <div className="flex justify-end">
          <Button size="sm" onClick={() => setNpoOpen(true)}>
            <Zap className="h-4 w-4" />
            Pembelian Darurat Non-PO
          </Button>
        </div>
        <div className="space-y-2">
          {nonPos.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted">Belum ada pembelian Non-PO.</p>
          ) : (
            nonPos.map((n) => (
              <div
                key={n.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"
              >
                <div>
                  <span className="font-mono text-xs font-semibold text-accent">{n.nomor}</span>{' '}
                  <span className="font-semibold text-ink">{n.uraian}</span>
                  <div className="text-xs text-muted">Alasan: {n.alasan}</div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold text-ink">
                    {formatRupiah(Number(n.totalNominal))}
                  </span>
                  <Badge variant={n.status === 'disetujui' ? 'success' : 'default'}>
                    {n.status}
                  </Badge>
                </div>
              </div>
            ))
          )}
        </div>

        <Dialog open={npoOpen} onOpenChange={setNpoOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Pembelian Non-PO (Darurat)</DialogTitle>
              <DialogDescription>
                Memerlukan alasan wajib dan persetujuan melalui Approval Engine.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreateNonPo} className="space-y-3">
              <select
                className="h-9 w-full rounded-md border border-border bg-card px-3 text-sm text-ink"
                value={npoProjectId}
                onChange={(e) => setNpoProjectId(e.target.value)}
              >
                <option value="">Proyek (opsional)…</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.kode} — {p.nama}
                  </option>
                ))}
              </select>
              <Input
                placeholder="Uraian Pembelian *"
                value={npoUraian}
                onChange={(e) => setNpoUraian(e.target.value)}
                required
              />
              <div className="grid grid-cols-2 gap-3">
                <Input
                  type="number"
                  placeholder="Qty"
                  value={npoQty}
                  onChange={(e) => setNpoQty(e.target.value)}
                  required
                />
                <Input
                  type="number"
                  placeholder="Harga Satuan (Rp)"
                  value={npoHarga}
                  onChange={(e) => setNpoHarga(e.target.value)}
                  required
                />
              </div>
              <Input
                placeholder="Alasan Pembelian Non-PO (wajib) *"
                value={npoAlasan}
                onChange={(e) => setNpoAlasan(e.target.value)}
                required
              />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setNpoOpen(false)}>
                  Batal
                </Button>
                <Button type="submit">Kirim ke Approval</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button size="sm" onClick={() => setPoOpen(true)}>
          <Plus className="h-4 w-4" />
          Buat Purchase Order (PO)
        </Button>
      </div>

      {poChart.length > 0 && (
        <SimpleChart
          title="Komitmen Pembelian per Kategori Biaya"
          type="bar"
          unit="currency"
          axisKey="name"
          data={poChart}
          series={[{ key: 'nilai', label: 'Nilai PO (Rp)', color: '#0B1F4B' }]}
        />
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-border text-xs uppercase text-muted">
              <th className="py-2 pr-3">Nomor PO</th>
              <th className="py-2 pr-3">Vendor</th>
              <th className="py-2 pr-3">Proyek / Tujuan</th>
              <th className="py-2 pr-3">Janji Kirim</th>
              <th className="py-2 pr-3 text-right">Grand Total</th>
              <th className="py-2 pr-3">Status</th>
              <th className="py-2 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {pos.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-muted">
                  Belum ada Purchase Order.
                </td>
              </tr>
            ) : (
              pos.map((po) => (
                <tr key={po.id}>
                  <td className="py-2.5 pr-3 font-mono text-xs font-semibold text-accent">
                    {po.nomor} <span className="text-muted">v{po.versionNumber}</span>
                  </td>
                  <td className="py-2.5 pr-3 font-medium text-ink">{po.vendorName}</td>
                  <td className="py-2.5 pr-3 text-xs text-muted">
                    {po.projectName} · {po.warehouseName}
                  </td>
                  <td className="py-2.5 pr-3 text-xs text-muted">
                    {formatTanggal(po.tanggalKirimJanji)}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-semibold text-ink">
                    {formatRupiah(Number(po.grandTotal))}
                  </td>
                  <td className="py-2.5 pr-3">
                    <Badge
                      variant={
                        po.status === 'disetujui' || po.status === 'selesai'
                          ? 'success'
                          : po.status === 'dibatalkan'
                            ? 'danger'
                            : 'default'
                      }
                    >
                      {po.status}
                    </Badge>
                  </td>
                  <td className="py-2.5 text-right">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {po.status === 'draft' && (
                        <Button size="sm" onClick={() => handlePoAction(po, 'submit')}>
                          <Send className="h-3.5 w-3.5" />
                          Ajukan
                        </Button>
                      )}
                      {po.status === 'disetujui' && (
                        <>
                          <Button size="sm" onClick={() => handlePoAction(po, 'send')}>
                            Kirim ke Vendor
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handlePoAction(po, 'revise')}
                          >
                            <GitBranch className="h-3.5 w-3.5" />
                            Revisi
                          </Button>
                        </>
                      )}
                      <a
                        href={`/api/tenant/procurement/po/${po.id}/export?format=pdf`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Button size="sm" variant="outline">
                          <FileDown className="h-3.5 w-3.5" />
                        </Button>
                      </a>
                      <a
                        href={`/api/tenant/procurement/po/${po.id}/export?format=xlsx`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Button size="sm" variant="outline">
                          <FileSpreadsheet className="h-3.5 w-3.5" />
                        </Button>
                      </a>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Dialog open={poOpen} onOpenChange={setPoOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Buat Purchase Order (PO)</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreatePo} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <select
                className="h-9 rounded-md border border-border bg-card px-3 text-sm text-ink"
                value={poVendorId}
                onChange={(e) => setPoVendorId(e.target.value)}
                required
              >
                <option value="">Pilih Vendor *</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.kode} — {v.nama} ({v.status})
                  </option>
                ))}
              </select>
              <select
                className="h-9 rounded-md border border-border bg-card px-3 text-sm text-ink"
                value={poProjectId}
                onChange={(e) => {
                  setPoProjectId(e.target.value)
                  const p = projects.find((x) => x.id === e.target.value)
                  if (p) setPoAlamat(p.lokasi)
                }}
              >
                <option value="">Proyek (opsional)…</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.kode} — {p.nama}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <select
                className="h-9 rounded-md border border-border bg-card px-3 text-sm text-ink"
                disabled={poDirect}
                value={poWhId}
                onChange={(e) => setPoWhId(e.target.value)}
              >
                <option value="">Gudang Tujuan…</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.kode} — {w.nama}
                  </option>
                ))}
              </select>
              <Input
                type="date"
                value={poDate}
                onChange={(e) => setPoDate(e.target.value)}
                required
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-muted">
              <input
                type="checkbox"
                checked={poDirect}
                onChange={(e) => setPoDirect(e.target.checked)}
              />
              Kirim Langsung ke Proyek (Non-Stok Gudang)
            </label>
            <Input
              placeholder="Alamat Kirim *"
              value={poAlamat}
              onChange={(e) => setPoAlamat(e.target.value)}
              required
            />
            <div className="grid grid-cols-3 gap-2">
              <select
                className="h-9 rounded-md border border-border bg-card px-2 text-xs text-ink"
                value={poTaxId}
                onChange={(e) => setPoTaxId(e.target.value)}
              >
                <option value="">Pajak (Master Pajak)…</option>
                {taxes.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.nama} ({Number(t.ratePercent)}%)
                  </option>
                ))}
              </select>
              <Input
                type="number"
                placeholder="Diskon (Rp)"
                value={poDiskon}
                onChange={(e) => setPoDiskon(e.target.value)}
              />
              <Input
                type="number"
                placeholder="Ongkir (Rp)"
                value={poOngkir}
                onChange={(e) => setPoOngkir(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-4 gap-2">
              <Input
                className="col-span-2"
                placeholder="Uraian Item *"
                value={poUraian}
                onChange={(e) => setPoUraian(e.target.value)}
                required
              />
              <Input
                placeholder="Satuan"
                value={poSatuan}
                onChange={(e) => setPoSatuan(e.target.value)}
                required
              />
              <Input
                type="number"
                placeholder="Qty"
                value={poQty}
                onChange={(e) => setPoQty(e.target.value)}
                required
              />
            </div>
            <Input
              type="number"
              placeholder="Harga Satuan (Rp)"
              value={poHarga}
              onChange={(e) => setPoHarga(e.target.value)}
              required
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPoOpen(false)}>
                Batal
              </Button>
              <Button type="submit">Simpan PO</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
