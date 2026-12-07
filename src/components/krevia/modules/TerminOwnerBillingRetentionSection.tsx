'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Plus, Printer, Send, XCircle } from 'lucide-react'
import { toast } from 'sonner'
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
import { formatRupiah, formatTanggal } from '@/lib/format'

interface BillingRow {
  id: string
  nomor: string
  contractNomor: string
  projectNama: string
  customerNama: string
  terminKe: number
  fakturPajakNomor: string | null
  tanggalFaktur: string
  tanggalJatuhTempo: string
  nilaiPrestasiKumulatif: string
  nilaiTagihanSebelumnya: string
  nilaiTagihanPeriodeIni: string
  potonganUangMuka: string
  potonganRetensi: string
  potonganLain: string
  dppPeriodeIni: string
  ppnRatePct: string
  nilaiPpn: string
  pphRatePct: string
  nilaiPph: string
  jumlahHarusDibayar: string
  arPaidAmount: string
  arSisaTagihan: string
  arStatus: string
  status: string
}

interface EligibleBap {
  id: string
  nomor: string
  periodeLabel: string
  nilaiPrestasiKumulatif: string
  contractId: string
  contractNomor: string
  customerNama: string
}

interface OwnerRetentionBalance {
  contractId: string
  contractNomor: string
  projectNama: string
  customerNama: string
  totalDipotong: string
  totalDicairkan: string
  saldoTersedia: string
}

interface HandoverRow {
  id: string
  nomor: string
  contractNomor: string
  projectNama: string
  jenis: string
  tanggalSerahTerima: string
  tanggalRetensiCair: string | null
  status: string
}

const BADGE: Record<string, 'default' | 'success' | 'warning' | 'danger' | 'muted'> = {
  draft: 'muted',
  menunggu_approval: 'warning',
  disetujui: 'success',
  posted: 'default',
  lunas: 'success',
  ditolak: 'danger',
}

