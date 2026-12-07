'use client'

import { useCallback, useEffect, useState } from 'react'
import { ArrowLeftRight, FileSpreadsheet, Landmark, Plus, Receipt, Wallet } from 'lucide-react'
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
import { formatRupiah, formatTanggal } from '@/lib/format'

export function FinanceCashBankSection() {
  const [accounts, setAccounts] = useState<
    Array<{ id: string; kode: string; nama: string; tipe: string; bookBalance: number }>
  >([])
  const [txs, setTxs] = useState<
    Array<{
      id: string
      nomor: string
      tipe: string
      accountName: string
      tanggal: string
      nominal: string
      deskripsi: string
      status: string
    }>
  >([])
  const [statements, setStatements] = useState<
    Array<{
      id: string
      tanggal: string
      referensi: string | null
      deskripsi: string
      debit: string
      kredit: string
      isReconciled: boolean
    }>
  >([])
  const [coa, setCoa] = useState<Array<{ id: string; kode: string; nama: string }>>([])
  const [projects, setProjects] = useState<Array<{ id: string; kode: string; nama: string }>>([])
  const [advances, setAdvances] = useState<
    Array<{
      id: string
      nomor: string
      userName: string
      keperluan: string
      nominalPengajuan: string
      nominalRealisasi: string
      status: string
    }>
  >([])
  const [reimbs, setReimbs] = useState<
    Array<{ id: string; nomor: string; userName: string; deskripsi: string; nominal: string; status: string }>
  >([])

  const [accOpen, setAccOpen] = useState(false)
  const [accKode, setAccKode] = useState('')
  const [accNama, setAccNama] = useState('')
  const [accTipe, setAccTipe] = useState<'bank' | 'kas' | 'kas_kecil'>('bank')
  const [accCoaId, setAccCoaId] = useState('')

  const [txOpen, setTxOpen] = useState(false)
  const [txTipe, setTxTipe] = useState<'masuk' | 'keluar' | 'transfer'>('keluar')
  const [txAccId, setTxAccId] = useState('')
  const [txToAccId, setTxToAccId] = useState('')
  const [txCounterCoaId, setTxCounterCoaId] = useState('')
  const [txProjId, setTxProjId] = useState('')
  const [txDate, setTxDate] = useState(new Date().toISOString().slice(0, 10))
  const [txNom, setTxNom] = useState('')
  const [txDesc, setTxDesc] = useState('')

  const [advOpen, setAdvOpen] = useState(false)
  const [advProjId, setAdvProjId] = useState('')
  const [advNom, setAdvNom] = useState('')
  const [advKep, setAdvKep] = useState('')

  const [rmbOpen, setRmbOpen] = useState(false)
  const [rmbCoaId, setRmbCoaId] = useState('')
  const [rmbNom, setRmbNom] = useState('')
  const [rmbDesc, setRmbDesc] = useState('')

  const load = useCallback(async () => {
    const [cbRes, caRes] = await Promise.all([
      fetch('/api/tenant/finance/cash-bank'),
      fetch('/api/tenant/finance/cash-advance'),
    ])
    if (cbRes.ok) {
      const cj = await cbRes.json()
      setAccounts(cj.accounts ?? [])
      setTxs(cj.transactions ?? [])
      setStatements(cj.statements ?? [])
      setCoa(cj.coa ?? [])
      setProjects(cj.projects ?? [])
    }
    if (caRes.ok) {
      const aj = await caRes.json()
      setAdvances(aj.advances ?? [])
      setReimbs(aj.reimbursements ?? [])
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const totalCashBalance = accounts.reduce((s, a) => s + a.bookBalance, 0)

  async function handleCreateAccount(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/finance/cash-bank', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create_account',
        kode: accKode,
        nama: accNama,
        tipe: accTipe,
        coaAccountId: accCoaId,
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal membuat rekening.')
      return
    }
    toast.success('Rekening kas/bank ditambahkan.')
    setAccOpen(false)
    await load()
  }

  async function handleCreateTx(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/finance/cash-bank', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create_tx',
        tipe: txTipe,
        accountId: txAccId,
        toAccountId: txTipe === 'transfer' ? txToAccId || null : null,
        counterCoaId: txTipe === 'transfer' ? null : txCounterCoaId || null,
        projectId: txProjId || null,
        tanggal: txDate,
        nominal: Number(txNom),
        deskripsi: txDesc,
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal menyimpan transaksi.')
      return
    }
    toast.success(`Transaksi ${json.item?.nomor} dibuat (${json.approvalStatus}).`)
    setTxOpen(false)
    await load()
  }

  async function handleCreateAdvance(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/finance/cash-advance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create_advance',
        projectId: advProjId || null,
        nominalPengajuan: Number(advNom),
        keperluan: advKep,
      }),
    })
    if (res.ok) {
      toast.success('Cash Advance diajukan.')
      setAdvOpen(false)
      await load()
    }
  }

  async function handleCreateReimb(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/finance/cash-advance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create_reimbursement',
        expenseCoaId: rmbCoaId,
        nominal: Number(rmbNom),
        deskripsi: rmbDesc,
      }),
    })
    if (res.ok) {
      toast.success('Reimbursement diajukan.')
      setRmbOpen(false)
      await load()
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <KpiCard label="Total Saldo Kas & Bank" value={totalCashBalance} prefix="Rp" iconName="Landmark" />
        <KpiCard label="Rekening Aktif" value={accounts.length} iconName="Wallet" />
        <KpiCard label="Cash Advance Aktif" value={advances.filter((a) => a.status === 'dicairkan').length} iconName="Receipt" />
      </div>

      <Tabs defaultValue="accounts">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList>
            <TabsTrigger value="accounts">Rekening ({accounts.length})</TabsTrigger>
            <TabsTrigger value="tx">Transaksi ({txs.length})</TabsTrigger>
            <TabsTrigger value="advance">Cash Advance ({advances.length})</TabsTrigger>
            <TabsTrigger value="reimb">Reimbursement ({reimbs.length})</TabsTrigger>
            <TabsTrigger value="reconcile">Rekonsiliasi Bank ({statements.length})</TabsTrigger>
          </TabsList>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setAccOpen(true)}>
              <Landmark className="h-4 w-4" /> Tambah Rekening
            </Button>
            <Button size="sm" variant="outline" onClick={() => setAdvOpen(true)}>
              <Wallet className="h-4 w-4" /> Cash Advance
            </Button>
            <Button size="sm" variant="outline" onClick={() => setRmbOpen(true)}>
              <Receipt className="h-4 w-4" /> Reimbursement
            </Button>
            <Button size="sm" onClick={() => setTxOpen(true)}>
              <ArrowLeftRight className="h-4 w-4" /> Transaksi Kas/Bank
            </Button>
          </div>
        </div>

        <TabsContent value="accounts" className="grid grid-cols-1 gap-3 pt-3 sm:grid-cols-2 lg:grid-cols-3">
          {accounts.map((a) => (
            <Card key={a.id} className="p-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-accent">{a.kode}</span>
                <Badge>{a.tipe.toUpperCase()}</Badge>
              </div>
              <div className="mt-1 font-semibold text-ink">{a.nama}</div>
              <div className="mt-2 text-lg font-bold text-primary">{formatRupiah(a.bookBalance)}</div>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="tx" className="pt-3">
          <Card className="overflow-x-auto p-4">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border uppercase text-muted">
                  <th className="py-2 pr-3">Nomor</th>
                  <th className="py-2 pr-3">Tipe</th>
                  <th className="py-2 pr-3">Rekening</th>
                  <th className="py-2 pr-3">Tanggal</th>
                  <th className="py-2 pr-3">Deskripsi</th>
                  <th className="py-2 pr-3 text-right">Nominal</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {txs.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2 pr-3 font-mono font-semibold text-accent">{t.nomor}</td>
                    <td className="py-2 pr-3 uppercase">{t.tipe}</td>
                    <td className="py-2 pr-3">{t.accountName}</td>
                    <td className="py-2 pr-3 text-muted">{formatTanggal(t.tanggal)}</td>
                    <td className="py-2 pr-3 text-ink">{t.deskripsi}</td>
                    <td className="py-2 pr-3 text-right font-semibold">{formatRupiah(Number(t.nominal))}</td>
                    <td className="py-2"><Badge variant={t.status === 'posted' ? 'success' : 'default'}>{t.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="advance" className="space-y-2 pt-3">
          {advances.map((a) => (
            <Card key={a.id} className="flex items-center justify-between p-3 text-xs">
              <div>
                <span className="font-mono font-semibold text-accent">{a.nomor}</span> · {a.userName}
                <div className="text-muted">{a.keperluan}</div>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-semibold">{formatRupiah(Number(a.nominalPengajuan))}</span>
                <Badge>{a.status}</Badge>
              </div>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="reimb" className="space-y-2 pt-3">
          {reimbs.map((r) => (
            <Card key={r.id} className="flex items-center justify-between p-3 text-xs">
              <div>
                <span className="font-mono font-semibold text-accent">{r.nomor}</span> · {r.userName}
                <div className="text-muted">{r.deskripsi}</div>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-semibold">{formatRupiah(Number(r.nominal))}</span>
                <Badge>{r.status}</Badge>
              </div>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="reconcile" className="space-y-3 pt-3">
          <div className="flex justify-end">
            <a href="/api/tenant/finance/cash-bank?format=template_mutasi" target="_blank" rel="noreferrer">
              <Button size="sm" variant="outline">
                <FileSpreadsheet className="h-4 w-4" /> Template Mutasi Bank
              </Button>
            </a>
          </div>
          <Card className="p-4 text-xs">
            {statements.length === 0 ? (
              <p className="py-6 text-center text-muted">Belum ada mutasi bank yang diimpor.</p>
            ) : (
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b border-border uppercase text-muted">
                    <th className="py-2 pr-3">Tanggal</th>
                    <th className="py-2 pr-3">Referensi</th>
                    <th className="py-2 pr-3">Deskripsi</th>
                    <th className="py-2 pr-3 text-right">Debit</th>
                    <th className="py-2 pr-3 text-right">Kredit</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {statements.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2 pr-3">{formatTanggal(s.tanggal)}</td>
                      <td className="py-2 pr-3 font-mono">{s.referensi || '-'}</td>
                      <td className="py-2 pr-3">{s.deskripsi}</td>
                      <td className="py-2 pr-3 text-right">{formatRupiah(Number(s.debit))}</td>
                      <td className="py-2 pr-3 text-right">{formatRupiah(Number(s.kredit))}</td>
                      <td className="py-2">
                        <Badge variant={s.isReconciled ? 'success' : 'warning'}>
                          {s.isReconciled ? 'Cocok' : 'Selisih'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={accOpen} onOpenChange={setAccOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Tambah Rekening Kas / Bank</DialogTitle></DialogHeader>
          <form onSubmit={handleCreateAccount} className="space-y-3">
            <Input placeholder="Kode (mis. BNK-BCA)" value={accKode} onChange={(e) => setAccKode(e.target.value)} required />
            <Input placeholder="Nama Rekening" value={accNama} onChange={(e) => setAccNama(e.target.value)} required />
            <select className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs" value={accTipe} onChange={(e) => setAccTipe(e.target.value as typeof accTipe)}>
              <option value="bank">Bank</option>
              <option value="kas">Kas Besar</option>
              <option value="kas_kecil">Kas Kecil Proyek</option>
            </select>
            <select className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs" value={accCoaId} onChange={(e) => setAccCoaId(e.target.value)} required>
              <option value="">Terhubung ke Akun COA *</option>
              {coa.map((c) => <option key={c.id} value={c.id}>{c.kode} — {c.nama}</option>)}
            </select>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAccOpen(false)}>Batal</Button>
              <Button type="submit">Simpan</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={txOpen} onOpenChange={setTxOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Transaksi Kas &amp; Bank</DialogTitle></DialogHeader>
          <form onSubmit={handleCreateTx} className="space-y-3">
            <select className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs" value={txTipe} onChange={(e) => setTxTipe(e.target.value as typeof txTipe)}>
              <option value="keluar">Pengeluaran Kas/Bank</option>
              <option value="masuk">Penerimaan Kas/Bank</option>
              <option value="transfer">Transfer Antar Rekening</option>
            </select>
            <select className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs" value={txAccId} onChange={(e) => setTxAccId(e.target.value)} required>
              <option value="">Rekening Sumber *</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.kode} — {a.nama}</option>)}
            </select>
            {txTipe === 'transfer' ? (
              <select className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs" value={txToAccId} onChange={(e) => setTxToAccId(e.target.value)} required>
                <option value="">Rekening Tujuan *</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.kode} — {a.nama}</option>)}
              </select>
            ) : (
              <select className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs" value={txCounterCoaId} onChange={(e) => setTxCounterCoaId(e.target.value)} required>
                <option value="">Akun Lawan COA *</option>
                {coa.map((c) => <option key={c.id} value={c.id}>{c.kode} — {c.nama}</option>)}
              </select>
            )}
            <select className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs" value={txProjId} onChange={(e) => setTxProjId(e.target.value)}>
              <option value="">Proyek (opsional)…</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.kode} — {p.nama}</option>)}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <Input type="date" value={txDate} onChange={(e) => setTxDate(e.target.value)} required />
              <Input type="number" step="0.01" placeholder="Nominal (Rp)" value={txNom} onChange={(e) => setTxNom(e.target.value)} required />
            </div>
            <Input placeholder="Deskripsi *" value={txDesc} onChange={(e) => setTxDesc(e.target.value)} required />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setTxOpen(false)}>Batal</Button>
              <Button type="submit">Kirim</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={advOpen} onOpenChange={setAdvOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Pengajuan Cash Advance</DialogTitle></DialogHeader>
          <form onSubmit={handleCreateAdvance} className="space-y-3">
            <select className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs" value={advProjId} onChange={(e) => setAdvProjId(e.target.value)}>
              <option value="">Proyek (opsional)…</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.kode} — {p.nama}</option>)}
            </select>
            <Input type="number" step="0.01" placeholder="Nominal (Rp)" value={advNom} onChange={(e) => setAdvNom(e.target.value)} required />
            <Input placeholder="Keperluan *" value={advKep} onChange={(e) => setAdvKep(e.target.value)} required />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAdvOpen(false)}>Batal</Button>
              <Button type="submit">Ajukan</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={rmbOpen} onOpenChange={setRmbOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Klaim Reimbursement</DialogTitle></DialogHeader>
          <form onSubmit={handleCreateReimb} className="space-y-3">
            <select className="h-9 w-full rounded-md border border-border bg-card px-2 text-xs" value={rmbCoaId} onChange={(e) => setRmbCoaId(e.target.value)} required>
              <option value="">Akun Beban COA *</option>
              {coa.map((c) => <option key={c.id} value={c.id}>{c.kode} — {c.nama}</option>)}
            </select>
            <Input type="number" step="0.01" placeholder="Nominal (Rp)" value={rmbNom} onChange={(e) => setRmbNom(e.target.value)} required />
            <Input placeholder="Deskripsi Klaim *" value={rmbDesc} onChange={(e) => setRmbDesc(e.target.value)} required />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRmbOpen(false)}>Batal</Button>
              <Button type="submit">Ajukan</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
