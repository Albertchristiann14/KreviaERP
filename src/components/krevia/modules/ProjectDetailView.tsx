'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, CheckCircle2, FileDown, FileSpreadsheet, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { AttachmentPanel } from '@/components/krevia/AttachmentPanel'
import { AuditHistoryTab } from '@/components/krevia/AuditHistoryTab'
import { KpiCard } from '@/components/krevia/KpiCard'
import { SimpleChart } from '@/components/krevia/SimpleChart'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatTanggal } from '@/lib/format'
import { BudgetVsActualSection } from './BudgetVsActualSection'

interface WbsRow {
  id: string
  parentId: string | null
  kodeWbs: string
  nama: string
  bobotPercent: string
  tanggalMulaiRencana: string
  tanggalSelesaiRencana: string
  progresHitung: number
}

interface MilestoneRow {
  id: string
  nama: string
  targetTanggal: string
  aktualTanggal: string | null
  statusHitung: 'rencana' | 'tercapai' | 'terlambat'
}

interface ProgressRow {
  id: string
  wbsItemId: string
  periodeLabel: string
  progresRencana: string
  progresAktual: string
  status: string
}

interface ProjectDetailData {
  project: {
    id: string
    kode: string
    nama: string
    lokasi: string
    jenis: string
    nilaiKontrak: string
    tanggalMulai: string
    tanggalSelesai: string
    status: string
    version: number
    progresFisik: number
  }
  wbs: WbsRow[]
  wbsValidation: { valid: boolean; errors: string[] }
  progressEntries: ProgressRow[]
  sCurve: Array<{ periode: string; rencana: number; aktual: number }>
  milestones: MilestoneRow[]
  team: Array<{ userId: string; nama: string; email: string; roleLabel: string }>
}

