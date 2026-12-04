'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { FolderKanban, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import { KpiCard } from '@/components/krevia/KpiCard'
import { SimpleChart } from '@/components/krevia/SimpleChart'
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
import { formatRupiah, formatTanggal } from '@/lib/format'

interface ProjectRow {
  id: string
  kode: string
  nama: string
  ownerNama: string
  lokasi: string
  jenis: string
  nilaiKontrak: string
  tanggalMulai: string
  tanggalSelesai: string
  status: string
  progresFisik: number
  isDelayed: boolean
}

interface ProjectKpis {
  running: number
  avgProgress: number
  delayed: number
  totalContractValue: number
}

export function ProjectHubView() {
  const [projects, setProjects] = useState<ProjectRow[]>([])
  const [kpis, setKpis] = useState<ProjectKpis>({
    running: 0,
    avgProgress: 0,
    delayed: 0,
    totalContractValue: 0,
  })
  const [customers, setCustomers] = useState<Array<{ id: string; nama: string }>>([])
  const [users, setUsers] = useState<Array<{ id: string; nama: string }>>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('ALL')

  // Create Modal
  const [createOpen, setCreateOpen] = useState(false)
  const [nama, setNama] = useState('')
  const [lokasi, setLokasi] = useState('')
  const [jenis, setJenis] = useState('Gedung')
  const [ownerId, setOwnerId] = useState('')
  const [pmUserId, setPmUserId] = useState('')
  const [nilaiKontrak, setNilaiKontrak] = useState('')
  const [tanggalMulai, setTanggalMulai] = useState('2026-12-01')
  const [tanggalSelesai, setTanggalSelesai] = useState('2027-06-30')

  async function load() {
    setLoading(true)
    const res = await fetch(
      `/api/tenant/projects?q=${encodeURIComponent(search)}&status=${statusFilter}`,
    )
    if (res.ok) {
      const data = (await res.json()) as {
        projects: ProjectRow[]
        kpis: ProjectKpis
        customers: Array<{ id: string; nama: string }>
        users: Array<{ id: string; nama: string }>
      }
      setProjects(data.projects)
      setKpis(data.kpis)
      setCustomers(data.customers)
      setUsers(data.users)
      if (data.users[0] && !pmUserId) setPmUserId(data.users[0].id)
    }
    setLoading(false)
  }

  useEffect(() => {
    void load()
  }, [statusFilter])

  async function handleCreate() {
    if (!nama.trim() || !lokasi.trim() || Number(nilaiKontrak) <= 0) {
      toast.error('Nama proyek, lokasi, dan nilai kontrak wajib diisi.')
      return
    }
    const res = await fetch('/api/tenant/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        nama,
        lokasi,
        jenis,
        ownerId: ownerId || null,
        pmUserId: pmUserId || null,
        nilaiKontrak,
        tanggalMulai,
        tanggalSelesai,
        status: 'berjalan',
      }),
    })
    const data = (await res.json().catch(() => ({}))) as { message?: string }
    if (!res.ok) {
      toast.error(data.message ?? 'Gagal membuat proyek.')
      return
    }
    toast.success('Proyek berhasil dibuat.')
    setCreateOpen(false)
    setNama('')
    setLokasi('')
    setNilaiKontrak('')
    await load()
  }

  const chartData = projects.slice(0, 6).map((p) => ({
    proyek: p.kode,
    progres: p.progresFisik,
  }))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-ink">Project Management</h1>
          <p className="mt-1 text-sm text-muted">
            Daftar proyek konstruksi, WBS, jadwal Gantt, progres fisik, dan S-Curve (data nyata DB).
          </p>
        </div>

        <Button type="button" onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          Buat Proyek
        </Button>
      </div>

      {/* 4 KPI Nyata */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Proyek Berjalan" value={kpis.running} iconName="FolderKanban" delta="Status berjalan" />
        <KpiCard
          label="Rata-rata Progres Fisik"
          value={kpis.avgProgress}
          suffix="%"
          iconName="TrendingUp"
          delta="Akumulasi WBS"
        />
        <KpiCard label="Proyek Terlambat" value={kpis.delayed} iconName="ShieldAlert" delta="Melewati target selesai" />
        <KpiCard
          label="Total Nilai Kontrak"
          value={kpis.totalContractValue}
          prefix="Rp"
          iconName="Receipt"
          delta={`${projects.length} proyek terdaftar`}
        />
      </div>

      {chartData.length > 0 && (
        <SimpleChart
          title="Progres Fisik per Proyek"
          subtitle="Dihitung otomatis dari bobot WBS (%)"
          type="bar"
          unit="percent"
          axisKey="proyek"
          series={[{ key: 'progres', label: 'Progres Fisik (%)', color: '#1E4A9E' }]}
          data={chartData}
        />
      )}

      {/* Filter */}
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void load()
          }}
          className="relative flex-1 min-w-[220px]"
        >
          <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted" />
          <Input
            placeholder="Cari kode atau nama proyek… (Enter)"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10"
          />
        </form>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-11 rounded-[10px] border border-line bg-white px-3 text-sm"
        >
          <option value="ALL">Semua Status</option>
          <option value="persiapan">Persiapan</option>
          <option value="berjalan">Berjalan</option>
          <option value="selesai">Selesai</option>
          <option value="serah_terima">Serah Terima</option>
          <option value="pemeliharaan">Pemeliharaan</option>
          <option value="ditutup">Ditutup</option>
        </select>
      </Card>

      {/* Daftar Proyek atau Empty State */}
      {loading ? (
        <Card className="p-10 text-center text-sm text-muted">Memuat daftar proyek…</Card>
      ) : projects.length === 0 ? (
        <Card className="flex flex-col items-center justify-center px-6 py-14 text-center">
          <span className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-tint text-primary">
            <FolderKanban className="h-6 w-6" />
          </span>
          <h2 className="text-base font-semibold text-ink">Belum ada proyek</h2>
          <p className="mt-1 max-w-md text-sm text-muted">
            Buat proyek konstruksi pertama Anda untuk mulai menyusun WBS, jadwal, progres fisik,
            dan RAB.
          </p>
          <Button type="button" onClick={() => setCreateOpen(true)} className="mt-5">
            <Plus className="h-4 w-4" />
            Buat Proyek Pertama
          </Button>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr className="bg-page/70 text-[11px] font-semibold uppercase text-muted">
                  <th className="px-5 py-3">Kode</th>
                  <th className="px-5 py-3">Nama Proyek</th>
                  <th className="px-5 py-3">Owner</th>
                  <th className="px-5 py-3">Periode</th>
                  <th className="px-5 py-3 text-right">Nilai Kontrak</th>
                  <th className="px-5 py-3 text-right">Progres</th>
                  <th className="px-5 py-3 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {projects.map((p) => (
                  <tr key={p.id} className="hover:bg-page/50">
                    <td className="whitespace-nowrap px-5 py-3 font-semibold text-primary">
                      <Link href={`/module/project-management/daftar-proyek?projectId=${p.id}`} className="hover:underline">
                        {p.kode}
                      </Link>
                    </td>
                    <td className="px-5 py-3">
                      <Link
                        href={`/module/project-management/daftar-proyek?projectId=${p.id}`}
                        className="font-semibold text-ink hover:text-primary hover:underline"
                      >
                        {p.nama}
                      </Link>
                      <p className="text-xs text-muted">
                        {p.jenis} · {p.lokasi}
                      </p>
                    </td>
                    <td className="px-5 py-3 text-muted">{p.ownerNama}</td>
                    <td className="whitespace-nowrap px-5 py-3 text-xs text-muted">
                      {formatTanggal(p.tanggalMulai)} – {formatTanggal(p.tanggalSelesai)}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3 text-right font-semibold text-ink">
                      {formatRupiah(Number(p.nilaiKontrak))}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3 text-right font-semibold text-primary">
                      {p.progresFisik}%
                    </td>
                    <td className="whitespace-nowrap px-5 py-3 text-center">
                      <Badge variant={p.isDelayed ? 'danger' : p.status === 'berjalan' ? 'success' : 'default'}>
                        {p.isDelayed ? 'Terlambat' : p.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Dialog Buat Proyek */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Buat Proyek Konstruksi Baru</DialogTitle>
          </DialogHeader>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-ink">Nama Proyek</label>
              <Input
                placeholder="Contoh: Pembangunan Gedung Kantor 8 Lantai"
                value={nama}
                onChange={(e) => setNama(e.target.value)}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-ink">Lokasi</label>
              <Input
                placeholder="Jakarta Selatan"
                value={lokasi}
                onChange={(e) => setLokasi(e.target.value)}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-ink">Jenis Proyek</label>
              <select
                value={jenis}
                onChange={(e) => setJenis(e.target.value)}
                className="h-11 w-full rounded-[10px] border border-line bg-white px-3 text-sm"
              >
                <option value="Gedung">Gedung</option>
                <option value="Jalan & Jembatan">Jalan &amp; Jembatan</option>
                <option value="MEP">MEP</option>
                <option value="Infrastruktur Air">Infrastruktur Air</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-ink">Owner / Klien</label>
              <select
                value={ownerId}
                onChange={(e) => setOwnerId(e.target.value)}
                className="h-11 w-full rounded-[10px] border border-line bg-white px-3 text-sm"
              >
                <option value="">— Pilih Owner (opsional) —</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nama}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-ink">Project Manager</label>
              <select
                value={pmUserId}
                onChange={(e) => setPmUserId(e.target.value)}
                className="h-11 w-full rounded-[10px] border border-line bg-white px-3 text-sm"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nama}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-ink">Nilai Kontrak (Rp)</label>
              <Input
                type="number"
                placeholder="5000000000"
                value={nilaiKontrak}
                onChange={(e) => setNilaiKontrak(e.target.value)}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-ink">Tanggal Mulai</label>
              <Input
                type="date"
                value={tanggalMulai}
                onChange={(e) => setTanggalMulai(e.target.value)}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-ink">Tanggal Selesai</label>
              <Input
                type="date"
                value={tanggalSelesai}
                onChange={(e) => setTanggalSelesai(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Batal
            </Button>
            <Button type="button" onClick={handleCreate}>
              Simpan Proyek
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
