'use client'

import { useCallback, useEffect, useState } from 'react'
import { Calendar, CheckCircle2, ClipboardList, Image as ImageIcon, Plus, Printer, RotateCcw } from 'lucide-react'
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
import { enqueueOfflineAction } from '@/lib/pwa/indexeddb'

interface DailyRow {
  id: string
  nomor: string
  projectId: string
  projectNama: string
  tanggal: string
  tanggalStr: string
  cuacaPagi: string
  cuacaSiang: string
  cuacaSore: string
  jamKerjaEfektif: string
  totalPekerja: number
  totalManHours: string
  kendala: string | null
  rencanaBesok: string | null
  status: string
  isRevision: boolean
}

interface WeeklyRow {
  id: string
  nomor: string
  projectNama: string
  mingguKe: number
  startDate: string
  endDate: string
  totalPekerjaHari: number
  totalJamEfektif: string
  progresRencanaPct: string
  progresRealisasiPct: string
  status: string
}

interface PhotoRow {
  id: string
  projectNama: string
  caption: string
  lokasi: string
  phaseTag: string
  capturedAt: string
  gpsLat: string | null
  gpsLng: string | null
}

const BADGE: Record<string, 'default' | 'success' | 'warning' | 'danger' | 'muted'> = {
  draft: 'muted',
  menunggu_verifikasi: 'warning',
  disetujui: 'success',
  revisi: 'default',
}

