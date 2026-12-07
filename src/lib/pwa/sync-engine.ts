import {
  listOfflinePhotos,
  listSyncQueue,
  saveOfflinePhoto,
  updateSyncQueueItem,
} from './indexeddb'

export interface SyncRunSummary {
  synced: number
  conflicts: number
  failed: number
  photosUploaded: number
  haltedReason?: string
}

/**
 * Mengirim antrean offline satu per satu secara berurutan & idempoten via client_id.
 */
export async function runOfflineSync(): Promise<SyncRunSummary> {
  const summary: SyncRunSummary = { synced: 0, conflicts: 0, failed: 0, photosUploaded: 0 }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { ...summary, haltedReason: 'Perangkat sedang offline.' }
  }

  const queue = await listSyncQueue()
  const pending = queue
    .filter((q) => q.status === 'pending' || q.status === 'failed')
    .sort((a, b) => a.deviceTimestamp.localeCompare(b.deviceTimestamp))

  for (const item of pending) {
    await updateSyncQueueItem({ ...item, status: 'syncing' })
    try {
      const res = await fetch('/api/tenant/pwa/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: item.clientId,
          entityType: item.entityType,
          action: item.action,
          deviceTimestamp: item.deviceTimestamp,
          payload: item.payload,
        }),
      })
      const json = (await res.json().catch(() => ({}))) as { message?: string }

      if (res.status === 409) {
        await updateSyncQueueItem({
          ...item,
          status: 'conflict',
          conflictServerInfo: json.message ?? 'Dokumen sudah dikunci/disetujui di server.',
          retryCount: item.retryCount + 1,
        })
        summary.conflicts += 1
        continue
      }

      if (res.status === 403 && (json.message ?? '').toLowerCase().includes('suspended')) {
        await updateSyncQueueItem({
          ...item,
          status: 'failed',
          errorMessage: json.message ?? 'Tenant suspended (baca saja).',
        })
        summary.haltedReason = json.message ?? 'Tenant berstatus suspended (baca saja).'
        break
      }

      if (!res.ok) {
        await updateSyncQueueItem({
          ...item,
          status: 'failed',
          errorMessage: json.message ?? `HTTP ${res.status}`,
          retryCount: item.retryCount + 1,
        })
        summary.failed += 1
        continue
      }

      await updateSyncQueueItem({ ...item, status: 'synced', errorMessage: undefined })
      summary.synced += 1
    } catch (err) {
      await updateSyncQueueItem({
        ...item,
        status: 'failed',
        errorMessage: err instanceof Error ? err.message : 'Jaringan terputus.',
        retryCount: item.retryCount + 1,
      })
      summary.failed += 1
    }
  }

  // Upload foto offline bertahap
  const photos = await listOfflinePhotos()
  for (const photo of photos) {
    if (photo.status !== 'pending' && photo.status !== 'failed') continue
    try {
      const fd = new FormData()
      fd.append('clientId', photo.clientId)
      fd.append('projectId', photo.projectId)
      if (photo.wbsItemId) fd.append('wbsItemId', photo.wbsItemId)
      fd.append('entityType', photo.entityType)
      fd.append('caption', photo.caption)
      fd.append('capturedAt', photo.capturedAt)
      if (photo.gpsLat !== undefined) fd.append('gpsLat', String(photo.gpsLat))
      if (photo.gpsLng !== undefined) fd.append('gpsLng', String(photo.gpsLng))
      fd.append('file', photo.blob, photo.fileName)

      const res = await fetch('/api/tenant/pwa/photos', { method: 'POST', body: fd })
      const json = (await res.json().catch(() => ({}))) as { message?: string }
      if (!res.ok) {
        await saveOfflinePhoto({
          ...photo,
          status: 'failed',
          errorMessage: json.message ?? `HTTP ${res.status}`,
        })
        summary.failed += 1
        continue
      }

      await saveOfflinePhoto({ ...photo, status: 'synced', errorMessage: undefined })
      summary.photosUploaded += 1
    } catch (err) {
      await saveOfflinePhoto({
        ...photo,
        status: 'failed',
        errorMessage: err instanceof Error ? err.message : 'Gagal unggah foto.',
      })
      summary.failed += 1
    }
  }

  return summary
}
