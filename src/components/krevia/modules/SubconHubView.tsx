'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  HardHat,
  Plus,
  Printer,
  Send,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { AttachmentPanel } from '@/components/krevia/AttachmentPanel'
import { AuditHistoryTab } from '@/components/krevia/AuditHistoryTab'
import { KpiCard } from '@/components/krevia/KpiCard'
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

interface SubconContractRow {
  id: string
  nomor: string
  projectId: string
  projectNama: string
  projectKode: string
  vendorId: string
  vendorNama: string
  vendorKode: string
  judul: string
  ruangLingkup: string
  jenisKontrak: string
  tanggalKontrak: string
  tanggalMulai: string
  tanggalSelesai: string
  nilaiKontrakAwal: string
  totalAddendum: string
  nilaiKontrakEfektif: string
  uangMukaPct: string
  retensiPct: string
  masaPemeliharaanHari: number
  dendaPerHariPct: string
  dendaMaxPct: string
  ppnTaxId: string | null
  ppnRatePct: string
  pphTaxId: string | null
  pphRatePct: string
  terminPembayaranDesc: string
  status: string
  lockedAt: string | null
  version: number
}

interface SubconItemRow {
  id: string
  rabItemId: string | null
  wbsItemId: string | null
  kode: string
  uraian: string
  satuan: string
  volumeAwal: string
  volumeEfektif: string
  hargaSatuan: string
  subtotalEfektif: string
}

interface GuaranteeRow {
  id: string
  contractType: string
  contractId: string
  projectId: string
  projectNama?: string
  contractNomor?: string
  contractJudul?: string
  jenis: string
  nomor: string
  penerbit: string
  nilai: string
  tanggalTerbit: string
  berlakuSampai: string
  status: string
  alert: 'ok' | 'expiring_soon' | 'expired'
  daysRemaining: number
}

interface BudgetEval {
  allowed: boolean
  blockedReason: string | null
  hasWarning: boolean
  totalExceedAmount: string
  evaluations: Array<{
    key: string
    label: string
    budget: string
    committed: string
    realisasi: string
    requested: string
    sisaSetelah: string
    exceedAmount: string
    usedPercent: number
    isExceeded: boolean
  }>
}

interface ContractMeta {
  projects: Array<{ id: string; kode: string; nama: string }>
  vendors: Array<{ id: string; kode: string; nama: string; kategori: string }>
  taxes: Array<{ id: string; kode: string; nama: string; jenis: string; ratePercent: string }>
  rabItems: Array<{
    id: string
    projectId: string
    kode: string
    uraian: string
    satuan: string
    kategoriBiaya: string
    totalHarga: string
  }>
  wbsItems: Array<{ id: string; projectId: string; kode: string; nama: string }>
}

interface FormItemLine {
  rabItemId: string
  wbsItemId: string
  kode: string
  uraian: string
  satuan: string
  volumeAwal: string
  hargaSatuan: string
}

const STATUS_BADGE: Record<string, 'default' | 'success' | 'warning' | 'danger' | 'muted'> = {
  draft: 'muted',
  menunggu_approval: 'warning',
  disetujui: 'success',
  berjalan: 'default',
  selesai: 'success',
  ditolak: 'danger',
  dibatalkan: 'danger',
}

