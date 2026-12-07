'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Plus, ShieldAlert } from 'lucide-react'
import { toast } from 'sonner'
import { KpiCard } from '@/components/krevia/KpiCard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatTanggal } from '@/lib/format'

export function HseHubView({
  defaultTab = 'insiden',
}: {
  defaultTab?: 'insiden' | 'inspeksi' | 'ptw' | 'pekerja' | 'toolbox'
}) {
  const [tab, setTab] = useState(defaultTab)
  const [kpis, setKpis] = useState({ daysWithoutAccident: 365, incidentsCount: 0, activePermits: 0, openFindings: 0 })
  const [stats, setStats] = useState({ totalManHours: 0, ltifr: 0, trir: 0, baseHours: 200000 })
  const [incidents, setIncidents] = useState<Array<{ id: string; nomor: string; jenis: string; projectNama: string; korbanNama: string | null; status: string }>>([])
  const [inspections, setInspections] = useState<Array<{ id: string; nomor: string; kategori: string; skorPct: string; status: string }>>([])
  const [permits, setPermits] = useState<Array<{ id: string; nomor: string; jenisKerja: string; lokasi: string; berlakuSampai: string; status: string }>>([])
  const [workers, setWorkers] = useState<Array<{ id: string; nama: string; jabatan: string; nomorSertifikat: string | null; eligible: boolean; ineligibleReason: string | null }>>([])
  const [toolboxes, setToolboxes] = useState<Array<{ id: string; nomor: string; topik: string; jumlahPeserta: number; tanggal: string }>>([])
  const [projects, setProjects] = useState<Array<{ id: string; kode: string; nama: string }>>([])

  const [modalKind, setModalKind] = useState<'incident' | 'inspection' | 'work_permit' | 'worker' | 'toolbox' | null>(null)
  const [projId, setProjId] = useState('')
  const [f1, setF1] = useState('')
  const [f2, setF2] = useState('')
  const [f3, setF3] = useState('')

  const load = useCallback(async () => {
    const res = await fetch('/api/tenant/hse')
    const json = await res.json()
    if (res.ok) {
      setKpis(json.kpis ?? kpis)
      setStats(json.stats ?? stats)
      setIncidents(json.incidents ?? [])
      setInspections(json.inspections ?? [])
      setPermits(json.permits ?? [])
      setWorkers(json.workers ?? [])
      setToolboxes(json.toolboxes ?? [])
      setProjects(json.meta?.projects ?? [])
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const submitHse = async () => {
    if (!modalKind || !projId) return
    const now = new Date()
    const body =
      modalKind === 'incident'
        ? { kind: 'incident', projectId: projId, jenis: 'near_miss', lokasi: f1, kronologi: f2, korbanNama: f3 || undefined }
        : modalKind === 'inspection'
          ? { kind: 'inspection', projectId: projId, kategori: f1 || 'apd', skorPct: Number(f2 || 95), temuan: f3 }
          : modalKind === 'work_permit'
            ? { kind: 'work_permit', projectId: projId, jenisKerja: 'kerja_panas', lokasi: f1, berlakuMulai: now.toISOString(), berlakuSampai: new Date(now.getTime() + 86400000).toISOString(), pekerjaDanPengawas: f2 }
            : modalKind === 'worker'
              ? { kind: 'worker', projectId: projId, nama: f1, jabatan: f2 || 'Pekerja', nomorSertifikat: f3 || undefined }
              : { kind: 'toolbox', projectId: projId, topik: f1, pembicara: f2, daftarPeserta: f3 ? f3.split(',').map((s) => s.trim()) : [] }

    const res = await fetch('/api/tenant/hse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const json = await res.json()
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal menyimpan data K3.')
      return
    }
    toast.success('Data K3 berhasil disimpan.')
    setModalKind(null)
    setF1(''); setF2(''); setF3('')
    load()
  }

  const patchHse = async (action: string, id: string, msg: string) => {
    const res = await fetch('/api/tenant/hse', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, id }),
    })
    const json = await res.json()
    if (!res.ok) {
      toast.error(json.message ?? 'Aksi gagal.')
      return
    }
    toast.success(msg)
    load()
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-tint text-primary">
            <ShieldAlert className="h-[22px] w-[22px]" />
          </span>
          <div>
            <h1 className="text-[22px] font-bold leading-tight tracking-[-0.02em] text-ink sm:text-[26px]">
              K3 Konstruksi (HSE)
            </h1>
            <p className="mt-1 text-sm text-muted">
              Insiden &amp; Near-miss (data cedera dibatasi per role), Inspeksi K3, Izin Kerja (PTW), Registri Pekerja, Toolbox Meeting, dan Statistik LTIFR/TRIR.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Hari Tanpa Kecelakaan" value={kpis.daysWithoutAccident} suffix=" hr" iconName="ShieldCheck" delta="Zero LTI" />
        <KpiCard label="Insiden / Near-Miss" value={kpis.incidentsCount} iconName="AlertTriangle" delta="Tercatat" />
        <KpiCard label="Izin Kerja Aktif" value={kpis.activePermits} iconName="FileCheck" delta="PTW Berlaku" />
        <KpiCard label="LTIFR (per 200rb jam)" value={stats.ltifr} iconName="Activity" delta={`TRIR: ${stats.trir} (validasi K3)`} />
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList>
          <TabsTrigger value="insiden">Insiden &amp; Near-Miss</TabsTrigger>
          <TabsTrigger value="inspeksi">Inspeksi K3</TabsTrigger>
          <TabsTrigger value="ptw">Izin Kerja (PTW)</TabsTrigger>
          <TabsTrigger value="pekerja">Registri Pekerja &amp; Sertifikat</TabsTrigger>
          <TabsTrigger value="toolbox">Toolbox Meeting</TabsTrigger>
        </TabsList>

        <TabsContent value="insiden">
          <Card className="p-4 space-y-3">
            <div className="flex justify-between items-center">
              <h2 className="text-base font-semibold">Laporan Insiden &amp; Near-Miss</h2>
              <Button size="sm" onClick={() => setModalKind('incident')}><Plus className="mr-1 h-4 w-4" /> Laporkan Insiden</Button>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b text-muted uppercase">
                <tr><th className="py-2 pr-3">Nomor</th><th className="py-2 pr-3">Jenis</th><th className="py-2 pr-3">Korban (Sensitif)</th><th className="py-2">Status</th></tr>
              </thead>
              <tbody className="divide-y">
                {incidents.map((i) => (
                  <tr key={i.id}>
                    <td className="py-2 pr-3 font-medium text-primary">{i.nomor}</td>
                    <td className="py-2 pr-3">{i.jenis} ({i.projectNama})</td>
                    <td className="py-2 pr-3">{i.korbanNama ?? '-'}</td>
                    <td className="py-2"><Badge variant={i.status === 'selesai' ? 'success' : 'warning'}>{i.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="inspeksi">
          <Card className="p-4 space-y-3">
            <div className="flex justify-between items-center">
              <h2 className="text-base font-semibold">Inspeksi K3</h2>
              <Button size="sm" onClick={() => setModalKind('inspection')}><Plus className="mr-1 h-4 w-4" /> Input Inspeksi K3</Button>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b text-muted uppercase">
                <tr><th className="py-2 pr-3">Nomor</th><th className="py-2 pr-3">Kategori</th><th className="py-2 pr-3 text-right">Skor</th><th className="py-2">Status</th></tr>
              </thead>
              <tbody className="divide-y">
                {inspections.map((i) => (
                  <tr key={i.id}>
                    <td className="py-2 pr-3 font-medium text-primary">{i.nomor}</td>
                    <td className="py-2 pr-3 uppercase">{i.kategori}</td>
                    <td className="py-2 pr-3 text-right">{Number(i.skorPct)}%</td>
                    <td className="py-2"><Badge variant={i.status === 'ditutup' ? 'success' : 'warning'}>{i.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="ptw">
          <Card className="p-4 space-y-3">
            <div className="flex justify-between items-center">
              <h2 className="text-base font-semibold">Izin Kerja (Permit to Work)</h2>
              <Button size="sm" onClick={() => setModalKind('work_permit')}><Plus className="mr-1 h-4 w-4" /> Ajukan Izin Kerja</Button>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b text-muted uppercase">
                <tr><th className="py-2 pr-3">Nomor</th><th className="py-2 pr-3">Jenis Kerja</th><th className="py-2 pr-3">Berlaku Sampai</th><th className="py-2 pr-3">Status</th><th className="py-2 text-right">Aksi</th></tr>
              </thead>
              <tbody className="divide-y">
                {permits.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2 pr-3 font-medium text-primary">{p.nomor}</td>
                    <td className="py-2 pr-3">{p.jenisKerja} — {p.lokasi}</td>
                    <td className="py-2 pr-3">{formatTanggal(p.berlakuSampai)}</td>
                    <td className="py-2 pr-3"><Badge variant={p.status === 'disetujui' ? 'success' : 'warning'}>{p.status}</Badge></td>
                    <td className="py-2 text-right space-x-1">
                      {p.status === 'diajukan' && (
                        <Button size="sm" onClick={() => patchHse('approve_permit', p.id, 'Izin kerja disetujui.')}><CheckCircle2 className="mr-1 h-3 w-3" /> Setujui</Button>
                      )}
                      {p.status === 'disetujui' && (
                        <Button size="sm" variant="outline" onClick={() => patchHse('close_permit', p.id, 'Izin kerja ditutup.')}>Tutup</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="pekerja">
          <Card className="p-4 space-y-3">
            <div className="flex justify-between items-center">
              <h2 className="text-base font-semibold">Registri Pekerja Proyek &amp; Induksi</h2>
              <Button size="sm" onClick={() => setModalKind('worker')}><Plus className="mr-1 h-4 w-4" /> Daftarkan Pekerja</Button>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b text-muted uppercase">
                <tr><th className="py-2 pr-3">Nama</th><th className="py-2 pr-3">Jabatan</th><th className="py-2 pr-3">Sertifikat</th><th className="py-2">Status Site</th></tr>
              </thead>
              <tbody className="divide-y">
                {workers.map((w) => (
                  <tr key={w.id}>
                    <td className="py-2 pr-3 font-medium">{w.nama}</td>
                    <td className="py-2 pr-3">{w.jabatan}</td>
                    <td className="py-2 pr-3">{w.nomorSertifikat ?? '-'}</td>
                    <td className="py-2"><Badge variant={w.eligible ? 'success' : 'danger'}>{w.eligible ? 'Boleh Masuk Site' : w.ineligibleReason}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="toolbox">
          <Card className="p-4 space-y-3">
            <div className="flex justify-between items-center">
              <h2 className="text-base font-semibold">Toolbox Meeting</h2>
              <Button size="sm" onClick={() => setModalKind('toolbox')}><Plus className="mr-1 h-4 w-4" /> Catat Toolbox Meeting</Button>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b text-muted uppercase">
                <tr><th className="py-2 pr-3">Nomor</th><th className="py-2 pr-3">Topik</th><th className="py-2 pr-3 text-right">Peserta</th><th className="py-2">Tanggal</th></tr>
              </thead>
              <tbody className="divide-y">
                {toolboxes.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2 pr-3 font-medium text-primary">{t.nomor}</td>
                    <td className="py-2 pr-3">{t.topik}</td>
                    <td className="py-2 pr-3 text-right">{t.jumlahPeserta} org</td>
                    <td className="py-2">{formatTanggal(t.tanggal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={Boolean(modalKind)} onOpenChange={(o) => !o && setModalKind(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Input K3 ({modalKind})</DialogTitle></DialogHeader>
          <div className="space-y-3 text-sm">
            <select value={projId} onChange={(e) => setProjId(e.target.value)} className="h-9 w-full rounded-md border bg-white px-2">
              <option value="">-- Pilih Proyek --</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.kode} - {p.nama}</option>)}
            </select>
            <Input placeholder={modalKind === 'worker' ? 'Nama Pekerja' : modalKind === 'toolbox' ? 'Topik Toolbox' : 'Lokasi / Kategori'} value={f1} onChange={(e) => setF1(e.target.value)} />
            <Input placeholder={modalKind === 'incident' ? 'Kronologi kejadian' : modalKind === 'worker' ? 'Jabatan' : 'Detail / Pembicara / Skor'} value={f2} onChange={(e) => setF2(e.target.value)} />
            <Input placeholder={modalKind === 'incident' ? 'Nama Korban (opsional, sensitif)' : modalKind === 'toolbox' ? 'Daftar Peserta (pisahkan koma)' : 'Sertifikat / Temuan'} value={f3} onChange={(e) => setF3(e.target.value)} />
          </div>
          <DialogFooter><Button onClick={submitHse}>Simpan</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
