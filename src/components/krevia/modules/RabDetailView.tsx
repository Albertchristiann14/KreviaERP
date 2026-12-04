'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowLeft,
  CheckCircle2,
  CopyPlus,
  Download,
  Lock,
  Plus,
  Printer,
  Save,
  Send,
  Trash2,
  Upload,
} from 'lucide-react'
import { toast } from 'sonner'
import { AttachmentPanel } from '@/components/krevia/AttachmentPanel'
import { AuditHistoryTab } from '@/components/krevia/AuditHistoryTab'
import { StatusBadge } from '@/components/krevia/StatusBadge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatRupiah } from '@/lib/format'
import { ImportWizardModal } from './ImportWizardModal'

interface RabItemRow {
  id?: string
  kode: string
  uraian: string
  satuan: string
  kategoriBiaya: string
  ahspId: string | null
  volume: string
  hargaSatuan: string
  jumlah: string
  bobotPercent: string
  isSectionHeader: boolean
}

interface RabDocDetail {
  id: string
  projectId: string
  nomor: string
  judul: string
  versionNumber: number
  status: string
  isActiveBudget: boolean
  overheadPercent: string
  profitPercent: string
  ppnPercent: string
  roundingMode: 'none' | 'hundred' | 'thousand'
  subtotalLangsung: string
  nilaiOverheadProfit: string
  nilaiPpn: string
  grandTotal: string
  version: number
}

interface VersionDiffRow {
  kode: string
  uraian: string
  jumlahA: string
  jumlahB: string
  selisih: string
}

