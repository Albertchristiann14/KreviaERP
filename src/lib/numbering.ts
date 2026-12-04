import type { PoolClient } from 'pg'

export interface SequenceOptions {
  docType: string
  defaultPrefix: string
  companyCode?: string
  date?: Date
}

interface SequenceRow {
  id: string
  prefix: string
  format: string
  reset_period: string
  current_year: number
  current_month: number
  last_number: number
}

/**
 * Menghasilkan nomor dokumen otomatis yang aman dari race condition
 * menggunakan SELECT ... FOR UPDATE di dalam transaksi aktif.
 */
export async function nextDocumentNumber(
  client: PoolClient,
  options: SequenceOptions,
): Promise<string> {
  const now = options.date ?? new Date()
  const year = now.getFullYear()
  const month = now.getMonth() + 1
  const companyCode = (options.companyCode ?? 'KRV').toUpperCase()

  // Pastikan baris sequence tersedia
  await client.query(
    `INSERT INTO document_sequences (doc_type, prefix, current_year, current_month, last_number)
     VALUES ($1, $2, $3, $4, 0)
     ON CONFLICT (doc_type) DO NOTHING`,
    [options.docType, options.defaultPrefix, year, month],
  )

  const locked = await client.query<SequenceRow>(
    `SELECT id, prefix, format, reset_period, current_year, current_month, last_number
     FROM document_sequences
     WHERE doc_type = $1
     FOR UPDATE`,
    [options.docType],
  )

  const row = locked.rows[0]
  let nextNum = row.last_number + 1

  if (row.reset_period === 'yearly' && row.current_year !== year) {
    nextNum = 1
  } else if (
    row.reset_period === 'monthly' &&
    (row.current_year !== year || row.current_month !== month)
  ) {
    nextNum = 1
  }

  await client.query(
    `UPDATE document_sequences
     SET last_number = $1, current_year = $2, current_month = $3, updated_at = NOW()
     WHERE id = $4`,
    [nextNum, year, month, row.id],
  )

  return formatDocumentNumber(row.format, {
    prefix: row.prefix,
    companyCode,
    year,
    month,
    seq: nextNum,
  })
}

export function formatDocumentNumber(
  format: string,
  parts: { prefix: string; companyCode: string; year: number; month: number; seq: number },
): string {
  const monthStr = String(parts.month).padStart(2, '0')
  return format
    .replaceAll('{KODE}', parts.prefix)
    .replaceAll('{PERUSAHAAN}', parts.companyCode)
    .replaceAll('{TAHUN}', String(parts.year))
    .replaceAll('{BULAN}', monthStr)
    .replace(/\{URUT:(\d+)\}/g, (_m, len) => String(parts.seq).padStart(Number(len), '0'))
    .replaceAll('{URUT}', String(parts.seq))
}
