'use client'

import { useEffect, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { Download, Pencil, Plus, Search, Trash2, Upload } from 'lucide-react'
import * as XLSX from 'xlsx'
import { toast } from 'sonner'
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
import { MASTER_ENTITIES, type MasterEntityKey } from '@/lib/master-data-config'
import { cn } from '@/lib/utils'

const ENTITY_LIST = Object.values(MASTER_ENTITIES)

export function MasterDataView() {
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const activeEntity = (searchParams.get('tab') as MasterEntityKey) || 'materials'
  const entityCfg = MASTER_ENTITIES[activeEntity] ?? MASTER_ENTITIES.materials
  const page = Math.max(1, Number(searchParams.get('page') ?? '1'))
  const q = searchParams.get('q') ?? ''
  const activeFilter = searchParams.get('active') ?? 'ALL'

  const [items, setItems] = useState<Array<Record<string, unknown>>>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [searchInput, setSearchInput] = useState(q)

  // Modal Form
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [formState, setFormState] = useState<Record<string, unknown>>({})

  // Import Excel Modal
  const [importOpen, setImportOpen] = useState(false)
  const [importRows, setImportRows] = useState<Array<Record<string, unknown>>>([])

  // Confirm Soft Delete
  const [deleteId, setDeleteId] = useState<string | null>(null)

  function updateParams(updates: Record<string, string | null>) {
    const next = new URLSearchParams(searchParams.toString())
    for (const [k, v] of Object.entries(updates)) {
      if (v === null || v === '') next.delete(k)
      else next.set(k, v)
    }
    router.replace(`${pathname}?${next.toString()}`)
  }

  async function load() {
    setLoading(true)
    const res = await fetch(
      `/api/tenant/master-data/${entityCfg.key}?page=${page}&pageSize=10&q=${encodeURIComponent(q)}&active=${activeFilter}`,
    )
    if (res.ok) {
      const data = (await res.json()) as {
        items: Array<Record<string, unknown>>
        total: number
      }
      setItems(data.items)
      setTotal(data.total)
    }
    setLoading(false)
  }

  useEffect(() => {
    void load()
  }, [entityCfg.key, page, q, activeFilter])

  function openCreate() {
    setEditingId(null)
    const initial: Record<string, unknown> = { is_active: true }
    for (const f of entityCfg.fields) {
      if (f.type === 'select' && f.options?.[0]) initial[f.key] = f.options[0]
      else if (f.type === 'boolean') initial[f.key] = true
      else initial[f.key] = ''
    }
    setFormState(initial)
    setFormOpen(true)
  }

  function openEdit(row: Record<string, unknown>) {
    setEditingId(String(row.id))
    setFormState({ ...row })
    setFormOpen(true)
  }

  async function saveForm() {
    const method = editingId ? 'PUT' : 'POST'
    const res = await fetch(`/api/tenant/master-data/${entityCfg.key}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: editingId ?? undefined, data: formState }),
    })
    const data = (await res.json().catch(() => ({}))) as { message?: string }
    if (!res.ok) {
      toast.error(data.message ?? 'Gagal menyimpan data.')
      return
    }
    toast.success('Data berhasil disimpan.')
    setFormOpen(false)
    await load()
  }

  async function confirmDelete() {
    if (!deleteId) return
    const res = await fetch(`/api/tenant/master-data/${entityCfg.key}?id=${deleteId}`, {
      method: 'DELETE',
    })
    setDeleteId(null)
    if (res.ok) {
      toast.success('Data dinonaktifkan (soft delete).')
      await load()
    } else {
      const err = (await res.json().catch(() => ({}))) as { message?: string }
      toast.error(err.message ?? 'Gagal menghapus data.')
    }
  }

  function handleFileParse(file: File | undefined) {
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      const wb = XLSX.read(ev.target?.result, { type: 'array' })
      const sheet = wb.Sheets[wb.SheetNames[0]]
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet)
      setImportRows(rows)
    }
    reader.readAsArrayBuffer(file)
  }

  async function commitImport() {
    const res = await fetch(`/api/tenant/master-data/${entityCfg.key}/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows: importRows }),
    })
    const data = (await res.json().catch(() => ({}))) as {
      importedCount?: number
      message?: string
    }
    if (!res.ok) {
      toast.error(data.message ?? 'Impor gagal.')
      return
    }
    toast.success(`${data.importedCount ?? 0} baris berhasil diimpor!`)
    setImportOpen(false)
    setImportRows([])
    await load()
  }

  const tableFields = entityCfg.fields.filter((f) => f.inTable)
  const totalPages = Math.max(1, Math.ceil(total / 10))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-ink">
            Master Data Management
          </h1>
          <p className="mt-1 text-sm text-muted">
            Data referensi terpusat untuk proyek, RAB, pengadaan, dan keuangan.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={() => setImportOpen(true)}>
            <Upload className="h-4 w-4" />
            Impor Excel
          </Button>
          <Button type="button" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Tambah {entityCfg.label}
          </Button>
        </div>
      </div>

      {/* Navigasi Entitas */}
      <div className="flex flex-wrap gap-1.5">
        {ENTITY_LIST.map((e) => (
          <button
            key={e.key}
            type="button"
            onClick={() => {
              setSearchInput('')
              updateParams({ tab: e.key, page: '1', q: null })
            }}
            className={cn(
              'rounded-[9px] border px-3 py-1.5 text-xs font-semibold transition-colors',
              entityCfg.key === e.key
                ? 'border-primary bg-primary text-white'
                : 'border-line bg-white text-ink hover:bg-tint',
            )}
          >
            {e.label}
          </button>
        ))}
      </div>

      {/* FilterBar */}
      <Card className="flex flex-wrap items-center gap-3 p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            updateParams({ q: searchInput || null, page: '1' })
          }}
          className="relative flex-1 min-w-[220px]"
        >
          <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted" />
          <Input
            placeholder={`Cari ${entityCfg.label.toLowerCase()}… (Enter)`}
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            className="pl-10"
          />
        </form>

        <select
          value={activeFilter}
          onChange={(e) => updateParams({ active: e.target.value, page: '1' })}
          className="h-11 rounded-[10px] border border-line bg-white px-3 text-sm"
        >
          <option value="ALL">Semua Status</option>
          <option value="true">Aktif</option>
          <option value="false">Nonaktif</option>
        </select>
      </Card>

      {/* Tabel */}
      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="bg-page/70 text-[11px] font-semibold uppercase text-muted">
                {tableFields.map((f) => (
                  <th key={f.key} className="px-5 py-3">
                    {f.label}
                  </th>
                ))}
                <th className="px-5 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={tableFields.length + 1} className="px-5 py-10 text-center text-muted">
                    Memuat data…
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={tableFields.length + 1} className="px-5 py-10 text-center text-muted">
                    Belum ada data {entityCfg.label}. Klik “Tambah” atau “Impor Excel” untuk memulai.
                  </td>
                </tr>
              ) : (
                items.map((row) => (
                  <tr key={String(row.id)} className="hover:bg-page/50">
                    {tableFields.map((f) => {
                      const val = row[f.key]
                      return (
                        <td key={f.key} className="px-5 py-3 text-[13px] text-ink">
                          {f.type === 'boolean' ? (
                            <Badge variant={val ? 'success' : 'muted'}>
                              {val ? 'Ya' : 'Tidak'}
                            </Badge>
                          ) : (
                            String(val ?? '—')
                          )}
                        </td>
                      )
                    })}
                    <td className="whitespace-nowrap px-5 py-3 text-right space-x-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => openEdit(row)}
                        aria-label="Ubah"
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setDeleteId(String(row.id))}
                        aria-label="Hapus"
                      >
                        <Trash2 className="h-4 w-4 text-status-danger" />
                      </Button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Paginasi server-side */}
        <div className="flex items-center justify-between border-t border-line px-5 py-3 text-xs text-muted">
          <span>
            Total: <strong>{total}</strong> data (Halaman {page} / {totalPages})
          </span>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={page <= 1}
              onClick={() => updateParams({ page: String(page - 1) })}
            >
              Sebelumnya
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={page >= totalPages}
              onClick={() => updateParams({ page: String(page + 1) })}
            >
              Berikutnya
            </Button>
          </div>
        </div>
      </Card>

      {/* Dialog Tambah / Ubah */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>
              {editingId ? `Ubah ${entityCfg.label}` : `Tambah ${entityCfg.label}`}
            </DialogTitle>
          </DialogHeader>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {entityCfg.fields.map((f) => (
              <div key={f.key} className={f.key === 'alamat' || f.key === 'specification' ? 'sm:col-span-2' : ''}>
                <label className="mb-1 block text-xs font-medium text-ink">
                  {f.label}
                  {f.key === 'kode' && ' (kosongkan = otomatis)'}
                </label>

                {f.type === 'select' ? (
                  <select
                    value={String(formState[f.key] ?? f.options?.[0] ?? '')}
                    onChange={(e) => setFormState({ ...formState, [f.key]: e.target.value })}
                    className="h-11 w-full rounded-[10px] border border-line bg-white px-3 text-sm"
                  >
                    {f.options?.map((o) => (
                      <option key={o} value={o}>
                        {o}
                      </option>
                    ))}
                  </select>
                ) : f.type === 'boolean' ? (
                  <label className="flex h-11 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={Boolean(formState[f.key])}
                      onChange={(e) => setFormState({ ...formState, [f.key]: e.target.checked })}
                      className="h-4 w-4 rounded accent-primary"
                    />
                    Aktif
                  </label>
                ) : (
                  <Input
                    type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}
                    value={String(formState[f.key] ?? '')}
                    onChange={(e) => setFormState({ ...formState, [f.key]: e.target.value })}
                  />
                )}
              </div>
            ))}
          </div>

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setFormOpen(false)}>
              Batal
            </Button>
            <Button type="button" onClick={saveForm}>
              Simpan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Impor Excel */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Impor Excel — {entityCfg.label}</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <a
              href={`/api/tenant/master-data/${entityCfg.key}/import`}
              className="inline-flex items-center gap-2 text-xs font-semibold text-accent hover:underline"
            >
              <Download className="h-3.5 w-3.5" />
              Unduh Template Excel ({entityCfg.key}.xlsx)
            </a>

            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => handleFileParse(e.target.files?.[0])}
              className="block w-full text-xs text-muted file:mr-3 file:rounded-[8px] file:border file:border-line file:bg-white file:px-3 file:py-2 file:text-xs file:font-semibold file:text-ink"
            />

            {importRows.length > 0 && (
              <p className="text-xs font-medium text-ink">
                Pratinjau: <strong>{importRows.length}</strong> baris siap divalidasi &amp;
                disimpan dalam satu transaksi.
              </p>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setImportOpen(false)}>
              Batal
            </Button>
            <Button type="button" disabled={importRows.length === 0} onClick={commitImport}>
              Impor Sekarang
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Hapus */}
      <Dialog open={Boolean(deleteId)} onOpenChange={(o) => !o && setDeleteId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Konfirmasi Hapus Data</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted">
            Data akan ditandai terhapus (soft delete) dan tercatat di audit trail.
          </p>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setDeleteId(null)}>
              Batal
            </Button>
            <Button type="button" variant="destructive" onClick={confirmDelete}>
              Ya, Hapus
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