export function RabDetailView({ rabId }: { rabId: string }) {
  const router = useRouter()
  const [doc, setDoc] = useState<RabDocDetail | null>(null)
  const [items, setItems] = useState<RabItemRow[]>([])
  const [byCategory, setByCategory] = useState<Record<string, string>>({})
  const [ahspList, setAhspList] = useState<
    Array<{ id: string; kode: string; uraian: string; satuan: string; totalHarga: string }>
  >([])
  const [versions, setVersions] = useState<
    Array<{ id: string; nomor: string; versionNumber: number; status: string; grandTotal: string }>
  >([])
  const [compareId, setCompareId] = useState('')
  const [comparison, setComparison] = useState<VersionDiffRow[] | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [saving, setSaving] = useState(false)

  async function load(cmpId = compareId) {
    const url = cmpId
      ? `/api/tenant/rab/documents/${rabId}?compareWith=${cmpId}`
      : `/api/tenant/rab/documents/${rabId}`
    const res = await fetch(url)
    if (res.ok) {
      const data = (await res.json()) as {
        document: RabDocDetail
        items: RabItemRow[]
        byCategory: Record<string, string>
        ahsp: Array<{ id: string; kode: string; uraian: string; satuan: string; totalHarga: string }>
        siblingVersions: Array<{
          id: string
          nomor: string
          versionNumber: number
          status: string
          grandTotal: string
        }>
        comparison: VersionDiffRow[] | null
      }
      setDoc(data.document)
      setItems(data.items)
      setByCategory(data.byCategory)
      setAhspList(data.ahsp)
      setVersions(data.siblingVersions)
      setComparison(data.comparison)
    }
  }

  useEffect(() => {
    void load()
  }, [rabId, compareId])

  if (!doc) return <p className="text-sm text-muted">Memuat dokumen RAB…</p>

  const isLocked = doc.status === 'disetujui' || doc.status === 'diajukan'

  async function saveItems() {
    if (!doc) return
    setSaving(true)
    const res = await fetch(`/api/tenant/rab/documents/${doc.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        version: doc.version,
        overheadPercent: doc.overheadPercent,
        profitPercent: doc.profitPercent,
        ppnPercent: doc.ppnPercent,
        roundingMode: doc.roundingMode,
        items,
      }),
    })
    setSaving(false)
    const data = (await res.json().catch(() => ({}))) as { message?: string }
    if (!res.ok) {
      toast.error(data.message ?? 'Gagal menyimpan RAB.')
      return
    }
    toast.success('RAB disimpan dan dihitung ulang di server.')
    await load()
  }

  async function triggerDocAction(action: 'submit' | 'approve') {
    if (!doc) return
    const res = await fetch(`/api/tenant/rab/documents/${doc.id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    })
    const data = (await res.json().catch(() => ({}))) as { message?: string }
    if (!res.ok) {
      toast.error(data.message ?? 'Aksi gagal.')
      return
    }
    toast.success(action === 'approve' ? 'RAB disetujui & budget dikunci!' : 'RAB diajukan.')
    await load()
  }

  async function createRevision() {
    if (!doc) return
    const res = await fetch('/api/tenant/rab/documents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: doc.projectId,
        judul: `${doc.judul} (Revisi)`,
        sourceRabId: doc.id,
        revisionReason: `Revisi dari ${doc.nomor}`,
      }),
    })
    const data = (await res.json().catch(() => ({}))) as {
      document?: { id: string }
      message?: string
    }
    if (!res.ok || !data.document) {
      toast.error(data.message ?? 'Gagal membuat revisi.')
      return
    }
    toast.success('Versi revisi baru dibuat.')
    router.push(`/module/rab-estimasi-biaya/penyusunan-rab?rabId=${data.document.id}`)
  }

  return (
    <div className="space-y-6">
      <Link
        href="/module/rab-estimasi-biaya"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:text-primary"
      >
        <ArrowLeft className="h-4 w-4" />
        Daftar RAB
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-mono text-xs font-semibold text-accent">{doc.nomor}</span>
            <Badge variant="default">v{doc.versionNumber}</Badge>
            <StatusBadge status={doc.status} />
            {doc.isActiveBudget && (
              <Badge variant="success">
                <Lock className="mr-1 h-3 w-3" />
                BUDGET TERKUNCI
              </Badge>
            )}
          </div>
          <h1 className="mt-1.5 text-2xl font-bold tracking-[-0.02em] text-ink">{doc.judul}</h1>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" asChild>
            <a href={`/api/tenant/rab/documents/${doc.id}/export?format=xlsx`}>
              <Download className="h-4 w-4" />
              Excel
            </a>
          </Button>
          <Button type="button" variant="secondary" asChild>
            <a href={`/api/tenant/rab/documents/${doc.id}/export?format=pdf`} target="_blank">
              <Printer className="h-4 w-4" />
              Cetak PDF
            </a>
          </Button>
          {!isLocked && (
            <>
              <Button type="button" variant="secondary" onClick={() => setImportOpen(true)}>
                <Upload className="h-4 w-4" />
                Impor BOQ
              </Button>
              <Button type="button" onClick={saveItems} disabled={saving}>
                <Save className="h-4 w-4" />
                Simpan
              </Button>
              <Button type="button" onClick={() => triggerDocAction('submit')}>
                <Send className="h-4 w-4" />
                Ajukan
              </Button>
            </>
          )}
          {doc.status !== 'disetujui' && (
            <Button type="button" variant="secondary" onClick={() => triggerDocAction('approve')}>
              <CheckCircle2 className="h-4 w-4 text-status-success" />
              Setujui &amp; Kunci
            </Button>
          )}
          {doc.status === 'disetujui' && (
            <Button type="button" onClick={createRevision}>
              <CopyPlus className="h-4 w-4" />
              Buat Revisi RAB
            </Button>
          )}
        </div>
      </div>

      <Tabs defaultValue="boq">
        <TabsList>
          <TabsTrigger value="boq">Item BOQ &amp; RAB ({items.length})</TabsTrigger>
          <TabsTrigger value="rekap">Rekap Kategori Biaya</TabsTrigger>
          <TabsTrigger value="banding">Perbandingan Versi</TabsTrigger>
          <TabsTrigger value="dokumen">Lampiran</TabsTrigger>
          <TabsTrigger value="riwayat">Riwayat</TabsTrigger>
        </TabsList>

        <TabsContent value="boq" className="space-y-4">
          {!isLocked && (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    {
                      kode: `${prev.length + 1}`,
                      uraian: 'Item Pekerjaan Baru',
                      satuan: 'm3',
                      kategoriBiaya: 'material',
                      ahspId: null,
                      volume: '1',
                      hargaSatuan: '0',
                      jumlah: '0',
                      bobotPercent: '0',
                      isSectionHeader: false,
                    },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Item
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    {
                      kode: 'I',
                      uraian: 'JUDUL BAGIAN BARU',
                      satuan: '-',
                      kategoriBiaya: 'material',
                      ahspId: null,
                      volume: '0',
                      hargaSatuan: '0',
                      jumlah: '0',
                      bobotPercent: '0',
                      isSectionHeader: true,
                    },
                  ])
                }
              >
                Tambah Judul Bagian
              </Button>
            </div>
          )}

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-xs">
                <thead>
                  <tr className="bg-page/70 font-semibold uppercase text-muted">
                    <th className="px-3 py-3 w-20">Kode</th>
                    <th className="px-3 py-3">Uraian Pekerjaan</th>
                    <th className="px-3 py-3 w-28">Kategori</th>
                    <th className="px-3 py-3 w-20">Satuan</th>
                    <th className="px-3 py-3 w-28 text-right">Volume</th>
                    <th className="px-3 py-3 w-36 text-right">Harga Satuan</th>
                    <th className="px-3 py-3 w-36 text-right">Jumlah</th>
                    <th className="px-3 py-3 w-20 text-right">Bobot</th>
                    <th className="px-3 py-3 w-24 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {items.map((item, idx) => (
                    <tr
                      key={idx}
                      className={item.isSectionHeader ? 'bg-tint/40 font-bold' : 'hover:bg-page/40'}
                    >
                      <td className="px-3 py-2">
                        <Input
                          disabled={isLocked}
                          value={item.kode}
                          onChange={(e) => {
                            const next = [...items]
                            next[idx] = { ...item, kode: e.target.value }
                            setItems(next)
                          }}
                          className="h-8 px-2 text-xs"
                        />
                      </td>
                      <td className="px-3 py-2 space-y-1">
                        <Input
                          disabled={isLocked}
                          value={item.uraian}
                          onChange={(e) => {
                            const next = [...items]
                            next[idx] = { ...item, uraian: e.target.value }
                            setItems(next)
                          }}
                          className="h-8 px-2 text-xs"
                        />
                        {!item.isSectionHeader && !isLocked && ahspList.length > 0 && (
                          <select
                            value={item.ahspId ?? ''}
                            onChange={(e) => {
                              const found = ahspList.find((a) => a.id === e.target.value)
                              if (!found) return
                              const next = [...items]
                              next[idx] = {
                                ...item,
                                ahspId: found.id,
                                satuan: found.satuan,
                                hargaSatuan: found.totalHarga,
                              }
                              setItems(next)
                            }}
                            className="h-7 w-full rounded border border-line bg-white px-2 text-[11px] text-muted"
                          >
                            <option value="">— Ambil dari Master AHSP (opsional) —</option>
                            {ahspList.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.kode} · {a.uraian} ({formatRupiah(Number(a.totalHarga))})
                              </option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {!item.isSectionHeader && (
                          <select
                            disabled={isLocked}
                            value={item.kategoriBiaya}
                            onChange={(e) => {
                              const next = [...items]
                              next[idx] = { ...item, kategoriBiaya: e.target.value }
                              setItems(next)
                            }}
                            className="h-8 w-full rounded border border-line bg-white px-2 text-xs"
                          >
                            <option value="material">Material</option>
                            <option value="upah">Upah</option>
                            <option value="alat">Alat</option>
                            <option value="subkon">Subkon</option>
                            <option value="overhead">Overhead</option>
                          </select>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {!item.isSectionHeader && (
                          <Input
                            disabled={isLocked}
                            value={item.satuan}
                            onChange={(e) => {
                              const next = [...items]
                              next[idx] = { ...item, satuan: e.target.value }
                              setItems(next)
                            }}
                            className="h-8 px-2 text-xs"
                          />
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {!item.isSectionHeader && (
                          <Input
                            disabled={isLocked}
                            type="number"
                            value={item.volume}
                            onChange={(e) => {
                              const next = [...items]
                              next[idx] = { ...item, volume: e.target.value }
                              setItems(next)
                            }}
                            className="h-8 px-2 text-right text-xs"
                          />
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {!item.isSectionHeader && (
                          <Input
                            disabled={isLocked}
                            type="number"
                            value={item.hargaSatuan}
                            onChange={(e) => {
                              const next = [...items]
                              next[idx] = { ...item, hargaSatuan: e.target.value }
                              setItems(next)
                            }}
                            className="h-8 px-2 text-right text-xs"
                          />
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-ink">
                        {item.isSectionHeader ? '—' : formatRupiah(Number(item.jumlah))}
                      </td>
                      <td className="px-3 py-2 text-right text-muted">
                        {item.isSectionHeader ? '—' : `${Number(item.bobotPercent).toFixed(2)}%`}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {!isLocked ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-status-danger" />
                          </Button>
                        ) : (
                          !item.isSectionHeader &&
                          item.id &&
                          doc.status === 'disetujui' && (
                            <Link
                              href={`/module/purchase-procurement?tab=mr&projectId=${doc.projectId}&rabItemId=${item.id}`}
                            >
                              <Button type="button" size="sm" variant="outline">
                                Buat MR
                              </Button>
                            </Link>
                          )
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Ringkasan Biaya */}
          <Card className="ml-auto max-w-md space-y-2 p-5 text-sm">
            <div className="flex justify-between">
              <span className="text-muted">Total Biaya Langsung</span>
              <span className="font-semibold text-ink">
                {formatRupiah(Number(doc.subtotalLangsung))}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">
                Overhead ({Number(doc.overheadPercent)}%) + Profit ({Number(doc.profitPercent)}%)
              </span>
              <span className="font-semibold text-ink">
                {formatRupiah(Number(doc.nilaiOverheadProfit))}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted">PPN ({Number(doc.ppnPercent)}%)</span>
              <span className="font-semibold text-ink">{formatRupiah(Number(doc.nilaiPpn))}</span>
            </div>
            <div className="flex justify-between border-t border-line pt-2 text-base font-bold text-primary">
              <span>Grand Total RAB</span>
              <span>{formatRupiah(Number(doc.grandTotal))}</span>
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="rekap">
          <Card className="p-5">
            <h3 className="mb-3 text-sm font-semibold text-ink">
              Rekapitulasi per Kategori Biaya (Dasar Budget Control)
            </h3>
            <div className="divide-y divide-line text-sm">
              {Object.entries(byCategory).map(([cat, total]) => (
                <div key={cat} className="flex justify-between py-2.5">
                  <span className="capitalize font-medium text-ink">{cat}</span>
                  <span className="font-semibold text-primary">
                    {formatRupiah(Number(total))}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="banding" className="space-y-4">
          <Card className="flex items-center gap-3 p-4">
            <label className="text-xs font-semibold text-ink">Bandingkan dengan versi:</label>
            <select
              value={compareId}
              onChange={(e) => setCompareId(e.target.value)}
              className="h-10 rounded-[9px] border border-line bg-white px-3 text-xs"
            >
              <option value="">— Pilih versi lain —</option>
              {versions
                .filter((v) => v.id !== doc.id)
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    v{v.versionNumber} · {v.nomor} ({formatRupiah(Number(v.grandTotal))})
                  </option>
                ))}
            </select>
          </Card>

          {comparison && (
            <Card className="overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-page/70 font-semibold uppercase text-muted">
                    <th className="px-4 py-3">Kode</th>
                    <th className="px-4 py-3">Uraian</th>
                    <th className="px-4 py-3 text-right">Versi Pembanding</th>
                    <th className="px-4 py-3 text-right">Versi Ini</th>
                    <th className="px-4 py-3 text-right">Selisih</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {comparison.map((row) => (
                    <tr key={row.kode}>
                      <td className="px-4 py-2.5 font-mono text-primary">{row.kode}</td>
                      <td className="px-4 py-2.5 text-ink">{row.uraian}</td>
                      <td className="px-4 py-2.5 text-right">{formatRupiah(Number(row.jumlahA))}</td>
                      <td className="px-4 py-2.5 text-right">{formatRupiah(Number(row.jumlahB))}</td>
                      <td className="px-4 py-2.5 text-right font-semibold text-ink">
                        {formatRupiah(Number(row.selisih))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="dokumen">
          <AttachmentPanel entityType="rab" entityId={doc.id} readOnly={isLocked} />
        </TabsContent>

        <TabsContent value="riwayat">
          <AuditHistoryTab tableName="rab_documents" recordId={doc.id} />
        </TabsContent>
      </Tabs>

      <ImportWizardModal
        open={importOpen}
        onOpenChange={setImportOpen}
        targetType="boq_rab"
        rabId={doc.id}
        onSuccess={() => void load()}
      />
    </div>
  )
}
