'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  AlertTriangle,
  Award,
  Ban,
  FileCheck2,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  UsersRound,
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
import { formatTanggal } from '@/lib/format'

interface VendorRow {
  id: string
  kode: string
  nama: string
  kategori: string
  npwp: string | null
  alamat: string | null
  picNama: string | null
  picTelepon: string | null
  picEmail: string | null
  bankName: string | null
  bankAccount: string | null
  terminBayarHari: number
  status: 'calon' | 'terverifikasi' | 'aktif' | 'ditangguhkan' | 'blacklist'
  blacklistReason: string | null
  version: number
  totalLegalDocs: number
  expiredDocsCount: number
  expiringDocsCount: number
  avgScore: number | null
  evalCount: number
}

interface LegalDocRow {
  id: string
  docType: string
  docNumber: string
  issuedAt: string | null
  expiresAt: string | null
  catatan: string | null
  legalStatus: 'berlaku' | 'segera_berakhir' | 'kedaluwarsa' | 'tanpa_batas'
  daysRemaining: number | null
}

interface EvaluationRow {
  id: string
  periodeLabel: string
  poNumber: string | null
  skorKualitas: string
  skorHarga: string
  skorKetepatan: string
  skorPelayanan: string
  skorTotal: string
  catatan: string | null
  evaluatedByEmail: string
  createdAt: string
}

interface VendorDetailPayload {
  vendor: VendorRow
  legalDocs: LegalDocRow[]
  evaluations: EvaluationRow[]
  scorecard: {
    count: number
    avgTotal: number
    avgKualitas: number
    avgHarga: number
    avgKetepatan: number
    avgPelayanan: number
  } | null
}

const STATUS_BADGE: Record<
  VendorRow['status'],
  { label: string; variant: 'default' | 'success' | 'warning' | 'danger' }
> = {
  calon: { label: 'Calon', variant: 'default' },
  terverifikasi: { label: 'Terverifikasi', variant: 'success' },
  aktif: { label: 'Aktif', variant: 'success' },
  ditangguhkan: { label: 'Ditangguhkan', variant: 'warning' },
  blacklist: { label: 'Blacklist', variant: 'danger' },
}

