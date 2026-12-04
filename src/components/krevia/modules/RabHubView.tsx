'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, Plus, RefreshCw, Sparkles, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { KpiCard } from '@/components/krevia/KpiCard'
import { StatusBadge } from '@/components/krevia/StatusBadge'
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
import { formatRupiah } from '@/lib/format'
import { ImportWizardModal } from './ImportWizardModal'

interface RabDocRow {
  id: string
  nomor: string
  judul: string
  projectId: string
  projectNama: string
  versionNumber: number
  status: string
  isActiveBudget: boolean
  grandTotal: string
}

interface AhspRow {
  id: string
  kode: string
  uraian: string
  satuan: string
  sumberReferensi: string
  isVerified: boolean
  isSample: boolean
  totalHarga: string
}

interface BasicPriceRow {
  id: string
  kode: string
  nama: string
  kategori: string
  satuan: string
  harga: string
  periodeBerlaku: string
  isSample: boolean
}

export function RabHubView({ defaultTab = 'daftar' }: { defaultTab?: string }) {
  const [docs, setDocs] = useState<RabDocRow[]>([])
  const [projects, setProjects] = useState<Array<{ id: string; kode: string; nama: string }>>([])
  const [kpis, setKpis] = useState({
    totalRab: 0,
    approvedRab: 0,
    pendingRevision: 0,
    variance: 0,
  })
  const [ahspList, setAhspList] = useState<AhspRow[]>([])
  const [basicPrices, setBasicPrices] = useState<BasicPriceRow[]>([])

  // Modal Buat RAB
  const [createOpen, setCreateOpen] = useState(false)
  const [projectId, setProjectId] = useState('')
  const [judul, setJudul] = useState('')

  // Modal Harga Dasar
  const [bpOpen, setBpOpen] = useState(false)
  const [bpNama, setBpNama] = useState('')
  const [bpKategori, setBpKategori] = useState<'material' | 'upah' | 'alat' | 'subkon'>('material')
  const [bpSatuan, setBpSatuan] = useState('m3')
  const [bpHarga, setBpHarga] = useState('')

  // Import AHSP Wizard
  const [importAhspOpen, setImportAhspOpen] = useState(false)

  async function loadAll() {
    const [dRes, aRes, bRes] = await Promise.all([
      fetch('/api/tenant/rab/documents'),
      fetch('/api/tenant/rab/ahsp'),
      fetch('/api/tenant/rab/basic-prices'),
    ])
    if (dRes.ok) {
      const d = (await dRes.json()) as {
        documents: RabDocRow[]
        projects: Array<{ id: string; kode: string; nama: string }>
        kpis: typeof kpis
      }
      setDocs(d.documents)
      setProjects(d.projects)
      setKpis(d.kpis)
      if (d.projects[0] && !projectId) setProjectId(d.projects[0].id)
    }
    if (aRes.ok) {
      const a = (await aRes.json()) as { items: AhspRow[] }
      setAhspList(a.items)
    }
    if (bRes.ok) {
      const b = (await bRes.json()) as { items: BasicPriceRow[] }
      setBasicPrices(b.items)
    }
  }

  useEffect(() => {
    void loadAll()
  }, [])

  async function createRab() {
    if (!projectId || !judul.trim()) {
      toast.error('Pilih proyek dan isi judul RAB.')
      return
    }
    const res = await fetch('/api/tenant/rab/documents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId, judul }),
    })
    if (res.ok) {
      toast.success('RAB baru dibuat.')
      setCreateOpen(false)
      setJudul('')
      await loadAll()
    } else {
      const err = (await res.json().catch(() => ({}))) as { message?: string }
      toast.error(err.message ?? 'Gagal membuat RAB.')
    }
  }

  async function createBasicPrice() {
    if (!bpNama.trim() || Number(bpHarga) <= 0) {
      toast.error('Nama dan harga dasar wajib diisi.')
      return
    }
    const res = await fetch('/api/tenant/rab/basic-prices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nama: bpNama,
        kategori: bpKategori,
        satuan: bpSatuan,
        harga: bpHarga,
      }),
    })
    if (res.ok) {
      toast.success('Harga dasar ditambahkan.')
      setBpOpen(false)
      setBpNama('')
      setBpHarga('')
      await loadAll()
    }
  }

  async function verifyAhsp(ahspId: string) {
    const res = await fetch('/api/tenant/rab/ahsp', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'verify', ahspId }),
    })
    if (res.ok) {
      toast.success('AHSP ditandai terverifikasi.')
      await loadAll()
    }
  }

  async function recalculateAhsp() {
    const res = await fetch('/api/tenant/rab/ahsp', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'recalculate' }),
    })
    if (res.ok) {
      const data = (await res.json()) as { updatedCount: number }
      toast.success(`${data.updatedCount} item AHSP dihitung ulang dari Master Harga Dasar.`)
      await loadAll()
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-ink">
            RAB &amp; Estimasi Biaya
          </h1>
          <p className="mt-1 text-sm text-muted">
            Master harga dasar, AHSP, BOQ, penyusunan RAB berversi, dan budget control.
          </p>
        </div>

        <Button type="button" onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          Buat RAB Baru
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Total RAB" value={kpis.totalRab} prefix="Rp" iconName="Calculator" />
        <KpiCard label="RAB Disetujui (Aktif)" value={kpis.approvedRab} prefix="Rp" iconName="BadgeCheck" />
        <KpiCard label="Menunggu Revisi" value={kpis.pendingRevision} iconName="FileDiff" />
        <KpiCard label="Selisih Kontrak vs RAB" value={kpis.variance} prefix="Rp" iconName="TrendingUp" />
      </div>

      <Tabs defaultValue={defaultTab}>
        <TabsList>
          <TabsTrigger value="daftar">Daftar RAB ({docs.length})</TabsTrigger>
          <TabsTrigger value="ahsp">Master AHSP ({ahspList.length})</TabsTrigger>
          <TabsTrigger value="harga-dasar">Master Harga Dasar ({basicPrices.length})</TabsTrigger>
          <TabsTrigger value="mulai-cepat">Mulai Cepat</TabsTrigger>
        </TabsList>

        <TabsContent value="daftar">
          {docs.length === 0 ? (
            <Card className="p-12 text-center">
              <p className="text-base font-semibold text-ink">Belum ada dokumen RAB</p>
              <p className="mt-1 text-sm text-muted">
                Buat proyek terlebih dahulu lalu susun RAB versi 1, atau gunakan tab Mulai Cepat.
              </p>
              <Button type="button" onClick={() => setCreateOpen(true)} className="mt-4">
                <Plus className="h-4 w-4" />
                Buat RAB Pertama
              </Button>
            </Card>
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead>
                    <tr className="bg-page/70 text-[11px] font-semibold uppercase text-muted">
                      <th className="px-5 py-3">Nomor RAB</th>
                      <th className="px-5 py-3">Proyek</th>
                      <th className="px-5 py-3">Judul</th>
                      <th className="px-5 py-3">Versi</th>
                      <th className="px-5 py-3 text-right">Grand Total</th>
                      <th className="px-5 py-3 text-center">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {docs.map((d) => (
                      <tr key={d.id} className="hover:bg-page/50">
                        <td className="whitespace-nowrap px-5 py-3 font-semibold text-primary">
                          <Link
                            href={`/module/rab-estimasi-biaya/penyusunan-rab?rabId=${d.id}`}
                            className="hover:underline"
                          >
                            {d.nomor}
                          </Link>
                        </td>
                        <td className="px-5 py-3 text-muted">{d.projectNama}</td>
                        <td className="px-5 py-3 font-medium text-ink">
                          <Link
                            href={`/module/rab-estimasi-biaya/penyusunan-rab?rabId=${d.id}`}
                            className="hover:underline"
                          >
                            {d.judul}
                          </Link>
                        </td>
                        <td className="px-5 py-3">
                          v{d.versionNumber}{' '}
                          {d.isActiveBudget && <Badge variant="success">Budget Aktif</Badge>}
                        </td>
                        <td className="whitespace-nowrap px-5 py-3 text-right font-semibold text-ink">
                          {formatRupiah(Number(d.grandTotal))}
                        </td>
                        <td className="whitespace-nowrap px-5 py-3 text-center">
                          <StatusBadge status={d.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="ahsp" className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" onClick={() => setImportAhspOpen(true)}>
              <Upload className="h-4 w-4" />
              Impor AHSP Fleksibel
            </Button>
            <Button type="button" variant="secondary" onClick={recalculateAhsp}>
              <RefreshCw className="h-4 w-4" />
              Hitung Ulang dari Harga Dasar
            </Button>
          </div>

          <Card className="overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-page/70 text-[11px] font-semibold uppercase text-muted">
                  <th className="px-5 py-3">Kode</th>
                  <th className="px-5 py-3">Uraian Analisis</th>
                  <th className="px-5 py-3">Satuan</th>
                  <th className="px-5 py-3">Sumber</th>
                  <th className="px-5 py-3 text-right">Harga Satuan</th>
                  <th className="px-5 py-3 text-right">Verifikasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {ahspList.map((a) => (
                  <tr key={a.id} className="hover:bg-page/50">
                    <td className="whitespace-nowrap px-5 py-3 font-mono text-xs font-semibold text-primary">
                      {a.kode}
                    </td>
                    <td className="px-5 py-3 font-medium text-ink">
                      {a.uraian}
                      {a.isSample && !a.isVerified && (
                        <Badge variant="warning" className="ml-2">
                          Contoh - belum diverifikasi
                        </Badge>
                      )}
                    </td>
                    <td className="px-5 py-3 text-muted">{a.satuan}</td>
                    <td className="px-5 py-3 text-xs text-muted">{a.sumberReferensi}</td>
                    <td className="whitespace-nowrap px-5 py-3 text-right font-semibold text-ink">
                      {formatRupiah(Number(a.totalHarga))}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3 text-right">
                      {a.isVerified ? (
                        <Badge variant="success">Terverifikasi</Badge>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => verifyAhsp(a.id)}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-status-success" />
                          Tandai terverifikasi
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="harga-dasar" className="space-y-4">
          <div>
            <Button type="button" onClick={() => setBpOpen(true)}>
              <Plus className="h-4 w-4" />
              Tambah Harga Dasar
            </Button>
          </div>

          <Card className="overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-page/70 text-[11px] font-semibold uppercase text-muted">
                  <th className="px-5 py-3">Kode</th>
                  <th className="px-5 py-3">Nama Bahan / Upah / Alat</th>
                  <th className="px-5 py-3">Kategori</th>
                  <th className="px-5 py-3">Satuan</th>
                  <th className="px-5 py-3 text-right">Harga Dasar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {basicPrices.map((b) => (
                  <tr key={b.id}>
                    <td className="px-5 py-3 font-mono text-xs font-semibold text-primary">
                      {b.kode}
                    </td>
                    <td className="px-5 py-3 font-medium text-ink">
                      {b.nama}
                      {b.isSample && (
                        <Badge variant="warning" className="ml-2">
                          Contoh - belum diverifikasi
                        </Badge>
                      )}
                    </td>
                    <td className="px-5 py-3 text-muted">{b.kategori}</td>
                    <td className="px-5 py-3 text-muted">{b.satuan}</td>
                    <td className="px-5 py-3 text-right font-semibold text-ink">
                      {formatRupiah(Number(b.harga))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="mulai-cepat">
          <Card className="space-y-4 p-6">
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-accent" />
              <h3 className="text-base font-semibold text-ink">
                Alur Mulai Cepat Adopsi Klien Baru
              </h3>
            </div>
            <ol className="space-y-3 text-sm text-ink">
              <li className="flex items-center justify-between rounded-[10px] border border-line p-3">
                <span>1. Unduh template Excel BOQ/RAB atau AHSP bawaan</span>
                <a
                  href="/api/tenant/rab/import?template=boq_rab"
                  className="text-xs font-semibold text-accent hover:underline"
                >
                  Unduh Template BOQ →
                </a>
              </li>
              <li className="flex items-center justify-between rounded-[10px] border border-line p-3">
                <span>2. Isi atau impor Master Harga Dasar (bahan, upah, alat)</span>
                <Badge variant={basicPrices.length > 0 ? 'success' : 'muted'}>
                  {basicPrices.length} item
                </Badge>
              </li>
              <li className="flex items-center justify-between rounded-[10px] border border-line p-3">
                <span>3. Impor atau verifikasi koefisien AHSP resmi perusahaan Anda</span>
                <Badge variant={ahspList.some((a) => a.isVerified) ? 'success' : 'warning'}>
                  {ahspList.filter((a) => a.isVerified).length} terverifikasi
                </Badge>
              </li>
              <li className="flex items-center justify-between rounded-[10px] border border-line p-3">
                <span>4. Buat proyek konstruksi pertama di Project Management</span>
                <Link
                  href="/module/project-management"
                  className="text-xs font-semibold text-accent hover:underline"
                >
                  Buka Proyek →
                </Link>
              </li>
              <li className="flex items-center justify-between rounded-[10px] border border-line p-3">
                <span>5. Susun atau impor BOQ/RAB lalu ajukan approval untuk mengunci budget</span>
                <Badge variant={docs.some((d) => d.status === 'disetujui') ? 'success' : 'muted'}>
                  {docs.filter((d) => d.status === 'disetujui').length} RAB terkunci
                </Badge>
              </li>
            </ol>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Modal Buat RAB */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Buat Dokumen RAB Baru</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-ink">Proyek</label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="h-11 w-full rounded-[10px] border border-line bg-white px-3 text-sm"
              >
                <option value="">— Pilih Proyek —</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.kode} — {p.nama}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink">Judul RAB</label>
              <Input
                placeholder="Contoh: RAB Pekerjaan Struktur & Arsitektur"
                value={judul}
                onChange={(e) => setJudul(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Batal
            </Button>
            <Button type="button" onClick={createRab}>
              Buat RAB
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal Tambah Harga Dasar */}
      <Dialog open={bpOpen} onOpenChange={setBpOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tambah Master Harga Dasar</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-ink">Nama Item</label>
              <Input value={bpNama} onChange={(e) => setBpNama(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink">Kategori</label>
              <select
                value={bpKategori}
                onChange={(e) => setBpKategori(e.target.value as typeof bpKategori)}
                className="h-11 w-full rounded-[10px] border border-line bg-white px-3 text-sm"
              >
                <option value="material">Material</option>
                <option value="upah">Upah</option>
                <option value="alat">Alat</option>
                <option value="subkon">Subkon</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink">Satuan</label>
              <Input value={bpSatuan} onChange={(e) => setBpSatuan(e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-ink">Harga (Rp)</label>
              <Input
                type="number"
                value={bpHarga}
                onChange={(e) => setBpHarga(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setBpOpen(false)}>
              Batal
            </Button>
            <Button type="button" onClick={createBasicPrice}>
              Simpan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ImportWizardModal
        open={importAhspOpen}
        onOpenChange={setImportAhspOpen}
        targetType="ahsp"
        onSuccess={() => void loadAll()}
      />
    </div>
  )
}