export function SubconHubView({
  defaultTab = 'kontrak',
}: {
  defaultTab?: 'kontrak' | 'jaminan' | 'opname' | 'termin' | 'retensi'
}) {
  const [tab, setTab] = useState(defaultTab)
  const [rows, setRows] = useState<SubconContractRow[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [kpis, setKpis] = useState({
    activeCount: 0,
    pendingApprovalCount: 0,
    totalContractValue: '0.00',
    expiringGuaranteesCount: 0,
  })
  const [meta, setMeta] = useState<ContractMeta | null>(null)
  const [loading, setLoading] = useState(true)

  // Detail modal
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<{
    contract: SubconContractRow
    items: SubconItemRow[]
    guarantees: GuaranteeRow[]
    budgetEvaluation: BudgetEval
  } | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)

  // Create modal
  const [createOpen, setCreateOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formProjectId, setFormProjectId] = useState('')
  const [formVendorId, setFormVendorId] = useState('')
  const [formJudul, setFormJudul] = useState('')
  const [formLingkup, setFormLingkup] = useState('')
  const [formJenis, setFormJenis] = useState<'unit_price' | 'lump_sum'>('unit_price')
  const [formStart, setFormStart] = useState(new Date().toISOString().slice(0, 10))
  const [formEnd, setFormEnd] = useState(
    new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10),
  )
  const [formDpPct, setFormDpPct] = useState('10')
  const [formRetensiPct, setFormRetensiPct] = useState('5')
  const [formPemeliharaan, setFormPemeliharaan] = useState('180')
  const [formDendaHari, setFormDendaHari] = useState('0.1')
  const [formDendaMax, setFormDendaMax] = useState('5')
  const [formPpnId, setFormPpnId] = useState('')
  const [formPphId, setFormPphId] = useState('')
  const [formTerminDesc, setFormTerminDesc] = useState('Sesuai opname progres bulanan')
  const [formItems, setFormItems] = useState<FormItemLine[]>([
    {
      rabItemId: '',
      wbsItemId: '',
      kode: 'SUB-01',
      uraian: '',
      satuan: 'm2',
      volumeAwal: '1',
      hargaSatuan: '0',
    },
  ])

  // Guarantees tab
  const [allGuarantees, setAllGuarantees] = useState<GuaranteeRow[]>([])
  const [guaranteeOpen, setGuaranteeOpen] = useState(false)
  const [gContractId, setGContractId] = useState('')
  const [gJenis, setGJenis] = useState<'uang_muka' | 'pelaksanaan' | 'pemeliharaan'>('pelaksanaan')
  const [gNomor, setGNomor] = useState('')
  const [gPenerbit, setGPenerbit] = useState('')
  const [gNilai, setGNilai] = useState('0')
  const [gTerbit, setGTerbit] = useState(new Date().toISOString().slice(0, 10))
  const [gBerlaku, setGBerlaku] = useState(
    new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10),
  )

  // Budget exception prompt
  const [bexReason, setBexReason] = useState('')
  const [bexOpen, setBexOpen] = useState(false)

  const loadContracts = useCallback(
    async (withMeta = false) => {
      setLoading(true)
      try {
        const qs = new URLSearchParams({
          page: String(page),
          pageSize: '15',
          ...(search ? { search } : {}),
          ...(statusFilter ? { status: statusFilter } : {}),
          ...(withMeta ? { includeMeta: '1' } : {}),
        })
        const res = await fetch(`/api/tenant/subcon/contracts?${qs.toString()}`)
        const json = await res.json()
        if (!res.ok) throw new Error(json.message ?? 'Gagal memuat kontrak subkon.')
        setRows(json.rows ?? [])
        setTotal(json.total ?? 0)
        setKpis(json.kpis ?? kpis)
        if (json.meta) setMeta(json.meta)
      } catch (err) {
        toast.error(err instanceof Error ? err.message : 'Gagal memuat kontrak subkon.')
      } finally {
        setLoading(false)
      }
    },
    [page, search, statusFilter],
  )

  const loadGuarantees = useCallback(async () => {
    try {
      const res = await fetch('/api/tenant/subcon/guarantees?contractType=subcon')
      const json = await res.json()
      if (res.ok) setAllGuarantees(json.rows ?? [])
    } catch {
      // ignore
    }
  }, [])

  const loadDetail = useCallback(async (id: string) => {
    setSelectedId(id)
    setDetailLoading(true)
    try {
      const res = await fetch(`/api/tenant/subcon/contracts/${id}`)
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal memuat detail kontrak.')
      setDetail(json)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memuat detail.')
    } finally {
      setDetailLoading(false)
    }
  }, [])

  useEffect(() => {
    loadContracts(true)
  }, [loadContracts])

  useEffect(() => {
    if (tab === 'jaminan') loadGuarantees()
  }, [tab, loadGuarantees])

  const handleCreate = async (submitImmediately: boolean) => {
    setSaving(true)
    try {
      const res = await fetch('/api/tenant/subcon/contracts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: formProjectId,
          vendorId: formVendorId,
          judul: formJudul,
          ruangLingkup: formLingkup,
          jenisKontrak: formJenis,
          tanggalMulai: new Date(formStart).toISOString(),
          tanggalSelesai: new Date(formEnd).toISOString(),
          uangMukaPct: Number(formDpPct),
          retensiPct: Number(formRetensiPct),
          masaPemeliharaanHari: Number(formPemeliharaan),
          dendaPerHariPct: Number(formDendaHari),
          dendaMaxPct: Number(formDendaMax),
          ppnTaxId: formPpnId || null,
          pphTaxId: formPphId || null,
          terminPembayaranDesc: formTerminDesc,
          submitImmediately,
          items: formItems.map((i) => ({
            rabItemId: i.rabItemId || null,
            wbsItemId: i.wbsItemId || null,
            kode: i.kode,
            uraian: i.uraian,
            satuan: i.satuan,
            volumeAwal: Number(i.volumeAwal),
            hargaSatuan: Number(i.hargaSatuan),
          })),
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal menyimpan kontrak subkon.')
      toast.success(
        submitImmediately
          ? 'Kontrak subkon berhasil dibuat & diajukan.'
          : 'Draft kontrak subkon berhasil disimpan.',
      )
      setCreateOpen(false)
      loadContracts(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan kontrak.')
    } finally {
      setSaving(false)
    }
  }

  const handleContractAction = async (
    id: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ) => {
    try {
      const res = await fetch(`/api/tenant/subcon/contracts/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Aksi gagal.')
      toast.success(successMsg)
      await loadDetail(id)
      await loadContracts(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Aksi gagal.')
    }
  }

  const handleCreateGuarantee = async () => {
    const targetContract =
      rows.find((r) => r.id === gContractId) ?? (detail?.contract.id === gContractId ? detail.contract : null)
    if (!targetContract) {
      toast.error('Pilih kontrak subkon terlebih dahulu.')
      return
    }
    try {
      const res = await fetch('/api/tenant/subcon/guarantees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contractType: 'subcon',
          contractId: targetContract.id,
          projectId: targetContract.projectId,
          jenis: gJenis,
          nomor: gNomor,
          penerbit: gPenerbit,
          nilai: Number(gNilai),
          tanggalTerbit: new Date(gTerbit).toISOString(),
          berlakuSampai: new Date(gBerlaku).toISOString(),
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal menambah jaminan.')
      toast.success('Jaminan kontrak berhasil ditambahkan.')
      setGuaranteeOpen(false)
      setGNomor('')
      setGPenerbit('')
      if (selectedId === targetContract.id) loadDetail(targetContract.id)
      loadGuarantees()
      loadContracts(false)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menambah jaminan.')
    }
  }

  const projectRabItems =
    meta?.rabItems.filter((r) => !formProjectId || r.projectId === formProjectId) ?? []
  const projectWbsItems =
    meta?.wbsItems.filter((w) => !formProjectId || w.projectId === formProjectId) ?? []
  const ppnTaxes = meta?.taxes.filter((t) => t.jenis === 'PPN') ?? []
  const pphTaxes = meta?.taxes.filter((t) => t.jenis !== 'PPN') ?? []

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-tint text-primary">
            <HardHat className="h-[22px] w-[22px]" />
          </span>
          <div>
            <h1 className="text-[22px] font-bold leading-tight tracking-[-0.02em] text-ink sm:text-[26px]">
              Subkontraktor &amp; Opname
            </h1>
            <p className="mt-1 text-sm text-muted">
              Kontrak Subkon (SPK), pengendalian budget RAB, jaminan pelaksanaan/uang muka, opname progres, dan termin subkon.
            </p>
          </div>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" /> Kontrak Subkon Baru
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Kontrak Subkon Aktif"
          value={kpis.activeCount}
          iconName="HardHat"
          delta="Disetujui & Berjalan"
        />
        <KpiCard
          label="Total Nilai Kontrak"
          value={Number(kpis.totalContractValue)}
          prefix="Rp "
          iconName="Wallet"
          delta="Nilai Efektif Aktif"
        />
        <KpiCard
          label="Menunggu Approval"
          value={kpis.pendingApprovalCount}
          iconName="Clock"
          delta="Perlu Persetujuan"
        />
        <KpiCard
          label="Jaminan < 30 Hari / Lewat"
          value={kpis.expiringGuaranteesCount}
          iconName="ShieldAlert"
          delta="Peringatan Jaminan"
        />
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList>
          <TabsTrigger value="kontrak">Kontrak Subkon ({total})</TabsTrigger>
          <TabsTrigger value="jaminan">Jaminan Kontrak</TabsTrigger>
          <TabsTrigger value="opname">Opname Progres</TabsTrigger>
          <TabsTrigger value="termin">Termin Subkon</TabsTrigger>
          <TabsTrigger value="retensi">Retensi &amp; Denda</TabsTrigger>
        </TabsList>

        <TabsContent value="kontrak" className="space-y-4">
          <Card className="p-4">
            <div className="mb-4 flex flex-wrap items-center gap-3">
              <Input
                placeholder="Cari nomor SPK atau judul kontrak..."
                value={search}
                onChange={(e) => {
                  setPage(1)
                  setSearch(e.target.value)
                }}
                className="max-w-xs"
              />
              <select
                value={statusFilter}
                onChange={(e) => {
                  setPage(1)
                  setStatusFilter(e.target.value)
                }}
                className="h-9 rounded-md border border-border bg-white px-3 text-sm text-ink"
              >
                <option value="">Semua Status</option>
                <option value="draft">Draft</option>
                <option value="menunggu_approval">Menunggu Approval</option>
                <option value="disetujui">Disetujui</option>
                <option value="berjalan">Berjalan</option>
                <option value="selesai">Selesai</option>
                <option value="ditolak">Ditolak</option>
              </select>
            </div>

            {loading ? (
              <div className="py-10 text-center text-sm text-muted">Memuat kontrak subkon...</div>
            ) : rows.length === 0 ? (
              <div className="py-10 text-center text-sm text-muted">
                Belum ada kontrak subkon. Klik &ldquo;Kontrak Subkon Baru&rdquo; untuk membuat SPK.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted">
                    <tr>
                      <th className="py-2.5 pr-3">Nomor SPK</th>
                      <th className="py-2.5 pr-3">Proyek</th>
                      <th className="py-2.5 pr-3">Subkontraktor</th>
                      <th className="py-2.5 pr-3">Judul Pekerjaan</th>
                      <th className="py-2.5 pr-3 text-right">Nilai Efektif</th>
                      <th className="py-2.5 pr-3">Periode</th>
                      <th className="py-2.5 pr-3">Status</th>
                      <th className="py-2.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {rows.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 pr-3 font-medium text-primary">{r.nomor}</td>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-ink">{r.projectNama}</div>
                          <div className="text-xs text-muted">{r.projectKode}</div>
                        </td>
                        <td className="py-2.5 pr-3">{r.vendorNama}</td>
                        <td className="py-2.5 pr-3">{r.judul}</td>
                        <td className="py-2.5 pr-3 text-right font-medium tabular-nums">
                          {formatRupiah(Number(r.nilaiKontrakEfektif))}
                        </td>
                        <td className="py-2.5 pr-3 text-xs text-muted">
                          {formatTanggal(r.tanggalMulai)} – {formatTanggal(r.tanggalSelesai)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge variant={STATUS_BADGE[r.status] ?? 'muted'}>{r.status}</Badge>
                        </td>
                        <td className="py-2.5 text-right">
                          <Button size="sm" variant="outline" onClick={() => loadDetail(r.id)}>
                            Detail
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {total > 15 && (
              <div className="mt-4 flex items-center justify-between text-xs text-muted">
                <span>
                  Halaman {page} dari {Math.ceil(total / 15)} ({total} data)
                </span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    Sebelumnya
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page * 15 >= total}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Berikutnya
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="jaminan" className="space-y-4">
          <Card className="p-4">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-ink">Daftar Jaminan Kontrak Subkon</h2>
                <p className="text-xs text-muted">
                  Pemantauan masa berlaku bank garansi / surety bond (uang muka, pelaksanaan, pemeliharaan).
                </p>
              </div>
              <Button
                size="sm"
                onClick={() => {
                  setGContractId(rows[0]?.id ?? '')
                  setGuaranteeOpen(true)
                }}
              >
                <Plus className="mr-1.5 h-4 w-4" /> Tambah Jaminan
              </Button>
            </div>

            {allGuarantees.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted">
                Belum ada data jaminan kontrak subkon.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted">
                    <tr>
                      <th className="py-2 pr-3">Kontrak</th>
                      <th className="py-2 pr-3">Jenis</th>
                      <th className="py-2 pr-3">Nomor Jaminan</th>
                      <th className="py-2 pr-3">Penerbit</th>
                      <th className="py-2 pr-3 text-right">Nilai</th>
                      <th className="py-2 pr-3">Berlaku Sampai</th>
                      <th className="py-2 pr-3">Peringatan</th>
                      <th className="py-2 pr-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {allGuarantees.map((g) => (
                      <tr key={g.id}>
                        <td className="py-2.5 pr-3 font-medium text-primary">{g.contractNomor}</td>
                        <td className="py-2.5 pr-3 capitalize">{g.jenis.replace('_', ' ')}</td>
                        <td className="py-2.5 pr-3">{g.nomor}</td>
                        <td className="py-2.5 pr-3">{g.penerbit}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums">{formatRupiah(Number(g.nilai))}</td>
                        <td className="py-2.5 pr-3">{formatTanggal(g.berlakuSampai)}</td>
                        <td className="py-2.5 pr-3">
                          {g.alert === 'expired' ? (
                            <Badge variant="danger">Kedaluwarsa</Badge>
                          ) : g.alert === 'expiring_soon' ? (
                            <Badge variant="warning">{g.daysRemaining} hari lagi</Badge>
                          ) : (
                            <Badge variant="success">Aman</Badge>
                          )}
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge variant="muted">{g.status}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="opname">
          <Card className="p-6 text-sm text-muted">
            Menu <strong>Opname Progres Subkon</strong> disiapkan pada Tahap 2 (pengukuran volume kumulatif, approval berjenjang QS → Site Manager → Manajer Proyek).
          </Card>
        </TabsContent>
        <TabsContent value="termin">
          <Card className="p-6 text-sm text-muted">
            Menu <strong>Termin / Sertifikat Pembayaran Subkon</strong> disiapkan pada Tahap 2 (pemotongan uang muka proporsional, retensi, PPh/PPN, dan sinkronisasi AP &amp; Outbox Jurnal).
          </Card>
        </TabsContent>
        <TabsContent value="retensi">
          <Card className="p-6 text-sm text-muted">
            Menu <strong>Retensi, Denda Keterlambatan, &amp; Free Issue Material</strong> disiapkan pada Tahap 3.
          </Card>
        </TabsContent>
      </Tabs>

      {/* Dialog Detail Kontrak */}
      <Dialog open={Boolean(selectedId)} onOpenChange={(o) => !o && setSelectedId(null)}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {detail?.contract.nomor ?? 'Detail Kontrak Subkon'} — {detail?.contract.judul ?? ''}
            </DialogTitle>
            <DialogDescription>
              Nilai kontrak efektif dihitung otomatis dari kontrak awal + addendum disetujui. Tarif pajak perlu divalidasi akuntan/konsultan pajak.
            </DialogDescription>
          </DialogHeader>

          {detailLoading || !detail ? (
            <div className="py-8 text-center text-sm text-muted">Memuat detail kontrak...</div>
          ) : (
            <Tabs defaultValue="ringkasan" className="space-y-4">
              <TabsList>
                <TabsTrigger value="ringkasan">Ringkasan &amp; Item</TabsTrigger>
                <TabsTrigger value="budget">Budget Control</TabsTrigger>
                <TabsTrigger value="jaminan">Jaminan ({detail.guarantees.length})</TabsTrigger>
                <TabsTrigger value="lampiran">Lampiran</TabsTrigger>
                <TabsTrigger value="riwayat">Riwayat</TabsTrigger>
              </TabsList>

              <TabsContent value="ringkasan" className="space-y-4">
                <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-slate-50/60 p-3 text-sm sm:grid-cols-3">
                  <div>
                    <div className="text-xs text-muted">Proyek</div>
                    <div className="font-medium">{detail.contract.projectNama}</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted">Subkontraktor</div>
                    <div className="font-medium">{detail.contract.vendorNama}</div>
                  </div>
                  <div>
                    <div className="text-xs text-muted">Status</div>
                    <Badge variant={STATUS_BADGE[detail.contract.status] ?? 'muted'}>
                      {detail.contract.status}
                    </Badge>
                  </div>
                  <div>
                    <div className="text-xs text-muted">Nilai Kontrak Efektif</div>
                    <div className="font-semibold text-primary">
                      {formatRupiah(Number(detail.contract.nilaiKontrakEfektif))}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted">Uang Muka / Retensi</div>
                    <div>
                      {Number(detail.contract.uangMukaPct)}% / {Number(detail.contract.retensiPct)}%
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-muted">PPN / PPh (Konfigurasi)</div>
                    <div>
                      {Number(detail.contract.ppnRatePct)}% / {Number(detail.contract.pphRatePct)}%
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-slate-50 text-muted">
                      <tr>
                        <th className="p-2">Kode</th>
                        <th className="p-2">Uraian Pekerjaan</th>
                        <th className="p-2">Satuan</th>
                        <th className="p-2 text-right">Volume Efektif</th>
                        <th className="p-2 text-right">Harga Satuan</th>
                        <th className="p-2 text-right">Subtotal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {detail.items.map((it) => (
                        <tr key={it.id}>
                          <td className="p-2">{it.kode || '-'}</td>
                          <td className="p-2 font-medium">{it.uraian}</td>
                          <td className="p-2">{it.satuan}</td>
                          <td className="p-2 text-right tabular-nums">{Number(it.volumeEfektif)}</td>
                          <td className="p-2 text-right tabular-nums">{formatRupiah(Number(it.hargaSatuan))}</td>
                          <td className="p-2 text-right font-medium tabular-nums">
                            {formatRupiah(Number(it.subtotalEfektif))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-wrap gap-2 pt-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      window.open(`/api/tenant/subcon/contracts/${detail.contract.id}/export`, '_blank')
                    }
                  >
                    <Printer className="mr-1.5 h-4 w-4" /> Cetak PDF Berkop
                  </Button>

                  {['draft', 'ditolak'].includes(detail.contract.status) && (
                    <Button
                      size="sm"
                      onClick={() =>
                        handleContractAction(
                          detail.contract.id,
                          { action: 'submit', version: detail.contract.version },
                          'Kontrak diajukan untuk approval.',
                        )
                      }
                    >
                      <Send className="mr-1.5 h-4 w-4" /> Ajukan Approval
                    </Button>
                  )}

                  {detail.contract.status === 'menunggu_approval' && (
                    <>
                      <Button
                        size="sm"
                        onClick={() =>
                          handleContractAction(
                            detail.contract.id,
                            { action: 'approve' },
                            'Kontrak subkon disetujui dan dikunci.',
                          )
                        }
                      >
                        <CheckCircle2 className="mr-1.5 h-4 w-4" /> Setujui
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() =>
                          handleContractAction(
                            detail.contract.id,
                            { action: 'reject', comment: 'Perlu revisi ruang lingkup/harga' },
                            'Kontrak ditolak.',
                          )
                        }
                      >
                        <XCircle className="mr-1.5 h-4 w-4" /> Tolak
                      </Button>
                    </>
                  )}

                  {detail.contract.status === 'disetujui' && (
                    <Button
                      size="sm"
                      onClick={() =>
                        handleContractAction(
                          detail.contract.id,
                          { action: 'activate' },
                          'Kontrak diaktifkan ke status berjalan.',
                        )
                      }
                    >
                      <ShieldCheck className="mr-1.5 h-4 w-4" /> Mulai Pelaksanaan
                    </Button>
                  )}
                </div>
              </TabsContent>

              <TabsContent value="budget" className="space-y-3">
                {!detail.budgetEvaluation.allowed && (
                  <div className="flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      <div>
                        <div className="font-semibold">Melebihi Budget RAB</div>
                        <div>{detail.budgetEvaluation.blockedReason}</div>
                      </div>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => setBexOpen(true)}>
                      Ajukan Pengecualian
                    </Button>
                  </div>
                )}

                {detail.budgetEvaluation.evaluations.length === 0 ? (
                  <div className="py-6 text-center text-xs text-muted">
                    Item kontrak belum dipetakan ke item RAB, atau proyek belum memiliki RAB disetujui.
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border bg-slate-50 text-muted">
                        <tr>
                          <th className="p-2">Item RAB</th>
                          <th className="p-2 text-right">Budget</th>
                          <th className="p-2 text-right">Committed</th>
                          <th className="p-2 text-right">Kontrak Ini</th>
                          <th className="p-2 text-right">Sisa Setelah</th>
                          <th className="p-2 text-right">Pemakaian</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {detail.budgetEvaluation.evaluations.map((ev) => (
                          <tr key={ev.key}>
                            <td className="p-2 font-medium">{ev.label}</td>
                            <td className="p-2 text-right tabular-nums">{formatRupiah(Number(ev.budget))}</td>
                            <td className="p-2 text-right tabular-nums">{formatRupiah(Number(ev.committed))}</td>
                            <td className="p-2 text-right tabular-nums">{formatRupiah(Number(ev.requested))}</td>
                            <td className="p-2 text-right tabular-nums">{formatRupiah(Number(ev.sisaSetelah))}</td>
                            <td className="p-2 text-right">
                              <Badge variant={ev.isExceeded ? 'danger' : 'success'}>
                                {ev.usedPercent}%
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="jaminan" className="space-y-3">
                <div className="flex justify-end">
                  <Button
                    size="sm"
                    onClick={() => {
                      setGContractId(detail.contract.id)
                      setGuaranteeOpen(true)
                    }}
                  >
                    <Plus className="mr-1.5 h-4 w-4" /> Tambah Jaminan
                  </Button>
                </div>
                {detail.guarantees.length === 0 ? (
                  <div className="py-6 text-center text-xs text-muted">
                    Belum ada jaminan untuk kontrak ini.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {detail.guarantees.map((g) => (
                      <div
                        key={g.id}
                        className="flex items-center justify-between rounded-lg border border-border p-3 text-xs"
                      >
                        <div>
                          <div className="font-semibold">
                            {g.jenis.replace('_', ' ').toUpperCase()} — {g.nomor}
                          </div>
                          <div className="text-muted">
                            {g.penerbit} | Berlaku s/d {formatTanggal(g.berlakuSampai)}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-semibold tabular-nums">{formatRupiah(Number(g.nilai))}</div>
                          <Badge
                            variant={
                              g.alert === 'expired'
                                ? 'danger'
                                : g.alert === 'expiring_soon'
                                  ? 'warning'
                                  : 'success'
                            }
                          >
                            {g.status}
                          </Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </TabsContent>

              <TabsContent value="lampiran">
                <AttachmentPanel entityType="subcon_contract" entityId={detail.contract.id} />
              </TabsContent>

              <TabsContent value="riwayat">
                <AuditHistoryTab tableName="subcon_contracts" recordId={detail.contract.id} />
              </TabsContent>
            </Tabs>
          )}
        </DialogContent>
      </Dialog>

      {/* Dialog Buat Kontrak Baru */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Buat Kontrak Subkon (SPK)</DialogTitle>
            <DialogDescription>
              Petakan item pekerjaan ke RAB/WBS untuk Budget Control otomatis. Tarif PPN &amp; PPh diambil dari Master Pajak (perlu divalidasi akuntan/konsultan pajak).
            </DialogDescription>
          </DialogHeader>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium">Proyek</label>
              <select
                value={formProjectId}
                onChange={(e) => setFormProjectId(e.target.value)}
                className="h-9 w-full rounded-md border border-border bg-white px-2.5 text-sm"
              >
                <option value="">-- Pilih Proyek --</option>
                {meta?.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.kode} - {p.nama}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Subkontraktor</label>
              <select
                value={formVendorId}
                onChange={(e) => setFormVendorId(e.target.value)}
                className="h-9 w-full rounded-md border border-border bg-white px-2.5 text-sm"
              >
                <option value="">-- Pilih Subkontraktor --</option>
                {meta?.vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.kode} - {v.nama} ({v.kategori})
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium">Judul Pekerjaan</label>
              <Input
                value={formJudul}
                onChange={(e) => setFormJudul(e.target.value)}
                placeholder="Misal: Pekerjaan Struktur Beton & Pembesian Lantai 1-3"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Jenis Kontrak</label>
              <select
                value={formJenis}
                onChange={(e) => setFormJenis(e.target.value as 'unit_price' | 'lump_sum')}
                className="h-9 w-full rounded-md border border-border bg-white px-2.5 text-sm"
              >
                <option value="unit_price">Unit Price</option>
                <option value="lump_sum">Lump Sum</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium">Mulai</label>
                <Input type="date" value={formStart} onChange={(e) => setFormStart(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Selesai</label>
                <Input type="date" value={formEnd} onChange={(e) => setFormEnd(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium">Uang Muka (%)</label>
                <Input value={formDpPct} onChange={(e) => setFormDpPct(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Retensi (%)</label>
                <Input value={formRetensiPct} onChange={(e) => setFormRetensiPct(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Pemeliharaan (hr)</label>
                <Input value={formPemeliharaan} onChange={(e) => setFormPemeliharaan(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium">PPN (Konfigurasi)</label>
                <select
                  value={formPpnId}
                  onChange={(e) => setFormPpnId(e.target.value)}
                  className="h-9 w-full rounded-md border border-border bg-white px-2 text-xs"
                >
                  <option value="">Tanpa PPN</option>
                  {ppnTaxes.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.nama} ({Number(t.ratePercent)}%)
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">PPh Jasa Konstruksi</label>
                <select
                  value={formPphId}
                  onChange={(e) => setFormPphId(e.target.value)}
                  className="h-9 w-full rounded-md border border-border bg-white px-2 text-xs"
                >
                  <option value="">Tanpa PPh</option>
                  {pphTaxes.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.nama} ({Number(t.ratePercent)}%)
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <div className="space-y-2 pt-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase text-muted">Item Pekerjaan</span>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setFormItems((prev) => [
                    ...prev,
                    {
                      rabItemId: '',
                      wbsItemId: '',
                      kode: `SUB-0${prev.length + 1}`,
                      uraian: '',
                      satuan: 'ls',
                      volumeAwal: '1',
                      hargaSatuan: '0',
                    },
                  ])
                }
              >
                <Plus className="mr-1 h-3.5 w-3.5" /> Tambah Item
              </Button>
            </div>
            {formItems.map((it, idx) => (
              <div
                key={idx}
                className="grid grid-cols-12 items-center gap-2 rounded-md border border-border p-2"
              >
                <Input
                  className="col-span-2 h-8 text-xs"
                  placeholder="Kode"
                  value={it.kode}
                  onChange={(e) => {
                    const v = e.target.value
                    setFormItems((p) => p.map((x, i) => (i === idx ? { ...x, kode: v } : x)))
                  }}
                />
                <Input
                  className="col-span-3 h-8 text-xs"
                  placeholder="Uraian pekerjaan"
                  value={it.uraian}
                  onChange={(e) => {
                    const v = e.target.value
                    setFormItems((p) => p.map((x, i) => (i === idx ? { ...x, uraian: v } : x)))
                  }}
                />
                <select
                  className="col-span-2 h-8 rounded border border-border bg-white px-1 text-xs"
                  value={it.rabItemId}
                  onChange={(e) => {
                    const v = e.target.value
                    setFormItems((p) => p.map((x, i) => (i === idx ? { ...x, rabItemId: v } : x)))
                  }}
                >
                  <option value="">Item RAB (opsional)</option>
                  {projectRabItems.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.kode} - {r.uraian}
                    </option>
                  ))}
                </select>
                <Input
                  className="col-span-1 h-8 text-xs"
                  placeholder="Sat"
                  value={it.satuan}
                  onChange={(e) => {
                    const v = e.target.value
                    setFormItems((p) => p.map((x, i) => (i === idx ? { ...x, satuan: v } : x)))
                  }}
                />
                <Input
                  className="col-span-1 h-8 text-xs"
                  placeholder="Vol"
                  value={it.volumeAwal}
                  onChange={(e) => {
                    const v = e.target.value
                    setFormItems((p) => p.map((x, i) => (i === idx ? { ...x, volumeAwal: v } : x)))
                  }}
                />
                <Input
                  className="col-span-2 h-8 text-xs"
                  placeholder="Harga"
                  value={it.hargaSatuan}
                  onChange={(e) => {
                    const v = e.target.value
                    setFormItems((p) => p.map((x, i) => (i === idx ? { ...x, hargaSatuan: v } : x)))
                  }}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  className="col-span-1 h-8 px-1"
                  disabled={formItems.length <= 1}
                  onClick={() => setFormItems((p) => p.filter((_, i) => i !== idx))}
                >
                  <Trash2 className="h-3.5 w-3.5 text-red-500" />
                </Button>
                {projectWbsItems.length > 0 && (
                  <select
                    className="col-span-12 h-7 rounded border border-border bg-slate-50 px-2 text-xs"
                    value={it.wbsItemId}
                    onChange={(e) => {
                      const v = e.target.value
                      setFormItems((p) => p.map((x, i) => (i === idx ? { ...x, wbsItemId: v } : x)))
                    }}
                  >
                    <option value="">WBS (opsional)</option>
                    {projectWbsItems.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.kode} - {w.nama}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            ))}
          </div>

          <DialogFooter>
            <Button variant="outline" disabled={saving} onClick={() => handleCreate(false)}>
              <FileText className="mr-1.5 h-4 w-4" /> Simpan Draft
            </Button>
            <Button disabled={saving} onClick={() => handleCreate(true)}>
              <Send className="mr-1.5 h-4 w-4" /> Simpan &amp; Ajukan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Tambah Jaminan */}
      <Dialog open={guaranteeOpen} onOpenChange={setGuaranteeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tambah Jaminan Kontrak</DialogTitle>
            <DialogDescription>
              Catat bank garansi / surety bond uang muka, pelaksanaan, atau pemeliharaan.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div>
              <label className="mb-1 block text-xs font-medium">Kontrak Subkon</label>
              <select
                value={gContractId}
                onChange={(e) => setGContractId(e.target.value)}
                className="h-9 w-full rounded-md border border-border bg-white px-2.5 text-sm"
              >
                <option value="">-- Pilih Kontrak --</option>
                {rows.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nomor} - {r.judul}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium">Jenis Jaminan</label>
                <select
                  value={gJenis}
                  onChange={(e) => setGJenis(e.target.value as typeof gJenis)}
                  className="h-9 w-full rounded-md border border-border bg-white px-2 text-sm"
                >
                  <option value="uang_muka">Uang Muka</option>
                  <option value="pelaksanaan">Pelaksanaan</option>
                  <option value="pemeliharaan">Pemeliharaan</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Nomor Jaminan</label>
                <Input value={gNomor} onChange={(e) => setGNomor(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium">Penerbit (Bank/Asuransi)</label>
                <Input value={gPenerbit} onChange={(e) => setGPenerbit(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Nilai Jaminan (Rp)</label>
                <Input value={gNilai} onChange={(e) => setGNilai(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium">Tanggal Terbit</label>
                <Input type="date" value={gTerbit} onChange={(e) => setGTerbit(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Berlaku Sampai</label>
                <Input type="date" value={gBerlaku} onChange={(e) => setGBerlaku(e.target.value)} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button onClick={handleCreateGuarantee}>Simpan Jaminan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Pengecualian Budget */}
      <Dialog open={bexOpen} onOpenChange={setBexOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ajukan Pengecualian Budget</DialogTitle>
            <DialogDescription>
              Jelaskan alasan mengapa nilai kontrak subkon melebihi sisa budget item RAB.
            </DialogDescription>
          </DialogHeader>
          <Input
            placeholder="Alasan teknis / eskalasi harga..."
            value={bexReason}
            onChange={(e) => setBexReason(e.target.value)}
          />
          <DialogFooter>
            <Button
              onClick={async () => {
                if (!detail) return
                await handleContractAction(
                  detail.contract.id,
                  { action: 'request_budget_exception', alasan: bexReason },
                  'Permohonan pengecualian budget berhasil diajukan.',
                )
                setBexOpen(false)
                setBexReason('')
              }}
            >
              Ajukan Pengecualian
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