export function VendorManagementView({
  defaultMode = 'database',
}: {
  defaultMode?: 'database' | 'evaluasi'
}) {
  const router = useRouter()
  const searchParams = useSearchParams()

  const [q, setQ] = useState(searchParams.get('q') ?? '')
  const [kategori, setKategori] = useState(searchParams.get('kategori') ?? '')
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') ?? '')
  const [page, setPage] = useState(Number(searchParams.get('page') ?? '1') || 1)

  const [items, setItems] = useState<VendorRow[]>([])
  const [kpis, setKpis] = useState({
    totalVendors: 0,
    activeVendors: 0,
    blacklistCount: 0,
    expiringDocsCount: 0,
  })
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(true)

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<VendorDetailPayload | null>(null)

  const [createOpen, setCreateOpen] = useState(false)
  const [newNama, setNewNama] = useState('')
  const [newKategori, setNewKategori] = useState<'Material' | 'Subkontraktor' | 'Sewa Alat' | 'Jasa'>('Material')
  const [newNpwp, setNewNpwp] = useState('')
  const [newAlamat, setNewAlamat] = useState('')
  const [newPicNama, setNewPicNama] = useState('')
  const [newPicTelp, setNewPicTelp] = useState('')
  const [newBankName, setNewBankName] = useState('')
  const [newBankAcc, setNewBankAcc] = useState('')
  const [newTermin, setNewTermin] = useState('30')
  const [newStatus, setNewStatus] = useState<VendorRow['status']>('aktif')

  const [blacklistOpen, setBlacklistOpen] = useState(false)
  const [blacklistReason, setBlacklistReason] = useState('')

  const [docType, setDocType] = useState('NIB')
  const [docNumber, setDocNumber] = useState('')
  const [docExpiresAt, setDocExpiresAt] = useState('')

  const [evalPeriode, setEvalPeriode] = useState('2026-Q4')
  const [evalPo, setEvalPo] = useState('')
  const [evalKualitas, setEvalKualitas] = useState('85')
  const [evalHarga, setEvalHarga] = useState('80')
  const [evalKetepatan, setEvalKetepatan] = useState('90')
  const [evalPelayanan, setEvalPelayanan] = useState('85')
  const [evalCatatan, setEvalCatatan] = useState('')

  const loadList = useCallback(async () => {
    setLoading(true)
    const params = new URLSearchParams()
    if (q) params.set('q', q)
    if (kategori) params.set('kategori', kategori)
    if (statusFilter) params.set('status', statusFilter)
    params.set('page', String(page))
    router.replace(`?${params.toString()}`, { scroll: false })

    const res = await fetch(`/api/tenant/vendors?${params.toString()}`)
    if (res.ok) {
      const json = await res.json()
      setItems(json.items ?? [])
      setKpis(json.kpis ?? { totalVendors: 0, activeVendors: 0, blacklistCount: 0, expiringDocsCount: 0 })
      setTotalPages(json.pagination?.totalPages ?? 1)
    }
    setLoading(false)
  }, [q, kategori, statusFilter, page, router])

  const loadDetail = useCallback(async (id: string) => {
    const res = await fetch(`/api/tenant/vendors/${id}`)
    if (res.ok) {
      setDetail(await res.json())
    }
  }, [])

  useEffect(() => {
    void loadList()
  }, [loadList])

  useEffect(() => {
    if (selectedId) {
      void loadDetail(selectedId)
    } else {
      setDetail(null)
    }
  }, [selectedId, loadDetail])

  async function handleCreateVendor(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/vendors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nama: newNama,
        kategori: newKategori,
        npwp: newNpwp || null,
        alamat: newAlamat || null,
        picNama: newPicNama || null,
        picTelepon: newPicTelp || null,
        bankName: newBankName || null,
        bankAccount: newBankAcc || null,
        terminBayarHari: Number(newTermin) || 30,
        status: newStatus,
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal mendaftarkan vendor.')
      return
    }
    toast.success('Vendor berhasil didaftarkan.')
    setCreateOpen(false)
    setNewNama('')
    setNewNpwp('')
    setNewAlamat('')
    setNewPicNama('')
    setNewPicTelp('')
    await loadList()
    if (json.item?.id) setSelectedId(json.item.id)
  }

  async function handleStatusChange(nextStatus: VendorRow['status'], reason?: string) {
    if (!detail) return
    const res = await fetch(`/api/tenant/vendors/${detail.vendor.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: detail.vendor.version,
        status: nextStatus,
        blacklistReason: reason ?? null,
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal memperbarui status vendor.')
      return
    }
    toast.success(`Status vendor diperbarui menjadi ${nextStatus}.`)
    setBlacklistOpen(false)
    setBlacklistReason('')
    await loadDetail(detail.vendor.id)
    await loadList()
  }

  async function handleAddLegalDoc(e: React.FormEvent) {
    e.preventDefault()
    if (!detail) return
    const res = await fetch(`/api/tenant/vendors/${detail.vendor.id}/legal-docs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        docType,
        docNumber,
        expiresAt: docExpiresAt || null,
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal menambahkan dokumen legal.')
      return
    }
    toast.success('Dokumen legal ditambahkan.')
    setDocNumber('')
    setDocExpiresAt('')
    await loadDetail(detail.vendor.id)
    await loadList()
  }

  async function handleDeleteLegalDoc(docId: string) {
    if (!detail) return
    const res = await fetch(`/api/tenant/vendors/${detail.vendor.id}/legal-docs?docId=${docId}`, {
      method: 'DELETE',
    })
    if (res.ok) {
      toast.success('Dokumen legal dihapus.')
      await loadDetail(detail.vendor.id)
      await loadList()
    }
  }

  async function handleAddEvaluation(e: React.FormEvent) {
    e.preventDefault()
    if (!detail) return
    const res = await fetch(`/api/tenant/vendors/${detail.vendor.id}/evaluations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        periodeLabel: evalPeriode,
        poNumber: evalPo || null,
        skorKualitas: Number(evalKualitas),
        skorHarga: Number(evalHarga),
        skorKetepatan: Number(evalKetepatan),
        skorPelayanan: Number(evalPelayanan),
        catatan: evalCatatan || null,
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal menyimpan penilaian vendor.')
      return
    }
    toast.success(`Penilaian tersimpan (Skor Total: ${json.item?.skorTotal}).`)
    setEvalPo('')
    setEvalCatatan('')
    await loadDetail(detail.vendor.id)
    await loadList()
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-ink">
            Vendor Management System
          </h1>
          <p className="mt-1 text-sm text-muted">
            Registrasi vendor, validasi dokumen legal, status blacklist, dan scorecard kinerja.
          </p>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          Daftarkan Vendor
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Total Vendor" value={kpis.totalVendors} iconName="UsersRound" />
        <KpiCard label="Vendor Aktif / Terverifikasi" value={kpis.activeVendors} iconName="CheckCircle2" />
        <KpiCard label="Dokumen Segera Habis / Expired" value={kpis.expiringDocsCount} iconName="AlertTriangle" />
        <KpiCard label="Vendor Blacklist" value={kpis.blacklistCount} iconName="Ban" />
      </div>

      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-muted" />
            <Input
              className="pl-9"
              placeholder="Cari kode, nama vendor, atau PIC…"
              value={q}
              onChange={(e) => {
                setQ(e.target.value)
                setPage(1)
              }}
            />
          </div>
          <select
            className="h-9 rounded-md border border-border bg-card px-3 text-sm text-ink"
            value={kategori}
            onChange={(e) => {
              setKategori(e.target.value)
              setPage(1)
            }}
          >
            <option value="">Semua Kategori</option>
            <option value="Material">Material</option>
            <option value="Subkontraktor">Subkontraktor</option>
            <option value="Sewa Alat">Sewa Alat</option>
            <option value="Jasa">Jasa</option>
          </select>
          <select
            className="h-9 rounded-md border border-border bg-card px-3 text-sm text-ink"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value)
              setPage(1)
            }}
          >
            <option value="">Semua Status</option>
            <option value="calon">Calon</option>
            <option value="terverifikasi">Terverifikasi</option>
            <option value="aktif">Aktif</option>
            <option value="ditangguhkan">Ditangguhkan</option>
            <option value="blacklist">Blacklist</option>
          </select>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs uppercase text-muted">
                <th className="py-2.5 pr-3">Kode</th>
                <th className="py-2.5 pr-3">Nama Vendor</th>
                <th className="py-2.5 pr-3">Kategori</th>
                <th className="py-2.5 pr-3">Termin</th>
                <th className="py-2.5 pr-3">Dokumen Legal</th>
                <th className="py-2.5 pr-3">Skor Rata-rata</th>
                <th className="py-2.5 pr-3">Status</th>
                <th className="py-2.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-muted">
                    Memuat data vendor…
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-muted">
                    <UsersRound className="mx-auto mb-2 h-8 w-8 text-muted/60" />
                    Belum ada vendor terdaftar. Klik &ldquo;Daftarkan Vendor&rdquo; untuk memulai.
                  </td>
                </tr>
              ) : (
                items.map((v) => {
                  const badge = STATUS_BADGE[v.status] ?? STATUS_BADGE.aktif
                  return (
                    <tr
                      key={v.id}
                      className={selectedId === v.id ? 'bg-tint/40' : 'hover:bg-tint/20'}
                    >
                      <td className="py-2.5 pr-3 font-mono text-xs font-semibold text-accent">
                        {v.kode}
                      </td>
                      <td className="py-2.5 pr-3 font-medium text-ink">
                        <div>{v.nama}</div>
                        {v.picNama && (
                          <div className="text-xs text-muted">
                            PIC: {v.picNama} {v.picTelepon ? `(${v.picTelepon})` : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-muted">{v.kategori}</td>
                      <td className="py-2.5 pr-3 text-muted">{v.terminBayarHari} hari</td>
                      <td className="py-2.5 pr-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs text-muted">{v.totalLegalDocs} dok</span>
                          {v.expiredDocsCount > 0 && (
                            <Badge variant="danger">{v.expiredDocsCount} Kedaluwarsa</Badge>
                          )}
                          {v.expiringDocsCount > 0 && (
                            <Badge variant="warning">{v.expiringDocsCount} Segera Habis</Badge>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3">
                        {v.avgScore !== null ? (
                          <span className="font-semibold text-ink">
                            {v.avgScore} <span className="text-xs text-muted">({v.evalCount}x)</span>
                          </span>
                        ) : (
                          <span className="text-xs text-muted">Belum dinilai</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge variant={badge.variant}>{badge.label}</Badge>
                      </td>
                      <td className="py-2.5 text-right">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setSelectedId(v.id === selectedId ? null : v.id)}
                        >
                          {selectedId === v.id ? 'Tutup' : 'Kelola'}
                        </Button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div className="mt-4 flex items-center justify-between text-xs text-muted">
            <span>
              Halaman {page} dari {totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Sebelumnya
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Berikutnya
              </Button>
            </div>
          </div>
        )}
      </Card>

      {detail && (
        <Card className="p-5">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-4 border-b border-border pb-4">
            <div>
              <p className="font-mono text-xs font-semibold text-accent">{detail.vendor.kode}</p>
              <h2 className="text-lg font-bold text-ink">{detail.vendor.nama}</h2>
              <p className="text-xs text-muted">
                {detail.vendor.kategori} · NPWP: {detail.vendor.npwp || '-'} · Bank:{' '}
                {detail.vendor.bankName || '-'} {detail.vendor.bankAccount || ''}
              </p>
              {detail.vendor.status === 'blacklist' && detail.vendor.blacklistReason && (
                <p className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-red-600">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Alasan Blacklist: {detail.vendor.blacklistReason}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {detail.vendor.status !== 'aktif' && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleStatusChange('aktif')}
                >
                  Aktifkan Vendor
                </Button>
              )}
              {detail.vendor.status !== 'blacklist' && (
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => setBlacklistOpen(true)}
                >
                  <Ban className="h-3.5 w-3.5" />
                  Blacklist
                </Button>
              )}
            </div>
          </div>

          <Tabs defaultValue={defaultMode === 'evaluasi' ? 'evaluasi' : 'legal'}>
            <TabsList>
              <TabsTrigger value="legal">
                Dokumen Legal ({detail.legalDocs.length})
              </TabsTrigger>
              <TabsTrigger value="evaluasi">
                Scorecard &amp; Penilaian ({detail.evaluations.length})
              </TabsTrigger>
              <TabsTrigger value="lampiran">Lampiran</TabsTrigger>
              <TabsTrigger value="riwayat">Riwayat Audit</TabsTrigger>
            </TabsList>

            <TabsContent value="legal" className="space-y-4 pt-3">
              <form onSubmit={handleAddLegalDoc} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                <select
                  className="h-9 rounded-md border border-border bg-card px-3 text-sm text-ink"
                  value={docType}
                  onChange={(e) => setDocType(e.target.value)}
                >
                  <option value="NIB">NIB</option>
                  <option value="SIUP">SIUP / Izin Usaha</option>
                  <option value="SBU">SBU Konstruksi</option>
                  <option value="NPWP">NPWP</option>
                  <option value="AKTA">Akta Pendirian</option>
                  <option value="SERTIFIKAT">Sertifikat</option>
                  <option value="LAINNYA">Lainnya</option>
                </select>
                <Input
                  placeholder="Nomor Dokumen"
                  value={docNumber}
                  onChange={(e) => setDocNumber(e.target.value)}
                  required
                />
                <Input
                  type="date"
                  value={docExpiresAt}
                  onChange={(e) => setDocExpiresAt(e.target.value)}
                  title="Tanggal Kedaluwarsa"
                />
                <Button type="submit" size="sm">
                  <FileCheck2 className="h-4 w-4" />
                  Tambah Dokumen
                </Button>
              </form>

              <div className="space-y-2">
                {detail.legalDocs.length === 0 ? (
                  <p className="text-sm text-muted">Belum ada dokumen legal tercatat.</p>
                ) : (
                  detail.legalDocs.map((doc) => (
                    <div
                      key={doc.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"
                    >
                      <div>
                        <span className="font-semibold text-ink">{doc.docType}</span>{' '}
                        <span className="font-mono text-xs text-muted">{doc.docNumber}</span>
                        <div className="text-xs text-muted">
                          Berlaku s/d: {doc.expiresAt ? formatTanggal(doc.expiresAt) : 'Tanpa batas'}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {doc.legalStatus === 'kedaluwarsa' && (
                          <Badge variant="danger">Kedaluwarsa</Badge>
                        )}
                        {doc.legalStatus === 'segera_berakhir' && (
                          <Badge variant="warning">
                            <AlertTriangle className="mr-1 h-3 w-3" />
                            {doc.daysRemaining} hari lagi
                          </Badge>
                        )}
                        {doc.legalStatus === 'berlaku' && <Badge variant="success">Berlaku</Badge>}
                        {doc.legalStatus === 'tanpa_batas' && <Badge>Permanen</Badge>}
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDeleteLegalDoc(doc.id)}
                        >
                          <Trash2 className="h-4 w-4 text-red-500" />
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </TabsContent>

            <TabsContent value="evaluasi" className="space-y-4 pt-3">
              {detail.scorecard && (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  <Card className="p-3">
                    <div className="text-xs text-muted">Skor Total</div>
                    <div className="mt-1 text-xl font-bold text-primary">
                      {detail.scorecard.avgTotal}
                    </div>
                  </Card>
                  <Card className="p-3">
                    <div className="text-xs text-muted">Kualitas</div>
                    <div className="mt-1 text-lg font-semibold text-ink">
                      {detail.scorecard.avgKualitas}
                    </div>
                  </Card>
                  <Card className="p-3">
                    <div className="text-xs text-muted">Harga</div>
                    <div className="mt-1 text-lg font-semibold text-ink">
                      {detail.scorecard.avgHarga}
                    </div>
                  </Card>
                  <Card className="p-3">
                    <div className="text-xs text-muted">Ketepatan</div>
                    <div className="mt-1 text-lg font-semibold text-ink">
                      {detail.scorecard.avgKetepatan}
                    </div>
                  </Card>
                  <Card className="p-3">
                    <div className="text-xs text-muted">Pelayanan</div>
                    <div className="mt-1 text-lg font-semibold text-ink">
                      {detail.scorecard.avgPelayanan}
                    </div>
                  </Card>
                </div>
              )}

              <form onSubmit={handleAddEvaluation} className="grid grid-cols-1 gap-3 rounded-lg border border-border p-3 sm:grid-cols-6">
                <Input
                  placeholder="Periode (mis. 2026-Q4)"
                  value={evalPeriode}
                  onChange={(e) => setEvalPeriode(e.target.value)}
                  required
                />
                <Input
                  placeholder="Ref PO (opsional)"
                  value={evalPo}
                  onChange={(e) => setEvalPo(e.target.value)}
                />
                <Input
                  type="number"
                  min={0}
                  max={100}
                  placeholder="Kualitas"
                  value={evalKualitas}
                  onChange={(e) => setEvalKualitas(e.target.value)}
                  title="Skor Kualitas (0-100)"
                />
                <Input
                  type="number"
                  min={0}
                  max={100}
                  placeholder="Harga"
                  value={evalHarga}
                  onChange={(e) => setEvalHarga(e.target.value)}
                  title="Skor Harga (0-100)"
                />
                <Input
                  type="number"
                  min={0}
                  max={100}
                  placeholder="Ketepatan"
                  value={evalKetepatan}
                  onChange={(e) => setEvalKetepatan(e.target.value)}
                  title="Skor Ketepatan Waktu (0-100)"
                />
                <Input
                  type="number"
                  min={0}
                  max={100}
                  placeholder="Pelayanan"
                  value={evalPelayanan}
                  onChange={(e) => setEvalPelayanan(e.target.value)}
                  title="Skor Pelayanan (0-100)"
                />
                <Input
                  className="sm:col-span-5"
                  placeholder="Catatan evaluasi…"
                  value={evalCatatan}
                  onChange={(e) => setEvalCatatan(e.target.value)}
                />
                <Button type="submit" size="sm">
                  <Award className="h-4 w-4" />
                  Simpan Skor
                </Button>
              </form>

              <div className="space-y-2">
                {detail.evaluations.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"
                  >
                    <div>
                      <span className="font-semibold text-ink">{ev.periodeLabel}</span>{' '}
                      {ev.poNumber && (
                        <span className="font-mono text-xs text-accent">({ev.poNumber})</span>
                      )}
                      <div className="text-xs text-muted">
                        Kualitas: {ev.skorKualitas} · Harga: {ev.skorHarga} · Ketepatan:{' '}
                        {ev.skorKetepatan} · Pelayanan: {ev.skorPelayanan}
                      </div>
                      {ev.catatan && <div className="mt-1 text-xs text-ink">{ev.catatan}</div>}
                    </div>
                    <div className="text-right">
                      <Badge variant="success">Skor {ev.skorTotal}</Badge>
                      <div className="mt-1 text-[11px] text-muted">
                        {ev.evaluatedByEmail} · {formatTanggal(ev.createdAt)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </TabsContent>

            <TabsContent value="lampiran" className="pt-3">
              <AttachmentPanel entityType="vendor" entityId={detail.vendor.id} />
            </TabsContent>

            <TabsContent value="riwayat" className="pt-3">
              <AuditHistoryTab tableName="master_vendors" recordId={detail.vendor.id} />
            </TabsContent>
          </Tabs>
        </Card>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Daftarkan Vendor Baru</DialogTitle>
            <DialogDescription>
              Kode vendor dibuat otomatis oleh sistem jika dikosongkan.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateVendor} className="space-y-3">
            <Input
              placeholder="Nama Perusahaan / Vendor *"
              value={newNama}
              onChange={(e) => setNewNama(e.target.value)}
              required
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                className="h-9 rounded-md border border-border bg-card px-3 text-sm text-ink"
                value={newKategori}
                onChange={(e) =>
                  setNewKategori(
                    e.target.value as 'Material' | 'Subkontraktor' | 'Sewa Alat' | 'Jasa'
                  )
                }
              >
                <option value="Material">Material</option>
                <option value="Subkontraktor">Subkontraktor</option>
                <option value="Sewa Alat">Sewa Alat</option>
                <option value="Jasa">Jasa</option>
              </select>
              <select
                className="h-9 rounded-md border border-border bg-card px-3 text-sm text-ink"
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value as VendorRow['status'])}
              >
                <option value="calon">Calon</option>
                <option value="terverifikasi">Terverifikasi</option>
                <option value="aktif">Aktif</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Input placeholder="NPWP" value={newNpwp} onChange={(e) => setNewNpwp(e.target.value)} />
              <Input
                type="number"
                placeholder="Termin Bayar (hari)"
                value={newTermin}
                onChange={(e) => setNewTermin(e.target.value)}
              />
            </div>
            <Input placeholder="Alamat" value={newAlamat} onChange={(e) => setNewAlamat(e.target.value)} />
            <div className="grid grid-cols-2 gap-3">
              <Input placeholder="Nama PIC" value={newPicNama} onChange={(e) => setNewPicNama(e.target.value)} />
              <Input placeholder="Telepon PIC" value={newPicTelp} onChange={(e) => setNewPicTelp(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Input placeholder="Nama Bank" value={newBankName} onChange={(e) => setNewBankName(e.target.value)} />
              <Input placeholder="No. Rekening" value={newBankAcc} onChange={(e) => setNewBankAcc(e.target.value)} />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Batal
              </Button>
              <Button type="submit">Simpan Vendor</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={blacklistOpen} onOpenChange={setBlacklistOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Blacklist Vendor</DialogTitle>
            <DialogDescription>
              Vendor yang di-blacklist tidak dapat dipilih pada Purchase Order. Alasan wajib diisi.
            </DialogDescription>
          </DialogHeader>
          <Input
            placeholder="Alasan blacklist…"
            value={blacklistReason}
            onChange={(e) => setBlacklistReason(e.target.value)}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setBlacklistOpen(false)}>
              Batal
            </Button>
            <Button
              variant="destructive"
              disabled={!blacklistReason.trim()}
              onClick={() => handleStatusChange('blacklist', blacklistReason)}
            >
              Konfirmasi Blacklist
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
