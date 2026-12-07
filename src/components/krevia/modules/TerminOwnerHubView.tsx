'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, FileCheck2, Plus, Printer, Receipt, Send, XCircle } from 'lucide-react'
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

interface OwnerContractRow {
  id: string
  nomor: string
  projectId: string
  projectNama: string
  customerId: string
  customerNama: string
  judul: string
  billingPattern: string
  revenueModeRule: string
  nilaiKontrakAwal: string
  totalAddendum: string
  nilaiKontrakEfektif: string
  uangMukaPct: string
  retensiPct: string
  ppnRatePct: string
  pphRatePct: string
  status: string
}

interface OwnerDpRow {
  id: string
  nomor: string
  contractNomor: string
  customerNama: string
  bankNama: string
  tanggalTerima: string
  nilaiUangMuka: string
  nilaiTerpakai: string
  status: string
}

interface OwnerBapRow {
  id: string
  nomor: string
  contractNomor: string
  projectNama: string
  customerNama: string
  periodeLabel: string
  tanggalBap: string
  persenProgresProject: string
  persenKumulatif: string
  nilaiPrestasiKumulatif: string
  nilaiPrestasiPeriodeIni: string
  ownerSignerName: string | null
  signedByOwnerAt: string | null
  status: string
}

interface OwnerMeta {
  projects: Array<{ id: string; kode: string; nama: string; ownerId: string | null; nilaiKontrak: string }>
  customers: Array<{ id: string; kode: string; nama: string }>
  taxes: Array<{ id: string; kode: string; nama: string; jenis: string; ratePercent: string }>
  cashBankAccounts: Array<{ id: string; kode: string; nama: string }>
}

const BADGE: Record<string, 'default' | 'success' | 'warning' | 'danger' | 'muted'> = {
  draft: 'muted',
  menunggu_approval: 'warning',
  disetujui: 'success',
  berjalan: 'default',
  selesai: 'success',
  ditolak: 'danger',
}

