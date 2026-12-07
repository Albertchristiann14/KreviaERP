'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  FileSpreadsheet,
  FolderTree,
  Lock,
  Plus,
  Sparkles,
  Unlock,
} from 'lucide-react'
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatRupiah, formatTanggal } from '@/lib/format'

interface CoaRow {
  id: string
  kode: string
  nama: string
  kategori: string
  normalBalance: string
  isHeader: boolean
  isActive: boolean
  version: number
}

interface MappingRow {
  id: string
  mappingKey: string
  label: string
  accountId: string | null
}

interface PeriodRow {
  id: string
  tahun: number
  bulan: number
  nama: string
  status: 'terbuka' | 'tertutup'
  reopenReason: string | null
}

interface OpeningDoc {
  id: string
  nomor: string
  tanggal: string
  totalDebit: string
  totalKredit: string
  status: string
  lines: Array<{
    id: string
    accountCode: string
    accountName: string
    debit: string
    kredit: string
  }>
}

export function FinanceSetupSection() {
  const [coa, setCoa] = useState<CoaRow[]>([])
  const [mappings, setMappings] = useState<MappingRow[]>([])
  const [postingAccounts, setPostingAccounts] = useState<CoaRow[]>([])
  const [periods, setPeriods] = useState<PeriodRow[]>([])
  const [openings, setOpenings] = useState<OpeningDoc[]>([])
  const [tahun, setTahun] = useState(new Date().getFullYear())

  const [coaOpen, setCoaOpen] = useState(false)
  const [newKode, setNewKode] = useState('')
  const [newNama, setNewNama] = useState('')
  const [newKat, setNewKat] = useState<'aset' | 'kewajiban' | 'ekuitas' | 'pendapatan' | 'beban_pokok' | 'beban_usaha'>('aset')
  const [newNormal, setNewNormal] = useState<'debit' | 'kredit'>('debit')
  const [newHeader, setNewHeader] = useState(false)

  const [obOpen, setObOpen] = useState(false)
  const [obDate, setObDate] = useState(new Date().toISOString().slice(0, 10))
  const [obLines, setObLines] = useState<Array<{ accountId: string; debit: string; kredit: string }>>([
    { accountId: '', debit: '0', kredit: '0' },
    { accountId: '', debit: '0', kredit: '0' },
  ])

  const load = useCallback(async () => {
    const [cRes, mRes, pRes, oRes] = await Promise.all([
      fetch('/api/tenant/finance/coa'),
      fetch('/api/tenant/finance/mappings'),
      fetch(`/api/tenant/finance/periods?tahun=${tahun}`),
      fetch('/api/tenant/finance/opening-balances'),
    ])
    if (cRes.ok) setCoa((await cRes.json()).items ?? [])
    if (mRes.ok) {
      const mj = await mRes.json()
      setMappings(mj.mappings ?? [])
      setPostingAccounts(mj.accounts ?? [])
    }
    if (pRes.ok) setPeriods((await pRes.json()).items ?? [])
    if (oRes.ok) setOpenings((await oRes.json()).items ?? [])
  }, [tahun])

  useEffect(() => {
    void load()
  }, [load])

  async function handleInstallTemplate() {
    const res = await fetch('/api/tenant/finance/coa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'install_template' }),
    })
    if (res.ok) {
      toast.success('Template COA konstruksi & pemetaan akun berhasil dipasang.')
      await load()
    }
  }

  async function handleCreateCoa(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/finance/coa', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create',
        kode: newKode,
        nama: newNama,
        kategori: newKat,
        normalBalance: newNormal,
        isHeader: newHeader,
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal menambah akun COA.')
      return
    }
    toast.success('Akun COA ditambahkan.')
    setCoaOpen(false)
    setNewKode('')
    setNewNama('')
    await load()
  }

  async function handleUpdateMapping(mappingKey: string, accountId: string) {
    const res = await fetch('/api/tenant/finance/mappings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'mapping', mappingKey, accountId: accountId || null }),
    })
    if (res.ok) {
      toast.success('Pemetaan akun disimpan.')
      await load()
    }
  }

  async function handleGeneratePeriods() {
    const res = await fetch('/api/tenant/finance/periods', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tahun }),
    })
    if (res.ok) {
      toast.success(`12 periode akuntansi tahun ${tahun} siap.`)
      await load()
    }
  }

  async function handleTogglePeriod(p: PeriodRow) {
    if (p.status === 'terbuka') {
      const res = await fetch('/api/tenant/finance/periods', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'close', id: p.id }),
      })
      if (res.ok) {
        toast.success(`Periode ${p.nama} ditutup.`)
        await load()
      }
    } else {
      const reason = window.prompt(`Alasan pembukaan kembali periode ${p.nama}:`)
      if (!reason) return
      const res = await fetch('/api/tenant/finance/periods', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reopen', id: p.id, reason }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(json.message ?? 'Gagal membuka periode.')
        return
      }
      toast.success(`Periode ${p.nama} dibuka kembali.`)
      await load()
    }
  }

  async function handleSaveOpeningBalance(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/finance/opening-balances', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tanggal: obDate,
        lines: obLines.map((l) => ({
          accountId: l.accountId,
          debit: Number(l.debit) || 0,
          kredit: Number(l.kredit) || 0,
        })),
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Saldo awal tidak valid.')
      return
    }
    toast.success(`Saldo awal ${json.item?.nomor} diposting.`)
    setObOpen(false)
    await load()
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
        <strong>Catatan Akuntansi &amp; Pajak:</strong> Template COA, aturan pajak, dan pengakuan pendapatan adalah konfigurasi awal (<em>template contoh, sesuaikan dengan akuntan/konsultan pajak perusahaan</em>).
      </div>

      <Tabs defaultValue="coa">
        <TabsList>
          <TabsTrigger value="coa">Chart of Accounts ({coa.length})</TabsTrigger>
          <TabsTrigger value="mapping">Pemetaan Akun ({mappings.length})</TabsTrigger>
          <TabsTrigger value="periods">Periode Akuntansi ({periods.length})</TabsTrigger>
          <TabsTrigger value="opening">Saldo Awal ({openings.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="coa" className="space-y-3 pt-3">
          <div className="flex flex-wrap justify-between gap-2">
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={handleInstallTemplate}>
                <Sparkles className="h-4 w-4" />
                Pasang Template COA Konstruksi
              </Button>
              <a href="/api/tenant/finance/coa?format=template" target="_blank" rel="noreferrer">
                <Button size="sm" variant="outline">
                  <FileSpreadsheet className="h-4 w-4" />
                  Template Excel COA
                </Button>
              </a>
            </div>
            <Button size="sm" onClick={() => setCoaOpen(true)}>
              <Plus className="h-4 w-4" />
              Tambah Akun
            </Button>
          </div>

          <Card className="overflow-x-auto p-4">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border uppercase text-muted">
                  <th className="py-2 pr-3">Kode</th>
                  <th className="py-2 pr-3">Nama Akun</th>
                  <th className="py-2 pr-3">Kategori</th>
                  <th className="py-2 pr-3">Saldo Normal</th>
                  <th className="py-2 pr-3">Tipe</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {coa.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-muted">
                      <FolderTree className="mx-auto mb-2 h-7 w-7 opacity-50" />
                      Belum ada akun COA. Klik &ldquo;Pasang Template COA Konstruksi&rdquo; untuk memulai.
                    </td>
                  </tr>
                ) : (
                  coa.map((c) => (
                    <tr key={c.id} className={c.isHeader ? 'bg-tint/40 font-semibold' : ''}>
                      <td className="py-2 pr-3 font-mono text-accent">{c.kode}</td>
                      <td className="py-2 pr-3 text-ink">{c.nama}</td>
                      <td className="py-2 pr-3 uppercase text-muted">{c.kategori}</td>
                      <td className="py-2 pr-3 uppercase text-muted">{c.normalBalance}</td>
                      <td className="py-2 pr-3">{c.isHeader ? 'Header' : 'Posting'}</td>
                      <td className="py-2">
                        <Badge variant={c.isActive ? 'success' : 'default'}>
                          {c.isActive ? 'Aktif' : 'Nonaktif'}
                        </Badge>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="mapping" className="pt-3">
          <Card className="space-y-2 p-4">
            {mappings.map((m) => (
              <div key={m.mappingKey} className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2 text-sm last:border-0">
                <div>
                  <div className="font-medium text-ink">{m.label}</div>
                  <div className="font-mono text-[11px] text-muted">{m.mappingKey}</div>
                </div>
                <select
                  className="h-9 min-w-[260px] rounded-md border border-border bg-card px-3 text-xs text-ink"
                  value={m.accountId ?? ''}
                  onChange={(e) => handleUpdateMapping(m.mappingKey, e.target.value)}
                >
                  <option value="">— Belum Dipetakan —</option>
                  {postingAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.kode} — {a.nama}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </Card>
        </TabsContent>

        <TabsContent value="periods" className="space-y-3 pt-3">
          <div className="flex items-center gap-2">
            <Input
              type="number"
              className="w-28"
              value={tahun}
              onChange={(e) => setTahun(Number(e.target.value))}
            />
            <Button size="sm" onClick={handleGeneratePeriods}>
              Buat 12 Periode {tahun}
            </Button>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {periods.map((p) => (
              <Card key={p.id} className="flex items-center justify-between p-3 text-sm">
                <div>
                  <div className="font-semibold text-ink">{p.nama}</div>
                  <Badge variant={p.status === 'terbuka' ? 'success' : 'danger'}>
                    {p.status}
                  </Badge>
                </div>
                <Button size="sm" variant="outline" onClick={() => handleTogglePeriod(p)}>
                  {p.status === 'terbuka' ? (
                    <>
                      <Lock className="h-3.5 w-3.5" /> Tutup
                    </>
                  ) : (
                    <>
                      <Unlock className="h-3.5 w-3.5" /> Buka
                    </>
                  )}
                </Button>
              </Card>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="opening" className="space-y-3 pt-3">
          <div className="flex justify-between">
            <a href="/api/tenant/finance/opening-balances?format=template" target="_blank" rel="noreferrer">
              <Button size="sm" variant="outline">
                <FileSpreadsheet className="h-4 w-4" />
                Template Saldo Awal
              </Button>
            </a>
            <Button size="sm" onClick={() => setObOpen(true)}>
              <Plus className="h-4 w-4" />
              Input Saldo Awal
            </Button>
          </div>
          {openings.map((o) => (
            <Card key={o.id} className="p-3 text-sm">
              <div className="flex justify-between font-semibold">
                <span>
                  <span className="font-mono text-accent">{o.nomor}</span> · {formatTanggal(o.tanggal)}
                </span>
                <span>
                  D: {formatRupiah(Number(o.totalDebit))} | K: {formatRupiah(Number(o.totalKredit))}
                </span>
              </div>
            </Card>
          ))}
        </TabsContent>
      </Tabs>

      <Dialog open={coaOpen} onOpenChange={setCoaOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tambah Akun COA</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateCoa} className="space-y-3">
            <Input placeholder="Kode Akun (mis. 1-1120)" value={newKode} onChange={(e) => setNewKode(e.target.value)} required />
            <Input placeholder="Nama Akun" value={newNama} onChange={(e) => setNewNama(e.target.value)} required />
            <div className="grid grid-cols-2 gap-2">
              <select className="h-9 rounded-md border border-border bg-card px-2 text-xs" value={newKat} onChange={(e) => setNewKat(e.target.value as typeof newKat)}>
                <option value="aset">Aset</option>
                <option value="kewajiban">Kewajiban</option>
                <option value="ekuitas">Ekuitas</option>
                <option value="pendapatan">Pendapatan</option>
                <option value="beban_pokok">Beban Pokok</option>
                <option value="beban_usaha">Beban Usaha</option>
              </select>
              <select className="h-9 rounded-md border border-border bg-card px-2 text-xs" value={newNormal} onChange={(e) => setNewNormal(e.target.value as 'debit' | 'kredit')}>
                <option value="debit">Debit</option>
                <option value="kredit">Kredit</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-xs text-muted">
              <input type="checkbox" checked={newHeader} onChange={(e) => setNewHeader(e.target.checked)} />
              Akun Header (tidak bisa diposting langsung)
            </label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCoaOpen(false)}>Batal</Button>
              <Button type="submit">Simpan Akun</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={obOpen} onOpenChange={setObOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Dokumen Saldo Awal Neraca</DialogTitle>
            <DialogDescription>Total Debit wajib sama dengan Total Kredit.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveOpeningBalance} className="space-y-3">
            <Input type="date" value={obDate} onChange={(e) => setObDate(e.target.value)} required />
            {obLines.map((l, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2">
                <select
                  className="col-span-6 h-9 rounded-md border border-border bg-card px-2 text-xs"
                  value={l.accountId}
                  onChange={(e) => {
                    const next = [...obLines]
                    next[idx].accountId = e.target.value
                    setObLines(next)
                  }}
                  required
                >
                  <option value="">Pilih Akun…</option>
                  {postingAccounts.map((a) => (
                    <option key={a.id} value={a.id}>{a.kode} — {a.nama}</option>
                  ))}
                </select>
                <Input className="col-span-3" type="number" placeholder="Debit" value={l.debit} onChange={(e) => { const n = [...obLines]; n[idx].debit = e.target.value; setObLines(n) }} />
                <Input className="col-span-3" type="number" placeholder="Kredit" value={l.kredit} onChange={(e) => { const n = [...obLines]; n[idx].kredit = e.target.value; setObLines(n) }} />
              </div>
            ))}
            <Button type="button" size="sm" variant="outline" onClick={() => setObLines([...obLines, { accountId: '', debit: '0', kredit: '0' }])}>
              + Tambah Baris
            </Button>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setObOpen(false)}>Batal</Button>
              <Button type="submit">Posting Saldo Awal</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