export function TerminOwnerBillingSection() {
  const [rows, setRows] = useState<BillingRow[]>([])
  const [baps, setBaps] = useState<EligibleBap[]>([])
  const [loading, setLoading] = useState(true)
  const [createOpen, setCreateOpen] = useState(false)
  const [bapId, setBapId] = useState('')
  const [fakturPajak, setFakturPajak] = useState('')
  const [potLain, setPotLain] = useState('0')
  const [detail, setDetail] = useState<BillingRow | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/tenant/owner/billings?includeMeta=1')
      const json = await res.json()
      if (res.ok) {
        setRows(json.rows ?? [])
        setBaps(json.eligibleBaps ?? [])
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const selectedBap = baps.find((b) => b.id === bapId) ?? null

  const handleCreate = async (submitImmediately: boolean) => {
    if (!selectedBap) return
    try {
      const res = await fetch('/api/tenant/owner/billings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contractId: selectedBap.contractId,
          bapId: selectedBap.id,
          fakturPajakNomor: fakturPajak || undefined,
          potonganLain: Number(potLain),
          submitImmediately,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal membuat faktur termin.')
      toast.success('Faktur termin owner berhasil dibuat.')
      setCreateOpen(false)
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal membuat faktur termin.')
    }
  }

  const handleAction = async (id: string, action: 'submit' | 'approve' | 'reject') => {
    try {
      const res = await fetch(`/api/tenant/owner/billings/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          ...(action === 'reject' ? { comment: 'Perlu koreksi perhitungan termin' } : {}),
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Aksi gagal.')
      toast.success('Status faktur termin diperbarui.')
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
          <h2 className="text-base font-semibold">Faktur Termin Owner (Progress Billing)</h2>
          <p className="text-xs text-muted">
            Otomatis terhubung ke AR &amp; Outbox Jurnal (menutup Aset Kontrak / Unbilled AR jika pengakuan PSAK 72 aktif agar tidak dobel pendapatan).
          </p>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" /> Terbitkan Faktur Termin
        </Button>
      </div>

      {loading ? (
        <div className="py-8 text-center text-sm text-muted">Memuat faktur termin...</div>
      ) : rows.length === 0 ? (
        <div className="py-8 text-center text-sm text-muted">Belum ada faktur termin owner.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-xs uppercase text-muted">
              <tr>
                <th className="py-2 pr-3">Nomor</th>
                <th className="py-2 pr-3">Kontrak / Owner</th>
                <th className="py-2 pr-3">Termin</th>
                <th className="py-2 pr-3 text-right">Harus Dibayar</th>
                <th className="py-2 pr-3 text-right">Sisa AR</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 pr-3 font-medium text-primary">{r.nomor}</td>
                  <td className="py-2.5 pr-3">{r.contractNomor} — {r.customerNama}</td>
                  <td className="py-2.5 pr-3">#{r.terminKe}</td>
                  <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                    {formatRupiah(Number(r.jumlahHarusDibayar))}
                  </td>
                  <td className="py-2.5 pr-3 text-right tabular-nums">
                    {formatRupiah(Number(r.arSisaTagihan))}
                  </td>
                  <td className="py-2.5 pr-3"><Badge variant={BADGE[r.status] ?? 'muted'}>{r.status}</Badge></td>
                  <td className="py-2.5 text-right">
                    <Button size="sm" variant="outline" onClick={() => setDetail(r)}>Rincian</Button>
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
            <DialogTitle>Terbitkan Faktur Termin Owner</DialogTitle>
            <DialogDescription>Pilih BAP disetujui. Rumus termin dihitung di server.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <select value={bapId} onChange={(e) => setBapId(e.target.value)} className="h-9 w-full rounded-md border border-border bg-white px-2 text-sm">
              <option value="">-- Pilih BAP Disetujui --</option>
              {baps.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.nomor} ({b.contractNomor}) — Kumulatif {formatRupiah(Number(b.nilaiPrestasiKumulatif))}
                </option>
              ))}
            </select>
            <Input placeholder="Nomor Faktur Pajak Keluaran (opsional)" value={fakturPajak} onChange={(e) => setFakturPajak(e.target.value)} />
            <Input placeholder="Potongan Lain / Denda (Rp)" value={potLain} onChange={(e) => setPotLain(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" disabled={!selectedBap} onClick={() => handleCreate(false)}>Simpan Draft</Button>
            <Button disabled={!selectedBap} onClick={() => handleCreate(true)}>Simpan &amp; Ajukan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(detail)} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Rincian Faktur Termin {detail?.nomor}</DialogTitle>
            <DialogDescription>{detail?.contractNomor} — {detail?.customerNama}</DialogDescription>
          </DialogHeader>
          {detail && (
            <div className="space-y-4">
              <div className="rounded-lg border p-3 text-xs space-y-1.5">
                <div className="flex justify-between"><span>Prestasi Kumulatif</span><span className="tabular-nums">{formatRupiah(Number(detail.nilaiPrestasiKumulatif))}</span></div>
                <div className="flex justify-between text-muted"><span>(-) Tagihan Sebelumnya</span><span className="tabular-nums">({formatRupiah(Number(detail.nilaiTagihanSebelumnya))})</span></div>
                <div className="flex justify-between font-medium border-t pt-1"><span>Tagihan Periode Ini</span><span className="tabular-nums">{formatRupiah(Number(detail.nilaiTagihanPeriodeIni))}</span></div>
                <div className="flex justify-between text-muted"><span>(-) Potongan Uang Muka</span><span className="tabular-nums">({formatRupiah(Number(detail.potonganUangMuka))})</span></div>
                <div className="flex justify-between text-muted"><span>(-) Retensi Owner</span><span className="tabular-nums">({formatRupiah(Number(detail.potonganRetensi))})</span></div>
                <div className="flex justify-between font-medium border-t pt-1"><span>DPP Periode Ini</span><span className="tabular-nums">{formatRupiah(Number(detail.dppPeriodeIni))}</span></div>
                <div className="flex justify-between"><span>(+) PPN ({Number(detail.ppnRatePct)}%)</span><span className="tabular-nums">{formatRupiah(Number(detail.nilaiPpn))}</span></div>
                <div className="flex justify-between text-muted"><span>(-) PPh Dipotong Owner ({Number(detail.pphRatePct)}%)</span><span className="tabular-nums">({formatRupiah(Number(detail.nilaiPph))})</span></div>
                <div className="flex justify-between text-sm font-bold text-primary border-t pt-2">
                  <span>JUMLAH HARUS DIBAYAR</span>
                  <span className="tabular-nums">{formatRupiah(Number(detail.jumlahHarusDibayar))}</span>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => window.open(`/api/tenant/owner/billings/${detail.id}/export`, '_blank')}>
                  <Printer className="mr-1.5 h-4 w-4" /> Cetak Faktur PDF
                </Button>
                {detail.status === 'draft' && (
                  <Button size="sm" onClick={() => handleAction(detail.id, 'submit')}>
                    <Send className="mr-1.5 h-4 w-4" /> Ajukan Approval
                  </Button>
                )}
                {detail.status === 'menunggu_approval' && (
                  <>
                    <Button size="sm" onClick={() => handleAction(detail.id, 'approve')}>
                      <CheckCircle2 className="mr-1.5 h-4 w-4" /> Setujui
                    </Button>
                    <Button size="sm" variant="destructive" onClick={() => handleAction(detail.id, 'reject')}>
                      <XCircle className="mr-1.5 h-4 w-4" /> Tolak
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  )
}

export function TerminOwnerRetentionHandoverSection() {
  const [balances, setBalances] = useState<OwnerRetentionBalance[]>([])
  const [handovers, setHandovers] = useState<HandoverRow[]>([])
  const [loading, setLoading] = useState(true)
  const [relOpen, setRelOpen] = useState(false)
  const [relContractId, setRelContractId] = useState('')
  const [relAmount, setRelAmount] = useState('')
  const [hoOpen, setHoOpen] = useState(false)
  const [hoContractId, setHoContractId] = useState('')
  const [hoJenis, setHoJenis] = useState<'PHO' | 'FHO'>('PHO')
  const [hoNote, setHoNote] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch('/api/tenant/owner/retentions-handover')
      const json = await res.json()
      if (res.ok) {
        setBalances(json.balances ?? [])
        setHandovers(json.handovers ?? [])
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const submitRelease = async () => {
    try {
      const res = await fetch('/api/tenant/owner/retentions-handover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'retention_release',
          contractId: relContractId,
          nilaiPencairan: Number(relAmount),
          submitImmediately: true,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal menagih retensi.')
      toast.success('Penagihan retensi owner diajukan.')
      setRelOpen(false)
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menagih retensi.')
    }
  }

  const submitHandover = async () => {
    try {
      const res = await fetch('/api/tenant/owner/retentions-handover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'handover',
          contractId: hoContractId,
          jenis: hoJenis,
          catatanPemeriksaan: hoNote || undefined,
          submitImmediately: true,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal mencatat serah terima.')
      toast.success(`Berita Acara ${hoJenis} berhasil dibuat.`)
      setHoOpen(false)
      load()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mencatat serah terima.')
    }
  }

  if (loading) return <Card className="p-6 text-center text-sm text-muted">Memuat retensi &amp; PHO/FHO...</Card>

  return (
    <div className="space-y-4">
      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">Saldo Retensi Owner</h2>
            <p className="text-xs text-muted">Tagih pencairan retensi owner saat masa pemeliharaan berakhir (PHO/FHO).</p>
          </div>
          <Button size="sm" onClick={() => setRelOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" /> Tagih Retensi Owner
          </Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-muted uppercase">
              <tr>
                <th className="py-2 pr-3">Kontrak</th>
                <th className="py-2 pr-3">Proyek / Owner</th>
                <th className="py-2 pr-3 text-right">Dipotong</th>
                <th className="py-2 pr-3 text-right">Dicairkan</th>
                <th className="py-2 text-right">Saldo Retensi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {balances.map((b) => (
                <tr key={b.contractId}>
                  <td className="py-2 pr-3 font-medium text-primary">{b.contractNomor}</td>
                  <td className="py-2 pr-3">{b.projectNama} ({b.customerNama})</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatRupiah(Number(b.totalDipotong))}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatRupiah(Number(b.totalDicairkan))}</td>
                  <td className="py-2 text-right font-semibold tabular-nums">{formatRupiah(Number(b.saldoTersedia))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold">Serah Terima Pekerjaan (PHO &amp; FHO)</h2>
            <p className="text-xs text-muted">Menentukan status proyek (pemeliharaan/selesai) &amp; jadwal pencairan retensi.</p>
          </div>
          <Button size="sm" variant="outline" onClick={() => setHoOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" /> Buat Berita Acara PHO/FHO
          </Button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-muted uppercase">
              <tr>
                <th className="py-2 pr-3">Nomor</th>
                <th className="py-2 pr-3">Jenis</th>
                <th className="py-2 pr-3">Proyek</th>
                <th className="py-2 pr-3">Tanggal Serah Terima</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Cetak</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {handovers.map((h) => (
                <tr key={h.id}>
                  <td className="py-2 pr-3 font-medium text-primary">{h.nomor}</td>
                  <td className="py-2 pr-3 font-semibold">{h.jenis}</td>
                  <td className="py-2 pr-3">{h.projectNama}</td>
                  <td className="py-2 pr-3">{formatTanggal(h.tanggalSerahTerima)}</td>
                  <td className="py-2 pr-3"><Badge variant={BADGE[h.status] ?? 'muted'}>{h.status}</Badge></td>
                  <td className="py-2 text-right">
                    <Button size="sm" variant="outline" onClick={() => window.open(`/api/tenant/owner/retentions-handover/${h.id}/export`, '_blank')}>
                      <Printer className="h-3.5 w-3.5" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Dialog open={relOpen} onOpenChange={setRelOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Tagih Pencairan Retensi Owner</DialogTitle></DialogHeader>
          <div className="space-y-3 text-sm">
            <select value={relContractId} onChange={(e) => setRelContractId(e.target.value)} className="h-9 w-full rounded-md border bg-white px-2">
              <option value="">-- Pilih Kontrak --</option>
              {balances.map((b) => <option key={b.contractId} value={b.contractId}>{b.contractNomor} - Saldo {formatRupiah(Number(b.saldoTersedia))}</option>)}
            </select>
            <Input placeholder="Nilai Pencairan (Rp)" value={relAmount} onChange={(e) => setRelAmount(e.target.value)} />
          </div>
          <DialogFooter><Button onClick={submitRelease}>Ajukan Penagihan</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={hoOpen} onOpenChange={setHoOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Buat Berita Acara PHO / FHO</DialogTitle></DialogHeader>
          <div className="space-y-3 text-sm">
            <select value={hoContractId} onChange={(e) => setHoContractId(e.target.value)} className="h-9 w-full rounded-md border bg-white px-2">
              <option value="">-- Pilih Kontrak --</option>
              {balances.map((b) => <option key={b.contractId} value={b.contractId}>{b.contractNomor} - {b.projectNama}</option>)}
            </select>
            <select value={hoJenis} onChange={(e) => setHoJenis(e.target.value as 'PHO' | 'FHO')} className="h-9 w-full rounded-md border bg-white px-2">
              <option value="PHO">PHO (Serah Terima Pertama)</option>
              <option value="FHO">FHO (Serah Terima Akhir)</option>
            </select>
            <Input placeholder="Catatan pemeriksaan lapangan" value={hoNote} onChange={(e) => setHoNote(e.target.value)} />
          </div>
          <DialogFooter><Button onClick={submitHandover}>Simpan Berita Acara</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
