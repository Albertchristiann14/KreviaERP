import fs from 'node:fs/promises'
import path from 'node:path'
import crypto from 'node:crypto'

export interface StorageProvider {
  save(tenantSlug: string, fileName: string, buffer: Buffer): Promise<string>
  read(storageKey: string): Promise<Buffer>
  remove(storageKey: string): Promise<void>
}

const STORAGE_ROOT = path.resolve(process.cwd(), 'storage', 'tenants')

export const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'text/csv',
])

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024 // 10 MB per file

class LocalStorageProvider implements StorageProvider {
  async save(tenantSlug: string, fileName: string, buffer: Buffer): Promise<string> {
    const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, '_')
    const key = `${tenantSlug}/${Date.now()}-${crypto.randomBytes(4).toString('hex')}-${safeName}`
    const fullPath = path.join(STORAGE_ROOT, key)
    await fs.mkdir(path.dirname(fullPath), { recursive: true })
    await fs.writeFile(fullPath, buffer)
    return key
  }

  async read(storageKey: string): Promise<Buffer> {
    const fullPath = path.resolve(STORAGE_ROOT, storageKey)
    if (!fullPath.startsWith(STORAGE_ROOT)) {
      throw new Error('Akses file tidak valid.')
    }
    return fs.readFile(fullPath)
  }

  async remove(storageKey: string): Promise<void> {
    const fullPath = path.resolve(STORAGE_ROOT, storageKey)
    if (!fullPath.startsWith(STORAGE_ROOT)) return
    await fs.unlink(fullPath).catch(() => undefined)
  }
}

export const storageProvider: StorageProvider = new LocalStorageProvider()