export function TerminOwnerHubView({
  defaultTab = 'kontrak',
}: {
  defaultTab?: 'kontrak' | 'bap' | 'uang-muka' | 'billing' | 'retensi'
}) {
  const [tab, setTab] = useState(defaultTab)
  const [contracts, setContracts] = useState<OwnerContractRow[]>([])
  const [kpis, setKpis] = useState({ activeCount: 0, totalNilaiKontrak: '0.00' })
  const [meta, setMeta] = useState<OwnerMeta | null>(null)
  const [dps, setDps] = useState<OwnerDpRow[]>([])
  const [baps, setBaps] = useState<OwnerBapRow[]>([])
  const [bapEligible, setBapEligible] = useState<
    Array<{ id: string; nomor: string; judul: string; projectProgressPct: number }>
  >([])
  const [loading, setLoading] = useState(true)

  // Modal Kontrak Owner
  const [contractOpen, setContractOpen] = useState(false)
  const [cProj, setCProj] = useState('')
  const [cCust, setCCust] = useState('')
  const [cJudul, setCJudul] = useState('')
  const [cPattern, setCPattern] = useState<'progress' | 'milestone'>('progress')
  const [cNilai, setCNilai] = useState('')
  const [cStart, setCStart] = useState(new Date().toISOString().slice(0, 10))
  const [cEnd, setCEnd] = useState(new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10))
  const [cPpn, setCPpn] = useState('')
  const [cPph, setCPph] = useState('')

  // Modal Uang Muka
  const [dpOpen, setDpOpen] = useState(false)
  const [dpContractId, setDpContractId] = useState('')
  const [dpNilai, setDpNilai] = useState('')
  const [dpBankId, setDpBankId] = useState('')

  // Modal BAP
  const [bapOpen, setBapOpen] = useState(false)
  const [bapContractId, setBapContractId] = useState('')
  const [bapPeriode, setBapPeriode] = useState('Termin 1')
  const [bapPct, setBapPct] = useState('0')
  const [bapReason, setBapReason] = useState('')
  const [bapDetail, setBapDetail] = useState<OwnerBapRow | null>(null)
  const [signerName, setSignerName] = useState('')

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [cRes, dpRes, bapRes] = await Promise.all([
        fetch('/api/tenant/owner/contracts?includeMeta=1').then((r) => r.json()),
        fetch('/api/tenant/owner/down-payments').then((r) => r.json()),
        fetch('/api/tenant/owner/baps?includeMeta=1').then((r) => r.json()),
      ])
      setContracts(cRes.rows ?? [])
      setKpis(cRes.kpis ?? { activeCount: 0, totalNilaiKontrak: '0.00' })
      if (cRes.meta) setMeta(cRes.meta)
      setDps(dpRes.rows ?? [])
      setBaps(bapRes.rows ?? [])
      setBapEligible(bapRes.eligibleContracts ?? [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const handleCreateContract = async (submitImmediately: boolean) => {
    try {
      const res = await fetch('/api/tenant/owner/contracts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: cProj,
          customerId: cCust,
          judul: cJudul,
          billingPattern: cPattern,
          tanggalMulai: new Date(cStart).toISOString(),
          tanggalSelesai: new Date(cEnd).toISOString(),
          nilaiKontrakAwal: Number(cNilai),
          ppnTaxId: cPpn || null,
          pphTaxId: cPph || null,
          submitImmediately,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal menyimpan kontrak owner.')
      toast.success('Kontrak Owner berhasil dibuat.')
      setContractOpen(false)
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan kontrak.')
    }
  }

  const handleContractAction = async (id: string, action: 'submit' | 'approve' | 'reject' | 'activate') => {
    try {
      const res = await fetch(`/api/tenant/owner/contracts/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          ...(action === 'reject' ? { comment: 'Perlu revisi dokumen kontrak' } : {}),
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Aksi gagal.')
      toast.success('Status kontrak owner diperbarui.')
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Aksi gagal.')
    }
  }

  const handleCreateDp = async (submitImmediately: boolean) => {
    try {
      const res = await fetch('/api/tenant/owner/down-payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contractId: dpContractId,
          nilaiUangMuka: Number(dpNilai),
          cashBankAccountId: dpBankId || null,
          submitImmediately,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal mencatat uang muka.')
      toast.success('Penerimaan uang muka owner tersimpan.')
      setDpOpen(false)
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mencatat uang muka.')
    }
  }

  const handleCreateBap = async () => {
    try {
      const res = await fetch('/api/tenant/owner/baps', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contractId: bapContractId,
          periodeLabel: bapPeriode,
          persenKumulatif: Number(bapPct),
          alasanPenyesuaian: bapReason || undefined,
        }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal membuat BAP.')
      toast.success('BAP Progres berhasil dibuat.')
      setBapOpen(false)
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal membuat BAP.')
    }
  }

  const handleBapAction = async (
    id: string,
    payload: Record<string, unknown>,
    msg: string,
  ) => {
    try {
      const res = await fetch(`/api/tenant/owner/baps/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Aksi gagal.')
      toast.success(msg)
      setBapDetail(null)
      loadAll()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Aksi gagal.')
    }
  }

  const ppnTaxes = meta?.taxes.filter((t) => t.jenis === 'PPN') ?? []
  const pphTaxes = meta?.taxes.filter((t) => t.jenis !== 'PPN') ?? []

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-tint text-primary">
            <Receipt className="h-[22px] w-[22px]" />
          </span>
          <div>
            <h1 className="text-[22px] font-bold leading-tight tracking-[-0.02em] text-ink sm:text-[26px]">
              Termin &amp; Penagihan Owner
            </h1>
            <p className="mt-1 text-sm text-muted">
              Kontrak Owner, penerimaan Uang Muka, Berita Acara Progres (BAP), Progress Billing, Retensi Owner, dan Serah Terima PHO/FHO.
            </p>
          </div>
        </div>
        <Button onClick={() => setContractOpen(true)}>
          <Plus className="mr-1.5 h-4 w-4" /> Kontrak Owner Baru
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Kontrak Owner Aktif" value={kpis.activeCount} iconName="FileCheck2" delta="Disetujui & Berjalan" />
        <KpiCard
          label="Total Nilai Kontrak Efektif"
          value={Number(kpis.totalNilaiKontrak)}
          prefix="Rp "
          iconName="Wallet"
          delta="Awal + Addendum"
        />
        <KpiCard label="Uang Muka Tercatat" value={dps.length} iconName="Banknote" delta="Penerimaan DP" />
        <KpiCard label="BAP Progres" value={baps.length} iconName="ClipboardCheck" delta="Berita Acara Progres" />
      </div>

      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList>
          <TabsTrigger value="kontrak">Kontrak Owner</TabsTrigger>
          <TabsTrigger value="uang-muka">Uang Muka Owner</TabsTrigger>
          <TabsTrigger value="bap">Berita Acara Progres (BAP)</TabsTrigger>
          <TabsTrigger value="billing">Faktur Termin</TabsTrigger>
          <TabsTrigger value="retensi">Retensi &amp; PHO/FHO</TabsTrigger>
        </TabsList>

        <TabsContent value="kontrak">
          <Card className="p-4">
            {loading ? (
              <div className="py-8 text-center text-sm text-muted">Memuat kontrak owner...</div>
            ) : contracts.length === 0 ? (
              <div className="py-8 text-center text-sm text-muted">Belum ada kontrak owner.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border text-xs uppercase text-muted">
                    <tr>
                      <th className="py-2 pr-3">Nomor</th>
                      <th className="py-2 pr-3">Proyek / Owner</th>
                      <th className="py-2 pr-3">Pola</th>
                      <th className="py-2 pr-3 text-right">Nilai Efektif</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {contracts.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2.5 pr-3 font-medium text-primary">{c.nomor}</td>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium">{c.projectNama}</div>
                          <div className="text-xs text-muted">{c.customerNama}</div>
                        </td>
                        <td className="py-2.5 pr-3 capitalize">{c.billingPattern}</td>
                        <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                          {formatRupiah(Number(c.nilaiKontrakEfektif))}
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge variant={BADGE[c.status] ?? 'muted'}>{c.status}</Badge>
                        </td>
                        <td className="py-2.5 text-right space-x-1">
                          {c.status === 'draft' && (
                            <Button size="sm" variant="outline" onClick={() => handleContractAction(c.id, 'submit')}>
                              <Send className="mr-1 h-3 w-3" /> Ajukan
                            </Button>
                          )}
                          {c.status === 'menunggu_approval' && (
                            <>
                              <Button size="sm" onClick={() => handleContractAction(c.id, 'approve')}>
                                <CheckCircle2 className="mr-1 h-3 w-3" /> Setujui
                              </Button>
                              <Button size="sm" variant="destructive" onClick={() => handleContractAction(c.id, 'reject')}>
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
            )}
          </Card>
        </TabsContent>

        <TabsContent value="uang-muka">
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold">Penerimaan Uang Muka Owner</h2>
              <Button size="sm" onClick={() => setDpOpen(true)}>
                <Plus className="mr-1.5 h-4 w-4" /> Terima Uang Muka
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs uppercase text-muted">
                  <tr>
                    <th className="py-2 pr-3">Nomor</th>
                    <th className="py-2 pr-3">Kontrak / Owner</th>
                    <th className="py-2 pr-3">Rekening</th>
                    <th className="py-2 pr-3 text-right">Nilai UM</th>
                    <th className="py-2 pr-3 text-right">Terpakai</th>
                    <th className="py-2 pr-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {dps.map((d) => (
                    <tr key={d.id}>
                      <td className="py-2.5 pr-3 font-medium text-primary">{d.nomor}</td>
                      <td className="py-2.5 pr-3">{d.contractNomor} ({d.customerNama})</td>
                      <td className="py-2.5 pr-3">{d.bankNama}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{formatRupiah(Number(d.nilaiUangMuka))}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{formatRupiah(Number(d.nilaiTerpakai))}</td>
                      <td className="py-2.5 pr-3"><Badge variant={BADGE[d.status] ?? 'muted'}>{d.status}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="bap">
          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold">Berita Acara Progres (BAP Owner)</h2>
                <p className="text-xs text-muted">
                  Mengambil progres fisik Project (Fase 2), mendukung lampiran scan BAP bertanda tangan owner &amp; cetak PDF berkop.
                </p>
              </div>
              <Button size="sm" onClick={() => setBapOpen(true)}>
                <Plus className="mr-1.5 h-4 w-4" /> Buat BAP Progres
              </Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-border text-xs uppercase text-muted">
                  <tr>
                    <th className="py-2 pr-3">Nomor BAP</th>
                    <th className="py-2 pr-3">Kontrak / Periode</th>
                    <th className="py-2 pr-3 text-right">% Kum</th>
                    <th className="py-2 pr-3 text-right">Prestasi Periode Ini</th>
                    <th className="py-2 pr-3">TTD Owner</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {baps.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2.5 pr-3 font-medium text-primary">{b.nomor}</td>
                      <td className="py-2.5 pr-3">{b.contractNomor} — {b.periodeLabel}</td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">{Number(b.persenKumulatif).toFixed(2)}%</td>
                      <td className="py-2.5 pr-3 text-right font-semibold tabular-nums">
                        {formatRupiah(Number(b.nilaiPrestasiPeriodeIni))}
                      </td>
                      <td className="py-2.5 pr-3 text-xs">
                        {b.signedByOwnerAt ? `${b.ownerSignerName} (${formatTanggal(b.signedByOwnerAt)})` : 'Belum'}
                      </td>
                      <td className="py-2.5 pr-3"><Badge variant={BADGE[b.status] ?? 'muted'}>{b.status}</Badge></td>
                      <td className="py-2.5 text-right">
                        <Button size="sm" variant="outline" onClick={() => setBapDetail(b)}>Detail</Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="billing">
          <Card className="p-6 text-sm text-muted">
            Menu <strong>Faktur Termin (Progress Billing)</strong> disiapkan pada Tahap 5 (jurnal AR, pemotongan uang muka &amp; retensi owner, serta pelacakan pembayaran).
          </Card>
        </TabsContent>
        <TabsContent value="retensi">
          <Card className="p-6 text-sm text-muted">
            Menu <strong>Retensi Owner &amp; Serah Terima PHO/FHO</strong> disiapkan pada Tahap 5.
          </Card>
        </TabsContent>
      </Tabs>

      {/* Dialog Buat Kontrak Owner */}
      <Dialog open={contractOpen} onOpenChange={setContractOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Buat Kontrak Owner</DialogTitle>
            <DialogDescription>Tarif PPN &amp; PPh Pasal 4(2) dari tabel konfigurasi (perlu divalidasi akuntan/konsultan pajak).</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <select
              value={cProj}
              onChange={(e) => {
                const pid = e.target.value
                setCProj(pid)
                const p = meta?.projects.find((x) => x.id === pid)
                if (p?.ownerId) setCCust(p.ownerId)
                if (p?.nilaiKontrak) setCNilai(p.nilaiKontrak)
              }}
              className="h-9 rounded-md border border-border bg-white px-2 text-sm"
            >
              <option value="">-- Pilih Proyek --</option>
              {meta?.projects.map((p) => (
                <option key={p.id} value={p.id}>{p.kode} - {p.nama}</option>
              ))}
            </select>
            <select value={cCust} onChange={(e) => setCCust(e.target.value)} className="h-9 rounded-md border border-border bg-white px-2 text-sm">
              <option value="">-- Pilih Owner/Customer --</option>
              {meta?.customers.map((cu) => (
                <option key={cu.id} value={cu.id}>{cu.kode} - {cu.nama}</option>
              ))}
            </select>
            <Input className="col-span-2" placeholder="Judul Kontrak Owner" value={cJudul} onChange={(e) => setCJudul(e.target.value)} />
            <Input placeholder="Nilai Kontrak Awal (Rp)" value={cNilai} onChange={(e) => setCNilai(e.target.value)} />
            <select value={cPattern} onChange={(e) => setCPattern(e.target.value as 'progress' | 'milestone')} className="h-9 rounded-md border border-border bg-white px-2 text-sm">
              <option value="progress">Pola: Progres Fisik (BAP)</option>
              <option value="milestone">Pola: Milestone / Persentase Tetap</option>
            </select>
            <Input type="date" value={cStart} onChange={(e) => setCStart(e.target.value)} />
            <Input type="date" value={cEnd} onChange={(e) => setCEnd(e.target.value)} />
            <select value={cPpn} onChange={(e) => setCPpn(e.target.value)} className="h-9 rounded-md border border-border bg-white px-2 text-xs">
              <option value="">Tanpa PPN</option>
              {ppnTaxes.map((t) => <option key={t.id} value={t.id}>{t.nama} ({Number(t.ratePercent)}%)</option>)}
            </select>
            <select value={cPph} onChange={(e) => setCPph(e.target.value)} className="h-9 rounded-md border border-border bg-white px-2 text-xs">
              <option value="">Tanpa PPh Pasal 4(2)</option>
              {pphTaxes.map((t) => <option key={t.id} value={t.id}>{t.nama} ({Number(t.ratePercent)}%)</option>)}
            </select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => handleCreateContract(false)}>Simpan Draft</Button>
            <Button onClick={() => handleCreateContract(true)}>Simpan &amp; Ajukan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Terima Uang Muka */}
      <Dialog open={dpOpen} onOpenChange={setDpOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Penerimaan Uang Muka Owner</DialogTitle>
            <DialogDescription>Otomatis membuat jurnal kas/bank vs uang muka diterima owner via outbox.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <select value={dpContractId} onChange={(e) => setDpContractId(e.target.value)} className="h-9 w-full rounded-md border border-border bg-white px-2 text-sm">
              <option value="">-- Pilih Kontrak Owner --</option>
              {contracts.map((c) => <option key={c.id} value={c.id}>{c.nomor} - {c.judul}</option>)}
            </select>
            <select value={dpBankId} onChange={(e) => setDpBankId(e.target.value)} className="h-9 w-full rounded-md border border-border bg-white px-2 text-sm">
              <option value="">-- Rekening Kas/Bank Default --</option>
              {meta?.cashBankAccounts.map((b) => <option key={b.id} value={b.id}>{b.kode} - {b.nama}</option>)}
            </select>
            <Input placeholder="Nilai Uang Muka (Rp)" value={dpNilai} onChange={(e) => setDpNilai(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => handleCreateDp(false)}>Simpan Draft</Button>
            <Button onClick={() => handleCreateDp(true)}>Simpan &amp; Posting</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Buat BAP */}
      <Dialog open={bapOpen} onOpenChange={setBapOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Buat Berita Acara Progres (BAP)</DialogTitle>
            <DialogDescription>Progres diambil dari WBS Project (Fase 2); isi alasan jika disesuaikan.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <select
              value={bapContractId}
              onChange={(e) => {
                const cid = e.target.value
                setBapContractId(cid)
                const found = bapEligible.find((x) => x.id === cid)
                if (found) setBapPct(String(found.projectProgressPct))
              }}
              className="h-9 w-full rounded-md border border-border bg-white px-2 text-sm"
            >
              <option value="">-- Pilih Kontrak Owner Aktif --</option>
              {bapEligible.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nomor} - {c.judul} (Progres Project: {c.projectProgressPct}%)
                </option>
              ))}
            </select>
            <Input placeholder="Label Periode (mis. Termin 1)" value={bapPeriode} onChange={(e) => setBapPeriode(e.target.value)} />
            <Input placeholder="% Progres Kumulatif" value={bapPct} onChange={(e) => setBapPct(e.target.value)} />
            <Input placeholder="Alasan penyesuaian (jika berbeda dari Project)" value={bapReason} onChange={(e) => setBapReason(e.target.value)} />
          </div>
          <DialogFooter>
            <Button onClick={handleCreateBap}>Simpan BAP</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Detail BAP */}
      <Dialog open={Boolean(bapDetail)} onOpenChange={(o) => !o && setBapDetail(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{bapDetail?.nomor} — {bapDetail?.periodeLabel}</DialogTitle>
            <DialogDescription>{bapDetail?.contractNomor} | {bapDetail?.customerNama}</DialogDescription>
          </DialogHeader>
          {bapDetail && (
            <Tabs defaultValue="aksi" className="space-y-3">
              <TabsList>
                <TabsTrigger value="aksi">Ringkasan &amp; TTD Owner</TabsTrigger>
                <TabsTrigger value="lampiran">Scan BAP Bertanda Tangan</TabsTrigger>
                <TabsTrigger value="riwayat">Riwayat</TabsTrigger>
              </TabsList>
              <TabsContent value="aksi" className="space-y-3">
                <div className="rounded-lg border p-3 text-sm space-y-1">
                  <div>Progres Kumulatif: <strong>{Number(bapDetail.persenKumulatif).toFixed(2)}%</strong></div>
                  <div>Prestasi Kumulatif: <strong>{formatRupiah(Number(bapDetail.nilaiPrestasiKumulatif))}</strong></div>
                  <div>Prestasi Periode Ini: <strong className="text-primary">{formatRupiah(Number(bapDetail.nilaiPrestasiPeriodeIni))}</strong></div>
                </div>
                <div className="flex gap-2">
                  <Input placeholder="Nama penandatangan Owner" value={signerName} onChange={(e) => setSignerName(e.target.value)} />
                  <Button variant="outline" onClick={() => handleBapAction(bapDetail.id, { action: 'mark_signed', ownerSignerName: signerName }, 'Tanda tangan owner dicatat.')}>
                    <FileCheck2 className="mr-1.5 h-4 w-4" /> Catat TTD Owner
                  </Button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => window.open(`/api/tenant/owner/baps/${bapDetail.id}/export`, '_blank')}>
                    <Printer className="mr-1.5 h-4 w-4" /> Cetak PDF BAP
                  </Button>
                  {bapDetail.status === 'draft' && (
                    <Button size="sm" onClick={() => handleBapAction(bapDetail.id, { action: 'submit' }, 'BAP diajukan.')}>
                      <Send className="mr-1.5 h-4 w-4" /> Ajukan Approval
                    </Button>
                  )}
                  {bapDetail.status === 'menunggu_approval' && (
                    <>
                      <Button size="sm" onClick={() => handleBapAction(bapDetail.id, { action: 'approve' }, 'BAP disetujui.')}>
                        <CheckCircle2 className="mr-1.5 h-4 w-4" /> Setujui
                      </Button>
                      <Button size="sm" variant="destructive" onClick={() => handleBapAction(bapDetail.id, { action: 'reject', comment: 'Perlu verifikasi ulang' }, 'BAP ditolak.')}>
                        <XCircle className="mr-1.5 h-4 w-4" /> Tolak
                      </Button>
                    </>
                  )}
                </div>
              </TabsContent>
              <TabsContent value="lampiran">
                <AttachmentPanel entityType="owner_bap" entityId={bapDetail.id} />
              </TabsContent>
              <TabsContent value="riwayat">
                <AuditHistoryTab tableName="owner_baps" recordId={bapDetail.id} />
              </TabsContent>
            </Tabs>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
