import { NextRequest, NextResponse } from 'next/server'
import * as XLSX from 'xlsx'
import { z } from 'zod'
import { recordAuditTrail } from '@/lib/audit-trail'
import { isValidMasterEntity, MASTER_ENTITIES } from '@/lib/master-data-config'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'

/** Unduh template Excel bawaan per entitas Master Data */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ entity: string }> },
) {
  const { entity } = await context.params
  if (!isValidMasterEntity(entity)) {
    return NextResponse.json({ message: 'Entitas tidak dikenal.' }, { status: 404 })
  }

  const cfg = MASTER_ENTITIES[entity]
  const headers = cfg.fields.filter((f) => f.key !== 'is_active').map((f) => f.key)
  const exampleRow = Object.fromEntries(
    headers.map((h) => [h, h === 'kode' ? '' : h.includes('price') || h.includes('rate') ? 10000 : 'Contoh']),
  )

  const ws = XLSX.utils.json_to_sheet([exampleRow], { header: headers })
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, cfg.label.slice(0, 30))
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer

  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="template-${entity}.xlsx"`,
    },
  })
}

const importSchema = z.object({
  rows: z.array(z.record(z.string(), z.unknown())).min(1, 'Minimal 1 baris data untuk diimpor.'),
})

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ entity: string }> },
) {
  const { entity } = await context.params
  if (!isValidMasterEntity(entity)) {
    return NextResponse.json({ message: 'Entitas tidak dikenal.' }, { status: 404 })
  }

  const cfg = MASTER_ENTITIES[entity]
  const rawBody = await request.json().catch(() => null)

  return executeTenantMutation({
    moduleSlug: 'master-data-management',
    action: 'create',
    schema: importSchema,
    rawBody,
    handler: async ({ tdb, client, session, input, tenant }) => {
      const errors: Array<{ row: number; message: string }> = []
      const prepared: Array<Record<string, unknown>> = []

      for (let i = 0; i < input.rows.length; i++) {
        const raw = input.rows[i]
        const rowNum = i + 2
        const rec: Record<string, unknown> = {}
        let rowOk = true

        for (const field of cfg.fields) {
          if (field.key === 'is_active') continue
          const val = raw[field.key]
          if (field.required && (val === undefined || val === null || String(val).trim() === '')) {
            errors.push({ row: rowNum, message: `Kolom "${field.label}" wajib diisi.` })
            rowOk = false
            break
          }
          if (field.type === 'number' && val !== undefined && val !== '') {
            const num = Number(val)
            if (Number.isNaN(num)) {
              errors.push({ row: rowNum, message: `Kolom "${field.label}" harus berupa angka.` })
              rowOk = false
              break
            }
            rec[field.key] = num
          } else if (val !== undefined && val !== '') {
            rec[field.key] = String(val).trim()
          }
        }

        if (rowOk) {
          if (!rec.kode) {
            rec.kode = await nextDocumentNumber(client, {
              docType: cfg.docType,
              defaultPrefix: cfg.prefix,
              companyCode: tenant.slug.slice(0, 4),
            })
          }
          rec.created_by = session.userId
          rec.updated_by = session.userId
          prepared.push(rec)
        }
      }

      if (errors.length > 0) {
        throw new BusinessRuleError(
          `Validasi gagal pada ${errors.length} baris (contoh baris ${errors[0].row}: ${errors[0].message}).`,
        )
      }

      for (const rec of prepared) {
        const cols = Object.keys(rec)
        const placeholders = cols.map((_, idx) => `$${idx + 1}`).join(', ')
        await client.query(
          `INSERT INTO ${cfg.tableName} (${cols.join(', ')}) VALUES (${placeholders})`,
          cols.map((c) => rec[c]),
        )
      }

      await recordAuditTrail(tdb, {
        tableName: cfg.tableName,
        recordId: 'BULK_IMPORT',
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        newValues: { importedCount: prepared.length },
      })

      return { importedCount: prepared.length }
    },
  })
}
