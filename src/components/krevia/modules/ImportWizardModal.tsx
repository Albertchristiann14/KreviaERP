'use client'

import { useEffect, useState } from 'react'
import { Download, Upload } from 'lucide-react'
import * as XLSX from 'xlsx'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'

interface MappingTemplate {
  id: string
  nama: string
  targetType: string
  mappingJson: Record<string, string>
}

const BOQ_FIELDS = [
  { key: 'kode', label: 'Kode Item / Bagian' },
  { key: 'uraian', label: 'Uraian Pekerjaan *' },
  { key: 'satuan', label: 'Satuan' },
  { key: 'volume', label: 'Volume' },
  { key: 'harga_satuan', label: 'Harga Satuan' },
  { key: 'kategori', label: 'Kategori Biaya' },
]

const AHSP_FIELDS = [
  { key: 'kode_ahsp', label: 'Kode AHSP *' },
  { key: 'uraian_ahsp', label: 'Uraian AHSP *' },
  { key: 'satuan_ahsp', label: 'Satuan AHSP' },
  { key: 'sumber_referensi', label: 'Sumber Referensi' },
  { key: 'kategori_komponen', label: 'Kategori Komponen' },
  { key: 'uraian_komponen', label: 'Uraian Komponen *' },
  { key: 'satuan_komponen', label: 'Satuan Komponen' },
  { key: 'koefisien', label: 'Koefisien *' },
  { key: 'harga_dasar', label: 'Harga Dasar *' },
]

export function ImportWizardModal({
  open,
  onOpenChange,
  targetType,
  rabId,
  onSuccess,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  targetType: 'boq_rab' | 'ahsp'
  rabId?: string
  onSuccess: () => void
}) {
  const [columns, setColumns] = useState<string[]>([])
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([])
  const [mapping, setMapping] = useState<Record<string, string>>({})
  const [templates, setTemplates] = useState<MappingTemplate[]>([])
  const [saveTemplateName, setSaveTemplateName] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const fields = targetType === 'boq_rab' ? BOQ_FIELDS : AHSP_FIELDS

  useEffect(() => {
    if (!open) return
    async function loadTemplates() {
      const res = await fetch('/api/tenant/rab/import')
      if (res.ok) {
        const data = (await res.json()) as { templates: MappingTemplate[] }
        setTemplates(data.templates.filter((t) => t.targetType === targetType))
      }
    }
    void loadTemplates()
  }, [open, targetType])

  function handleFile(file: File | undefined) {
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      const wb = XLSX.read(ev.target?.result, { type: 'array' })
      const sheet = wb.Sheets[wb.SheetNames[0]]
      const parsed = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet)
      if (parsed.length === 0) {
        toast.error('File kosong atau header tidak terbaca.')
        return
      }
      const cols = Object.keys(parsed[0])
      setColumns(cols)
      setRows(parsed)

      // Auto-map kolom yang namanya cocok
      const auto: Record<string, string> = {}
      for (const f of fields) {
        const match = cols.find(
          (c) => c.toLowerCase().replace(/\s+/g, '_') === f.key.toLowerCase(),
        )
        if (match) auto[f.key] = match
      }
      setMapping(auto)
    }
    reader.readAsArrayBuffer(file)
  }

  async function handleCommit() {
    setSubmitting(true)
    const res = await fetch('/api/tenant/rab/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetType,
        rabId,
        saveTemplateName: saveTemplateName.trim() || undefined,
        mapping,
        rows,
      }),
    })
    setSubmitting(false)
    const data = (await res.json().catch(() => ({}))) as {
      importedCount?: number
      message?: string
    }
    if (!res.ok) {
      toast.error(data.message ?? 'Gagal mengimpor data.')
      return
    }
    toast.success(`${data.importedCount ?? 0} item berhasil diimpor!`)
    setRows([])
    setColumns([])
    onOpenChange(false)
    onSuccess()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            Import Wizard Fleksibel — {targetType === 'boq_rab' ? 'BOQ / RAB' : 'Master AHSP'}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-line bg-page p-3 text-xs">
            <span className="text-muted">
              Unggah Excel/CSV dengan format apa saja, lalu petakan kolomnya.
            </span>
            <a
              href={`/api/tenant/rab/import?template=${targetType}`}
              className="inline-flex items-center gap-1.5 font-semibold text-accent hover:underline"
            >
              <Download className="h-3.5 w-3.5" />
              Unduh Template Bawaan
            </a>
          </div>

          <label className="flex cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-dashed border-slate-300 bg-white px-4 py-6 text-xs font-semibold text-ink hover:bg-tint/40">
            <Upload className="h-4 w-4 text-accent" />
            <span>{rows.length > 0 ? `${rows.length} baris dimuat — Ganti file` : 'Pilih file .xlsx / .csv'}</span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />
          </label>

          {columns.length > 0 && (
            <>
              {templates.length > 0 && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-ink">
                    Terapkan Template Mapping Tersimpan
                  </label>
                  <select
                    onChange={(e) => {
                      const found = templates.find((t) => t.id === e.target.value)
                      if (found) setMapping(found.mappingJson)
                    }}
                    className="h-10 w-full rounded-[9px] border border-line bg-white px-3 text-xs"
                  >
                    <option value="">— Pilih template tersimpan —</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nama}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {fields.map((f) => (
                  <div key={f.key}>
                    <label className="mb-1 block text-xs font-medium text-ink">{f.label}</label>
                    <select
                      value={mapping[f.key] ?? ''}
                      onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value })}
                      className="h-10 w-full rounded-[9px] border border-line bg-white px-3 text-xs"
                    >
                      <option value="">— Abaikan —</option>
                      {columns.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-ink">
                  Simpan mapping ini sebagai template (opsional)
                </label>
                <Input
                  placeholder="Contoh: Format RAB Dinas PUPR"
                  value={saveTemplateName}
                  onChange={(e) => setSaveTemplateName(e.target.value)}
                />
              </div>

              <div className="overflow-x-auto rounded-[10px] border border-line">
                <table className="w-full text-left text-[11px]">
                  <thead>
                    <tr className="bg-page font-semibold text-muted">
                      {columns.slice(0, 5).map((c) => (
                        <th key={c} className="px-3 py-2">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {rows.slice(0, 4).map((r, i) => (
                      <tr key={i}>
                        {columns.slice(0, 5).map((c) => (
                          <td key={c} className="px-3 py-2 text-ink">
                            {String(r[c] ?? '')}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Batal
          </Button>
          <Button
            type="button"
            disabled={rows.length === 0 || submitting}
            onClick={handleCommit}
          >
            {submitting ? 'Mengimpor…' : 'Validasi & Impor'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
