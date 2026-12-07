'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Plus, ShieldAlert, Wrench } from 'lucide-react'
import { toast } from 'sonner'
import { KpiCard } from '@/components/krevia/KpiCard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatRupiah, formatTanggal } from '@/lib/format'

export function QcHubView({
  defaultTab = 'inspeksi',
}: {
  defaultTab?: 'inspeksi' | 'punch' | 'ncr' | 'uji' | 'hold'
}) {
  const [tab, setTab] = useState(defaultTab)
  const [kpis, setKpis] = useState({ totalIns: 0, passRatePct: 100, openPunchCount: 0, openNcrCount: 0 })
  const [inspections, setInspections] = useState<Array<{ id: string; nomor: string; projectNama: string; lokasi: string; hasilAkhir: string; status: string }>>([])
  const [punchLists, setPunchLists] = useState<Array<{ id: string; nomor: string; projectNama: string; uraian: string; tenggat: string; status: string }>>([])
  const [ncrs, setNcrs] = useState<Array<{ id: string; nomor: string; projectNama: string; uraian: string; tingkatKeparahan: string; estimasiBiaya: string; status: string }>>([])
  const [tests, setTests] = useState<Array<{ id: string; nomorSampel: string; projectNama: string; jenisUji: string; hasilNilai: string; syaratMinimum: string; satuan: string; statusLulus: string }>>([])
  const [holdPoints, setHoldPoints] = useState<Array<{ id: string; projectNama: string; wbsNama: string; judul: string; policy: string; isPassed: boolean }>>([])
  const [meta, setMeta] = useState<{ projects: Array<{ id: string; kode: string; nama: string }>; wbsItems: Array<{ id: string; projectId: string; kodeWbs: string; nama: string }> } | null>(null)

  const [modalKind, setModalKind] = useState<'inspection' | 'punch_list' | 'ncr' | 'material_test' | 'hold_point' | null>(null)
  const [projId, setProjId] = useState('')
  const [wbsId, setWbsId] = useState('')
  const [f1, setF1] = useState('')
  const [f2, setF2] = useState('')
  const [f3, setF3] = useState('')

  const load = useCallback(async () => {
    const res = await fetch('/api/tenant/qc')
    const json = await res.json()
    if (res.ok) {
      setKpis(json.kpis ?? kpis)
      setInspections(json.inspections ?? [])
      setPunchLists(json.punchLists ?? [])
      setNcrs(json.ncrs ?? [])
      setTests(json.materialTests ?? [])
      setHoldPoints(json.holdPoints ?? [])
      setMeta(json.meta ?? null)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const submitQc = async () => {
    if (!modalKind || !projId) return
    const body =
      modalKind === 'inspection'
        ? { kind: 'inspection', projectId: projId, wbsItemId: wbsId || null, lokasi: f1, items: [{ uraian: f2 || 'Pemeriksaan Mutu Utama', isKritis: true, hasil: 'lulus' }] }
        : modalKind === 'punch_list'
          ? { kind: 'punch_list', projectId: projId, lokasi: f1, uraian: f2, tenggat: new Date(Date.now() + 7 * 86400000).toISOString() }
          : modalKind === 'ncr'
            ? { kind: 'ncr', projectId: projId, uraian: f1, capaTindakan: f2, estimasiBiaya: Number(f3 || 0), tenggat: new Date(Date.now() + 7 * 86400000).toISOString() }
            : modalKind === 'hold_point'
              ? { kind: 'hold_point', projectId: projId, wbsItemId: wbsId, judul: f1 }
              : { kind: 'material_test', projectId: projId, jenisUji: f1, hasilNilai: Number(f2 || 0), syaratMinimum: Number(f3 || 0) }

    const res = await fetch('/api/tenant/qc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const json = await res.json()
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal menyimpan data QC.')
      return
    }
    toast.success('Data QC berhasil disimpan.')
    setModalKind(null)
    setF1(''); setF2(''); setF3('')
    load()
  }

  const patchQc = async (payload: Record<string, unknown>, msg: string) => {
    const res = await fetch('/api/tenant/qc', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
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
            <Wrench className="h-[22px] w-[22px]" />
          </span>
          <div>
            <h1 className="text-[22px] font-bold leading-tight tracking-[-0.02em] text-ink sm:text-[26px]">
              QC Lapangan &amp; Pengendalian Mutu
            </h1>
            <p className="mt-1 text-sm text-muted">
              Inspeksi pekerjaan, Hold Point WBS, Punch List (terhubung ke PHO), NCR/CAPA, dan Uji Material.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Total Inspeksi" value={kpis.totalIns} iconName="CheckSquare" delta="Inspeksi QC" />
        <KpiCard label="Tingkat Lulus" value={kpis.passRatePct} suffix="%" iconName="Award" delta="Diterima / Bersyarat" />
        <KpiCard label="Punch List Terbuka" value={kpis.openPunchCount} iconName="ListChecks" delta="Perlu Perbaikan" />
        <KpiCard label="NCR Terbuka" value={kpis.openNcrCount} iconName="AlertOctagon" delta="CAPA Aktif" />
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList>
          <TabsTrigger value="inspeksi">Inspeksi QC</TabsTrigger>
          <TabsTrigger value="hold">Hold Point</TabsTrigger>
          <TabsTrigger value="punch">Punch List</TabsTrigger>
          <TabsTrigger value="ncr">NCR &amp; CAPA</TabsTrigger>
          <TabsTrigger value="uji">Uji Material</TabsTrigger>
        </TabsList>

        <TabsContent value="inspeksi">
          <Card className="p-4 space-y-3">
            <div className="flex justify-between items-center">
              <h2 className="text-base font-semibold">Inspeksi Pekerjaan</h2>
              <Button size="sm" onClick={() => setModalKind('inspection')}><Plus className="mr-1 h-4 w-4" /> Input Inspeksi</Button>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b text-muted uppercase">
                <tr><th className="py-2 pr-3">Nomor</th><th className="py-2 pr-3">Proyek / Lokasi</th><th className="py-2 pr-3">Hasil</th><th className="py-2 pr-3">Status</th><th className="py-2 text-right">Aksi</th></tr>
              </thead>
              <tbody className="divide-y">
                {inspections.map((i) => (
                  <tr key={i.id}>
                    <td className="py-2 pr-3 font-medium text-primary">{i.nomor}</td>
                    <td className="py-2 pr-3">{i.projectNama} ({i.lokasi || '-'})</td>
                    <td className="py-2 pr-3"><Badge variant={i.hasilAkhir === 'ditolak' ? 'danger' : 'success'}>{i.hasilAkhir}</Badge></td>
                    <td className="py-2 pr-3"><Badge variant={i.status === 'disetujui' ? 'success' : 'warning'}>{i.status}</Badge></td>
                    <td className="py-2 text-right">
                      {i.status === 'menunggu_approval' && (
                        <Button size="sm" onClick={() => patchQc({ action: 'approve_inspection', id: i.id }, 'Inspeksi QC disetujui.')}>
                          <CheckCircle2 className="mr-1 h-3 w-3" /> Setujui
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="hold">
          <Card className="p-4 space-y-3">
            <div className="flex justify-between items-center">
              <h2 className="text-base font-semibold">Hold Point WBS</h2>
              <Button size="sm" onClick={() => setModalKind('hold_point')}><Plus className="mr-1 h-4 w-4" /> Tambah Hold Point</Button>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b text-muted uppercase">
                <tr><th className="py-2 pr-3">Proyek / WBS</th><th className="py-2 pr-3">Hold Point</th><th className="py-2 pr-3">Kebijakan</th><th className="py-2">Status</th></tr>
              </thead>
              <tbody className="divide-y">
                {holdPoints.map((hp) => (
                  <tr key={hp.id}>
                    <td className="py-2 pr-3">{hp.projectNama} — {hp.wbsNama}</td>
                    <td className="py-2 pr-3 font-medium">{hp.judul}</td>
                    <td className="py-2 pr-3 uppercase">{hp.policy}</td>
                    <td className="py-2"><Badge variant={hp.isPassed ? 'success' : 'danger'}>{hp.isPassed ? 'Lulus' : 'Menunggu QC'}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="punch">
          <Card className="p-4 space-y-3">
            <div className="flex justify-between items-center">
              <h2 className="text-base font-semibold">Punch List</h2>
              <Button size="sm" onClick={() => setModalKind('punch_list')}><Plus className="mr-1 h-4 w-4" /> Tambah Punch List</Button>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b text-muted uppercase">
                <tr><th className="py-2 pr-3">Nomor</th><th className="py-2 pr-3">Temuan</th><th className="py-2 pr-3">Tenggat</th><th className="py-2 pr-3">Status</th><th className="py-2 text-right">Aksi</th></tr>
              </thead>
              <tbody className="divide-y">
                {punchLists.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2 pr-3 font-medium text-primary">{p.nomor}</td>
                    <td className="py-2 pr-3">{p.uraian}</td>
                    <td className="py-2 pr-3">{formatTanggal(p.tenggat)}</td>
                    <td className="py-2 pr-3"><Badge variant={p.status === 'ditutup' ? 'success' : 'warning'}>{p.status}</Badge></td>
                    <td className="py-2 text-right">
                      {p.status !== 'ditutup' && (
                        <Button size="sm" variant="outline" onClick={() => patchQc({ action: 'update_punch_status', id: p.id, status: 'ditutup' }, 'Punch list ditutup.')}>Tutup</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="ncr">
          <Card className="p-4 space-y-3">
            <div className="flex justify-between items-center">
              <h2 className="text-base font-semibold">Non-Conformance Report (NCR &amp; CAPA)</h2>
              <Button size="sm" onClick={() => setModalKind('ncr')}><Plus className="mr-1 h-4 w-4" /> Buat NCR</Button>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b text-muted uppercase">
                <tr><th className="py-2 pr-3">Nomor</th><th className="py-2 pr-3">Uraian</th><th className="py-2 pr-3 text-right">Estimasi Biaya</th><th className="py-2 pr-3">Status</th><th className="py-2 text-right">Aksi</th></tr>
              </thead>
              <tbody className="divide-y">
                {ncrs.map((n) => (
                  <tr key={n.id}>
                    <td className="py-2 pr-3 font-medium text-primary">{n.nomor}</td>
                    <td className="py-2 pr-3">{n.uraian}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{formatRupiah(Number(n.estimasiBiaya))}</td>
                    <td className="py-2 pr-3"><Badge variant={n.status === 'ditutup' ? 'success' : 'danger'}>{n.status}</Badge></td>
                    <td className="py-2 text-right">
                      {n.status !== 'ditutup' && (
                        <Button size="sm" variant="outline" onClick={() => patchQc({ action: 'update_ncr_status', id: n.id, status: 'ditutup' }, 'NCR ditutup.')}>Tutup</Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="uji">
          <Card className="p-4 space-y-3">
            <div className="flex justify-between items-center">
              <h2 className="text-base font-semibold">Uji Material</h2>
              <Button size="sm" onClick={() => setModalKind('material_test')}><Plus className="mr-1 h-4 w-4" /> Catat Uji Material</Button>
            </div>
            <table className="w-full text-left text-xs">
              <thead className="border-b text-muted uppercase">
                <tr><th className="py-2 pr-3">Sampel</th><th className="py-2 pr-3">Jenis Uji</th><th className="py-2 pr-3 text-right">Hasil / Syarat</th><th className="py-2">Status</th></tr>
              </thead>
              <tbody className="divide-y">
                {tests.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2 pr-3 font-medium text-primary">{t.nomorSampel}</td>
                    <td className="py-2 pr-3">{t.jenisUji}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{Number(t.hasilNilai)} / {Number(t.syaratMinimum)} {t.satuan}</td>
                    <td className="py-2"><Badge variant={t.statusLulus === 'lulus' ? 'success' : 'danger'}>{t.statusLulus}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={Boolean(modalKind)} onOpenChange={(o) => !o && setModalKind(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Input QC ({modalKind})</DialogTitle></DialogHeader>
          <div className="space-y-3 text-sm">
            <select value={projId} onChange={(e) => setProjId(e.target.value)} className="h-9 w-full rounded-md border bg-white px-2">
              <option value="">-- Pilih Proyek --</option>
              {meta?.projects.map((p) => <option key={p.id} value={p.id}>{p.kode} - {p.nama}</option>)}
            </select>
            {(modalKind === 'inspection' || modalKind === 'hold_point') && (
              <select value={wbsId} onChange={(e) => setWbsId(e.target.value)} className="h-9 w-full rounded-md border bg-white px-2">
                <option value="">-- Pilih WBS (opsional untuk inspeksi) --</option>
                {meta?.wbsItems.filter((w) => !projId || w.projectId === projId).map((w) => <option key={w.id} value={w.id}>{w.kodeWbs} - {w.nama}</option>)}
              </select>
            )}
            <Input
              placeholder={modalKind === 'material_test' ? 'Jenis Uji (mis. Kuat Tekan Beton 28h)' : modalKind === 'hold_point' ? 'Judul Hold Point' : 'Lokasi / Uraian'}
              value={f1}
              onChange={(e) => setF1(e.target.value)}
            />
            {modalKind !== 'hold_point' && (
              <Input
                placeholder={modalKind === 'material_test' ? 'Nilai Hasil Uji' : 'Detail / CAPA'}
                value={f2}
                onChange={(e) => setF2(e.target.value)}
              />
            )}
            {(modalKind === 'material_test' || modalKind === 'ncr') && (
              <Input
                placeholder={modalKind === 'material_test' ? 'Syarat Minimum' : 'Estimasi Biaya (Rp)'}
                value={f3}
                onChange={(e) => setF3(e.target.value)}
              />
            )}
          </div>
          <DialogFooter><Button onClick={submitQc}>Simpan</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
