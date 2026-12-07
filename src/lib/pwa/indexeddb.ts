export type OfflineEntityType =
  | 'daily_report'
  | 'progress_photo'
  | 'qc_inspection'
  | 'punch_list'
  | 'hse_inspection'
  | 'hse_incident'
  | 'toolbox_meeting'
  | 'equipment_log'
  | 'fuel_log'

export type SyncQueueStatus = 'pending' | 'syncing' | 'synced' | 'conflict' | 'failed'

export interface SyncQueueItem {
  id: string
  clientId: string
  entityType: OfflineEntityType
  action: 'create' | 'update' | 'upload_photo'
  payload: Record<string, unknown>
  deviceTimestamp: string
  status: SyncQueueStatus
  errorMessage?: string
  conflictServerInfo?: string
  retryCount: number
}

export interface OfflinePhotoRecord {
  id: string
  clientId: string
  projectId: string
  wbsItemId?: string
  entityType: string
  entityClientId?: string
  caption: string
  fileName: string
  mimeType: string
  sizeBytes: number
  blob: Blob
  capturedAt: string
  gpsLat?: number
  gpsLng?: number
  status: SyncQueueStatus
  errorMessage?: string
}

export interface OfflineRefCache {
  key: string
  data: unknown
  updatedAt: string
}

const DB_NAME = 'krevia_field_offline_v1'
const DB_VERSION = 1

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia di browser ini.'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains('sync_queue')) {
        db.createObjectStore('sync_queue', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('photo_blobs')) {
        db.createObjectStore('photo_blobs', { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains('ref_cache')) {
        db.createObjectStore('ref_cache', { keyPath: 'key' })
      }
      if (!db.objectStoreNames.contains('drafts')) {
        db.createObjectStore('drafts', { keyPath: 'id' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly')
    const req = tx.objectStore(storeName).getAll()
    req.onsuccess = () => resolve((req.result ?? []) as T[])
    req.onerror = () => reject(req.error)
  })
}

async function idbPut<T>(storeName: string, value: T): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite')
    tx.objectStore(storeName).put(value)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openDb()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite')
    tx.objectStore(storeName).delete(key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function enqueueOfflineAction(
  entityType: OfflineEntityType,
  action: 'create' | 'update',
  payload: Record<string, unknown>,
): Promise<SyncQueueItem> {
  const clientId = crypto.randomUUID()
  const item: SyncQueueItem = {
    id: clientId,
    clientId,
    entityType,
    action,
    payload,
    deviceTimestamp: new Date().toISOString(),
    status: 'pending',
    retryCount: 0,
  }
  await idbPut('sync_queue', item)
  return item
}

export async function listSyncQueue(): Promise<SyncQueueItem[]> {
  const all = await idbGetAll<SyncQueueItem>('sync_queue')
  return all.sort((a, b) => b.deviceTimestamp.localeCompare(a.deviceTimestamp))
}

export async function updateSyncQueueItem(item: SyncQueueItem): Promise<void> {
  await idbPut('sync_queue', item)
}

export async function deleteSyncQueueItem(id: string): Promise<void> {
  await idbDelete('sync_queue', id)
}

export async function saveOfflinePhoto(record: OfflinePhotoRecord): Promise<void> {
  await idbPut('photo_blobs', record)
}

export async function listOfflinePhotos(): Promise<OfflinePhotoRecord[]> {
  const all = await idbGetAll<OfflinePhotoRecord>('photo_blobs')
  return all.sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))
}

export async function deleteOfflinePhoto(id: string): Promise<void> {
  await idbDelete('photo_blobs', id)
}

export async function setRefCache(key: string, data: unknown): Promise<void> {
  await idbPut<OfflineRefCache>('ref_cache', {
    key,
    data,
    updatedAt: new Date().toISOString(),
  })
}

export async function getRefCache<T>(key: string): Promise<OfflineRefCache | null> {
  const all = await idbGetAll<OfflineRefCache>('ref_cache')
  const found = all.find((x) => x.key === key)
  return found ? (found as OfflineRefCache & { data: T }) : null
}

export async function saveDraft(id: string, data: unknown): Promise<void> {
  await idbPut('drafts', { id, data, updatedAt: new Date().toISOString() })
}

export async function getDraft<T>(id: string): Promise<T | null> {
  const all = await idbGetAll<{ id: string; data: T }>('drafts')
  return all.find((x) => x.id === id)?.data ?? null
}
