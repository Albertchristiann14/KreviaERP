'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Plus, Printer, RotateCcw, Send, ShieldCheck, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { AttachmentPanel } from '@/components/krevia/AttachmentPanel'
import { AuditHistoryTab } from '@/components/krevia/AuditHistoryTab'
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

interface OpnameRow {
  id: string
  nomor: string
  contractId: string
  contractNomor: string
  contractJudul: string
  projectNama: string
  vendorNama: string
  periodeLabel: string
  tanggalOpname: string
  nilaiKumulatif: string
  nilaiPeriodeIni: string
  persenKumulatif: string
  status: string
  isReversal: boolean
}

interface EligibleContractForOpname {
  id: string
  nomor: string
  judul: string
  projectNama: string
  vendorNama: string
  items: Array<{
    id: string
    kode: string
    uraian: string
    satuan: string
    volumeEfektif: string
    hargaSatuan: string
    volumeLalu: string
  }>
}

interface CertRow {
  id: string
  nomor: string
  contractNomor: string
  projectNama: string
  vendorNama: string
  opnameNomor: string
  terminKe: number
  tanggalSertifikat: string
  tanggalJatuhTempo: string
  nilaiPekerjaanKumulatif: string
  nilaiPekerjaanSebelumnya: string
  nilaiPekerjaanPeriodeIni: string
  potonganUangMuka: string
  potonganRetensi: string
  potonganDenda: string
  potonganMaterial: string
  potonganLain: string
  dppPeriodeIni: string
  ppnRatePct: string
  nilaiPpn: string
  pphRatePct: string
  nilaiPph: string
  nilaiDibayar: string
  vendorInvoiceId: string | null
  journalId: string | null
  status: string
  isReversal: boolean
}

interface EligibleOpnameForCert {
  id: string
  nomor: string
  periodeLabel: string
  nilaiKumulatif: string
  contractNomor: string
  contractJudul: string
  nilaiKontrakEfektif: string
  uangMukaPct: string
  retensiPct: string
  ppnRatePct: string
  pphRatePct: string
  sudahDitagihSebelumnya: string
}

const BADGE_MAP: Record<string, 'default' | 'success' | 'warning' | 'danger' | 'muted'> = {
  draft: 'muted',
  diverifikasi_sm: 'default',
  menunggu_approval: 'warning',
  disetujui: 'success',
  ditolak: 'danger',
  dibatalkan: 'danger',
}

