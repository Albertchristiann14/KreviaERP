'use client'

import { useCallback, useEffect, useState } from 'react'
import { Camera, Database, RefreshCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  deleteOfflinePhoto,
  deleteSyncQueueItem,
  enqueueOfflineAction,
  getRefCache,
  listOfflinePhotos,
  listSyncQueue,
  saveOfflinePhoto,
  setRefCache,
  updateSyncQueueItem,
  type OfflinePhotoRecord,
  type SyncQueueItem,
} from '@/lib/pwa/indexeddb'
import { compressFieldPhoto } from '@/lib/pwa/photo-compress'
import { runOfflineSync } from '@/lib/pwa/sync-engine'

interface RefData {
  projects: Array<{ id: string; kode: string; nama: string }>
  cachedAt?: string
}

export function SyncQueueView() {
  const [queue, setQueue] = useState<SyncQueueItem[]>([])
  const [photos, setPhotos] = useState<OfflinePhotoRecord[]>([])
  const [refCache, setRefCacheState] = useState<RefData | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [selectedProj, setSelectedProj] = useState('')
  const [photoCaption, setPhotoCaption] = useState('')

  const refreshLocal = useCallback(async () => {
    try {
      const [q, p, r] = await Promise.all([
        listSyncQueue(),
        listOfflinePhotos(),
        getRefCache<RefData>('field_reference'),
      ])
      setQueue(q)
      setPhotos(p)
      if (r?.data) {
        const d = r.data as RefData
        setRefCacheState(d)
        if (!selectedProj && d.projects[0]) setSelectedProj(d.projects[0].id)
      }
    } catch {
      // ignore
    }
  }, [selectedProj])

  useEffect(() => {
    refreshLocal()
  }, [refreshLocal])

  const handleRefreshRef = async () => {
    try {
      const res = await fetch('/api/tenant/pwa/reference')
      const json = await res.json()
      if (!res.ok) throw new Error(json.message ?? 'Gagal memuat data referensi.')
      await setRefCache('field_reference', json)
      setRefCacheState(json)
      if (json.projects?.[0] && !selectedProj) setSelectedProj(json.projects[0].id)
      toast.success(`Referensi offline diperbarui (${json.projects?.length ?? 0} proyek).`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memperbarui cache referensi.')
    }
  }

  const handleSyncNow = async () => {
    setSyncing(true)
    try {
      const res = await runOfflineSync()
      if (res.haltedReason) {
        toast.warning(res.haltedReason)
      } else {
        toast.success(
          `Sinkron selesai: ${res.synced} data, ${res.photosUploaded} foto, ${res.conflicts} konflik, ${res.failed} gagal.`,
        )
      }
      await refreshLocal()
    } finally {
      setSyncing(false)
    }
  }

  const handleCapturePhoto = async (file: File | undefined) => {
    if (!file || !selectedProj) {
      toast.error('Pilih proyek terlebih dahulu sebelum mengambil foto.')
      return
    }
    try {
      const compressed = await compressFieldPhoto(file)
      await saveOfflinePhoto({
        id: crypto.randomUUID(),
        clientId: crypto.randomUUID(),
        projectId: selectedProj,
        entityType: 'progress_photo',
        caption: photoCaption || 'Foto progres lapangan',
        fileName: compressed.fileName,
        mimeType: compressed.mimeType,
        sizeBytes: compressed.sizeBytes,
        blob: compressed.blob,
        capturedAt: compressed.capturedAt,
        gpsLat: compressed.gpsLat,
        gpsLng: compressed.gpsLng,
        status: 'pending',
      })
      setPhotoCaption('')
      toast.success('Foto dikompres & disimpan di antrean offline IndexedDB.')
      await refreshLocal()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal memproses foto.')
    }
  }

  const handleConflictAsNote = async (item: SyncQueueItem) => {
    const newClientId = crypto.randomUUID()
    await updateSyncQueueItem({
      ...item,
      id: newClientId,
      clientId: newClientId,
      action: 'create',
      payload: { ...item.payload, isConflictRevisionNote: true },
      status: 'pending',
      conflictServerInfo: undefined,
    })
    await deleteSyncQueueItem(item.id)
    toast.success('Disimpan sebagai catatan/revisi baru dalam antrean.')
    await refreshLocal()
  }

  return (
    <div className="space-y-4">
      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-sm font-semibold">Sinkronisasi Offline</div>
            <div className="text-xs text-muted">
              Referensi cache: {refCache ? `${refCache.projects.length} proyek` : 'Belum di-cache'}
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={handleRefreshRef}>
              <Database className="mr-1.5 h-4 w-4" /> Cache Ref
            </Button>
            <Button size="sm" disabled={syncing} onClick={handleSyncNow}>
              <RefreshCw className={`mr-1.5 h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
              Sinkron
            </Button>
          </div>
        </div>
      </Card>

      {/* Kamera Cepat Foto Progres Offline */}
      <Card className="p-4 space-y-3">
        <div className="text-sm font-semibold">Ambil Foto Lapangan (Kompres &amp; GPS Otomatis)</div>
        <select
          value={selectedProj}
          onChange={(e) => setSelectedProj(e.target.value)}
          className="h-10 w-full rounded-md border bg-white px-2 text-sm"
        >
          <option value="">-- Pilih Proyek --</option>
          {refCache?.projects.map((p) => (
            <option key={p.id} value={p.id}>{p.kode} - {p.nama}</option>
          ))}
        </select>
        <Input
          placeholder="Caption foto progres..."
          value={photoCaption}
          onChange={(e) => setPhotoCaption(e.target.value)}
        />
        <label className="flex h-11 cursor-pointer items-center justify-center gap-2 rounded-md bg-[#0F2942] text-sm font-medium text-white">
          <Camera className="h-4 w-4" />
          Ambil / Pilih Foto
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => handleCapturePhoto(e.target.files?.[0])}
          />
        </label>
      </Card>

      {/* Antrean Aksi Offline */}
      <Card className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="text-sm font-semibold">Antrean Data ({queue.length})</div>
          <Button
            size="sm"
            variant="ghost"
            onClick={async () => {
              await enqueueOfflineAction('daily_report', 'create', {
                note: 'Tes catatan lapangan offline',
              })
              refreshLocal()
            }}
          >
            + Uji Draf Offline
          </Button>
        </div>

        {queue.length === 0 ? (
          <div className="py-4 text-center text-xs text-muted">Antrean sinkron data kosong.</div>
        ) : (
          <div className="space-y-2">
            {queue.map((q) => (
              <div key={q.id} className="rounded-lg border p-3 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold uppercase">{q.entityType}</span>
                  <Badge
                    variant={
                      q.status === 'synced'
                        ? 'success'
                        : q.status === 'conflict' || q.status === 'failed'
                          ? 'danger'
                          : 'warning'
                    }
                  >
                    {q.status}
                  </Badge>
                </div>
                <div className="text-muted">
                  ID: {q.clientId.slice(0, 8)}... | {new Date(q.deviceTimestamp).toLocaleString('id-ID')}
                </div>
                {q.errorMessage && <div className="text-red-600">{q.errorMessage}</div>}
                {q.conflictServerInfo && (
                  <div className="rounded bg-red-50 p-2 text-red-700 space-y-1.5">
                    <div>Konflik: {q.conflictServerInfo}</div>
                    <div className="flex gap-2">
                      <Button size="sm" variant="outline" onClick={() => handleConflictAsNote(q)}>
                        Simpan Sebagai Catatan Baru
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={async () => {
                          await deleteSyncQueueItem(q.id)
                          refreshLocal()
                        }}
                      >
                        Buang
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Antrean Foto Offline */}
      <Card className="p-4 space-y-2">
        <div className="text-sm font-semibold">Antrean Foto Offline ({photos.length})</div>
        {photos.length === 0 ? (
          <div className="py-3 text-center text-xs text-muted">Belum ada foto dalam antrean.</div>
        ) : (
          photos.map((p) => (
            <div key={p.id} className="flex items-center justify-between rounded border p-2 text-xs">
              <div>
                <div className="font-medium">{p.caption}</div>
                <div className="text-muted">
                  {(p.sizeBytes / 1024).toFixed(0)} KB
                  {p.gpsLat ? ` | GPS: ${p.gpsLat.toFixed(4)}, ${p.gpsLng?.toFixed(4)}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant={p.status === 'synced' ? 'success' : 'warning'}>{p.status}</Badge>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteOfflinePhoto(p.id)
                    refreshLocal()
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5 text-red-500" />
                </button>
              </div>
            </div>
          ))
        )}
      </Card>
    </div>
  )
}
