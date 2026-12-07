'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, FileText, FolderKanban, Plus, Printer } from 'lucide-react'
import { toast } from 'sonner'
import { KpiCard } from '@/components/krevia/KpiCard'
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
import { formatTanggal } from '@/lib/format'

interface DrawingRow {
  id: string
  projectNama: string
  nomorGambar: string
  judul: string
  disiplin: string
  revisi: string
  status: string
  isCurrent: boolean
  acknowledgedByEmails: string[]
}

interface RfiRow {
  id: string
  nomor: string
  projectNama: string
  judul: string
  pertanyaan: string
  jawaban: string | null
  hasCostTimeImpact: boolean
  status: string
}

interface SubmittalRow {
  id: string
  nomor: string
  projectNama: string
  jenis: string
  judul: string
  revisiKe: number
  status: string
}

interface TransmittalRow {
  id: string
  nomor: string
  projectNama: string
  tujuanPihak: string
  namaPenerima: string
  maksud: string
  status: string
}

interface MeetingRow {
  id: string
  nomor: string
  projectNama: string
  judul: string
  tanggalRapat: string
  actions: Array<{ id: string; uraian: string; picEmail: string; status: string }>
}

export function ProjectDocsHubView({
  defaultTab = 'gambar',
}: {
  defaultTab?: 'gambar' | 'transmittal' | 'rfi' | 'submittal' | 'notulen'
}) {
  const [tab, setTab] = useState(defaultTab)
  const [kpis, setKpis] = useState({ activeDrawings: 0, openRfis: 0, pendingSubmittals: 0, overdueActions: 0 })
  const [drawings, setDrawings] = useState<DrawingRow[]>([])
  const [transmittals, setTransmittals] = useState<TransmittalRow[]>([])
  const [rfis, setRfis] = useState<RfiRow[]>([])
  const [submittals, setSubmittals] = useState<SubmittalRow[]>([])
  const [meetings, setMeetings] = useState<MeetingRow[]>([])
  const [projects, setProjects] = useState<Array<{ id: string; kode: string; nama: string }>>([])
  const [loading, setLoading] = useState(true)

  const [createKind, setCreateKind] = useState<'drawing' | 'transmittal' | 'rfi' | 'submittal' | 'meeting' | null>(null)
  const [projId, setProjId] = useState('')
  const [field1, setField1] = useState('')
  const [field2, setField2] = useState('')
  const [field3, setField3] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/tenant/docs')
      const json = await res.json()
      if (res.ok) {
        setKpis(json.kpis ?? kpis)
        setDrawings(json.drawings ?? [])
        setTransmittals(json.transmittals ?? [])
        setRfis(json.rfis ?? [])
        setSubmittals(json.submittals ?? [])
        setMeetings(json.meetings ?? [])
        setProjects(json.projects ?? [])
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const submitDoc = async () => {
    if (!createKind || !projId) return
    const body =
      createKind === 'drawing'
        ? { docKind: 'drawing', projectId: projId, nomorGambar: field1, judul: field2, revisi: field3 || '0', status: 'ifc' }
        : createKind === 'transmittal'
          ? { docKind: 'transmittal', projectId: projId, namaPenerima: field1, daftarDokumen: [field2] }
          : createKind === 'rfi'
            ? { docKind: 'rfi', projectId: projId, judul: field1, pertanyaan: field2, tenggatJawaban: new Date(Date.now() + 7 * 86400000).toISOString() }
            : createKind === 'submittal'
              ? { docKind: 'submittal', projectId: projId, judul: field1, tenggatReview: new Date(Date.now() + 7 * 86400000).toISOString() }
              : { docKind: 'meeting', projectId: projId, judul: field1, keputusan: field2 }

    try {
      const res = await fetch('/api/tenant/docs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal menyimpan dokumen.')
      toast.success('Dokumen proyek berhasil disimpan.')
      setCreateKind(null)
      setField1('')
      setField2('')
      setField3('')
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan.')
    }
  }

  const patchDoc = async (payload: Record<string, unknown>, msg: string) => {
    try {
      const res = await fetch('/api/tenant/docs', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Aksi gagal.')
      toast.success(msg)
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Aksi gagal.')
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-tint text-primary">
            <FolderKanban className="h-[22px] w-[22px]" />
          </span>
          <div>
            <h1 className="text-[22px] font-bold leading-tight tracking-[-0.02em] text-ink sm:text-[26px]">
              Dokumen Proyek (Drawing, Transmittal, RFI, Submittal, Notulen)
            </h1>
            <p className="mt-1 text-sm text-muted">
              Kontrol revisi gambar kerja (otomatis Superseded), transmittal resmi, RFI, submittal material/shop drawing, dan notulen rapat.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Gambar Berlaku (Current)" value={kpis.activeDrawings} iconName="FileText" delta="IFC / Review" />
        <KpiCard label="RFI Terbuka" value={kpis.openRfis} iconName="HelpCircle" delta="Menunggu Jawaban" />
        <KpiCard label="Submittal Menunggu" value={kpis.pendingSubmittals} iconName="Clock" delta="Review Konsultan" />
        <KpiCard label="Action Item Terlambat" value={kpis.overdueActions} iconName="AlertTriangle" delta="Notulen Rapat" />
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList>
          <TabsTrigger value="gambar">Register Gambar</TabsTrigger>
          <TabsTrigger value="transmittal">Transmittal</TabsTrigger>
          <TabsTrigger value="rfi">RFI</TabsTrigger>
          <TabsTrigger value="submittal">Submittal</TabsTrigger>
          <TabsTrigger value="notulen">Notulen Rapat</TabsTrigger>
        </TabsList>

        <TabsContent value="gambar">
          <Card className="p-4 space-y-3">
            <div className="flex justify-between items-center">
              <h2 className="text-base font-semibold">Register Gambar Kerja &amp; Revisi</h2>
              <Button size="sm" onClick={() => setCreateKind('drawing')}><Plus className="mr-1 h-4 w-4" /> Terbitkan Gambar / Revisi</Button>
            </div>
            {loading ? <div className="py-6 text-center text-sm text-muted">Memuat...</div> : (
              <table className="w-full text-left text-xs">
                <thead className="border-b text-muted uppercase">
                  <tr>
                    <th className="py-2 pr-3">No. Gambar</th>
                    <th className="py-2 pr-3">Judul</th>
                    <th className="py-2 pr-3">Rev</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Tanda Terima</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {drawings.map((d) => (
                    <tr key={d.id}>
                      <td className="py-2 pr-3 font-medium text-primary">{d.nomorGambar}</td>
                      <td className="py-2 pr-3">{d.judul} ({d.projectNama})</td>
                      <td className="py-2 pr-3">{d.revisi}</td>
                      <td className="py-2 pr-3"><Badge variant={d.isCurrent ? 'success' : 'muted'}>{d.status}</Badge></td>
                      <td className="py-2 text-right">
                        <Button size="sm" variant="outline" onClick={() => patchDoc({ action: 'acknowledge_drawing', id: d.id }, 'Tanda terima baca dicatat.')}>
                          <CheckCircle2 className="mr-1 h-3 w-3" /> Terima ({d.acknowledgedByEmails.length})
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="transmittal">
          <Card className="p-4 space-y-3">
            <div className="flex justify-between items-center">
              <h2 className="text-base font-semibold">Transmittal Dokumen</h2>
              <Button size="sm" onClick={() => setCreateKind('transmittal')}><Plus className="mr-1 h-4 w-4" /> Buat Transmittal</Button>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b text-muted uppercase">
                <tr><th className="py-2 pr-3">Nomor</th><th className="py-2 pr-3">Penerima</th><th className="py-2 pr-3">Maksud</th><th className="py-2 text-right">Cetak</th></tr>
              </thead>
              <tbody className="divide-y">
                {transmittals.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2 pr-3 font-medium text-primary">{t.nomor}</td>
                    <td className="py-2 pr-3">{t.namaPenerima} ({t.tujuanPihak})</td>
                    <td className="py-2 pr-3">{t.maksud}</td>
                    <td className="py-2 text-right"><Button size="sm" variant="outline" onClick={() => window.open(`/api/tenant/docs/${t.id}/export?type=transmittal`, '_blank')}><Printer className="h-3.5 w-3.5" /></Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="rfi">
          <Card className="p-4 space-y-3">
            <div className="flex justify-between items-center">
              <h2 className="text-base font-semibold">Request for Information (RFI)</h2>
              <Button size="sm" onClick={() => setCreateKind('rfi')}><Plus className="mr-1 h-4 w-4" /> Ajukan RFI</Button>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b text-muted uppercase">
                <tr><th className="py-2 pr-3">Nomor</th><th className="py-2 pr-3">Judul</th><th className="py-2 pr-3">Status</th><th className="py-2 text-right">Aksi</th></tr>
              </thead>
              <tbody className="divide-y">
                {rfis.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2 pr-3 font-medium text-primary">{r.nomor}</td>
                    <td className="py-2 pr-3">{r.judul}</td>
                    <td className="py-2 pr-3"><Badge variant={r.status === 'dijawab' ? 'success' : 'warning'}>{r.status}</Badge></td>
                    <td className="py-2 text-right space-x-1">
                      <Button size="sm" variant="outline" onClick={() => window.open(`/api/tenant/docs/${r.id}/export?type=rfi`, '_blank')}><Printer className="h-3.5 w-3.5" /></Button>
                      {r.status === 'terbuka' && (
                        <Button size="sm" onClick={() => patchDoc({ action: 'answer_rfi', id: r.id, jawaban: 'Sesuai gambar revisi terbaru.', hasCostTimeImpact: false }, 'RFI dijawab.')}>Jawab</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="submittal">
          <Card className="p-4 space-y-3">
            <div className="flex justify-between items-center">
              <h2 className="text-base font-semibold">Submittal Material &amp; Shop Drawing</h2>
              <Button size="sm" onClick={() => setCreateKind('submittal')}><Plus className="mr-1 h-4 w-4" /> Ajukan Submittal</Button>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b text-muted uppercase">
                <tr><th className="py-2 pr-3">Nomor</th><th className="py-2 pr-3">Judul</th><th className="py-2 pr-3">Status</th><th className="py-2 text-right">Aksi</th></tr>
              </thead>
              <tbody className="divide-y">
                {submittals.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2 pr-3 font-medium text-primary">{s.nomor}</td>
                    <td className="py-2 pr-3">{s.judul} ({s.jenis})</td>
                    <td className="py-2 pr-3"><Badge variant={s.status === 'disetujui' ? 'success' : 'warning'}>{s.status}</Badge></td>
                    <td className="py-2 text-right space-x-1">
                      <Button size="sm" variant="outline" onClick={() => window.open(`/api/tenant/docs/${s.id}/export?type=submittal`, '_blank')}><Printer className="h-3.5 w-3.5" /></Button>
                      {s.status === 'diajukan' && (
                        <Button size="sm" onClick={() => patchDoc({ action: 'review_submittal', id: s.id, status: 'disetujui' }, 'Submittal disetujui.')}>Setujui</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="notulen">
          <Card className="p-4 space-y-3">
            <div className="flex justify-between items-center">
              <h2 className="text-base font-semibold">Notulen Rapat &amp; Tindak Lanjut</h2>
              <Button size="sm" onClick={() => setCreateKind('meeting')}><Plus className="mr-1 h-4 w-4" /> Buat Notulen</Button>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b text-muted uppercase">
                <tr><th className="py-2 pr-3">Nomor</th><th className="py-2 pr-3">Judul</th><th className="py-2 pr-3">Tanggal</th><th className="py-2 text-right">Cetak</th></tr>
              </thead>
              <tbody className="divide-y">
                {meetings.map((m) => (
                  <tr key={m.id}>
                    <td className="py-2 pr-3 font-medium text-primary">{m.nomor}</td>
                    <td className="py-2 pr-3">{m.judul}</td>
                    <td className="py-2 pr-3">{formatTanggal(m.tanggalRapat)}</td>
                    <td className="py-2 text-right"><Button size="sm" variant="outline" onClick={() => window.open(`/api/tenant/docs/${m.id}/export?type=meeting`, '_blank')}><Printer className="h-3.5 w-3.5" /></Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={Boolean(createKind)} onOpenChange={(o) => !o && setCreateKind(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Tambah Dokumen Proyek ({createKind})</DialogTitle></DialogHeader>
          <div className="space-y-3 text-sm">
            <select value={projId} onChange={(e) => setProjId(e.target.value)} className="h-9 w-full rounded-md border bg-white px-2">
              <option value="">-- Pilih Proyek --</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.kode} - {p.nama}</option>)}
            </select>
            <Input
              placeholder={createKind === 'drawing' ? 'Nomor Gambar (mis. STR-101)' : createKind === 'transmittal' ? 'Nama Penerima' : 'Judul Dokumen'}
              value={field1}
              onChange={(e) => setField1(e.target.value)}
            />
            {createKind !== 'submittal' && (
              <Input
                placeholder={createKind === 'drawing' ? 'Judul Gambar' : createKind === 'rfi' ? 'Pertanyaan Teknis' : createKind === 'transmittal' ? 'Daftar Dokumen' : 'Keputusan Rapat'}
                value={field2}
                onChange={(e) => setField2(e.target.value)}
              />
            )}
            {createKind === 'drawing' && (
              <Input placeholder="Revisi (mis. A, B, 0, 1)" value={field3} onChange={(e) => setField3(e.target.value)} />
            )}
          </div>
          <DialogFooter><Button onClick={submitDoc}>Simpan</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
