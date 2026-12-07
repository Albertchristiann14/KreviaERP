'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, FileDiff, Plus, Printer, Send } from 'lucide-react'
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

interface VoRow {
  id: string
  nomor: string
  projectId: string
  projectNama: string
  ownerContractId: string | null
  ownerContractNomor: string
  judul: string
  pemicu: string
  tipeVo: string
  dampakWaktuHari: number
  deltaNilaiOwner: string
  deltaBiayaRab: string
  deltaMargin: string
  nilaiDisepakati: string | null
  isWorkStarted: boolean
  voPercentOfContract: number
  status: string
}

interface OwnerAddendumRow {
  id: string
  nomor: string
  contractNomor: string
  projectNama: string
  voNomor: string
  addendumKe: number
  nilaiPerubahan: string
  nilaiKontrakEfektifBaru: string
  tambahanHari: number
  draftRabId: string | null
  status: string
}

interface SubconAddendumRow {
  id: string
  nomor: string
  contractNomor: string
  projectNama: string
  addendumKe: number
  nilaiPerubahan: string
  nilaiKontrakEfektifBaru: string
  tambahanHari: number
  status: string
}

const BADGE: Record<string, 'default' | 'success' | 'warning' | 'danger' | 'muted'> = {
  draft: 'muted',
  dievaluasi: 'default',
  diajukan_internal: 'warning',
  disetujui_internal: 'default',
  diajukan_owner: 'warning',
  negosiasi: 'warning',
  disetujui_owner: 'success',
  ditolak_owner: 'danger',
  addendum_diterbitkan: 'success',
  disetujui: 'success',
  menunggu_approval: 'warning',
}

