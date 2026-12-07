export interface CompressedPhotoResult {
  blob: Blob
  fileName: string
  mimeType: string
  sizeBytes: number
  capturedAt: string
  gpsLat?: number
  gpsLng?: number
}

export async function getOptionalGps(): Promise<{ lat?: number; lng?: number }> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return {}
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({}), 2500)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        clearTimeout(timer)
        resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude })
      },
      () => {
        clearTimeout(timer)
        resolve({})
      },
      { enableHighAccuracy: false, timeout: 2000 },
    )
  })
}

/**
 * Mengompres foto di sisi klien sebelum disimpan ke IndexedDB / dikirim saat online.
 */
export async function compressFieldPhoto(
  file: File,
  options: { maxWidth?: number; quality?: number } = {},
): Promise<CompressedPhotoResult> {
  const maxWidth = options.maxWidth ?? 1280
  const quality = options.quality ?? 0.72
  const capturedAt = new Date().toISOString()
  const gps = await getOptionalGps()

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('Gagal membaca gambar.'))
    el.src = dataUrl
  })

  const scale = img.width > maxWidth ? maxWidth / img.width : 1
  const targetW = Math.round(img.width * scale)
  const targetH = Math.round(img.height * scale)

  const canvas = document.createElement('canvas')
  canvas.width = targetW
  canvas.height = targetH
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D tidak tersedia.')
  ctx.drawImage(img, 0, 0, targetW, targetH)

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Gagal mengompres gambar.'))),
      'image/jpeg',
      quality,
    )
  })

  return {
    blob,
    fileName: file.name.replace(/\.[^.]+$/, '.jpg'),
    mimeType: 'image/jpeg',
    sizeBytes: blob.size,
    capturedAt,
    gpsLat: gps.lat,
    gpsLng: gps.lng,
  }
}
