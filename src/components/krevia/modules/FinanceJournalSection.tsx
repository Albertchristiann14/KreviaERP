'use client'

import { useCallback, useEffect, useState } from 'react'
import { FileDown, FileSpreadsheet, Play, Plus, RefreshCw, RotateCcw } from 'lucide-react'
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

interface JournalRow {
  id: string
  nomor: string
  tanggal: string
  journalType: string
  sourceDocType: string
  sourceDocNumber: string
  deskripsi: string
  totalDebit: string
  totalKredit: string
  status: string
  lines: Array<{
    id: string
    accountCode: string
    accountName: string
    projectCode: string | null
    debit: string
    kredit: string
  }>
}

export function FinanceJournalSection() {
  const [journals, setJournals] = useState<JournalRow[]>([])
  const [accounts, setAccounts] = useState<Array<{ id: string; kode: string; nama: string }>>([])
  const [projects, setProjects] = useState<Array<{ id: string; kode: string; nama: string }>>([])
  const [recurring, setRecurring] = useState<Array<{ id: string; nama: string; nextRunDate: string }>>([])

  const [glAccId, setGlAccId] = useState('')
  const [glProjId, setGlProjId] = useState('')
  const [glRows, setGlRows] = useState<
    Array<{
      nomor: string
      tanggal: string
      sourceDocNumber: string
      accountCode: string
      accountName: string
      deskripsi: string
      debit: number
      kredit: number
      saldoBerjalan: number
    }>
  >([])
  const [tbRows, setTbRows] = useState<
    Array<{ kode: string; nama: string; kategori: string; debit: number; kredit: number; saldoAkhir: number }>
  >([])
  const [outboxCounts, setOutboxCounts] = useState({ pending: 0, processed: 0, failed: 0 })
  const [outboxItems, setOutboxItems] = useState<
    Array<{
      id: string
      eventType: string
      sourceDocNumber: string
      status: string
      journalNomor: string | null
      errorMessage: string | null
      retryCount: number
      createdAt: string
    }>
  >([])

  const [createOpen, setCreateOpen] = useState(false)
  const [jDate, setJDate] = useState(new Date().toISOString().slice(0, 10))
  const [jDesc, setJDesc] = useState('')
  const [jMode, setJMode] = useState<'post' | 'approve' | 'draft'>('post')
  const [jLines, setJLines] = useState<
    Array<{ accountId: string; projectId: string; debit: string; kredit: string }>
  >([
    { accountId: '', projectId: '', debit: '0', kredit: '0' },
    { accountId: '', projectId: '', debit: '0', kredit: '0' },
  ])

  const loadAll = useCallback(async () => {
    const glParams = new URLSearchParams({ mode: 'general_ledger' })
    if (glAccId) glParams.set('accountId', glAccId)
    if (glProjId) glParams.set('projectId', glProjId)

    const [jRes, glRes, tbRes, obRes] = await Promise.all([
      fetch('/api/tenant/finance/journals'),
      fetch(`/api/tenant/finance/ledger?${glParams.toString()}`),
      fetch('/api/tenant/finance/ledger?mode=trial_balance'),
      fetch('/api/tenant/finance/outbox'),
    ])
    if (jRes.ok) {
      const jj = await jRes.json()
      setJournals(jj.items ?? [])
      setAccounts(jj.accounts ?? [])
      setProjects(jj.projects ?? [])
      setRecurring(jj.recurring ?? [])
    }
    if (glRes.ok) setGlRows((await glRes.json()).rows ?? [])
    if (tbRes.ok) setTbRows((await tbRes.json()).rows ?? [])
    if (obRes.ok) {
      const oj = await obRes.json()
      setOutboxCounts(oj.counts ?? { pending: 0, processed: 0, failed: 0 })
      setOutboxItems(oj.items ?? [])
    }
  }, [glAccId, glProjId])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  async function handleCreateManual(e: React.FormEvent) {
    e.preventDefault()
    const res = await fetch('/api/tenant/finance/journals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'create_manual',
        tanggal: jDate,
        deskripsi: jDesc,
        submitMode: jMode,
        lines: jLines.map((l) => ({
          accountId: l.accountId,
          projectId: l.projectId || null,
          debit: Number(l.debit) || 0,
          kredit: Number(l.kredit) || 0,
        })),
      }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal menyimpan jurnal.')
      return
    }
    toast.success(`Jurnal ${json.item?.nomor} tersimpan (${json.item?.status}).`)
    setCreateOpen(false)
    setJDesc('')
    await loadAll()
  }

  async function handleReverse(j: JournalRow) {
    const reason = window.prompt(`Alasan jurnal pembalik untuk ${j.nomor}:`)
    if (!reason) return
    const res = await fetch('/api/tenant/finance/journals', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reverse', id: j.id, reason }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal membuat jurnal pembalik.')
      return
    }
    toast.success(`Jurnal pembalik ${json.item?.nomor} diposting.`)
    await loadAll()
  }

  async function handleRunRecurring(id: string) {
    const res = await fetch('/api/tenant/finance/journals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'run_recurring', recurringId: id }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal menjalankan jurnal berulang.')
      return
    }
    toast.success(`Jurnal berulang ${json.item?.nomor} diposting.`)
    await loadAll()
  }

  async function handleProcessOutbox(action: 'process_pending' | 'retry_failed' | 'process_single', eventId?: string) {
    const res = await fetch('/api/tenant/finance/outbox', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(eventId ? { action: 'process_single', eventId } : { action }),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error(json.message ?? 'Gagal memproses outbox.')
      return
    }
    if (eventId) {
      if (json.status === 'failed') toast.error(json.error ?? 'Event gagal dijurnal.')
      else toast.success('Event outbox diproses.')
    } else {
      toast.success(`Outbox: ${json.processed ?? 0} berhasil, ${json.failed ?? 0} gagal.`)
    }
    await loadAll()
  }

  const totalD = jLines.reduce((s, l) => s + (Number(l.debit) || 0), 0)
  const totalK = jLines.reduce((s, l) => s + (Number(l.kredit) || 0), 0)

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          Buat Jurnal Manual
        </Button>
      </div>

      <Tabs defaultValue="list">
        <TabsList>
          <TabsTrigger value="list">Jurnal Umum ({journals.length})</TabsTrigger>
          <TabsTrigger value="gl">Buku Besar</TabsTrigger>
          <TabsTrigger value="tb">Neraca Saldo ({tbRows.length})</TabsTrigger>
          <TabsTrigger value="recurring">Jurnal Berulang ({recurring.length})</TabsTrigger>
          <TabsTrigger value="outbox">
            Monitor Outbox ({outboxCounts.pending + outboxCounts.failed})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="list" className="space-y-3 pt-3">
          {journals.length === 0 ? (
            <Card className="p-8 text-center text-sm text-muted">
              Belum ada jurnal tercatat. Buat jurnal manual atau proses event outbox.
            </Card>
          ) : (
            journals.map((j) => (
              <Card key={j.id} className="p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                  <div>
                    <span className="font-mono font-semibold text-accent">{j.nomor}</span>{' '}
                    <span className="font-semibold text-ink">{j.deskripsi}</span>
                    <div className="text-[11px] text-muted">
                      {formatTanggal(j.tanggal)} · Tipe: {j.journalType.toUpperCase()} · Sumber:{' '}
                      {j.sourceDocType} ({j.sourceDocNumber})
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={
                        j.status === 'posted' ? 'success' : j.status === 'reversed' ? 'danger' : 'default'
                      }
                    >
                      {j.status}
                    </Badge>
                    {j.status === 'posted' && (
                      <Button size="sm" variant="outline" onClick={() => handleReverse(j)}>
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reversal
                      </Button>
                    )}
                  </div>
                </div>
                <table className="mt-2 w-full text-left">
                  <tbody>
                    {j.lines.map((l) => (
                      <tr key={l.id} className="border-b border-border/50 last:border-0">
                        <td className="py-1 font-mono text-muted w-24">{l.accountCode}</td>
                        <td className="py-1 text-ink">
                          {l.accountName}{' '}
                          {l.projectCode && (
                            <span className="ml-1 rounded bg-tint px-1.5 py-0.5 font-mono text-[10px] text-primary">
                              {l.projectCode}
                            </span>
                          )}
                        </td>
                        <td className="py-1 text-right w-32">
                          {Number(l.debit) > 0 ? formatRupiah(Number(l.debit)) : '-'}
                        </td>
                        <td className="py-1 text-right w-32">
                          {Number(l.kredit) > 0 ? formatRupiah(Number(l.kredit)) : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            ))
          )}
        </TabsContent>

        <TabsContent value="gl" className="space-y-3 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              className="h-9 rounded-md border border-border bg-card px-3 text-xs"
              value={glAccId}
              onChange={(e) => setGlAccId(e.target.value)}
            >
              <option value="">Semua Akun Posting…</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.kode} — {a.nama}
                </option>
              ))}
            </select>
            <select
              className="h-9 rounded-md border border-border bg-card px-3 text-xs"
              value={glProjId}
              onChange={(e) => setGlProjId(e.target.value)}
            >
              <option value="">Semua Proyek…</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.kode} — {p.nama}
                </option>
              ))}
            </select>
            <div className="ml-auto flex gap-2">
              <a
                href={`/api/tenant/finance/ledger?mode=general_ledger&accountId=${glAccId}&projectId=${glProjId}&format=xlsx`}
                target="_blank"
                rel="noreferrer"
              >
                <Button size="sm" variant="outline">
                  <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
                </Button>
              </a>
              <a
                href={`/api/tenant/finance/ledger?mode=general_ledger&accountId=${glAccId}&projectId=${glProjId}&format=pdf`}
                target="_blank"
                rel="noreferrer"
              >
                <Button size="sm" variant="outline">
                  <FileDown className="h-3.5 w-3.5" /> Cetak PDF
                </Button>
              </a>
            </div>
          </div>

          <Card className="overflow-x-auto p-4">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border uppercase text-muted">
                  <th className="py-2 pr-3">Tanggal</th>
                  <th className="py-2 pr-3">No. Jurnal</th>
                  <th className="py-2 pr-3">Akun</th>
                  <th className="py-2 pr-3">Uraian</th>
                  <th className="py-2 pr-3 text-right">Debit</th>
                  <th className="py-2 pr-3 text-right">Kredit</th>
                  <th className="py-2 text-right">Saldo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {glRows.map((r, i) => (
                  <tr key={i}>
                    <td className="py-2 pr-3 text-muted">{formatTanggal(r.tanggal)}</td>
                    <td className="py-2 pr-3 font-mono text-accent">{r.nomor}</td>
                    <td className="py-2 pr-3">{r.accountCode} {r.accountName}</td>
                    <td className="py-2 pr-3 text-ink">{r.deskripsi}</td>
                    <td className="py-2 pr-3 text-right">{formatRupiah(r.debit)}</td>
                    <td className="py-2 pr-3 text-right">{formatRupiah(r.kredit)}</td>
                    <td className="py-2 text-right font-semibold">{formatRupiah(r.saldoBerjalan)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="tb" className="pt-3">
          <Card className="overflow-x-auto p-4">
            <div className="mb-3 flex justify-end">
              <a href="/api/tenant/finance/ledger?mode=trial_balance&format=xlsx" target="_blank" rel="noreferrer">
                <Button size="sm" variant="outline">
                  <FileSpreadsheet className="h-3.5 w-3.5" /> Ekspor Neraca Saldo
                </Button>
              </a>
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border uppercase text-muted">
                  <th className="py-2 pr-3">Kode</th>
                  <th className="py-2 pr-3">Nama Akun</th>
                  <th className="py-2 pr-3 text-right">Debit</th>
                  <th className="py-2 pr-3 text-right">Kredit</th>
                  <th className="py-2 text-right">Saldo Akhir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {tbRows.map((r) => (
                  <tr key={r.kode}>
                    <td className="py-2 pr-3 font-mono text-accent">{r.kode}</td>
                    <td className="py-2 pr-3 text-ink">{r.nama}</td>
                    <td className="py-2 pr-3 text-right">{formatRupiah(r.debit)}</td>
                    <td className="py-2 pr-3 text-right">{formatRupiah(r.kredit)}</td>
                    <td className="py-2 text-right font-semibold">{formatRupiah(r.saldoAkhir)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="recurring" className="space-y-2 pt-3">
          {recurring.map((r) => (
            <Card key={r.id} className="flex items-center justify-between p-3 text-sm">
              <div>
                <div className="font-semibold text-ink">{r.nama}</div>
                <div className="text-xs text-muted">Jadwal: {formatTanggal(r.nextRunDate)}</div>
              </div>
              <Button size="sm" onClick={() => handleRunRecurring(r.id)}>
                <Play className="h-3.5 w-3.5" /> Jalankan Sekarang
              </Button>
            </Card>
          ))}
        </TabsContent>

        <TabsContent value="outbox" className="space-y-3 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2 text-xs">
              <Badge>Pending: {outboxCounts.pending}</Badge>
              <Badge variant="success">Berhasil: {outboxCounts.processed}</Badge>
              <Badge variant="danger">Gagal: {outboxCounts.failed}</Badge>
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => handleProcessOutbox('retry_failed')}>
                <RefreshCw className="h-3.5 w-3.5" /> Proses Ulang Gagal
              </Button>
              <Button size="sm" onClick={() => handleProcessOutbox('process_pending')}>
                <Play className="h-3.5 w-3.5" /> Proses Pending
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            {outboxItems.map((ev) => (
              <Card key={ev.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                <div>
                  <span className="font-mono font-semibold text-accent">{ev.eventType}</span> ·{' '}
                  <span className="font-mono text-ink">{ev.sourceDocNumber}</span>
                  {ev.journalNomor && (
                    <span className="ml-2 text-emerald-700">→ Jurnal {ev.journalNomor}</span>
                  )}
                  {ev.errorMessage && (
                    <div className="mt-1 text-red-600">Error: {ev.errorMessage}</div>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={ev.status === 'processed' ? 'success' : ev.status === 'failed' ? 'danger' : 'warning'}>
                    {ev.status}
                  </Badge>
                  {ev.status !== 'processed' && (
                    <Button size="sm" variant="outline" onClick={() => handleProcessOutbox('process_single', ev.id)}>
                      Proses
                    </Button>
                  )}
                </div>
              </Card>
            ))}
          </div>
        </TabsContent>
      </Tabs>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Buat Jurnal Manual</DialogTitle>
            <DialogDescription>
              Total Debit dan Total Kredit wajib seimbang. Periode tertutup akan ditolak.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCreateManual} className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              <Input type="date" value={jDate} onChange={(e) => setJDate(e.target.value)} required />
              <Input
                className="col-span-2"
                placeholder="Deskripsi Jurnal *"
                value={jDesc}
                onChange={(e) => setJDesc(e.target.value)}
                required
              />
            </div>
            <select
              className="h-9 rounded-md border border-border bg-card px-2 text-xs"
              value={jMode}
              onChange={(e) => setJMode(e.target.value as 'post' | 'approve' | 'draft')}
            >
              <option value="post">Posting Langsung</option>
              <option value="approve">Ajukan via Approval Engine</option>
              <option value="draft">Simpan Draft</option>
            </select>

            <div className="space-y-2">
              {jLines.map((l, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2">
                  <select
                    className="col-span-5 h-9 rounded-md border border-border bg-card px-2 text-xs"
                    value={l.accountId}
                    onChange={(e) => {
                      const next = [...jLines]
                      next[idx].accountId = e.target.value
                      setJLines(next)
                    }}
                    required
                  >
                    <option value="">Pilih Akun COA…</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.kode} — {a.nama}
                      </option>
                    ))}
                  </select>
                  <select
                    className="col-span-3 h-9 rounded-md border border-border bg-card px-2 text-xs"
                    value={l.projectId}
                    onChange={(e) => {
                      const next = [...jLines]
                      next[idx].projectId = e.target.value
                      setJLines(next)
                    }}
                  >
                    <option value="">Proyek (opsional)…</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.kode}
                      </option>
                    ))}
                  </select>
                  <Input
                    className="col-span-2"
                    type="number"
                    placeholder="Debit"
                    value={l.debit}
                    onChange={(e) => {
                      const next = [...jLines]
                      next[idx].debit = e.target.value
                      setJLines(next)
                    }}
                  />
                  <Input
                    className="col-span-2"
                    type="number"
                    placeholder="Kredit"
                    value={l.kredit}
                    onChange={(e) => {
                      const next = [...jLines]
                      next[idx].kredit = e.target.value
                      setJLines(next)
                    }}
                  />
                </div>
              ))}
              <div className="flex items-center justify-between text-xs">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setJLines([...jLines, { accountId: '', projectId: '', debit: '0', kredit: '0' }])
                  }
                >
                  + Tambah Baris
                </Button>
                <span className={Math.abs(totalD - totalK) < 0.01 && totalD > 0 ? 'font-semibold text-emerald-700' : 'font-semibold text-red-600'}>
                  Total Debit: {formatRupiah(totalD)} | Kredit: {formatRupiah(totalK)}
                </span>
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Batal
              </Button>
              <Button type="submit">Simpan Jurnal</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