export function SubconOpnameSection() {
  const [rows, setRows] = useState<OpnameRow[]>([])
  const [eligible, setEligible] = useState<EligibleContractForOpname[]>([])
  const [loading, setLoading] = useState(true)
  const [createOpen, setCreateOpen] = useState(false)
  const [contractId, setContractId] = useState('')
  const [periodeLabel, setPeriodeLabel] = useState('Periode 1')
  const [itemVols, setItemVols] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)

  const [detailId, setDetailId] = useState<string | null>(null)
  const [detail, setDetail] = useState<{
    opname: OpnameRow
    items: Array<{
      id: string
      uraian: string
      satuan: string
      volumeKontrakEfektif: string
      volumeLalu: string
      volumePeriodeIni: string
      volumeKumulatif: string
      persenKumulatif: string
      nilaiPeriodeIni: string
    }>
  } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/tenant/subcon/opnames?includeMeta=1')
      const json = await res.json()
      if (res.ok) {
        setRows(json.rows ?? [])
        setEligible(json.eligibleContracts ?? [])
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const selectedContract = eligible.find((c) => c.id === contractId) ?? null

  const handleCreate = async () => {
    if (!selectedContract) return
    setSaving(true)
    try {
      const res = await fetch('/api/tenant/subcon/opnames', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contractId: selectedContract.id,
          periodeLabel,
          items: selectedContract.items.map((it) => ({
            contractItemId: it.id,
            volumePeriodeIni: Number(itemVols[it.id] ?? 0),
          })),
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal menyimpan opname.')
      toast.success('Opname progres berhasil dibuat.')
      setCreateOpen(false)
      setItemVols({})
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan opname.')
    } finally {
      setSaving(false)
    }
  }

  const openDetail = async (id: string) => {
    setDetailId(id)
    const res = await fetch(`/api/tenant/subcon/opnames/${id}`)
    const json = await res.json()
    if (res.ok) setDetail(json)
  }

  const handleAction = async (id: string, payload: Record<string, unknown>, msg: string) => {
    try {
      const res = await fetch(`/api/tenant/subcon/opnames/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Aksi gagal.')
      toast.success(msg)
      openDetail(id)
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Aksi gagal.')
    }
  }

  return (
    <Card className="p-4 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-ink">Opname Progres Subkon</h2>
          <p className="text-xs text-muted">
            Pengukuran volume kumulatif (tidak melebihi kontrak efektif) dengan verifikasi Site Manager &amp; approval Manajer Proyek.
          </p>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" /> Buat Opname Progres
        </Button>
      </div>

      {loading ? (
        <div className="py-8 text-center text-sm text-muted">Memuat data opname...</div>
      ) : rows.length === 0 ? (
        <div className="py-8 text-center text-sm text-muted">Belum ada opname progres subkon.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-xs uppercase text-muted">
              <tr>
                <th className="py-2 pr-3">Nomor</th>
                <th className="py-2 pr-3">Kontrak / Subkon</th>
                <th className="py-2 pr-3">Periode</th>
                <th className="py-2 pr-3 text-right">Nilai Periode Ini</th>
                <th className="py-2 pr-3 text-right">% Kum</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 pr-3 font-medium text-primary">{r.nomor}</td>
                  <td className="py-2.5 pr-3">
                    <div className="font-medium">{r.contractNomor}</div>
                    <div className="text-xs text-muted">{r.vendorNama}</div>
                  </td>
                  <td className="py-2.5 pr-3">{r.periodeLabel}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">
                    {formatRupiah(Number(r.nilaiPeriodeIni))}
                  </td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">
                    {Number(r.persenKumulatif).toFixed(2)}%
                  </td>
                  <td className="py-2.5 pr-3">
                    <Badge variant={BADGE_MAP[r.status] ?? 'muted'}>{r.status}</Badge>
                  </td>
                  <td className="py-2.5 text-right">
                    <Button size="sm" variant="outline" onClick={() => openDetail(r.id)}>
                      Detail
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Input Opname Progres Subkon</DialogTitle>
            <DialogDescription>
              Masukkan volume progres periode ini per item pekerjaan.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <label className="mb-1 block text-xs font-medium">Kontrak Subkon</label>
              <select
                value={contractId}
                onChange={(e) => setContractId(e.target.value)}
                className="h-9 w-full rounded-md border border-border bg-white px-2 text-sm"
              >
                <option value="">-- Pilih Kontrak --</option>
                {eligible.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nomor} - {c.vendorNama}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium">Periode Opname</label>
              <Input value={periodeLabel} onChange={(e) => setPeriodeLabel(e.target.value)} />
            </div>
          </div>

          {selectedContract && (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-slate-50 text-muted">
                  <tr>
                    <th className="p-2">Uraian</th>
                    <th className="p-2 text-right">Vol Kontrak</th>
                    <th className="p-2 text-right">Vol Lalu</th>
                    <th className="p-2 text-right">Vol Periode Ini</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {selectedContract.items.map((it) => (
                    <tr key={it.id}>
                      <td className="p-2">
                        {it.uraian} ({it.satuan})
                      </td>
                      <td className="p-2 text-right tabular-nums">{Number(it.volumeEfektif)}</td>
                      <td className="p-2 text-right tabular-nums">{Number(it.volumeLalu)}</td>
                      <td className="p-2 text-right">
                        <Input
                          className="ml-auto h-7 w-28 text-right text-xs"
                          value={itemVols[it.id] ?? '0'}
                          onChange={(e) =>
                            setItemVols((prev) => ({ ...prev, [it.id]: e.target.value }))
                          }
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <DialogFooter>
            <Button disabled={saving || !selectedContract} onClick={handleCreate}>
              Simpan Opname
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(detailId)} onOpenChange={(o) => !o && setDetailId(null)}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{detail?.opname.nomor ?? 'Detail Opname'}</DialogTitle>
            <DialogDescription>
              {detail?.opname.contractNomor} — {detail?.opname.periodeLabel}
            </DialogDescription>
          </DialogHeader>
          {detail && (
            <Tabs defaultValue="item" className="space-y-3">
              <TabsList>
                <TabsTrigger value="item">Item Progres</TabsTrigger>
                <TabsTrigger value="lampiran">Foto &amp; Gambar Ukur</TabsTrigger>
                <TabsTrigger value="riwayat">Riwayat</TabsTrigger>
              </TabsList>
              <TabsContent value="item" className="space-y-3">
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-slate-50 text-muted">
                      <tr>
                        <th className="p-2">Uraian</th>
                        <th className="p-2 text-right">Kontrak</th>
                        <th className="p-2 text-right">Lalu</th>
                        <th className="p-2 text-right">Periode Ini</th>
                        <th className="p-2 text-right">Kumulatif</th>
                        <th className="p-2 text-right">Nilai Ini</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {detail.items.map((it) => (
                        <tr key={it.id}>
                          <td className="p-2">{it.uraian}</td>
                          <td className="p-2 text-right tabular-nums">
                            {Number(it.volumeKontrakEfektif)}
                          </td>
                          <td className="p-2 text-right tabular-nums">{Number(it.volumeLalu)}</td>
                          <td className="p-2 text-right tabular-nums">
                            {Number(it.volumePeriodeIni)}
                          </td>
                          <td className="p-2 text-right tabular-nums">
                            {Number(it.volumeKumulatif)} ({Number(it.persenKumulatif).toFixed(1)}%)
                          </td>
                          <td className="p-2 text-right tabular-nums">
                            {formatRupiah(Number(it.nilaiPeriodeIni))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      window.open(`/api/tenant/subcon/opnames/${detail.opname.id}/export`, '_blank')
                    }
                  >
                    <Printer className="mr-1.5 h-4 w-4" /> Cetak PDF
                  </Button>
                  {detail.opname.status === 'draft' && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        handleAction(
                          detail.opname.id,
                          { action: 'verify_sm' },
                          'Opname diverifikasi Site Manager.',
                        )
                      }
                    >
                      <ShieldCheck className="mr-1.5 h-4 w-4" /> Verifikasi Site Manager
                    </Button>
                  )}
                  {['draft', 'diverifikasi_sm', 'ditolak'].includes(detail.opname.status) && (
                    <Button
                      size="sm"
                      onClick={() =>
                        handleAction(detail.opname.id, { action: 'submit' }, 'Opname diajukan.')
                      }
                    >
                      <Send className="mr-1.5 h-4 w-4" /> Ajukan Approval
                    </Button>
                  )}
                  {detail.opname.status === 'menunggu_approval' && (
                    <>
                      <Button
                        size="sm"
                        onClick={() =>
                          handleAction(detail.opname.id, { action: 'approve' }, 'Opname disetujui.')
                        }
                      >
                        <CheckCircle2 className="mr-1.5 h-4 w-4" /> Setujui
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() =>
                          handleAction(
                            detail.opname.id,
                            { action: 'reject', comment: 'Perlu ukur ulang di lapangan' },
                            'Opname ditolak.',
                          )
                        }
                      >
                        <XCircle className="mr-1.5 h-4 w-4" /> Tolak
                      </Button>
                    </>
                  )}
                  {detail.opname.status === 'disetujui' && !detail.opname.isReversal && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        handleAction(
                          detail.opname.id,
                          { action: 'reverse', reason: 'Koreksi hasil opname periode ini' },
                          'Opname pembalik dibuat.',
                        )
                      }
                    >
                      <RotateCcw className="mr-1.5 h-4 w-4" /> Balik Opname
                    </Button>
                  )}
                </div>
              </TabsContent>
              <TabsContent value="lampiran">
                <AttachmentPanel entityType="subcon_opname" entityId={detail.opname.id} />
              </TabsContent>
              <TabsContent value="riwayat">
                <AuditHistoryTab tableName="subcon_opnames" recordId={detail.opname.id} />
              </TabsContent>
            </Tabs>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  )
}

export function SubconTerminSection() {
  const [rows, setRows] = useState<CertRow[]>([])
  const [eligible, setEligible] = useState<EligibleOpnameForCert[]>([])
  const [loading, setLoading] = useState(true)
  const [createOpen, setCreateOpen] = useState(false)
  const [opnameId, setOpnameId] = useState('')
  const [denda, setDenda] = useState('0')
  const [material, setMaterial] = useState('0')
  const [lain, setLain] = useState('0')
  const [saving, setSaving] = useState(false)
  const [detail, setDetail] = useState<CertRow | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/tenant/subcon/certificates?includeMeta=1')
      const json = await res.json()
      if (res.ok) {
        setRows(json.rows ?? [])
        setEligible(json.eligibleOpnames ?? [])
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const handleCreate = async (submitImmediately: boolean) => {
    setSaving(true)
    try {
      const res = await fetch('/api/tenant/subcon/certificates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          opnameId,
          potonganDenda: Number(denda),
          potonganMaterial: Number(material),
          potonganLain: Number(lain),
          submitImmediately,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal membuat termin subkon.')
      toast.success('Sertifikat pembayaran subkon berhasil dibuat.')
      setCreateOpen(false)
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal membuat termin.')
    } finally {
      setSaving(false)
    }
  }

  const handleAction = async (id: string, payload: Record<string, unknown>, msg: string) => {
    try {
      const res = await fetch(`/api/tenant/subcon/certificates/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Aksi gagal.')
      toast.success(msg)
      setDetail(null)
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Aksi gagal.')
    }
  }

  return (
    <Card className="p-4 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-ink">
            Termin Subkon (Sertifikat Pembayaran)
          </h2>
          <p className="text-xs text-muted">
            Otomatis menghitung pemotongan uang muka, retensi, PPN/PPh (perlu validasi akuntan/konsultan pajak), serta sinkron ke Jurnal &amp; AP.
          </p>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" /> Buat Sertifikat Pembayaran
        </Button>
      </div>

      {loading ? (
        <div className="py-8 text-center text-sm text-muted">Memuat sertifikat pembayaran...</div>
      ) : rows.length === 0 ? (
        <div className="py-8 text-center text-sm text-muted">Belum ada termin subkon.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-xs uppercase text-muted">
              <tr>
                <th className="py-2 pr-3">Nomor</th>
                <th className="py-2 pr-3">Kontrak / Subkon</th>
                <th className="py-2 pr-3">Termin</th>
                <th className="py-2 pr-3 text-right">Prestasi Ini</th>
                <th className="py-2 pr-3 text-right">Nilai Dibayar</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 pr-3 font-medium text-primary">{r.nomor}</td>
                  <td className="py-2.5 pr-3">
                    <div className="font-medium">{r.contractNomor}</div>
                    <div className="text-xs text-muted">{r.vendorNama}</div>
                  </td>
                  <td className="py-2.5 pr-3">#{r.terminKe}</td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">
                    {formatRupiah(Number(r.nilaiPekerjaanPeriodeIni))}
                  </td>
                  <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                    {formatRupiah(Number(r.nilaiDibayar))}
                  </td>
                  <td className="py-2.5 pr-3">
                    <Badge variant={BADGE_MAP[r.status] ?? 'muted'}>{r.status}</Badge>
                  </td>
                  <td className="py-2.5 text-right">
                    <Button size="sm" variant="outline" onClick={() => setDetail(r)}>
                      Rincian
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Buat Sertifikat Pembayaran Subkon</DialogTitle>
            <DialogDescription>
              Pilih opname yang telah disetujui. Rumus potongan dihitung otomatis di server.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div>
              <label className="mb-1 block text-xs font-medium">Opname Disetujui</label>
              <select
                value={opnameId}
                onChange={(e) => setOpnameId(e.target.value)}
                className="h-9 w-full rounded-md border border-border bg-white px-2 text-sm"
              >
                <option value="">-- Pilih Opname Disetujui --</option>
                {eligible.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.nomor} ({o.contractNomor}) — Kumulatif {formatRupiah(Number(o.nilaiKumulatif))}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="mb-1 block text-xs font-medium">Pot. Denda (Rp)</label>
                <Input value={denda} onChange={(e) => setDenda(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Pot. Material (Rp)</label>
                <Input value={material} onChange={(e) => setMaterial(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Pot. Lain/Kasbon</label>
                <Input value={lain} onChange={(e) => setLain(e.target.value)} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={saving || !opnameId} onClick={() => handleCreate(false)}>
              Simpan Draft
            </Button>
            <Button disabled={saving || !opnameId} onClick={() => handleCreate(true)}>
              Simpan &amp; Ajukan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(detail)} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Rincian Sertifikat Pembayaran {detail?.nomor}</DialogTitle>
            <DialogDescription>
              {detail?.contractNomor} — {detail?.vendorNama} | Tanggal: {detail ? formatTanggal(detail.tanggalSertifikat) : ''}
            </DialogDescription>
          </DialogHeader>
          {detail && (
            <div className="space-y-4">
              <div className="rounded-lg border border-border p-3 text-xs space-y-1.5">
                <div className="flex justify-between">
                  <span>Nilai Pekerjaan Kumulatif</span>
                  <span className="tabular-nums">{formatRupiah(Number(detail.nilaiPekerjaanKumulatif))}</span>
                </div>
                <div className="flex justify-between text-muted">
                  <span>(-) Pekerjaan Sudah Ditagih Sebelumnya</span>
                  <span className="tabular-nums">({formatRupiah(Number(detail.nilaiPekerjaanSebelumnya))})</span>
                </div>
                <div className="flex justify-between font-medium border-t pt-1">
                  <span>Nilai Pekerjaan Periode Ini</span>
                  <span className="tabular-nums">{formatRupiah(Number(detail.nilaiPekerjaanPeriodeIni))}</span>
                </div>
                <div className="flex justify-between text-muted">
                  <span>(-) Pemotongan Uang Muka</span>
                  <span className="tabular-nums">({formatRupiah(Number(detail.potonganUangMuka))})</span>
                </div>
                <div className="flex justify-between text-muted">
                  <span>(-) Retensi Subkon</span>
                  <span className="tabular-nums">({formatRupiah(Number(detail.potonganRetensi))})</span>
                </div>
                <div className="flex justify-between text-muted">
                  <span>(-) Potongan Denda / Material / Lain</span>
                  <span className="tabular-nums">
                    ({formatRupiah(Number(detail.potonganDenda) + Number(detail.potonganMaterial) + Number(detail.potonganLain))})
                  </span>
                </div>
                <div className="flex justify-between font-medium border-t pt-1">
                  <span>DPP Periode Ini</span>
                  <span className="tabular-nums">{formatRupiah(Number(detail.dppPeriodeIni))}</span>
                </div>
                <div className="flex justify-between">
                  <span>(+) PPN ({Number(detail.ppnRatePct)}%)</span>
                  <span className="tabular-nums">{formatRupiah(Number(detail.nilaiPpn))}</span>
                </div>
                <div className="flex justify-between text-muted">
                  <span>(-) PPh Dipotong ({Number(detail.pphRatePct)}%)</span>
                  <span className="tabular-nums">({formatRupiah(Number(detail.nilaiPph))})</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-primary border-t pt-2">
                  <span>NILAI DIBAYAR PERIODE INI</span>
                  <span className="tabular-nums">{formatRupiah(Number(detail.nilaiDibayar))}</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    window.open(`/api/tenant/subcon/certificates/${detail.id}/export`, '_blank')
                  }
                >
                  <Printer className="mr-1.5 h-4 w-4" /> Cetak PDF Berkop
                </Button>
                {['draft', 'ditolak'].includes(detail.status) && (
                  <Button
                    size="sm"
                    onClick={() =>
                      handleAction(detail.id, { action: 'submit' }, 'Termin diajukan untuk approval.')
                    }
                  >
                    <Send className="mr-1.5 h-4 w-4" /> Ajukan Approval
                  </Button>
                )}
                {detail.status === 'menunggu_approval' && (
                  <>
                    <Button
                      size="sm"
                      onClick={() =>
                        handleAction(
                          detail.id,
                          { action: 'approve' },
                          'Termin disetujui, masuk AP & Outbox Jurnal.',
                        )
                      }
                    >
                      <CheckCircle2 className="mr-1.5 h-4 w-4" /> Setujui
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() =>
                        handleAction(
                          detail.id,
                          { action: 'reject', comment: 'Perhitungan perlu dikoreksi' },
                          'Termin ditolak.',
                        )
                      }
                    >
                      <XCircle className="mr-1.5 h-4 w-4" /> Tolak
                    </Button>
                  </>
                )}
                {detail.status === 'disetujui' && !detail.isReversal && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      handleAction(
                        detail.id,
                        { action: 'reverse', reason: 'Koreksi sertifikat pembayaran' },
                        'Dokumen pembalik termin dibuat & dijurnal.',
                      )
                    }
                  >
                    <RotateCcw className="mr-1.5 h-4 w-4" /> Balik Termin
                  </Button>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  )
}