export function VariationOrderHubView({
  defaultTab = 'vo',
}: {
  defaultTab?: 'vo' | 'evaluasi' | 'addendum'
}) {
  const [tab, setTab] = useState(defaultTab)
  const [vos, setVos] = useState<VoRow[]>([])
  const [kpis, setKpis] = useState({
    totalVoCount: 0,
    approvedValue: '0.00',
    pendingCount: 0,
    workStartedRiskCount: 0,
  })
  const [meta, setMeta] = useState<{
    projects: Array<{ id: string; kode: string; nama: string; nilaiKontrak: string }>
    ownerContracts: Array<{ id: string; nomor: string; projectId: string }>
  } | null>(null)
  const [ownerAdds, setOwnerAdds] = useState<OwnerAddendumRow[]>([])
  const [subconAdds, setSubconAdds] = useState<SubconAddendumRow[]>([])
  const [approvedVos, setApprovedVos] = useState<Array<{ id: string; nomor: string; judul: string; ownerContractId: string | null }>>([])
  const [subconList, setSubconList] = useState<Array<{ id: string; nomor: string; judul: string }>>([])
  const [loading, setLoading] = useState(true)

  // Modal Buat VO
  const [voOpen, setVoOpen] = useState(false)
  const [vProj, setVProj] = useState('')
  const [vOc, setVOc] = useState('')
  const [vJudul, setVJudul] = useState('')
  const [vPemicu, setVPemicu] = useState<'permintaan_owner' | 'perubahan_desain' | 'kondisi_lapangan' | 'kesalahan_data'>('permintaan_owner')
  const [vHari, setVHari] = useState('0')
  const [vWorkStarted, setVWorkStarted] = useState(false)
  const [vItemUraian, setVItemUraian] = useState('')
  const [vItemVol, setVItemVol] = useState('1')
  const [vItemOwnerPrice, setVItemOwnerPrice] = useState('0')
  const [vItemCostPrice, setVItemCostPrice] = useState('0')

  // Detail VO
  const [detailVo, setDetailVo] = useState<VoRow | null>(null)
  const [negOwner, setNegOwner] = useState('')
  const [negNote, setNegNote] = useState('')

  // Modal Addendum
  const [addOpen, setAddOpen] = useState(false)
  const [addKind, setAddKind] = useState<'owner' | 'subcon'>('owner')
  const [addVoId, setAddVoId] = useState('')
  const [addSubId, setAddSubId] = useState('')
  const [addSubReason, setAddSubReason] = useState('')
  const [addSubUraian, setAddSubUraian] = useState('')
  const [addSubVol, setAddSubVol] = useState('1')
  const [addSubPrice, setAddSubPrice] = useState('0')

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [voRes, addRes] = await Promise.all([
        fetch('/api/tenant/vo?includeMeta=1').then((r) => r.json()),
        fetch('/api/tenant/addendums').then((r) => r.json()),
      ])
      setVos(voRes.rows ?? [])
      setKpis(voRes.kpis ?? { totalVoCount: 0, approvedValue: '0.00', pendingCount: 0, workStartedRiskCount: 0 })
      if (voRes.meta) setMeta(voRes.meta)
      setOwnerAdds(addRes.ownerAddendums ?? [])
      setSubconAdds(addRes.subconAddendums ?? [])
      setApprovedVos(addRes.approvedVos ?? [])
      setSubconList(addRes.subconContracts ?? [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const handleCreateVo = async () => {
    try {
      const res = await fetch('/api/tenant/vo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: vProj,
          ownerContractId: vOc || null,
          judul: vJudul,
          pemicu: vPemicu,
          dampakWaktuHari: Number(vHari),
          isWorkStarted: vWorkStarted,
          items: [
            {
              jenisPerubahan: 'tambah',
              uraian: vItemUraian,
              satuan: 'ls',
              volumePerubahan: Number(vItemVol),
              hargaSatuanOwner: Number(vItemOwnerPrice),
              hargaSatuanBiaya: Number(vItemCostPrice),
            },
          ],
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal membuat VO.')
      toast.success('Variation Order berhasil dibuat & dievaluasi.')
      setVoOpen(false)
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal membuat VO.')
    }
  }

  const handleVoAction = async (id: string, payload: Record<string, unknown>, msg: string) => {
    try {
      const res = await fetch(`/api/tenant/vo/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Aksi gagal.')
      toast.success(msg)
      setDetailVo(null)
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Aksi gagal.')
    }
  }

  const handleCreateAddendum = async () => {
    try {
      const payload =
        addKind === 'owner'
          ? {
              kind: 'owner',
              voId: addVoId,
              contractId: approvedVos.find((v) => v.id === addVoId)?.ownerContractId ?? '',
              submitImmediately: true,
            }
          : {
              kind: 'subcon',
              contractId: addSubId,
              alasan: addSubReason,
              submitImmediately: true,
              items: [
                {
                  uraian: addSubUraian,
                  volumePerubahan: Number(addSubVol),
                  hargaSatuan: Number(addSubPrice),
                },
              ],
            }

      const res = await fetch('/api/tenant/addendums', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal menerbitkan addendum.')
      toast.success('Addendum kontrak berhasil diproses.')
      setAddOpen(false)
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menerbitkan addendum.')
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-tint text-primary">
            <FileDiff className="h-[22px] w-[22px]" />
          </span>
          <div>
            <h1 className="text-[22px] font-bold leading-tight tracking-[-0.02em] text-ink sm:text-[26px]">
              Variation Order (VO) &amp; Addendum Kontrak
            </h1>
            <p className="mt-1 text-sm text-muted">
              Pengajuan VO, evaluasi dampak nilai kontrak/RAB/margin/waktu, negosiasi owner, dan penerbitan Addendum beserta versi RAB Draft.
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setAddOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" /> Terbitkan Addendum
          </Button>
          <Button onClick={() => setVoOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" /> Pengajuan VO Baru
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Total Pengajuan VO" value={kpis.totalVoCount} iconName="FileDiff" delta="Semua Status" />
        <KpiCard
          label="Nilai VO Disetujui Owner"
          value={Number(kpis.approvedValue)}
          prefix="Rp "
          iconName="CheckCircle2"
          delta="Masuk Kontrak Efektif"
        />
        <KpiCard label="VO Tertunda" value={kpis.pendingCount} iconName="Clock" delta="Dalam Proses" />
        <KpiCard
          label="Risiko: Dikerjakan Sebelum ACC"
          value={kpis.workStartedRiskCount}
          iconName="AlertTriangle"
          delta="Butuh Perhatian"
        />
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList>
          <TabsTrigger value="vo">Daftar &amp; Pelacakan VO</TabsTrigger>
          <TabsTrigger value="evaluasi">Ringkasan Evaluasi Dampak</TabsTrigger>
          <TabsTrigger value="addendum">Addendum Owner &amp; Subkon</TabsTrigger>
        </TabsList>

        <TabsContent value="vo">
          <Card className="p-4">
            {loading ? (
              <div className="py-8 text-center text-sm text-muted">Memuat Variation Order...</div>
            ) : vos.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted">Belum ada pengajuan VO.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted">
                    <tr>
                      <th className="py-2 pr-3">Nomor VO</th>
                      <th className="py-2 pr-3">Proyek / Judul</th>
                      <th className="py-2 pr-3 text-right">Delta Owner</th>
                      <th className="py-2 pr-3 text-right">% Kontrak</th>
                      <th className="py-2 pr-3 text-right">Waktu</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {vos.map((v) => (
                      <tr key={v.id}>
                        <td className="py-2.5 pr-3 font-medium text-primary">
                          {v.nomor}
                          {v.isWorkStarted && !['disetujui_owner', 'addendum_diterbitkan'].includes(v.status) && (
                            <span className="ml-1.5 inline-flex items-center text-xs text-amber-600" title="Pekerjaan sudah dimulai sebelum disetujui">
                              <AlertTriangle className="h-3.5 w-3.5" />
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium">{v.judul}</div>
                          <div className="text-xs text-muted">{v.projectNama}</div>
                        </td>
                        <td className="py-2.5 pr-3 text-right tabular-nums">{formatRupiah(Number(v.deltaNilaiOwner))}</td>
                        <td className="py-2.5 pr-3 text-right tabular-nums">{v.voPercentOfContract}%</td>
                        <td className="py-2.5 pr-3 text-right">{v.dampakWaktuHari} hr</td>
                        <td className="py-2.5 pr-3"><Badge variant={BADGE[v.status] ?? 'muted'}>{v.status}</Badge></td>
                        <td className="py-2.5 text-right">
                          <Button size="sm" variant="outline" onClick={() => setDetailVo(v)}>Detail</Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="evaluasi">
          <Card className="p-4">
            <h2 className="mb-3 text-base font-semibold">Evaluasi Dampak VO (Nilai Owner vs Biaya RAB vs Margin vs Jadwal)</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border text-muted uppercase">
                  <tr>
                    <th className="py-2 pr-3">Nomor VO</th>
                    <th className="py-2 pr-3">Pemicu</th>
                    <th className="py-2 pr-3 text-right">Selisih Nilai Owner</th>
                    <th className="py-2 pr-3 text-right">Selisih Biaya RAB</th>
                    <th className="py-2 pr-3 text-right">Selisih Margin</th>
                    <th className="py-2 pr-3 text-right">Dampak Waktu</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {vos.map((v) => (
                    <tr key={v.id}>
                      <td className="py-2 pr-3 font-medium text-primary">{v.nomor}</td>
                      <td className="py-2 pr-3">{v.pemicu.replace('_', ' ')}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{formatRupiah(Number(v.deltaNilaiOwner))}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{formatRupiah(Number(v.deltaBiayaRab))}</td>
                      <td className="py-2 pr-3 text-right font-semibold tabular-nums">{formatRupiah(Number(v.deltaMargin))}</td>
                      <td className="py-2 pr-3 text-right">{v.dampakWaktuHari} hari</td>
                      <td className="py-2"><Badge variant={BADGE[v.status] ?? 'muted'}>{v.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="addendum" className="space-y-4">
          <Card className="p-4 space-y-3">
            <h2 className="text-base font-semibold">Addendum Kontrak Owner (Membuat Versi RAB Draft)</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border text-muted uppercase">
                  <tr>
                    <th className="py-2 pr-3">Nomor Addendum</th>
                    <th className="py-2 pr-3">Kontrak / VO</th>
                    <th className="py-2 pr-3 text-right">Perubahan Nilai</th>
                    <th className="py-2 pr-3 text-right">Nilai Efektif Baru</th>
                    <th className="py-2 pr-3 text-right">Tambahan Hari</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">RAB Draft</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {ownerAdds.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 pr-3 font-medium text-primary">{a.nomor}</td>
                      <td className="py-2 pr-3">{a.contractNomor} ({a.voNomor})</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{formatRupiah(Number(a.nilaiPerubahan))}</td>
                      <td className="py-2 pr-3 text-right font-semibold tabular-nums">{formatRupiah(Number(a.nilaiKontrakEfektifBaru))}</td>
                      <td className="py-2 pr-3 text-right">+{a.tambahanHari} hr</td>
                      <td className="py-2 pr-3"><Badge variant={BADGE[a.status] ?? 'muted'}>{a.status}</Badge></td>
                      <td className="py-2">{a.draftRabId ? 'Versi RAB Draft Dibuat' : '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="p-4 space-y-3">
            <h2 className="text-base font-semibold">Addendum Kontrak Subkon</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border text-muted uppercase">
                  <tr>
                    <th className="py-2 pr-3">Nomor Addendum</th>
                    <th className="py-2 pr-3">Kontrak Subkon</th>
                    <th className="py-2 pr-3 text-right">Perubahan Nilai</th>
                    <th className="py-2 pr-3 text-right">Nilai Efektif Baru</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {subconAdds.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 pr-3 font-medium text-primary">{a.nomor}</td>
                      <td className="py-2 pr-3">{a.contractNomor}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{formatRupiah(Number(a.nilaiPerubahan))}</td>
                      <td className="py-2 pr-3 text-right font-semibold tabular-nums">{formatRupiah(Number(a.nilaiKontrakEfektifBaru))}</td>
                      <td className="py-2"><Badge variant={BADGE[a.status] ?? 'muted'}>{a.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Dialog Buat VO */}
      <Dialog open={voOpen} onOpenChange={setVoOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>Ajukan Variation Order (VO)</DialogTitle></DialogHeader>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <select value={vProj} onChange={(e) => setVProj(e.target.value)} className="h-9 rounded-md border bg-white px-2">
              <option value="">-- Pilih Proyek --</option>
              {meta?.projects.map((p) => <option key={p.id} value={p.id}>{p.kode} - {p.nama}</option>)}
            </select>
            <select value={vOc} onChange={(e) => setVOc(e.target.value)} className="h-9 rounded-md border bg-white px-2">
              <option value="">-- Kontrak Owner (opsional) --</option>
              {meta?.ownerContracts.filter((c) => !vProj || c.projectId === vProj).map((c) => (
                <option key={c.id} value={c.id}>{c.nomor}</option>
              ))}
            </select>
            <Input className="col-span-2" placeholder="Judul Variation Order" value={vJudul} onChange={(e) => setVJudul(e.target.value)} />
            <select value={vPemicu} onChange={(e) => setVPemicu(e.target.value as typeof vPemicu)} className="h-9 rounded-md border bg-white px-2">
              <option value="permintaan_owner">Pemicu: Permintaan Owner</option>
              <option value="perubahan_desain">Pemicu: Perubahan Desain</option>
              <option value="kondisi_lapangan">Pemicu: Kondisi Lapangan</option>
              <option value="kesalahan_data">Pemicu: Kesalahan Data</option>
            </select>
            <Input placeholder="Dampak Waktu (hari +/-)" value={vHari} onChange={(e) => setVHari(e.target.value)} />
            <Input className="col-span-2" placeholder="Uraian Item Perubahan" value={vItemUraian} onChange={(e) => setVItemUraian(e.target.value)} />
            <Input placeholder="Volume Perubahan" value={vItemVol} onChange={(e) => setVItemVol(e.target.value)} />
            <div className="grid grid-cols-2 gap-2">
              <Input placeholder="Harga Owner (Rp)" value={vItemOwnerPrice} onChange={(e) => setVItemOwnerPrice(e.target.value)} />
              <Input placeholder="Biaya RAB (Rp)" value={vItemCostPrice} onChange={(e) => setVItemCostPrice(e.target.value)} />
            </div>
            <label className="col-span-2 flex items-center gap-2 text-xs">
              <input type="checkbox" checked={vWorkStarted} onChange={(e) => setVWorkStarted(e.target.checked)} />
              Pekerjaan sudah mulai dikerjakan di lapangan sebelum persetujuan (tandai risiko)
            </label>
          </div>
          <DialogFooter><Button onClick={handleCreateVo}>Simpan VO &amp; Hitung Dampak</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Detail VO */}
      <Dialog open={Boolean(detailVo)} onOpenChange={(o) => !o && setDetailVo(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{detailVo?.nomor} — {detailVo?.judul}</DialogTitle>
            <DialogDescription>{detailVo?.projectNama} | Status: {detailVo?.status}</DialogDescription>
          </DialogHeader>
          {detailVo && (
            <Tabs defaultValue="alur" className="space-y-3">
              <TabsList>
                <TabsTrigger value="alur">Alur Persetujuan &amp; Negosiasi</TabsTrigger>
                <TabsTrigger value="lampiran">Lampiran</TabsTrigger>
                <TabsTrigger value="riwayat">Riwayat</TabsTrigger>
              </TabsList>
              <TabsContent value="alur" className="space-y-3 text-sm">
                <div className="grid grid-cols-3 gap-2 rounded-lg border p-3 text-xs">
                  <div>Delta Owner: <strong>{formatRupiah(Number(detailVo.deltaNilaiOwner))}</strong></div>
                  <div>Delta Biaya RAB: <strong>{formatRupiah(Number(detailVo.deltaBiayaRab))}</strong></div>
                  <div>Delta Margin: <strong>{formatRupiah(Number(detailVo.deltaMargin))}</strong></div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => window.open(`/api/tenant/vo/${detailVo.id}/export`, '_blank')}>
                    <Printer className="mr-1.5 h-4 w-4" /> Cetak Surat VO
                  </Button>
                  {detailVo.status === 'draft' && (
                    <Button size="sm" onClick={() => handleVoAction(detailVo.id, { action: 'evaluate' }, 'VO ditandai dievaluasi.')}>
                      Tandai Dievaluasi
                    </Button>
                  )}
                  {['draft', 'dievaluasi'].includes(detailVo.status) && (
                    <Button size="sm" onClick={() => handleVoAction(detailVo.id, { action: 'submit_internal' }, 'VO diajukan internal.')}>
                      <Send className="mr-1.5 h-4 w-4" /> Ajukan Internal
                    </Button>
                  )}
                  {detailVo.status === 'diajukan_internal' && (
                    <Button size="sm" onClick={() => handleVoAction(detailVo.id, { action: 'approve_internal' }, 'VO disetujui internal.')}>
                      <CheckCircle2 className="mr-1.5 h-4 w-4" /> Setujui Internal
                    </Button>
                  )}
                  {detailVo.status === 'disetujui_internal' && (
                    <Button size="sm" onClick={() => handleVoAction(detailVo.id, { action: 'submit_owner' }, 'VO diajukan ke Owner.')}>
                      Ajukan ke Owner
                    </Button>
                  )}
                  {['diajukan_owner', 'negosiasi'].includes(detailVo.status) && (
                    <Button size="sm" onClick={() => handleVoAction(detailVo.id, { action: 'approve_owner' }, 'VO disetujui Owner!')}>
                      <CheckCircle2 className="mr-1.5 h-4 w-4" /> Setujui Owner
                    </Button>
                  )}
                </div>
                {['diajukan_owner', 'negosiasi'].includes(detailVo.status) && (
                  <div className="flex gap-2 pt-2">
                    <Input placeholder="Nilai usulan/negosiasi owner (Rp)" value={negOwner} onChange={(e) => setNegOwner(e.target.value)} />
                    <Input placeholder="Catatan negosiasi" value={negNote} onChange={(e) => setNegNote(e.target.value)} />
                    <Button size="sm" variant="outline" onClick={() => handleVoAction(detailVo.id, { action: 'record_negotiation', nilaiUsulanOwner: Number(negOwner), catatan: negNote }, 'Riwayat negosiasi dicatat.')}>
                      Catat Negosiasi
                    </Button>
                  </div>
                )}
              </TabsContent>
              <TabsContent value="lampiran">
                <AttachmentPanel entityType="variation_order" entityId={detailVo.id} />
              </TabsContent>
              <TabsContent value="riwayat">
                <AuditHistoryTab tableName="variation_orders" recordId={detailVo.id} />
              </TabsContent>
            </Tabs>
          )}
        </DialogContent>
      </Dialog>

      {/* Dialog Terbitkan Addendum */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Terbitkan Addendum Kontrak</DialogTitle>
            <DialogDescription>Addendum Owner otomatis membuat versi RAB baru berstatus DRAFT untuk approval.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <select value={addKind} onChange={(e) => setAddKind(e.target.value as 'owner' | 'subcon')} className="h-9 w-full rounded-md border bg-white px-2">
              <option value="owner">Addendum Kontrak Owner (dari VO disetujui)</option>
              <option value="subcon">Addendum Kontrak Subkon</option>
            </select>
            {addKind === 'owner' ? (
              <select value={addVoId} onChange={(e) => setAddVoId(e.target.value)} className="h-9 w-full rounded-md border bg-white px-2">
                <option value="">-- Pilih VO Disetujui Owner --</option>
                {approvedVos.map((v) => <option key={v.id} value={v.id}>{v.nomor} - {v.judul}</option>)}
              </select>
            ) : (
              <>
                <select value={addSubId} onChange={(e) => setAddSubId(e.target.value)} className="h-9 w-full rounded-md border bg-white px-2">
                  <option value="">-- Pilih Kontrak Subkon --</option>
                  {subconList.map((s) => <option key={s.id} value={s.id}>{s.nomor} - {s.judul}</option>)}
                </select>
                <Input placeholder="Alasan Addendum Subkon" value={addSubReason} onChange={(e) => setAddSubReason(e.target.value)} />
                <Input placeholder="Uraian perubahan pekerjaan" value={addSubUraian} onChange={(e) => setAddSubUraian(e.target.value)} />
                <div className="grid grid-cols-2 gap-2">
                  <Input placeholder="Volume perubahan" value={addSubVol} onChange={(e) => setAddSubVol(e.target.value)} />
                  <Input placeholder="Harga satuan (Rp)" value={addSubPrice} onChange={(e) => setAddSubPrice(e.target.value)} />
                </div>
              </>
            )}
          </div>
          <DialogFooter><Button onClick={handleCreateAddendum}>Terbitkan Addendum</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
