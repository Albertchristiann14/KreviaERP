'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Plus, Send, XCircle } from 'lucide-react'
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

interface RetentionBalanceRow {
  contractId: string
  contractNomor: string
  contractJudul: string
  projectNama: string
  vendorNama: string
  retensiPct: string
  masaPemeliharaanHari: number
  jadwalPencairan: string
  hasMaintenanceGuarantee: boolean
  totalDipotong: string
  totalDicairkan: string
  saldoTersedia: string
}

interface RetentionReleaseRow {
  id: string
  nomor: string
  contractNomor: string
  vendorNama: string
  tanggalPencairan: string
  nilaiPencairan: string
  status: string
}

interface PenaltyRow {
  id: string
  nomor: string
  contractNomor: string
  vendorNama: string
  hariTerlambat: number
  dendaOtomatis: string
  dendaFinal: string
  isManualOverride: boolean
  alasanPenyesuaian: string | null
  certificateId: string | null
  status: string
}

interface FreeIssueRow {
  id: string
  nomor: string
  projectNama: string
  tanggalKeluar: string
  totalNilai: string
  chargeToSubconContractId: string | null
  chargedCertificateId: string | null
  contractNomor: string | null
}

const BADGE: Record<string, 'default' | 'success' | 'warning' | 'danger' | 'muted'> = {
  draft: 'muted',
  menunggu_approval: 'warning',
  disetujui: 'success',
  ditolak: 'danger',
}