export function ProjectDetailView({
  projectId,
  defaultTab = 'ringkasan',
}: {
  projectId: string
  defaultTab?: string
}) {
  const [data, setData] = useState<ProjectDetailData | null>(null)
  const [loading, setLoading] = useState(true)

  // WBS Form
  const [kodeWbs, setKodeWbs] = useState('1.1')
  const [namaWbs, setNamaWbs] = useState('')
  const [parentId, setParentId] = useState('')
  const [bobot, setBobot] = useState('25')
  const [wbsStart, setWbsStart] = useState('2026-12-01')
  const [wbsEnd, setWbsEnd] = useState('2027-02-28')

  // Progress Form
  const [progWbsId, setProgWbsId] = useState('')
  const [periodeLabel, setPeriodeLabel] = useState('Minggu 1')
  const [progRencana, setProgRencana] = useState('10')
  const [progAktual, setProgAktual] = useState('10')

  // Milestone Form
  const [msNama, setMsNama] = useState('')
  const [msDate, setMsDate] = useState('2027-01-31')

  async function load() {
    setLoading(true)
    const res = await fetch(`/api/tenant/projects/${projectId}`)
    if (res.ok) {
      const json = (await res.json()) as ProjectDetailData
      setData(json)
      if (json.wbs[0] && !progWbsId) setProgWbsId(json.wbs[0].id)
    }
    setLoading(false)
  }

  useEffect(() => {
    void load()
  }, [projectId])

  async function addWbs() {
    if (!namaWbs.trim()) return
    const res = await fetch(`/api/tenant/projects/${projectId}/wbs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        parentId: parentId || null,
        kodeWbs,
        nama: namaWbs,
        bobotPercent: bobot,
        tanggalMulaiRencana: wbsStart,
        tanggalSelesaiRencana: wbsEnd,
      }),
    })
    const json = (await res.json().catch(() => ({}))) as { message?: string }
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal menambah WBS.')
      return
    }
    toast.success('Item WBS ditambahkan.')
    setNamaWbs('')
    await load()
  }

  async function deleteWbs(wbsId: string) {
    const res = await fetch(`/api/tenant/projects/${projectId}/wbs?wbsId=${wbsId}`, {
      method: 'DELETE',
    })
    if (res.ok) {
      toast.success('Item WBS dihapus.')
      await load()
    }
  }

  async function addProgress() {
    if (!progWbsId) return
    const res = await fetch(`/api/tenant/projects/${projectId}/progress`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        wbsItemId: progWbsId,
        periodeLabel,
        tanggalPeriode: new Date().toISOString().slice(0, 10),
        progresRencana: progRencana,
        progresAktual: progAktual,
      }),
    })
    if (res.ok) {
      toast.success('Progres fisik dicatat.')
      await load()
    } else {
      const err = (await res.json().catch(() => ({}))) as { message?: string }
      toast.error(err.message ?? 'Gagal menyimpan progres.')
    }
  }

  async function addMilestone() {
    if (!msNama.trim()) return
    const res = await fetch(`/api/tenant/projects/${projectId}/milestones`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nama: msNama, targetTanggal: msDate }),
    })
    if (res.ok) {
      toast.success('Milestone ditambahkan.')
      setMsNama('')
      await load()
    }
  }

  async function completeMilestone(milestoneId: string) {
    const res = await fetch(`/api/tenant/projects/${projectId}/milestones`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ milestoneId }),
    })
    if (res.ok) {
      toast.success('Milestone ditandai tercapai.')
      await load()
    }
  }

  if (loading || !data) {
    return <p className="text-sm text-muted">Memuat detail proyek…</p>
  }

  const { project, wbs, wbsValidation, progressEntries, sCurve, milestones, team } = data
  const projStartMs = new Date(project.tanggalMulai).getTime()
  const projEndMs = Math.max(projStartMs + 86_400_000, new Date(project.tanggalSelesai).getTime())
  const totalDuration = projEndMs - projStartMs
  const remainingDays = Math.max(0, Math.ceil((projEndMs - Date.now()) / 86_400_000))

  return (
    <div className="space-y-6">
      <Link
        href="/module/project-management"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:text-primary"
      >
        <ArrowLeft className="h-4 w-4" />
        Kembali ke Daftar Proyek
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-xs font-semibold text-accent">{project.kode}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-[-0.02em] text-ink">{project.nama}</h1>
          <p className="mt-1 text-sm text-muted">
            {project.jenis} · {project.lokasi} · {formatTanggal(project.tanggalMulai)} –{' '}
            {formatTanggal(project.tanggalSelesai)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/api/tenant/projects/${project.id}/export?format=xlsx`}
            target="_blank"
            rel="noreferrer"
          >
            <Button variant="outline" size="sm">
              <FileSpreadsheet className="h-4 w-4" />
              Excel
            </Button>
          </a>
          <a
            href={`/api/tenant/projects/${project.id}/export?format=pdf`}
            target="_blank"
            rel="noreferrer"
          >
            <Button variant="outline" size="sm">
              <FileDown className="h-4 w-4" />
              Cetak PDF
            </Button>
          </a>
          <Badge variant="success">{project.status}</Badge>
        </div>
      </div>

      <Tabs defaultValue={defaultTab}>
        <TabsList>
          <TabsTrigger value="ringkasan">Ringkasan</TabsTrigger>
          <TabsTrigger value="budget">Budget vs Realisasi</TabsTrigger>
          <TabsTrigger value="wbs">WBS ({wbs.length})</TabsTrigger>
          <TabsTrigger value="gantt">Gantt</TabsTrigger>
          <TabsTrigger value="progres">Progres &amp; S-Curve</TabsTrigger>
          <TabsTrigger value="milestone">Milestone ({milestones.length})</TabsTrigger>
          <TabsTrigger value="dokumen">Kontrak &amp; Tim</TabsTrigger>
          <TabsTrigger value="riwayat">Riwayat</TabsTrigger>
        </TabsList>

        <TabsContent value="ringkasan" className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <KpiCard
              label="Nilai Kontrak"
              value={Number(project.nilaiKontrak)}
              prefix="Rp"
              iconName="Receipt"
            />
            <KpiCard
              label="Progres Fisik"
              value={project.progresFisik}
              suffix="%"
              iconName="TrendingUp"
            />
            <KpiCard label="Sisa Waktu" value={remainingDays} suffix="hari" iconName="CalendarDays" />
            <KpiCard
              label="Biaya Terealisasi"
              value={0}
              prefix="Rp"
              delta="Terhubung di Fase 3–4"
              iconName="Wallet"
            />
          </div>
        </TabsContent>

        <TabsContent value="budget" className="space-y-4">
          <BudgetVsActualSection projectId={projectId} />
        </TabsContent>

        <TabsContent value="wbs" className="space-y-4">
          {!wbsValidation.valid && (
            <div className="rounded-[10px] border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-status-warning">
              {wbsValidation.errors[0]}
            </div>
          )}

          <Card className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-6">
            <Input
              placeholder="Kode (1.1)"
              value={kodeWbs}
              onChange={(e) => setKodeWbs(e.target.value)}
            />
            <Input
              placeholder="Nama pekerjaan WBS"
              value={namaWbs}
              onChange={(e) => setNamaWbs(e.target.value)}
              className="sm:col-span-2"
            />
            <select
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="h-11 rounded-[10px] border border-line bg-white px-3 text-xs"
            >
              <option value="">Level Utama (Root)</option>
              {wbs.map((w) => (
                <option key={w.id} value={w.id}>
                  Induk: {w.kodeWbs} {w.nama}
                </option>
              ))}
            </select>
            <Input
              type="number"
              placeholder="Bobot %"
              value={bobot}
              onChange={(e) => setBobot(e.target.value)}
            />
            <Button type="button" onClick={addWbs}>
              <Plus className="h-4 w-4" />
              Tambah WBS
            </Button>
            <Input
              type="date"
              value={wbsStart}
              onChange={(e) => setWbsStart(e.target.value)}
              className="sm:col-span-3"
            />
            <Input
              type="date"
              value={wbsEnd}
              onChange={(e) => setWbsEnd(e.target.value)}
              className="sm:col-span-3"
            />
          </Card>

          <Card className="overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-page/70 text-[11px] font-semibold uppercase text-muted">
                  <th className="px-5 py-3">Kode WBS</th>
                  <th className="px-5 py-3">Pekerjaan</th>
                  <th className="px-5 py-3">Jadwal Rencana</th>
                  <th className="px-5 py-3 text-right">Bobot</th>
                  <th className="px-5 py-3 text-right">Progres</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {wbs.map((w) => (
                  <tr key={w.id} className="hover:bg-page/50">
                    <td className="px-5 py-3 font-mono text-xs font-semibold text-primary">
                      {w.parentId ? `↳ ${w.kodeWbs}` : w.kodeWbs}
                    </td>
                    <td className="px-5 py-3 font-medium text-ink">{w.nama}</td>
                    <td className="px-5 py-3 text-xs text-muted">
                      {formatTanggal(w.tanggalMulaiRencana)} –{' '}
                      {formatTanggal(w.tanggalSelesaiRencana)}
                    </td>
                    <td className="px-5 py-3 text-right font-semibold text-ink">
                      {Number(w.bobotPercent).toFixed(2)}%
                    </td>
                    <td className="px-5 py-3 text-right font-semibold text-accent">
                      {w.progresHitung}%
                    </td>
                    <td className="px-5 py-3 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => deleteWbs(w.id)}
                        aria-label="Hapus WBS"
                      >
                        <Trash2 className="h-4 w-4 text-status-danger" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="gantt">
          <Card className="p-5">
            <h3 className="mb-4 text-sm font-semibold text-ink">Jadwal Gantt Sederhana</h3>
            {wbs.length === 0 ? (
              <p className="text-xs text-muted">Tambahkan item WBS untuk melihat timeline Gantt.</p>
            ) : (
              <div className="space-y-3">
                {wbs.map((w) => {
                  const s = new Date(w.tanggalMulaiRencana).getTime()
                  const e = new Date(w.tanggalSelesaiRencana).getTime()
                  const leftPct = Math.max(
                    0,
                    Math.min(95, ((s - projStartMs) / totalDuration) * 100),
                  )
                  const widthPct = Math.max(
                    5,
                    Math.min(100 - leftPct, ((e - s) / totalDuration) * 100),
                  )
                  return (
                    <div key={w.id} className="grid grid-cols-12 items-center gap-3 text-xs">
                      <div className="col-span-4 truncate font-medium text-ink">
                        <span className="font-mono text-primary">{w.kodeWbs}</span> {w.nama}
                      </div>
                      <div className="col-span-8 h-6 rounded-[6px] bg-page p-1">
                        <div
                          className="relative h-full rounded-[4px] bg-tint"
                          style={{ marginLeft: `${leftPct}%`, width: `${widthPct}%` }}
                        >
                          <div
                            className="h-full rounded-[4px] bg-primary"
                            style={{ width: `${Math.min(100, w.progresHitung)}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="progres" className="space-y-4">
          {sCurve.length > 0 && (
            <SimpleChart
              title="S-Curve: Rencana vs Realisasi Kumulatif"
              subtitle="Berdasarkan progres yang disetujui (%)"
              type="line"
              unit="percent"
              axisKey="periode"
              series={[
                { key: 'rencana', label: 'Rencana (%)', color: '#94A3B8' },
                { key: 'aktual', label: 'Aktual (%)', color: '#1E4A9E' },
              ]}
              data={sCurve}
            />
          )}

          <Card className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-5">
            <select
              value={progWbsId}
              onChange={(e) => setProgWbsId(e.target.value)}
              className="h-11 rounded-[10px] border border-line bg-white px-3 text-xs sm:col-span-2"
            >
              {wbs.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.kodeWbs} — {w.nama}
                </option>
              ))}
            </select>
            <Input
              placeholder="Periode (Minggu 1)"
              value={periodeLabel}
              onChange={(e) => setPeriodeLabel(e.target.value)}
            />
            <Input
              type="number"
              placeholder="Rencana %"
              value={progRencana}
              onChange={(e) => setProgRencana(e.target.value)}
            />
            <div className="flex gap-2">
              <Input
                type="number"
                placeholder="Aktual %"
                value={progAktual}
                onChange={(e) => setProgAktual(e.target.value)}
              />
              <Button type="button" onClick={addProgress}>
                Simpan
              </Button>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-page/70 font-semibold uppercase text-muted">
                  <th className="px-5 py-3">Periode</th>
                  <th className="px-5 py-3 text-right">Rencana</th>
                  <th className="px-5 py-3 text-right">Aktual</th>
                  <th className="px-5 py-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {progressEntries.map((pe) => (
                  <tr key={pe.id}>
                    <td className="px-5 py-3 font-medium text-ink">{pe.periodeLabel}</td>
                    <td className="px-5 py-3 text-right text-muted">{pe.progresRencana}%</td>
                    <td className="px-5 py-3 text-right font-semibold text-primary">
                      {pe.progresAktual}%
                    </td>
                    <td className="px-5 py-3 text-right">
                      <Badge variant={pe.status === 'disetujui' ? 'success' : 'warning'}>
                        {pe.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="milestone" className="space-y-4">
          <Card className="flex flex-wrap gap-3 p-5">
            <Input
              placeholder="Nama milestone"
              value={msNama}
              onChange={(e) => setMsNama(e.target.value)}
              className="flex-1 min-w-[200px]"
            />
            <Input
              type="date"
              value={msDate}
              onChange={(e) => setMsDate(e.target.value)}
              className="w-44"
            />
            <Button type="button" onClick={addMilestone}>
              <Plus className="h-4 w-4" />
              Tambah Milestone
            </Button>
          </Card>

          <Card className="divide-y divide-line">
            {milestones.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-4 px-5 py-3.5">
                <div>
                  <p className="text-sm font-semibold text-ink">{m.nama}</p>
                  <p className="text-xs text-muted">Target: {formatTanggal(m.targetTanggal)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge
                    variant={
                      m.statusHitung === 'tercapai'
                        ? 'success'
                        : m.statusHitung === 'terlambat'
                          ? 'danger'
                          : 'default'
                    }
                  >
                    {m.statusHitung}
                  </Badge>
                  {m.statusHitung !== 'tercapai' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      onClick={() => completeMilestone(m.id)}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Tercapai
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </Card>
        </TabsContent>

        <TabsContent value="dokumen" className="space-y-4">
          <AttachmentPanel entityType="project" entityId={project.id} />
          <Card className="p-5">
            <h3 className="mb-3 text-sm font-semibold text-ink">Tim Proyek</h3>
            <div className="divide-y divide-line text-xs">
              {team.map((t) => (
                <div key={t.userId} className="flex items-center justify-between py-2.5">
                  <span className="font-medium text-ink">
                    {t.nama} ({t.email})
                  </span>
                  <Badge variant="default">{t.roleLabel}</Badge>
                </div>
              ))}
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="riwayat">
          <AuditHistoryTab tableName="projects" recordId={project.id} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
