'use client'

import { useCallback, useEffect, useState } from 'react'
import { ArrowLeftRight, CheckCircle2, ClipboardCheck, PackageCheck, RotateCcw, Send } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { formatRupiah, formatTanggal } from '@/lib/format'

export function InventoryTransactionsSection({
  mode,
  warehouses,
  materials,
  onPosted,
}: {
  mode: 'grn' | 'retur' | 'pemakaian' | 'transfer' | 'opname'
  warehouses: Array<{ id: string; kode: string; nama: string }>
  materials: Array<{ id: string; kode: string; nama: string; baseUnit: string }>
  onPosted: () => Promise<void>
}) {
  const [grns, setGrns] = useState<
    Array<{
      id: string
      nomor: string
      suratJalanNomor: string
      warehouseName: string
      projectName: string
      tanggalTerima: string
      status: string
    }>
  >([])
  const [eligiblePos, setEligiblePos] = useState<
    Array<{
      id: string
      nomor: string
      vendorName: string
      warehouseId: string | null
      lines: Array<{
        id: string
        uraian: string
        satuan: string
        qtyOrdered: string
        qtyReceived: string
      }>
    }>
  >([])

  const [returns, setReturns] = useState<
    Array<{ id: string; nomor: string; vendorName: string; alasan: string; totalNilai: string; createdAt: string }>
  >([])
  const [postedGrns, setPostedGrns] = useState<
    Array<{
      id: string
      nomor: string
      lines: Array<{ id: string; uraian: string; satuan: string; qtyReceived: string }>
    }>
  >([])

  const [issues, setIssues] = useState<
    Array<{
      id: string
      nomor: string
      warehouseName: string
      projectName: string
      totalNilai: string
      tanggalKeluar: string
      status: string
    }>
  >([])
  const [projects, setProjects] = useState<Array<{ id: string; kode: string; nama: string }>>([])

  const [transfers, setTransfers] = useState<
    Array<{
      id: string
      nomor: string
      fromWarehouseName: string
      toWarehouseName: string
      status: string
      lines: Array<{ id: string; uraian: string; satuan: string; qtySent: string }>
    }>
  >([])

  const [opnames, setOpnames] = useState<
    Array<{
      id: string
      nomor: string
      warehouseName: string
      tanggalOpname: string
      status: string
    }>
  >([])

  // Dialog states
  const [grnOpen, setGrnOpen] = useState(false)
  const [grnPoId, setGrnPoId] = useState('')
  const [grnWhId, setGrnWhId] = useState('')
  const [grnSj, setGrnSj] = useState('')
  const [grnQtys, setGrnQtys] = useState<Record<string, string>>({})

  const [retOpen, setRetOpen] = useState(false)
  const [retGrnId, setRetGrnId] = useState('')
  const [retItemId, setRetItemId] = useState('')
  const [retQty, setRetQty] = useState('1')
  const [retAlasan, setRetAlasan] = useState('')

  const [issOpen, setIssOpen] = useState(false)
  const [issWhId, setIssWhId] = useState('')
  const [issProjId, setIssProjId] = useState('')
  const [issMatId, setIssMatId] = useState('')
  const [issQty, setIssQty] = useState('1')

  const [trfOpen, setTrfOpen] = useState(false)
  const [trfFrom, setTrfFrom] = useState('')
  const [trfTo, setTrfTo] = useState('')
  const [trfMatId, setTrfMatId] = useState('')
  const [trfQty, setTrfQty] = useState('1')

  const [opnOpen, setOpnOpen] = useState(false)
  const [opnWhId, setOpnWhId] = useState('')
  const [opnMatId, setOpnMatId] = useState('')
  const [opnPhys, setOpnPhys] = useState('0')

  const load = useCallback(async () => {
    const [gRes, rRes, iRes, tRes, oRes, pRes] = await Promise.all([
      fetch('/api/tenant/inventory/grn'),
      fetch('/api/tenant/inventory/returns'),
      fetch('/api/tenant/inventory/issues'),
      fetch('/api/tenant/inventory/transfers'),
      fetch('/api/tenant/inventory/opname'),
      fetch('/api/tenant/projects'),
    ])
    if (gRes.ok) {
      const gj = await gRes.json()
      setGrns(gj.items ?? [])
      setEligiblePos(gj.eligiblePos ?? [])
    }
    if (rRes.ok) {
      const rj = await rRes.json()
      setReturns(rj.items ?? [])
      setPostedGrns(rj.postedGrns ?? [])
    }
    if (iRes.ok) {
      const ij = await iRes.json()
      setIssues(ij.items ?? [])
    }
    if (tRes.ok) {
      const tj = await tRes.json()
      setTransfers(tj.items ?? [])
    }
    if (oRes.ok) {
      const oj = await oRes.json()
      setOpnames(oj.items ?? [])
    }
    if (pRes.ok) {
      const pj = await pRes.json()
      setProjects(pj.items ?? [])
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const selectedPo = eligiblePos.find((p) => p.id === grnPoId)
  const selectedRetGrn = postedGrns.find((g) => g.id === retGrnId)

  async function handleCreateGrn(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedPo) return
    const res = await fetch('/api/tenant/inventory/grn', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        poId: selectedPo.id,
        warehouseId: grnWhId || selectedPo.warehouseId || null,
        suratJalanNomor: grnSj,
        items: selectedPo.lines.map((l) => ({
          poItemId: l.id,
          qtyReceived: Number(grnQtys[l.id] ?? Math.max(0, Number(l.qtyOrdered) - Number(l.qtyReceived))),
        })),
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal membuat GRN.')
      return
    }
    toast.success(`GRN ${json.item?.nomor} dibuat (draft).`)
    setGrnOpen(false)
    setGrnSj('')
    await load()
  }

  async function handleGrnAction(id: string, action: 'post' | 'reverse') {
    let body: Record<string, unknown> = { action, id }
    if (action === 'reverse') {
      const reason = window.prompt('Alasan reversal GRN:')
      if (!reason) return
      body = { action, id, reason }
    }
    const res = await fetch('/api/tenant/inventory/grn', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal memproses GRN.')
      return
    }
    toast.success(`GRN ${json.item?.nomor} ${action === 'post' ? 'diposting ke stok' : 'di-reverse'}.`)
    await load()
    await onPosted()
  }

  async function handleCreateReturn(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/inventory/returns', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grnId: retGrnId,
        alasan: retAlasan,
        items: [{ grnItemId: retItemId, qty: Number(retQty) }],
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal membuat retur.')
      return
    }
    toast.success(`Retur ${json.item?.nomor} diposting.`)
    setRetOpen(false)
    await load()
    await onPosted()
  }

  async function handleCreateIssue(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/inventory/issues', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        warehouseId: issWhId,
        projectId: issProjId,
        items: [{ materialId: issMatId, qty: Number(issQty) }],
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal memposting pemakaian material.')
      return
    }
    toast.success(`Pemakaian ${json.item?.nomor} diposting.`)
    setIssOpen(false)
    await load()
    await onPosted()
  }

  async function handleCreateTransfer(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/inventory/transfers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fromWarehouseId: trfFrom,
        toWarehouseId: trfTo,
        items: [{ materialId: trfMatId, qtySent: Number(trfQty) }],
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal mengirim transfer.')
      return
    }
    toast.success(`Transfer ${json.item?.nomor} dikirim.`)
    setTrfOpen(false)
    await load()
    await onPosted()
  }

  async function handleReceiveTransfer(t: (typeof transfers)[number]) {
    const res = await fetch('/api/tenant/inventory/transfers', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: t.id,
        items: t.lines.map((l) => ({ itemId: l.id, qtyReceived: Number(l.qtySent) })),
      }),
    })
    if (res.ok) {
      toast.success(`Transfer ${t.nomor} diterima.`)
      await load()
      await onPosted()
    }
  }

  async function handleCreateOpname(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/inventory/opname', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        warehouseId: opnWhId,
        items: [{ materialId: opnMatId, physicalQty: Number(opnPhys) }],
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal membuat Stock Opname.')
      return
    }
    toast.success(`Opname ${json.item?.nomor} dibuat (${json.item?.status}).`)
    setOpnOpen(false)
    await load()
  }

  async function handlePostOpname(id: string) {
    const res = await fetch('/api/tenant/inventory/opname', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal memposting opname.')
      return
    }
    toast.success(`Penyesuaian stok ${json.item?.nomor} diposting.`)
    await load()
    await onPosted()
  }

  if (mode === 'grn') {
    return (
      <div className="space-y-4">
        <div className="flex justify-end">
          <Button size="sm" onClick={() => setGrnOpen(true)}>
            <PackageCheck className="h-4 w-4" />
            Buat Penerimaan Barang (GRN)
          </Button>
        </div>
        <div className="space-y-2">
          {grns.map((g) => (
            <div key={g.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm">
              <div>
                <span className="font-mono text-xs font-semibold text-accent">{g.nomor}</span>{' '}
                <span className="text-ink">SJ: {g.suratJalanNomor}</span>
                <div className="text-xs text-muted">
                  {g.warehouseName} · {g.projectName} · {formatTanggal(g.tanggalTerima)}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={g.status === 'posted' ? 'success' : g.status === 'reversed' ? 'danger' : 'default'}>
                  {g.status}
                </Badge>
                {g.status === 'draft' && (
                  <Button size="sm" onClick={() => handleGrnAction(g.id, 'post')}>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Posting Stok
                  </Button>
                )}
                {g.status === 'posted' && (
                  <Button size="sm" variant="outline" onClick={() => handleGrnAction(g.id, 'reverse')}>
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reversal
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>

        <Dialog open={grnOpen} onOpenChange={setGrnOpen}>
          <DialogContent className="max-w-xl">
            <DialogHeader>
              <DialogTitle>Buat GRN dari Purchase Order</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleCreateGrn} className="space-y-3">
              <select
                className="h-9 w-full rounded-md border border-border bg-card px-3 text-sm text-ink"
                value={grnPoId}
                onChange={(e) => setGrnPoId(e.target.value)}
                required
              >
                <option value="">Pilih PO Aktif…</option>
                {eligiblePos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nomor} — {p.vendorName}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-3">
                <select
                  className="h-9 rounded-md border border-border bg-card px-3 text-sm text-ink"
                  value={grnWhId}
                  onChange={(e) => setGrnWhId(e.target.value)}
                >
                  <option value="">Gudang Penerima (default PO)…</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.kode} — {w.nama}
                    </option>
                  ))}
                </select>
                <Input
                  placeholder="Nomor Surat Jalan Vendor *"
                  value={grnSj}
                  onChange={(e) => setGrnSj(e.target.value)}
                  required
                />
              </div>
              {selectedPo?.lines.map((l) => (
                <div key={l.id} className="flex items-center justify-between gap-2 rounded border border-border p-2 text-xs">
                  <span>
                    {l.uraian} (Sisa: {Math.max(0, Number(l.qtyOrdered) - Number(l.qtyReceived))} {l.satuan})
                  </span>
                  <Input
                    className="w-28"
                    type="number"
                    step="0.0001"
                    value={grnQtys[l.id] ?? String(Math.max(0, Number(l.qtyOrdered) - Number(l.qtyReceived)))}
                    onChange={(e) => setGrnQtys({ ...grnQtys, [l.id]: e.target.value })}
                  />
                </div>
              ))}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setGrnOpen(false)}>Batal</Button>
                <Button type="submit">Simpan Draft GRN</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    )
  }

  if (mode === 'retur') {
    return (
      <div className="space-y-4">
        <div className="flex justify-end">
          <Button size="sm" onClick={() => setRetOpen(true)}>
            <RotateCcw className="h-4 w-4" />
            Buat Retur ke Vendor
          </Button>
        </div>
        <div className="space-y-2">
          {returns.map((r) => (
            <div key={r.id} className="flex items-center justify-between rounded-lg border border-border p-3 text-sm">
              <div>
                <span className="font-mono text-xs font-semibold text-accent">{r.nomor}</span> · {r.vendorName}
                <div className="text-xs text-muted">Alasan: {r.alasan}</div>
              </div>
              <span className="font-semibold text-ink">{formatRupiah(Number(r.totalNilai))}</span>
            </div>
          ))}
        </div>

        <Dialog open={retOpen} onOpenChange={setRetOpen}>
          <DialogContent>
            <DialogHeader><DialogTitle>Retur Material ke Vendor</DialogTitle></DialogHeader>
            <form onSubmit={handleCreateReturn} className="space-y-3">
              <select
                className="h-9 w-full rounded-md border border-border bg-card px-3 text-sm text-ink"
                value={retGrnId}
                onChange={(e) => setRetGrnId(e.target.value)}
                required
              >
                <option value="">Pilih GRN Posted…</option>
                {postedGrns.map((g) => (
                  <option key={g.id} value={g.id}>{g.nomor}</option>
                ))}
              </select>
              <select
                className="h-9 w-full rounded-md border border-border bg-card px-3 text-sm text-ink"
                value={retItemId}
                onChange={(e) => setRetItemId(e.target.value)}
                required
              >
                <option value="">Pilih Item…</option>
                {selectedRetGrn?.lines.map((l) => (
                  <option key={l.id} value={l.id}>{l.uraian} ({Number(l.qtyReceived)} {l.satuan})</option>
                ))}
              </select>
              <Input type="number" step="0.0001" placeholder="Qty Retur" value={retQty} onChange={(e) => setRetQty(e.target.value)} required />
              <Input placeholder="Alasan Retur *" value={retAlasan} onChange={(e) => setRetAlasan(e.target.value)} required />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setRetOpen(false)}>Batal</Button>
                <Button type="submit">Posting Retur</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    )
  }

  if (mode === 'pemakaian') {
    return (
      <div className="space-y-4">
        <div className="flex justify-end">
          <Button size="sm" onClick={() => setIssOpen(true)}>
            <Send className="h-4 w-4" />
            Catat Pemakaian Material
          </Button>
        </div>
        <div className="space-y-2">
          {issues.map((i) => (
            <div key={i.id} className="flex items-center justify-between rounded-lg border border-border p-3 text-sm">
              <div>
                <span className="font-mono text-xs font-semibold text-accent">{i.nomor}</span> · {i.projectName}
                <div className="text-xs text-muted">{i.warehouseName} · {formatTanggal(i.tanggalKeluar)}</div>
              </div>
              <span className="font-semibold text-ink">{formatRupiah(Number(i.totalNilai))}</span>
            </div>
          ))}
        </div>

        <Dialog open={issOpen} onOpenChange={setIssOpen}>
          <DialogContent>
            <DialogHeader><DialogTitle>Pemakaian Material ke Proyek</DialogTitle></DialogHeader>
            <form onSubmit={handleCreateIssue} className="space-y-3">
              <select className="h-9 w-full rounded-md border border-border bg-card px-3 text-sm text-ink" value={issWhId} onChange={(e) => setIssWhId(e.target.value)} required>
                <option value="">Gudang Sumber…</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.kode} — {w.nama}</option>)}
              </select>
              <select className="h-9 w-full rounded-md border border-border bg-card px-3 text-sm text-ink" value={issProjId} onChange={(e) => setIssProjId(e.target.value)} required>
                <option value="">Proyek Tujuan…</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.kode} — {p.nama}</option>)}
              </select>
              <select className="h-9 w-full rounded-md border border-border bg-card px-3 text-sm text-ink" value={issMatId} onChange={(e) => setIssMatId(e.target.value)} required>
                <option value="">Material…</option>
                {materials.map((m) => <option key={m.id} value={m.id}>{m.kode} — {m.nama} ({m.baseUnit})</option>)}
              </select>
              <Input type="number" step="0.0001" placeholder="Qty Keluar" value={issQty} onChange={(e) => setIssQty(e.target.value)} required />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setIssOpen(false)}>Batal</Button>
                <Button type="submit">Posting Pemakaian</Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>
    )
  }

  if (mode === 'transfer') {
    return (
      <div className="space-y-4">
        <div className="flex justify-end">
          <Button size="sm" onClick={() => setTrfOpen(true)}>
            <ArrowLeftRight className="h-4 w-4" />
            Transfer Antar Gudang
          </Button>
        </div>
        <div className="space-y-2">
          {transfers.map((t) => (
            <div key={t.id} className="flex items-center justify-between rounded-lg border border-border p-3 text-sm">
              <div>
                <span className="font-mono text-xs font-semibold text-accent">{t.nomor}</span>{' '}
                {t.fromWarehouseName} → {t.toWarehouseName}
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={t.status === 'diterima' ? 'success' : 'warning'}>{t.status}</Badge>
                {t.status === 'dikirim' && (
                  <Button size="sm" onClick={() => handleReceiveTransfer(t)}>Terima di Tujuan</Button>
                )}
              </div>
            </div>
          ))}
        </div>

        <Dialog open={trfOpen} onOpenChange={setTrfOpen}>
          <DialogContent>
            <DialogHeader><DialogTitle>Kirim Transfer Stok</DialogTitle></DialogHeader>
            <form onSubmit={handleCreateTransfer} className="space-y-3">
              <select className="h-9 w-full rounded-md border border-border bg-card px-3 text-sm text-ink" value={trfFrom} onChange={(e) => setTrfFrom(e.target.value)} required>
                <option value="">Gudang Asal…</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.kode} — {w.nama}</option>)}
              </select>
              <select className="h-9 w-full rounded-md border border-border bg-card px-3 text-sm text-ink" value={trfTo} onChange={(e) => setTrfTo(e.target.value)} required>
                <option value="">Gudang Tujuan…</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.kode} — {w.nama}</option>)}
              </select>
              <select className="h-9 w-full rounded-md border border-border bg-card px-3 text-sm text-ink" value={trfMatId} onChange={(e) => setTrfMatId(e.target.value)} required>
                <option value="">Material…</option>
                {materials.map((m) => <option key={m.id} value={m.id}>{m.kode} — {m.nama}</option>)}
              </select>
              <Input type="number" step="0.0001" placeholder="Qty Kirim" value={trfQty} onChange={(e) => setTrfQty(e.target.value)} required />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setTrfOpen(false)}>Batal</Button>
                <Button type="submit">Kirim Stok</Button>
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
        <Button size="sm" onClick={() => setOpnOpen(true)}>
          <ClipboardCheck className="h-4 w-4" />
          Buat Stock Opname
        </Button>
      </div>
      <div className="space-y-2">
        {opnames.map((o) => (
          <div key={o.id} className="flex items-center justify-between rounded-lg border border-border p-3 text-sm">
            <div>
              <span className="font-mono text-xs font-semibold text-accent">{o.nomor}</span> · {o.warehouseName}
              <div className="text-xs text-muted">{formatTanggal(o.tanggalOpname)}</div>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant={o.status === 'posted' ? 'success' : 'default'}>{o.status}</Badge>
              {o.status === 'disetujui' && (
                <Button size="sm" onClick={() => handlePostOpname(o.id)}>Posting Penyesuaian</Button>
              )}
            </div>
          </div>
        ))}
      </div>

      <Dialog open={opnOpen} onOpenChange={setOpnOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Sesi Stock Opname</DialogTitle></DialogHeader>
          <form onSubmit={handleCreateOpname} className="space-y-3">
            <select className="h-9 w-full rounded-md border border-border bg-card px-3 text-sm text-ink" value={opnWhId} onChange={(e) => setOpnWhId(e.target.value)} required>
              <option value="">Pilih Gudang…</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.kode} — {w.nama}</option>)}
            </select>
            <select className="h-9 w-full rounded-md border border-border bg-card px-3 text-sm text-ink" value={opnMatId} onChange={(e) => setOpnMatId(e.target.value)} required>
              <option value="">Pilih Material…</option>
              {materials.map((m) => <option key={m.id} value={m.id}>{m.kode} — {m.nama}</option>)}
            </select>
            <Input type="number" step="0.0001" placeholder="Hasil Hitung Fisik" value={opnPhys} onChange={(e) => setOpnPhys(e.target.value)} required />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpnOpen(false)}>Batal</Button>
              <Button type="submit">Simpan &amp; Ajukan</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