export function DailyReportHubView({
  defaultTab = 'harian',
}: {
  defaultTab?: 'harian' | 'mingguan' | 'galeri'
}) {
  const [tab, setTab] = useState(defaultTab)
  const [rows, setRows] = useState<DailyRow[]>([])
  const [weeklies, setWeeklies] = useState<WeeklyRow[]>([])
  const [photos, setPhotos] = useState<PhotoRow[]>([])
  const [kpis, setKpis] = useState({
    reportsToday: 0,
    completenessPct: 0,
    todayWorkers: 0,
    weatherDelayedDays: 0,
  })
  const [meta, setMeta] = useState<{
    projects: Array<{ id: string; kode: string; nama: string }>
    wbsItems: Array<{ id: string; projectId: string; kodeWbs: string; nama: string }>
  } | null>(null)
  const [loading, setLoading] = useState(true)

  // Modal Create Daily
  const [createOpen, setCreateOpen] = useState(false)
  const [dProj, setDProj] = useState('')
  const [dCuaca, setDCuaca] = useState<'cerah' | 'mendung' | 'hujan_ringan' | 'hujan_lebat'>('cerah')
  const [dTukang, setDTukang] = useState('10')
  const [dPekerja, setDPekerja] = useState('15')
  const [dActUraian, setDActUraian] = useState('')
  const [dActVol, setDActVol] = useState('0')
  const [dKendala, setDKendala] = useState('')
  const [dRencana, setDRencana] = useState('')

  // Modal Detail Daily
  const [detailId, setDetailId] = useState<string | null>(null)
  const [detail, setDetail] = useState<{
    report: DailyRow
    materialReferences: {
      grns: Array<{ id: string; nomor: string; status: string }>
      issues: Array<{ id: string; nomor: string; totalNilai: string }>
    }
  } | null>(null)

  // Modal Create Weekly
  const [weekOpen, setWeekOpen] = useState(false)
  const [wProj, setWProj] = useState('')
  const [wNum, setWNum] = useState('1')
  const [wStart, setWStart] = useState(new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10))
  const [wEnd, setWEnd] = useState(new Date().toISOString().slice(0, 10))
  const [wPlan, setWPlan] = useState('25')
  const [wActual, setWActual] = useState('24')
  const [wNext, setWNext] = useState('')

  // Filter galeri before/after
  const [phaseFilter, setPhaseFilter] = useState('')

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [dRes, wRes] = await Promise.all([
        fetch('/api/tenant/field/daily-reports?includeMeta=1').then((r) => r.json()),
        fetch('/api/tenant/field/weekly-reports').then((r) => r.json()),
      ])
      setRows(dRes.rows ?? [])
      setKpis(dRes.kpis ?? { reportsToday: 0, completenessPct: 0, todayWorkers: 0, weatherDelayedDays: 0 })
      setPhotos(dRes.photos ?? [])
      if (dRes.meta) setMeta(dRes.meta)
      setWeeklies(wRes.rows ?? [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const handleCreateDaily = async () => {
    const payload = {
      projectId: dProj,
      cuacaPagi: dCuaca,
      kendala: dKendala || undefined,
      rencanaBesok: dRencana || undefined,
      labors: [
        { kategori: 'tukang', jumlah: Number(dTukang), jamKerja: 8, jamLembur: 0 },
        { kategori: 'pekerja', jumlah: Number(dPekerja), jamKerja: 8, jamLembur: 0 },
      ],
      activities: dActUraian
        ? [{ uraian: dActUraian, volumeHarian: Number(dActVol), satuan: 'ls', lokasi: 'Site' }]
        : [],
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      await enqueueOfflineAction('daily_report', 'create', {
        ...payload,
        tanggalStr: new Date().toISOString().slice(0, 10),
        totalPekerja: Number(dTukang) + Number(dPekerja),
      })
      toast.success('Perangkat offline: Laporan Harian disimpan ke Antrean Sinkron IndexedDB.')
      setCreateOpen(false)
      return
    }

    try {
      const res = await fetch('/api/tenant/field/daily-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal menyimpan laporan harian.')
      toast.success('Laporan Harian berhasil dibuat.')
      setCreateOpen(false)
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan laporan.')
    }
  }

  const openDetail = async (id: string) => {
    setDetailId(id)
    const res = await fetch(`/api/tenant/field/daily-reports/${id}`)
    const json = await res.json()
    if (res.ok) setDetail(json)
  }

  const handleDailyAction = async (id: string, payload: Record<string, unknown>, msg: string) => {
    try {
      const res = await fetch(`/api/tenant/field/daily-reports/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Aksi gagal.')
      toast.success(msg)
      openDetail(id)
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Aksi gagal.')
    }
  }

  const handleCreateWeekly = async () => {
    try {
      const res = await fetch('/api/tenant/field/weekly-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: wProj,
          mingguKe: Number(wNum),
          startDate: new Date(wStart).toISOString(),
          endDate: new Date(wEnd).toISOString(),
          progresRencanaPct: Number(wPlan),
          progresRealisasiPct: Number(wActual),
          rencanaMingguDepan: wNext,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal merekap laporan mingguan.')
      toast.success('Laporan Mingguan otomatis berhasil dibuat.')
      setWeekOpen(false)
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal merekap laporan mingguan.')
    }
  }

  const filteredPhotos = phaseFilter ? photos.filter((p) => p.phaseTag === phaseFilter) : photos

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-tint text-primary">
            <ClipboardList className="h-[22px] w-[22px]" />
          </span>
          <div>
            <h1 className="text-[22px] font-bold leading-tight tracking-[-0.02em] text-ink sm:text-[26px]">
              Laporan Harian &amp; Mingguan Lapangan
            </h1>
            <p className="mt-1 text-sm text-muted">
              Cuaca, tenaga kerja, alat, referensi material GRN/Pemakaian Fase 3, kegiatan WBS, rekap mingguan PDF, dan galeri foto progres.
            </p>
          </div>
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" /> Buat Laporan Harian
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Laporan Hari Ini" value={kpis.reportsToday} iconName="ClipboardList" delta="Hari Ini" />
        <KpiCard label="Kelengkapan Bulan Ini" value={kpis.completenessPct} suffix="%" iconName="Calendar" delta="Target 100%" />
        <KpiCard label="Tenaga Kerja Hari Ini" value={kpis.todayWorkers} iconName="Users" delta="Orang" />
        <KpiCard label="Hari Terhambat Cuaca" value={kpis.weatherDelayedDays} iconName="CloudRain" delta="Bulan Ini" />
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList>
          <TabsTrigger value="harian">Laporan Harian</TabsTrigger>
          <TabsTrigger value="mingguan">Laporan Mingguan</TabsTrigger>
          <TabsTrigger value="galeri">Galeri Foto Progres</TabsTrigger>
        </TabsList>

        <TabsContent value="harian">
          <Card className="p-4">
            {loading ? (
              <div className="py-8 text-center text-sm text-muted">Memuat laporan harian...</div>
            ) : rows.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted">Belum ada laporan harian lapangan.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted">
                    <tr>
                      <th className="py-2 pr-3">Nomor</th>
                      <th className="py-2 pr-3">Tanggal</th>
                      <th className="py-2 pr-3">Proyek</th>
                      <th className="py-2 pr-3">Cuaca</th>
                      <th className="py-2 pr-3 text-right">Pekerja</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td className="py-2.5 pr-3 font-medium text-primary">{r.nomor}</td>
                        <td className="py-2.5 pr-3">{formatTanggal(r.tanggal)}</td>
                        <td className="py-2.5 pr-3">{r.projectNama}</td>
                        <td className="py-2.5 pr-3 capitalize">{r.cuacaPagi}</td>
                        <td className="py-2.5 pr-3 text-right">{r.totalPekerja} org</td>
                        <td className="py-2.5 pr-3"><Badge variant={BADGE[r.status] ?? 'muted'}>{r.status}</Badge></td>
                        <td className="py-2.5 text-right">
                          <Button size="sm" variant="outline" onClick={() => openDetail(r.id)}>Detail</Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="mingguan">
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Rekap Laporan Mingguan untuk Owner</h2>
              <Button size="sm" onClick={() => setWeekOpen(true)}>
                <Plus className="mr-1.5 h-4 w-4" /> Generate Laporan Mingguan
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs uppercase text-muted">
                  <tr>
                    <th className="py-2 pr-3">Nomor</th>
                    <th className="py-2 pr-3">Proyek / Minggu</th>
                    <th className="py-2 pr-3 text-right">Rencana vs Realisasi</th>
                    <th className="py-2 pr-3 text-right">Pekerja-Hari</th>
                    <th className="py-2 text-right">Cetak</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {weeklies.map((w) => (
                    <tr key={w.id}>
                      <td className="py-2.5 pr-3 font-medium text-primary">{w.nomor}</td>
                      <td className="py-2.5 pr-3">{w.projectNama} — Minggu #{w.mingguKe}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">
                        {Number(w.progresRencanaPct).toFixed(1)}% / {Number(w.progresRealisasiPct).toFixed(1)}%
                      </td>
                      <td className="py-2.5 pr-3 text-right">{w.totalPekerjaHari}</td>
                      <td className="py-2.5 text-right">
                        <Button size="sm" variant="outline" onClick={() => window.open(`/api/tenant/field/weekly-reports/${w.id}/export`, '_blank')}>
                          <Printer className="mr-1 h-3.5 w-3.5" /> PDF
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="galeri">
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold flex items-center gap-2">
                <ImageIcon className="h-4 w-4 text-primary" /> Galeri Foto Progres (Before / Progress / After)
              </h2>
              <select value={phaseFilter} onChange={(e) => setPhaseFilter(e.target.value)} className="h-8 rounded border bg-white px-2 text-xs">
                <option value="">Semua Fase</option>
                <option value="before">Before</option>
                <option value="progress">Progress</option>
                <option value="after">After</option>
              </select>
            </div>
            {filteredPhotos.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted">Belum ada foto progres tersimpan.</div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {filteredPhotos.map((p) => (
                  <div key={p.id} className="rounded-lg border p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <Badge variant="default">{p.phaseTag}</Badge>
                      <span className="text-muted">{formatTanggal(p.capturedAt)}</span>
                    </div>
                    <div className="font-semibold">{p.caption || 'Foto Lapangan'}</div>
                    <div className="text-muted">{p.projectNama} {p.lokasi ? `• ${p.lokasi}` : ''}</div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </TabsContent>
      </Tabs>

      {/* Dialog Buat Laporan Harian */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Buat Laporan Harian Lapangan</DialogTitle>
            <DialogDescription>Mendukung mode offline PWA (otomatis masuk antrean sinkron saat tidak ada jaringan).</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <select value={dProj} onChange={(e) => setDProj(e.target.value)} className="h-9 w-full rounded-md border bg-white px-2">
              <option value="">-- Pilih Proyek --</option>
              {meta?.projects.map((p) => <option key={p.id} value={p.id}>{p.kode} - {p.nama}</option>)}
            </select>
            <select value={dCuaca} onChange={(e) => setDCuaca(e.target.value as typeof dCuaca)} className="h-9 w-full rounded-md border bg-white px-2">
              <option value="cerah">Cuaca: Cerah</option>
              <option value="mendung">Cuaca: Mendung</option>
              <option value="hujan_ringan">Cuaca: Hujan Ringan</option>
              <option value="hujan_lebat">Cuaca: Hujan Lebat</option>
            </select>
            <div className="grid grid-cols-2 gap-2">
              <Input placeholder="Jumlah Tukang" value={dTukang} onChange={(e) => setDTukang(e.target.value)} />
              <Input placeholder="Jumlah Pekerja" value={dPekerja} onChange={(e) => setDPekerja(e.target.value)} />
            </div>
            <Input placeholder="Kegiatan pekerjaan utama hari ini" value={dActUraian} onChange={(e) => setDActUraian(e.target.value)} />
            <Input placeholder="Volume harian" value={dActVol} onChange={(e) => setDActVol(e.target.value)} />
            <Input placeholder="Kendala lapangan (opsional)" value={dKendala} onChange={(e) => setDKendala(e.target.value)} />
            <Input placeholder="Rencana besok (opsional)" value={dRencana} onChange={(e) => setDRencana(e.target.value)} />
          </div>
          <DialogFooter><Button onClick={handleCreateDaily}>Simpan Laporan Harian</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Detail Laporan Harian */}
      <Dialog open={Boolean(detailId)} onOpenChange={(o) => !o && setDetailId(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{detail?.report.nomor ?? 'Detail Laporan Harian'}</DialogTitle>
            <DialogDescription>{detail?.report.projectNama} | {detail ? formatTanggal(detail.report.tanggal) : ''}</DialogDescription>
          </DialogHeader>
          {detail && (
            <Tabs defaultValue="ringkasan" className="space-y-3">
              <TabsList>
                <TabsTrigger value="ringkasan">Ringkasan &amp; Material Ref</TabsTrigger>
                <TabsTrigger value="lampiran">Foto Progres</TabsTrigger>
                <TabsTrigger value="riwayat">Riwayat</TabsTrigger>
              </TabsList>
              <TabsContent value="ringkasan" className="space-y-3 text-xs">
                <div className="rounded border p-3 space-y-1">
                  <div>Tenaga Kerja: <strong>{detail.report.totalPekerja} orang</strong> ({detail.report.totalManHours} man-hours)</div>
                  <div>Material Masuk (GRN Fase 3): <strong>{detail.materialReferences.grns.length} dokumen</strong></div>
                  <div>Pemakaian Material (Issue Fase 3): <strong>{detail.materialReferences.issues.length} dokumen</strong></div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => window.open(`/api/tenant/field/daily-reports/${detail.report.id}/export`, '_blank')}>
                    <Printer className="mr-1.5 h-4 w-4" /> Cetak PDF
                  </Button>
                  {detail.report.status === 'draft' && (
                    <Button size="sm" onClick={() => handleDailyAction(detail.report.id, { action: 'verify' }, 'Laporan harian diverifikasi & dikunci.')}>
                      <CheckCircle2 className="mr-1.5 h-4 w-4" /> Verifikasi Site Manager
                    </Button>
                  )}
                  {detail.report.status === 'disetujui' && (
                    <Button size="sm" variant="outline" onClick={() => handleDailyAction(detail.report.id, { action: 'revise', reason: 'Koreksi volume/pekerja lapangan' }, 'Dokumen revisi dibuat.')}>
                      <RotateCcw className="mr-1.5 h-4 w-4" /> Buat Revisi
                    </Button>
                  )}
                </div>
              </TabsContent>
              <TabsContent value="lampiran">
                <AttachmentPanel entityType="daily_report" entityId={detail.report.id} />
              </TabsContent>
              <TabsContent value="riwayat">
                <AuditHistoryTab tableName="daily_reports" recordId={detail.report.id} />
              </TabsContent>
            </Tabs>
          )}
        </DialogContent>
      </Dialog>

      {/* Dialog Generate Mingguan */}
      <Dialog open={weekOpen} onOpenChange={setWeekOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Generate Laporan Mingguan Otomatis</DialogTitle></DialogHeader>
          <div className="space-y-3 text-sm">
            <select value={wProj} onChange={(e) => setWProj(e.target.value)} className="h-9 w-full rounded-md border bg-white px-2">
              <option value="">-- Pilih Proyek --</option>
              {meta?.projects.map((p) => <option key={p.id} value={p.id}>{p.kode} - {p.nama}</option>)}
            </select>
            <Input placeholder="Minggu Ke" value={wNum} onChange={(e) => setWNum(e.target.value)} />
            <div className="grid grid-cols-2 gap-2">
              <Input type="date" value={wStart} onChange={(e) => setWStart(e.target.value)} />
              <Input type="date" value={wEnd} onChange={(e) => setWEnd(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input placeholder="Progres Rencana (%)" value={wPlan} onChange={(e) => setWPlan(e.target.value)} />
              <Input placeholder="Progres Realisasi (%)" value={wActual} onChange={(e) => setWActual(e.target.value)} />
            </div>
            <Input placeholder="Rencana Minggu Depan" value={wNext} onChange={(e) => setWNext(e.target.value)} />
          </div>
          <DialogFooter><Button onClick={handleCreateWeekly}>Generate &amp; Simpan</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
