'use client'

import { useEffect, useState } from 'react'
import { Eye, FileText, Paperclip, Trash2, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { formatWaktu } from '@/lib/format'

interface AttachmentRecord {
  id: string
  fileName: string
  mimeType: string
  sizeBytes: number
  createdAt: string
}

interface AttachmentPanelProps {
  entityType: string
  entityId: string
  readOnly?: boolean
}

export function AttachmentPanel({ entityType, entityId, readOnly = false }: AttachmentPanelProps) {
  const [items, setItems] = useState<AttachmentRecord[]>([])
  const [uploading, setUploading] = useState(false)
  const [previewItem, setPreviewItem] = useState<AttachmentRecord | null>(null)

  async function load() {
    const res = await fetch(
      `/api/tenant/attachments?entityType=${encodeURIComponent(entityType)}&entityId=${encodeURIComponent(entityId)}`,
    )
    if (res.ok) {
      const data = (await res.json()) as { attachments: AttachmentRecord[] }
      setItems(data.attachments)
    }
  }

  useEffect(() => {
    void load()
  }, [entityType, entityId])

  async function handleUpload(files: FileList | null) {
    if (!files || files.length === 0) return
    setUploading(true)
    try {
      const formData = new FormData()
      formData.append('file', files[0])
      formData.append('entityType', entityType)
      formData.append('entityId', entityId)

      const res = await fetch('/api/tenant/attachments', {
        method: 'POST',
        body: formData,
      })
      const data = (await res.json().catch(() => ({}))) as { message?: string }
      if (!res.ok) {
        toast.error(data.message ?? 'Gagal mengunggah file.')
        return
      }
      toast.success('Lampiran berhasil diunggah.')
      await load()
    } finally {
      setUploading(false)
    }
  }

  async function handleDelete(id: string) {
    const res = await fetch(`/api/tenant/attachments/${id}`, { method: 'DELETE' })
    if (res.ok) {
      toast.success('Lampiran dihapus.')
      await load()
    } else {
      toast.error('Gagal menghapus lampiran.')
    }
  }

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Paperclip className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-semibold text-ink">Lampiran Dokumen ({items.length})</h3>
        </div>

        {!readOnly && (
          <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 rounded-[9px] border border-line bg-white px-3 text-xs font-semibold text-ink transition-colors hover:bg-tint">
            <Upload className="h-3.5 w-3.5" />
            {uploading ? 'Mengunggah…' : 'Unggah File'}
            <input
              type="file"
              className="hidden"
              disabled={uploading}
              onChange={(e) => handleUpload(e.target.files)}
            />
          </label>
        )}
      </div>

      {items.length === 0 ? (
        <p className="mt-4 text-xs text-muted">
          Belum ada lampiran. Mendukung gambar, PDF, Excel, dan CSV (maks. 10 MB).
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-line">
          {items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <FileText className="h-4 w-4 shrink-0 text-accent" />
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-ink">{item.fileName}</p>
                  <p className="text-[11px] text-muted">
                    {(item.sizeBytes / 1024).toFixed(1)} KB · {formatWaktu(item.createdAt)}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setPreviewItem(item)}
                  aria-label="Pratinjau"
                >
                  <Eye className="h-4 w-4" />
                </Button>
                {!readOnly && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => handleDelete(item.id)}
                    aria-label="Hapus lampiran"
                  >
                    <Trash2 className="h-4 w-4 text-status-danger" />
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={Boolean(previewItem)} onOpenChange={(o) => !o && setPreviewItem(null)}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{previewItem?.fileName}</DialogTitle>
          </DialogHeader>
          {previewItem && (
            <div className="max-h-[70vh] overflow-auto rounded-[10px] border border-line bg-page p-2">
              {previewItem.mimeType.startsWith('image/') ? (
                <img
                  src={`/api/tenant/attachments/${previewItem.id}`}
                  alt={previewItem.fileName}
                  className="mx-auto max-h-[65vh] object-contain"
                />
              ) : previewItem.mimeType === 'application/pdf' ? (
                <iframe
                  src={`/api/tenant/attachments/${previewItem.id}`}
                  title={previewItem.fileName}
                  className="h-[65vh] w-full rounded"
                />
              ) : (
                <div className="py-10 text-center text-sm text-muted">
                  Pratinjau langsung tidak tersedia untuk tipe file ini.{' '}
                  <a
                    href={`/api/tenant/attachments/${previewItem.id}`}
                    className="font-semibold text-accent underline"
                  >
                    Unduh File
                  </a>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  )
}
