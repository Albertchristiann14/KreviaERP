'use client'

import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Plus,
  Send,
  ShoppingCart,
  Trash2,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { KpiCard } from '@/components/krevia/KpiCard'
import { ProcurementPoRfqSection } from './ProcurementPoRfqSection'
import { ReconciliationSection } from './ReconciliationSection'
import { WarningsSection } from './WarningsSection'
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatRupiah, formatTanggal } from '@/lib/format'

interface MrRow {
  id: string
  nomor: string
  projectId: string
  projectCode: string
  projectName: string
  tanggalDibutuhkan: string
  lokasiKirim: string
  status: string
  version: number
  lines: Array<{
    id: string
    uraian: string
    satuan: string
    qty: string
    materialId: string | null
    rabItemId: string | null
  }>
}

interface PrRow {
  id: string
  nomor: string
  projectId: string | null
  projectCode: string
  projectName: string
  tanggalDibutuhkan: string
  totalEstimasi: string
  status: string
  version: number
  lines: Array<{
    id: string
    uraian: string
    satuan: string
    qty: string
    hargaEstimasi: string
    subtotal: string
    kategoriBiaya: string
    rabItemId: string | null
  }>
}

interface ProjectOpt {
  id: string
  kode: string
  nama: string
  lokasi: string
  activeRabId: string | null
}

interface MaterialOpt {
  id: string
  kode: string
  nama: string
  baseUnit: string
  refPrice: string
}

interface RabItemOpt {
  id: string
  rabId: string
  kode: string
  uraian: string
  satuan: string
  kategoriBiaya: string
  hargaSatuan: string
  jumlah: string
}