export function SubconRetentionPenaltySection() {
  const [balances, setBalances] = useState<RetentionBalanceRow[]>([])
  const [releases, setReleases] = useState<RetentionReleaseRow[]>([])
  const [penalties, setPenalties] = useState<PenaltyRow[]>([])
  const [freeIssues, setFreeIssues] = useState<FreeIssueRow[]>([])
  const [loading, setLoading] = useState(true)

  // Modal pencairan retensi
  const [relOpen, setRelOpen] = useState(false)
  const [relContractId, setRelContractId] = useState('')
  const [relAmount, setRelAmount] = useState('')

  // Modal hitung denda
  const [penOpen, setPenOpen] = useState(false)
  const [penContractId, setPenContractId] = useState('')
  const [penDate, setPenDate] = useState(new Date().toISOString().slice(0, 10))
  const [penOverride, setPenOverride] = useState('')
  const [penReason, setPenReason] = useState('')

  // Modal tag free issue
  const [fiOpen, setFiOpen] = useState(false)
  const [fiIssueId, setFiIssueId] = useState('')
  const [fiContractId, setFiContractId] = useState('')

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [r1, r2, r3] = await Promise.all([
        fetch('/api/tenant/subcon/retentions').then((r) => r.json()),
        fetch('/api/tenant/subcon/penalties').then((r) => r.json()),
        fetch('/api/tenant/subcon/free-issues').then((r) => r.json()),
      ])
      setBalances(r1.balances ?? [])
      setReleases(r1.releases ?? [])
      setPenalties(r2.rows ?? [])
      setFreeIssues(r3.rows ?? [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const handleCreateRelease = async (submitImmediately: boolean) => {
    try {
      const res = await fetch('/api/tenant/subcon/retentions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contractId: relContractId,
          nilaiPencairan: Number(relAmount),
          submitImmediately,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal membuat pencairan retensi.')
      toast.success('Pencairan retensi berhasil dibuat.')
      setRelOpen(false)
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal membuat pencairan retensi.')
    }
  }

  const handleReleaseAction = async (id: string, action: 'submit' | 'approve' | 'reject') => {
    try {
      const res = await fetch('/api/tenant/subcon/retentions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id,
          action,
          ...(action === 'reject' ? { comment: 'Belum memenuhi syarat pemeliharaan' } : {}),
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Aksi gagal.')
      toast.success('Status pencairan retensi diperbarui.')
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Aksi gagal.')
    }
  }

  const handleCreatePenalty = async () => {
    try {
      const res = await fetch('/api/tenant/subcon/penalties', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contractId: penContractId,
          tanggalRealisasi: new Date(penDate).toISOString(),
          ...(penOverride ? { dendaFinalOverride: Number(penOverride), alasanPenyesuaian: penReason } : {}),
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal mencatat denda.')
      toast.success('Perhitungan denda keterlambatan tersimpan.')
      setPenOpen(false)
      setPenOverride('')
      setPenReason('')
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mencatat denda.')
    }
  }

  const handleAssignFreeIssue = async () => {
    try {
      const res = await fetch('/api/tenant/subcon/free-issues', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          issueId: fiIssueId,
          contractId: fiContractId || null,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal membebankan material.')
      toast.success('Pemakaian material berhasil dibebankan ke kontrak subkon.')
      setFiOpen(false)
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal membebankan material.')
    }
  }

  if (loading) {
    return <Card className="p-6 text-center text-sm text-muted">Memuat retensi, denda, &amp; free issue...</Card>
  }

  return (
    <div className="space-y-4">
      {/* 1. Saldo Retensi per Kontrak */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-ink">Saldo Retensi Subkon</h2>
            <p className="text-xs text-muted">
              Saldo retensi = Total dipotong pada termin disetujui − Total pencairan retensi disetujui.
            </p>
          </div>
          <Button size="sm" onClick={() => setRelOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" /> Ajukan Pencairan Retensi
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-muted uppercase">
              <tr>
                <th className="py-2 pr-3">Kontrak / Subkon</th>
                <th className="py-2 pr-3 text-right">Dipotong</th>
                <th className="py-2 pr-3 text-right">Dicairkan</th>
                <th className="py-2 pr-3 text-right">Saldo Tertahan</th>
                <th className="py-2 pr-3">Jadwal Pencairan</th>
                <th className="py-2">Jaminan Pemeliharaan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {balances.map((b) => (
                <tr key={b.contractId}>
                  <td className="py-2 pr-3">
                    <div className="font-medium text-primary">{b.contractNomor}</div>
                    <div className="text-muted">{b.vendorNama}</div>
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatRupiah(Number(b.totalDipotong))}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatRupiah(Number(b.totalDicairkan))}</td>
                  <td className="py-2 pr-3 text-right font-semibold tabular-nums">
                    {formatRupiah(Number(b.saldoTersedia))}
                  </td>
                  <td className="py-2 pr-3">{formatTanggal(b.jadwalPencairan)}</td>
                  <td className="py-2">
                    <Badge variant={b.hasMaintenanceGuarantee ? 'success' : 'muted'}>
                      {b.hasMaintenanceGuarantee ? 'Ada Jaminan' : 'Tidak Ada'}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {releases.length > 0 && (
          <div className="pt-2">
            <div className="mb-1.5 text-xs font-semibold uppercase text-muted">Riwayat Pencairan Retensi</div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border text-muted">
                  <tr>
                    <th className="py-1.5 pr-3">Nomor</th>
                    <th className="py-1.5 pr-3">Kontrak</th>
                    <th className="py-1.5 pr-3 text-right">Nilai</th>
                    <th className="py-1.5 pr-3">Status</th>
                    <th className="py-1.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {releases.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 pr-3 font-medium">{r.nomor}</td>
                      <td className="py-2 pr-3">{r.contractNomor} ({r.vendorNama})</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{formatRupiah(Number(r.nilaiPencairan))}</td>
                      <td className="py-2 pr-3"><Badge variant={BADGE[r.status] ?? 'muted'}>{r.status}</Badge></td>
                      <td className="py-2 text-right space-x-1">
                        {r.status === 'draft' && (
                          <Button size="sm" variant="outline" onClick={() => handleReleaseAction(r.id, 'submit')}>
                            <Send className="mr-1 h-3 w-3" /> Ajukan
                          </Button>
                        )}
                        {r.status === 'menunggu_approval' && (
                          <>
                            <Button size="sm" onClick={() => handleReleaseAction(r.id, 'approve')}>
                              <CheckCircle2 className="mr-1 h-3 w-3" /> Setujui
                            </Button>
                            <Button size="sm" variant="destructive" onClick={() => handleReleaseAction(r.id, 'reject')}>
                              <XCircle className="mr-1 h-3 w-3" /> Tolak
                            </Button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Card>

      {/* 2. Denda Keterlambatan */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-ink">Denda Keterlambatan Subkon</h2>
            <p className="text-xs text-muted">
              Dihitung otomatis dari tanggal selesai kontrak vs realisasi; penyesuaian manual memerlukan alasan &amp; approval.
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={() => setPenOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" /> Hitung Denda Keterlambatan
          </Button>
        </div>

        {penalties.length === 0 ? (
          <div className="py-4 text-center text-xs text-muted">Belum ada catatan denda keterlambatan.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border text-muted uppercase">
                <tr>
                  <th className="py-2 pr-3">Nomor</th>
                  <th className="py-2 pr-3">Kontrak / Subkon</th>
                  <th className="py-2 pr-3 text-right">Terlambat</th>
                  <th className="py-2 pr-3 text-right">Otomatis</th>
                  <th className="py-2 pr-3 text-right">Final</th>
                  <th className="py-2 pr-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {penalties.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2 pr-3 font-medium">{p.nomor}</td>
                    <td className="py-2 pr-3">{p.contractNomor} ({p.vendorNama})</td>
                    <td className="py-2 pr-3 text-right">{p.hariTerlambat} hari</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{formatRupiah(Number(p.dendaOtomatis))}</td>
                    <td className="py-2 pr-3 text-right font-semibold tabular-nums">{formatRupiah(Number(p.dendaFinal))}</td>
                    <td className="py-2 pr-3">
                      <Badge variant={BADGE[p.status] ?? 'muted'}>{p.status}</Badge>
                      {p.certificateId && <span className="ml-1 text-[11px] text-emerald-700">(Sudah Dipotong)</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* 3. Material Free Issue dari Inventory */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-ink">Free Issue Material (Inventory → Potongan Termin)</h2>
            <p className="text-xs text-muted">
              Pemakaian material gudang (Fase 3) yang ditandai dibebankan ke subkon akan otomatis memotong sertifikat pembayaran berikutnya.
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={() => setFiOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" /> Bebankan Pemakaian Material
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-muted uppercase">
              <tr>
                <th className="py-2 pr-3">No. Issue</th>
                <th className="py-2 pr-3">Proyek</th>
                <th className="py-2 pr-3 text-right">Nilai Material</th>
                <th className="py-2 pr-3">Dibebankan Ke Kontrak</th>
                <th className="py-2">Status Potongan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {freeIssues.filter((fi) => fi.chargeToSubconContractId).map((fi) => (
                <tr key={fi.id}>
                  <td className="py-2 pr-3 font-medium">{fi.nomor}</td>
                  <td className="py-2 pr-3">{fi.projectNama}</td>
                  <td className="py-2 pr-3 text-right tabular-nums">{formatRupiah(Number(fi.totalNilai))}</td>
                  <td className="py-2 pr-3">{fi.contractNomor ?? '-'}</td>
                  <td className="py-2">
                    <Badge variant={fi.chargedCertificateId ? 'success' : 'warning'}>
                      {fi.chargedCertificateId ? 'Sudah Dipotong' : 'Siap Potong Termin'}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Dialog Pencairan Retensi */}
      <Dialog open={relOpen} onOpenChange={setRelOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ajukan Pencairan Retensi Subkon</DialogTitle>
            <DialogDescription>Nilai pencairan tidak boleh melebihi saldo retensi tertahan.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <select
              value={relContractId}
              onChange={(e) => setRelContractId(e.target.value)}
              className="h-9 w-full rounded-md border border-border bg-white px-2 text-sm"
            >
              <option value="">-- Pilih Kontrak --</option>
              {balances.map((b) => (
                <option key={b.contractId} value={b.contractId}>
                  {b.contractNomor} - Saldo: {formatRupiah(Number(b.saldoTersedia))}
                </option>
              ))}
            </select>
            <Input
              placeholder="Nilai pencairan (Rp)"
              value={relAmount}
              onChange={(e) => setRelAmount(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => handleCreateRelease(false)}>Simpan Draft</Button>
            <Button onClick={() => handleCreateRelease(true)}>Simpan &amp; Ajukan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Hitung Denda */}
      <Dialog open={penOpen} onOpenChange={setPenOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Hitung Denda Keterlambatan Subkon</DialogTitle>
            <DialogDescription>Kosongkan penyesuaian manual untuk memakai hasil perhitungan otomatis.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <select
              value={penContractId}
              onChange={(e) => setPenContractId(e.target.value)}
              className="h-9 w-full rounded-md border border-border bg-white px-2 text-sm"
            >
              <option value="">-- Pilih Kontrak --</option>
              {balances.map((b) => (
                <option key={b.contractId} value={b.contractId}>
                  {b.contractNomor} - {b.vendorNama}
                </option>
              ))}
            </select>
            <div>
              <label className="mb-1 block text-xs font-medium">Tanggal Realisasi Selesai</label>
              <Input type="date" value={penDate} onChange={(e) => setPenDate(e.target.value)} />
            </div>
            <Input
              placeholder="Penyesuaian manual denda (opsional, Rp)"
              value={penOverride}
              onChange={(e) => setPenOverride(e.target.value)}
            />
            {penOverride && (
              <Input
                placeholder="Alasan penyesuaian manual (wajib)"
                value={penReason}
                onChange={(e) => setPenReason(e.target.value)}
              />
            )}
          </div>
          <DialogFooter>
            <Button onClick={handleCreatePenalty}>Simpan Denda</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Bebankan Free Issue */}
      <Dialog open={fiOpen} onOpenChange={setFiOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Bebankan Pemakaian Material ke Subkon</DialogTitle>
            <DialogDescription>Pilih dokumen Material Issue (posted) untuk dipotong pada termin subkon.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <select
              value={fiIssueId}
              onChange={(e) => setFiIssueId(e.target.value)}
              className="h-9 w-full rounded-md border border-border bg-white px-2 text-sm"
            >
              <option value="">-- Pilih Material Issue --</option>
              {freeIssues.filter((fi) => !fi.chargedCertificateId).map((fi) => (
                <option key={fi.id} value={fi.id}>
                  {fi.nomor} ({fi.projectNama}) - {formatRupiah(Number(fi.totalNilai))}
                </option>
              ))}
            </select>
            <select
              value={fiContractId}
              onChange={(e) => setFiContractId(e.target.value)}
              className="h-9 w-full rounded-md border border-border bg-white px-2 text-sm"
            >
              <option value="">-- Lepas Pembebanan --</option>
              {balances.map((b) => (
                <option key={b.contractId} value={b.contractId}>
                  {b.contractNomor} - {b.vendorNama}
                </option>
              ))}
            </select>
          </div>
          <DialogFooter>
            <Button onClick={handleAssignFreeIssue}>Simpan Pembebanan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