export function ProcurementHubView({
  defaultTab = 'pr',
}: {
  defaultTab?: 'mr' | 'pr' | 'po' | 'rfq'
}) {
  const sp = useSearchParams()
  const preProjectId = sp.get('projectId') ?? ''
  const preRabItemId = sp.get('rabItemId') ?? ''
  const tabParam = sp.get('tab')

  const [activeTab, setActiveTab] = useState<string>(
    tabParam === 'mr' ? 'mr' : defaultTab
  )

  const [mrs, setMrs] = useState<MrRow[]>([])
  const [prs, setPrs] = useState<PrRow[]>([])
  const [approvedMrs, setApprovedMrs] = useState<MrRow[]>([])
  const [exceptions, setExceptions] = useState<
    Array<{
      id: string
      nomor: string
      nominalKelebihan: string
      alasan: string
      status: string
      createdAt: string
    }>
  >([])
  const [projects, setProjects] = useState<ProjectOpt[]>([])
  const [warehouses, setWarehouses] = useState<Array<{ id: string; kode: string; nama: string }>>([])
  const [materials, setMaterials] = useState<MaterialOpt[]>([])
  const [rabItems, setRabItems] = useState<RabItemOpt[]>([])
  const [prKpis, setPrKpis] = useState({ totalPr: 0, waitingApproval: 0, approvedPr: 0 })

  // MR Form Dialog
  const [mrOpen, setMrOpen] = useState(Boolean(preProjectId && preRabItemId))
  const [mrProjId, setMrProjId] = useState(preProjectId)
  const [mrWhId, setMrWhId] = useState('')
  const [mrDate, setMrDate] = useState(new Date().toISOString().slice(0, 10))
  const [mrLokasi, setMrLokasi] = useState('')
  const [mrItems, setMrItems] = useState<
    Array<{ materialId: string; rabItemId: string; uraian: string; satuan: string; qty: string }>
  >([{ materialId: '', rabItemId: preRabItemId, uraian: '', satuan: 'unit', qty: '1' }])

  // PR Form Dialog
  const [prOpen, setPrOpen] = useState(false)
  const [prMrId, setPrMrId] = useState('')
  const [prProjId, setPrProjId] = useState('')
  const [prNonProject, setPrNonProject] = useState(false)
  const [prDate, setPrDate] = useState(new Date().toISOString().slice(0, 10))
  const [prItems, setPrItems] = useState<
    Array<{
      materialId: string
      rabItemId: string
      kategoriBiaya: 'material' | 'upah' | 'alat' | 'subkon' | 'overhead'
      uraian: string
      satuan: string
      qty: string
      hargaEstimasi: string
    }>
  >([
    {
      materialId: '',
      rabItemId: '',
      kategoriBiaya: 'material',
      uraian: '',
      satuan: 'unit',
      qty: '1',
      hargaEstimasi: '0',
    },
  ])

  const [budgetBlockInfo, setBudgetBlockInfo] = useState<{
    reason: string
    exceedAmount: string
    projectId: string
  } | null>(null)
  const [excReason, setExcReason] = useState('')

  const loadAll = useCallback(async () => {
    const [mrRes, prRes] = await Promise.all([
      fetch('/api/tenant/procurement/mr'),
      fetch('/api/tenant/procurement/pr'),
    ])
    if (mrRes.ok) {
      const mj = await mrRes.json()
      setMrs(mj.items ?? [])
      setProjects(mj.projects ?? [])
      setWarehouses(mj.warehouses ?? [])
      setMaterials(mj.materials ?? [])
      setRabItems(mj.rabItems ?? [])
      if (preRabItemId) {
        const foundRab = (mj.rabItems as RabItemOpt[] | undefined)?.find(
          (r) => r.id === preRabItemId
        )
        const foundProj = (mj.projects as ProjectOpt[] | undefined)?.find(
          (p) => p.id === preProjectId
        )
        if (foundProj && !mrLokasi) setMrLokasi(foundProj.lokasi)
        if (foundRab) {
          setMrItems([
            {
              materialId: '',
              rabItemId: foundRab.id,
              uraian: foundRab.uraian,
              satuan: foundRab.satuan,
              qty: '1',
            },
          ])
        }
      }
    }
    if (prRes.ok) {
      const pj = await prRes.json()
      setPrs(pj.items ?? [])
      setApprovedMrs(pj.approvedMrs ?? [])
      setExceptions(pj.budgetExceptions ?? [])
      setPrKpis(pj.kpis ?? { totalPr: 0, waitingApproval: 0, approvedPr: 0 })
    }
  }, [preProjectId, preRabItemId, mrLokasi])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  async function handleCreateMr(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/procurement/mr', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: mrProjId,
        warehouseId: mrWhId || null,
        tanggalDibutuhkan: mrDate,
        lokasiKirim: mrLokasi,
        submitImmediately: true,
        items: mrItems.map((it) => ({
          materialId: it.materialId || null,
          rabItemId: it.rabItemId || null,
          uraian: it.uraian,
          satuan: it.satuan,
          qty: Number(it.qty),
        })),
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal membuat Material Request.')
      return
    }
    toast.success(`MR ${json.item?.nomor} dibuat (${json.item?.status}).`)
    setMrOpen(false)
    await loadAll()
  }

  async function handleCreatePr(e: React.FormEvent) {
    e.preventDefault()
    setBudgetBlockInfo(null)
    const res = await fetch('/api/tenant/procurement/pr', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mrId: prMrId || null,
        projectId: prNonProject ? null : prProjId || null,
        isNonProjectOverhead: prNonProject,
        tanggalDibutuhkan: prDate,
        items: prItems.map((it) => ({
          materialId: it.materialId || null,
          rabItemId: it.rabItemId || null,
          kategoriBiaya: it.kategoriBiaya,
          uraian: it.uraian,
          satuan: it.satuan,
          qty: Number(it.qty),
          hargaEstimasi: Number(it.hargaEstimasi),
        })),
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal membuat PR.')
      return
    }
    if (json.blockedByBudget) {
      setBudgetBlockInfo({
        reason: json.budgetCheck?.blockedReason ?? 'Melebihi budget RAB.',
        exceedAmount: json.budgetCheck?.totalExceedAmount ?? '0.00',
        projectId: prProjId,
      })
      toast.error('PR diblokir oleh Budget Control.')
      return
    }
    toast.success(`PR ${json.item?.nomor} tersimpan sebagai draft.`)
    setPrOpen(false)
    await loadAll()
  }

  async function handleSubmitPr(pr: PrRow) {
    const res = await fetch('/api/tenant/procurement/pr', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'submit', id: pr.id, version: pr.version }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal mengajukan PR.')
      return
    }
    toast.success(`PR ${pr.nomor} diajukan (${json.item?.status}).`)
    await loadAll()
  }

  async function handleCancelPr(pr: PrRow) {
    const reason = window.prompt(`Masukkan alasan pembatalan ${pr.nomor}:`)
    if (!reason) return
    const res = await fetch('/api/tenant/procurement/pr', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'cancel', id: pr.id, version: pr.version, reason }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal membatalkan PR.')
      return
    }
    toast.success(`PR ${pr.nomor} dibatalkan.`)
    await loadAll()
  }

  async function handleRequestException() {
    if (!budgetBlockInfo || !excReason.trim()) return
    const res = await fetch('/api/tenant/procurement/budget-exceptions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: budgetBlockInfo.projectId,
        refDocType: 'pr',
        refDocId: `DRAFT-${Date.now()}`,
        nominalKelebihan: Number(budgetBlockInfo.exceedAmount) || 1,
        alasan: excReason,
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal mengajukan pengecualian budget.')
      return
    }
    toast.success(`Permohonan Pengecualian Budget ${json.item?.nomor} dikirim ke Approval.`)
    setBudgetBlockInfo(null)
    setExcReason('')
    setPrOpen(false)
    await loadAll()
  }

  const selectedMrProj = projects.find((p) => p.id === mrProjId)
  const mrProjRabItems = selectedMrProj?.activeRabId
    ? rabItems.filter((r) => r.rabId === selectedMrProj.activeRabId)
    : []

  const selectedPrProj = projects.find((p) => p.id === prProjId)
  const prProjRabItems = selectedPrProj?.activeRabId
    ? rabItems.filter((r) => r.rabId === selectedPrProj.activeRabId)
    : []

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-ink">
            Purchase &amp; Procurement
          </h1>
          <p className="mt-1 text-sm text-muted">
            Material Request lapangan, Purchase Request, dan Budget Control real-time terhadap RAB disetujui.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setMrOpen(true)}>
            <ClipboardList className="h-4 w-4" />
            Buat Material Request
          </Button>
          <Button size="sm" onClick={() => setPrOpen(true)}>
            <ShoppingCart className="h-4 w-4" />
            Buat Purchase Request
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Total Material Request" value={mrs.length} iconName="ClipboardList" />
        <KpiCard label="Total Purchase Request" value={prKpis.totalPr} iconName="ShoppingCart" />
        <KpiCard label="PR Menunggu Approval" value={prKpis.waitingApproval} iconName="Clock" />
        <KpiCard label="PR Disetujui" value={prKpis.approvedPr} iconName="CheckCircle2" />
      </div>

      <Card className="p-4">
        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList>
            <TabsTrigger value="mr">Material Request ({mrs.length})</TabsTrigger>
            <TabsTrigger value="pr">Purchase Request ({prs.length})</TabsTrigger>
            <TabsTrigger value="rfq">RFQ &amp; Penawaran</TabsTrigger>
            <TabsTrigger value="po">Purchase Order (PO)</TabsTrigger>
            <TabsTrigger value="non-po">Pembelian Non-PO</TabsTrigger>
            <TabsTrigger value="exceptions">Pengecualian Budget ({exceptions.length})</TabsTrigger>
            <TabsTrigger value="reconcile">Rekonsiliasi &amp; Outbox</TabsTrigger>
            <TabsTrigger value="warnings">Peringatan &amp; Laporan</TabsTrigger>
          </TabsList>

          <TabsContent value="mr" className="pt-4">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs uppercase text-muted">
                    <th className="py-2 pr-3">Nomor MR</th>
                    <th className="py-2 pr-3">Proyek</th>
                    <th className="py-2 pr-3">Tgl Dibutuhkan</th>
                    <th className="py-2 pr-3">Lokasi</th>
                    <th className="py-2 pr-3">Item</th>
                    <th className="py-2 pr-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {mrs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-muted">
                        Belum ada Material Request. Buat MR dari halaman ini atau langsung dari item BOQ RAB.
                      </td>
                    </tr>
                  ) : (
                    mrs.map((mr) => (
                      <tr key={mr.id}>
                        <td className="py-2.5 pr-3 font-mono text-xs font-semibold text-accent">
                          {mr.nomor}
                        </td>
                        <td className="py-2.5 pr-3 text-ink">
                          <span className="font-mono text-xs text-muted">{mr.projectCode}</span>{' '}
                          {mr.projectName}
                        </td>
                        <td className="py-2.5 pr-3 text-muted">
                          {formatTanggal(mr.tanggalDibutuhkan)}
                        </td>
                        <td className="py-2.5 pr-3 text-muted">{mr.lokasiKirim}</td>
                        <td className="py-2.5 pr-3 text-xs text-ink">
                          {mr.lines.map((l) => `${l.uraian} (${Number(l.qty)} ${l.satuan})`).join(', ')}
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge variant={mr.status === 'disetujui' ? 'success' : 'default'}>
                            {mr.status}
                          </Badge>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </TabsContent>

          <TabsContent value="pr" className="pt-4">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs uppercase text-muted">
                    <th className="py-2 pr-3">Nomor PR</th>
                    <th className="py-2 pr-3">Proyek</th>
                    <th className="py-2 pr-3">Item</th>
                    <th className="py-2 pr-3 text-right">Total Estimasi</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {prs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-muted">
                        Belum ada Purchase Request.
                      </td>
                    </tr>
                  ) : (
                    prs.map((pr) => (
                      <tr key={pr.id}>
                        <td className="py-2.5 pr-3 font-mono text-xs font-semibold text-accent">
                          {pr.nomor}
                        </td>
                        <td className="py-2.5 pr-3 text-ink">
                          <span className="font-mono text-xs text-muted">{pr.projectCode}</span>{' '}
                          {pr.projectName}
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-muted">
                          {pr.lines.map((l) => `${l.uraian} (${Number(l.qty)} ${l.satuan})`).join(', ')}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-semibold text-ink">
                          {formatRupiah(Number(pr.totalEstimasi))}
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge
                            variant={
                              pr.status === 'disetujui'
                                ? 'success'
                                : pr.status === 'dibatalkan' || pr.status === 'ditolak'
                                  ? 'danger'
                                  : 'default'
                            }
                          >
                            {pr.status}
                          </Badge>
                        </td>
                        <td className="py-2.5 text-right">
                          <div className="flex justify-end gap-1.5">
                            {(pr.status === 'draft' || pr.status === 'dikembalikan') && (
                              <>
                                <Button size="sm" onClick={() => handleSubmitPr(pr)}>
                                  <Send className="h-3.5 w-3.5" />
                                  Ajukan
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleCancelPr(pr)}
                                >
                                  <XCircle className="h-3.5 w-3.5 text-red-500" />
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </TabsContent>

          <TabsContent value="exceptions" className="pt-4">
            <div className="space-y-2">
              {exceptions.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted">
                  Belum ada permohonan pengecualian budget.
                </p>
              ) : (
                exceptions.map((ex) => (
                  <div
                    key={ex.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"
                  >
                    <div>
                      <span className="font-mono text-xs font-semibold text-accent">{ex.nomor}</span>{' '}
                      <span className="font-semibold text-ink">
                        Kelebihan {formatRupiah(Number(ex.nominalKelebihan))}
                      </span>
                      <div className="text-xs text-muted">Alasan: {ex.alasan}</div>
                    </div>
                    <Badge variant={ex.status === 'disetujui' ? 'success' : 'warning'}>
                      {ex.status}
                    </Badge>
                  </div>
                ))
              )}
            </div>
          </TabsContent>

          <TabsContent value="rfq" className="pt-4">
            <ProcurementPoRfqSection mode="rfq" />
          </TabsContent>
          <TabsContent value="po" className="pt-4">
            <ProcurementPoRfqSection mode="po" />
          </TabsContent>
          <TabsContent value="non-po" className="pt-4">
            <ProcurementPoRfqSection mode="non-po" />
          </TabsContent>
          <TabsContent value="reconcile" className="pt-4">
            <ReconciliationSection />
          </TabsContent>
          <TabsContent value="warnings" className="pt-4">
            <WarningsSection />
          </TabsContent>
        </Tabs>
      </Card>

      {/* Dialog Buat MR */}
      <Dialog open={mrOpen} onOpenChange={setMrOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Buat Material Request (MR)</DialogTitle>
            <DialogDescription>
              Permintaan kebutuhan material lapangan terhubung ke proyek &amp; item BOQ RAB.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateMr} className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <select
                className="h-9 rounded-md border border-border bg-card px-3 text-sm text-ink"
                value={mrProjId}
                onChange={(e) => {
                  setMrProjId(e.target.value)
                  const p = projects.find((x) => x.id === e.target.value)
                  if (p) setMrLokasi(p.lokasi)
                }}
                required
              >
                <option value="">Pilih Proyek…</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.kode} — {p.nama}
                  </option>
                ))}
              </select>
              <select
                className="h-9 rounded-md border border-border bg-card px-3 text-sm text-ink"
                value={mrWhId}
                onChange={(e) => setMrWhId(e.target.value)}
              >
                <option value="">Gudang Tujuan (opsional)…</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.kode} — {w.nama}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Input
                type="date"
                value={mrDate}
                onChange={(e) => setMrDate(e.target.value)}
                required
              />
              <Input
                placeholder="Lokasi Pengiriman *"
                value={mrLokasi}
                onChange={(e) => setMrLokasi(e.target.value)}
                required
              />
            </div>

            <div className="space-y-2">
              {mrItems.map((it, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2">
                  <select
                    className="col-span-4 h-9 rounded-md border border-border bg-card px-2 text-xs text-ink"
                    value={it.materialId}
                    onChange={(e) => {
                      const mat = materials.find((m) => m.id === e.target.value)
                      const next = [...mrItems]
                      next[idx] = {
                        ...it,
                        materialId: e.target.value,
                        uraian: mat ? mat.nama : it.uraian,
                        satuan: mat ? mat.baseUnit : it.satuan,
                      }
                      setMrItems(next)
                    }}
                  >
                    <option value="">Material (opsional)…</option>
                    {materials.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.kode} — {m.nama}
                      </option>
                    ))}
                  </select>
                  <select
                    className="col-span-3 h-9 rounded-md border border-border bg-card px-2 text-xs text-ink"
                    value={it.rabItemId}
                    onChange={(e) => {
                      const next = [...mrItems]
                      next[idx] = { ...it, rabItemId: e.target.value }
                      setMrItems(next)
                    }}
                  >
                    <option value="">Item BOQ RAB…</option>
                    {mrProjRabItems.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.kode} {r.uraian}
                      </option>
                    ))}
                  </select>
                  <Input
                    className="col-span-2"
                    placeholder="Satuan"
                    value={it.satuan}
                    onChange={(e) => {
                      const next = [...mrItems]
                      next[idx] = { ...it, satuan: e.target.value }
                      setMrItems(next)
                    }}
                    required
                  />
                  <Input
                    className="col-span-2"
                    type="number"
                    step="0.0001"
                    placeholder="Qty"
                    value={it.qty}
                    onChange={(e) => {
                      const next = [...mrItems]
                      next[idx] = { ...it, qty: e.target.value }
                      setMrItems(next)
                    }}
                    required
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="col-span-1"
                    onClick={() =>
                      mrItems.length > 1 && setMrItems(mrItems.filter((_, i) => i !== idx))
                    }
                  >
                    <Trash2 className="h-4 w-4 text-red-500" />
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setMrItems([
                    ...mrItems,
                    { materialId: '', rabItemId: '', uraian: '', satuan: 'unit', qty: '1' },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Baris
              </Button>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setMrOpen(false)}>
                Batal
              </Button>
              <Button type="submit">Kirim MR</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Buat PR */}
      <Dialog open={prOpen} onOpenChange={setPrOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Buat Purchase Request (PR)</DialogTitle>
            <DialogDescription>
              Budget Control otomatis memeriksa sisa anggaran pada RAB disetujui.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreatePr} className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <select
                className="h-9 rounded-md border border-border bg-card px-3 text-sm text-ink"
                value={prMrId}
                onChange={(e) => {
                  setPrMrId(e.target.value)
                  const mr = approvedMrs.find((m) => m.id === e.target.value)
                  if (mr) {
                    setPrProjId(mr.projectId)
                    setPrItems(
                      mr.lines.map((l) => {
                        const mat = materials.find((m) => m.id === l.materialId)
                        return {
                          materialId: l.materialId ?? '',
                          rabItemId: l.rabItemId ?? '',
                          kategoriBiaya: 'material',
                          uraian: l.uraian,
                          satuan: l.satuan,
                          qty: l.qty,
                          hargaEstimasi: mat?.refPrice ?? '0',
                        }
                      })
                    )
                  }
                }}
              >
                <option value="">Tarik dari MR (opsional)…</option>
                {approvedMrs.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nomor} — {m.projectCode}
                  </option>
                ))}
              </select>
              <select
                className="h-9 rounded-md border border-border bg-card px-3 text-sm text-ink"
                value={prProjId}
                disabled={prNonProject}
                onChange={(e) => setPrProjId(e.target.value)}
              >
                <option value="">Pilih Proyek…</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.kode} — {p.nama}
                  </option>
                ))}
              </select>
              <Input
                type="date"
                value={prDate}
                onChange={(e) => setPrDate(e.target.value)}
                required
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-muted">
              <input
                type="checkbox"
                checked={prNonProject}
                onChange={(e) => setPrNonProject(e.target.checked)}
              />
              Pembelian Overhead Non-Proyek (bila proyek belum memiliki RAB)
            </label>

            <div className="space-y-2">
              {prItems.map((it, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2">
                  <select
                    className="col-span-3 h-9 rounded-md border border-border bg-card px-2 text-xs text-ink"
                    value={it.materialId}
                    onChange={(e) => {
                      const mat = materials.find((m) => m.id === e.target.value)
                      const next = [...prItems]
                      next[idx] = {
                        ...it,
                        materialId: e.target.value,
                        uraian: mat ? mat.nama : it.uraian,
                        satuan: mat ? mat.baseUnit : it.satuan,
                        hargaEstimasi: mat ? mat.refPrice : it.hargaEstimasi,
                      }
                      setPrItems(next)
                    }}
                  >
                    <option value="">Material…</option>
                    {materials.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.kode} — {m.nama}
                      </option>
                    ))}
                  </select>
                  <select
                    className="col-span-3 h-9 rounded-md border border-border bg-card px-2 text-xs text-ink"
                    value={it.rabItemId}
                    onChange={(e) => {
                      const next = [...prItems]
                      next[idx] = { ...it, rabItemId: e.target.value }
                      setPrItems(next)
                    }}
                  >
                    <option value="">Item BOQ RAB…</option>
                    {prProjRabItems.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.kode} {r.uraian}
                      </option>
                    ))}
                  </select>
                  <Input
                    className="col-span-2"
                    placeholder="Uraian"
                    value={it.uraian}
                    onChange={(e) => {
                      const next = [...prItems]
                      next[idx] = { ...it, uraian: e.target.value }
                      setPrItems(next)
                    }}
                    required
                  />
                  <Input
                    className="col-span-1"
                    type="number"
                    step="0.0001"
                    placeholder="Qty"
                    value={it.qty}
                    onChange={(e) => {
                      const next = [...prItems]
                      next[idx] = { ...it, qty: e.target.value }
                      setPrItems(next)
                    }}
                    required
                  />
                  <Input
                    className="col-span-2"
                    type="number"
                    step="0.01"
                    placeholder="Harga"
                    value={it.hargaEstimasi}
                    onChange={(e) => {
                      const next = [...prItems]
                      next[idx] = { ...it, hargaEstimasi: e.target.value }
                      setPrItems(next)
                    }}
                    required
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="col-span-1"
                    onClick={() =>
                      prItems.length > 1 && setPrItems(prItems.filter((_, i) => i !== idx))
                    }
                  >
                    <Trash2 className="h-4 w-4 text-red-500" />
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setPrItems([
                    ...prItems,
                    {
                      materialId: '',
                      rabItemId: '',
                      kategoriBiaya: 'material',
                      uraian: '',
                      satuan: 'unit',
                      qty: '1',
                      hargaEstimasi: '0',
                    },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Baris
              </Button>
            </div>

            {budgetBlockInfo && (
              <div className="space-y-2 rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-800">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-4 w-4" />
                  Diblokir Budget Control
                </div>
                <p>{budgetBlockInfo.reason}</p>
                {budgetBlockInfo.projectId && (
                  <div className="flex gap-2 pt-1">
                    <Input
                      placeholder="Alasan Permohonan Pengecualian Budget…"
                      value={excReason}
                      onChange={(e) => setExcReason(e.target.value)}
                    />
                    <Button type="button" size="sm" onClick={handleRequestException}>
                      Ajukan Pengecualian
                    </Button>
                  </div>
                )}
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPrOpen(false)}>
                Batal
              </Button>
              <Button type="submit">Simpan PR</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
