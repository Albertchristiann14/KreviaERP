import { desc, eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import * as XLSX from 'xlsx'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  ahspComponents,
  ahspItems,
  importMappingTemplates,
  rabDocuments,
  rabItems,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { calculateAhsp, calculateRabTotals, isLikelySectionHeader } from '@/lib/rab-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'

/**
 * GET:
 * - ?template=boq_rab | ahsp -> unduh template Excel bawaan
 * - tanpa query -> daftar template mapping tersimpan milik tenant
 */
export async function GET(request: NextRequest) {
  const templateKind = request.nextUrl.searchParams.get('template')

  if (templateKind === 'boq_rab') {
    const rows = [
      { kode: 'I', uraian: 'PEKERJAAN PERSIAPAN', satuan: '', volume: '', harga_satuan: '', kategori: '' },
      { kode: 'I.1', uraian: 'Pembersihan Lahan & Pengukuran', satuan: 'm2', volume: 250, harga_satuan: 35000, kategori: 'upah' },
      { kode: 'II', uraian: 'PEKERJAAN STRUKTUR', satuan: '', volume: '', harga_satuan: '', kategori: '' },
      { kode: 'II.1', uraian: 'Beton Bertulang K-300', satuan: 'm3', volume: 85.5, harga_satuan: 1450000, kategori: 'material' },
    ]
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'BOQ_RAB')
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="template-boq-rab.xlsx"',
      },
    })
  }

  if (templateKind === 'ahsp') {
    const rows = [
      {
        kode_ahsp: 'AHSP-STR-01',
        uraian_ahsp: '1 m3 Beton Mutu K-300',
        satuan_ahsp: 'm3',
        sumber_referensi: 'Permen PUPR',
        kategori_komponen: 'material',
        uraian_komponen: 'Beton Ready Mix K-300',
        satuan_komponen: 'm3',
        koefisien: 1.02,
        harga_dasar: 1150000,
      },
      {
        kode_ahsp: 'AHSP-STR-01',
        uraian_ahsp: '1 m3 Beton Mutu K-300',
        satuan_ahsp: 'm3',
        sumber_referensi: 'Permen PUPR',
        kategori_komponen: 'upah',
        uraian_komponen: 'Pekerja Pengecoran',
        satuan_komponen: 'OH',
        koefisien: 1.65,
        harga_dasar: 145000,
      },
    ]
    const ws = XLSX.utils.json_to_sheet(rows)
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, 'AHSP')
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="template-ahsp.xlsx"',
      },
    })
  }

  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'rab-estimasi-biaya', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const templates = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) =>
    tdb.select().from(importMappingTemplates).orderBy(desc(importMappingTemplates.createdAt)),
  )
  return NextResponse.json({ templates })
}

const importCommitSchema = z.object({
  targetType: z.enum(['boq_rab', 'ahsp']),
  rabId: z.string().uuid().optional(),
  saveTemplateName: z.string().optional(),
  mapping: z.record(z.string(), z.string()),
  rows: z.array(z.record(z.string(), z.unknown())).min(1),
})

export async function POST(request: NextRequest) {
  const rawBody = await request.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'rab-estimasi-biaya',
    action: 'create',
    schema: importCommitSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      if (input.saveTemplateName?.trim()) {
        await tdb.insert(importMappingTemplates).values({
          nama: input.saveTemplateName.trim(),
          targetType: input.targetType,
          mappingJson: input.mapping,
          createdBy: session.userId,
        })
      }

      const pick = (row: Record<string, unknown>, sysField: string): unknown => {
        const col = input.mapping[sysField]
        return col ? row[col] : undefined
      }

      if (input.targetType === 'boq_rab') {
        if (!input.rabId) throw new BusinessRuleError('Pilih dokumen RAB tujuan.')
        const [doc] = await tdb
          .select()
          .from(rabDocuments)
          .where(eq(rabDocuments.id, input.rabId))
          .limit(1)
        if (!doc) throw new BusinessRuleError('Dokumen RAB tidak ditemukan.')
        if (doc.status === 'disetujui' || doc.status === 'diajukan') {
          throw new BusinessRuleError('RAB terkunci dan tidak dapat diimpor.')
        }

        const errors: string[] = []
        const mappedItems = input.rows.map((row, idx) => {
          const kode = String(pick(row, 'kode') ?? `${idx + 1}`).trim()
          const uraian = String(pick(row, 'uraian') ?? '').trim()
          const satuan = String(pick(row, 'satuan') ?? '-').trim() || '-'
          const rawVol = pick(row, 'volume')
          const rawPrice = pick(row, 'harga_satuan')
          const kategoriBiaya = String(pick(row, 'kategori') ?? 'material').trim() || 'material'

          if (!uraian) {
            errors.push(`Baris ${idx + 2}: Uraian pekerjaan wajib diisi.`)
          }

          const isHeader = isLikelySectionHeader(kode, rawVol, rawPrice)
          const volNum = isHeader ? 0 : Number(rawVol ?? 0)
          const priceNum = isHeader ? 0 : Number(rawPrice ?? 0)
          if (!isHeader && (Number.isNaN(volNum) || Number.isNaN(priceNum))) {
            errors.push(`Baris ${idx + 2}: Volume dan Harga Satuan harus berupa angka.`)
          }

          return {
            kode,
            uraian,
            satuan: isHeader ? '-' : satuan,
            kategoriBiaya,
            volume: volNum,
            hargaSatuan: priceNum,
            isSectionHeader: isHeader,
          }
        })

        if (errors.length > 0) {
          throw new BusinessRuleError(errors.slice(0, 3).join(' '))
        }

        const calc = calculateRabTotals(mappedItems, {
          overheadPercent: doc.overheadPercent,
          profitPercent: doc.profitPercent,
          ppnPercent: doc.ppnPercent,
          roundingMode: doc.roundingMode as 'none' | 'hundred' | 'thousand',
        })

        await tdb.delete(rabItems).where(eq(rabItems.rabId, doc.id))
        await tdb.insert(rabItems).values(
          calc.items.map((item, idx) => ({
            rabId: doc.id,
            kode: item.kode,
            uraian: item.uraian,
            satuan: item.satuan,
            kategoriBiaya: item.kategoriBiaya,
            volume: item.volume,
            hargaSatuan: item.hargaSatuan,
            jumlah: item.jumlah,
            bobotPercent: item.bobotPercent,
            isSectionHeader: item.isSectionHeader,
            urutan: idx + 1,
          })),
        )

        await tdb
          .update(rabDocuments)
          .set({
            subtotalLangsung: calc.subtotalLangsung,
            nilaiOverheadProfit: calc.nilaiOverheadProfit,
            nilaiPpn: calc.nilaiPpn,
            grandTotal: calc.grandTotal,
            version: doc.version + 1,
            updatedAt: new Date(),
            updatedBy: session.userId,
          })
          .where(eq(rabDocuments.id, doc.id))

        await recordAuditTrail(tdb, {
          tableName: 'rab_documents',
          recordId: doc.id,
          action: 'UPDATE',
          actorId: session.userId,
          actorEmail: session.email,
          newValues: { importedItems: calc.items.length, grandTotal: calc.grandTotal },
        })

        return { importedCount: calc.items.length }
      }

      // Import AHSP (grup per kode_ahsp)
      const groups = new Map<
        string,
        {
          kode: string
          uraian: string
          satuan: string
          sumber: string
          components: Array<{
            kategori: string
            uraian: string
            satuan: string
            koefisien: number
            hargaDasar: number
          }>
        }
      >()

      for (let i = 0; i < input.rows.length; i++) {
        const row = input.rows[i]
        const kode = String(pick(row, 'kode_ahsp') ?? '').trim()
        const uraian = String(pick(row, 'uraian_ahsp') ?? '').trim()
        const satuan = String(pick(row, 'satuan_ahsp') ?? 'unit').trim()
        const sumber = String(pick(row, 'sumber_referensi') ?? 'Impor Excel').trim()
        const kat = String(pick(row, 'kategori_komponen') ?? 'material').trim()
        const compUraian = String(pick(row, 'uraian_komponen') ?? '').trim()
        const compSatuan = String(pick(row, 'satuan_komponen') ?? 'unit').trim()
        const koef = Number(pick(row, 'koefisien') ?? 0)
        const harga = Number(pick(row, 'harga_dasar') ?? 0)

        if (!kode || !uraian || !compUraian || Number.isNaN(koef) || Number.isNaN(harga)) {
          throw new BusinessRuleError(`Baris ${i + 2}: Data AHSP atau angka koefisien/harga tidak valid.`)
        }

        const entry = groups.get(kode) ?? {
          kode,
          uraian,
          satuan,
          sumber,
          components: [],
        }
        entry.components.push({
          kategori: kat,
          uraian: compUraian,
          satuan: compSatuan,
          koefisien: koef,
          hargaDasar: harga,
        })
        groups.set(kode, entry)
      }

      for (const g of groups.values()) {
        const calc = calculateAhsp(g.components)
        const [createdAhsp] = await tdb
          .insert(ahspItems)
          .values({
            kode: g.kode,
            uraian: g.uraian,
            satuan: g.satuan,
            sumberReferensi: g.sumber,
            totalHarga: calc.totalHarga,
            isVerified: false,
            isSample: false,
            createdBy: session.userId,
            updatedBy: session.userId,
          })
          .onConflictDoUpdate({
            target: ahspItems.kode,
            set: {
              uraian: g.uraian,
              satuan: g.satuan,
              totalHarga: calc.totalHarga,
              updatedAt: new Date(),
            },
          })
          .returning()

        await tdb.delete(ahspComponents).where(eq(ahspComponents.ahspId, createdAhsp.id))
        await tdb.insert(ahspComponents).values(
          calc.components.map((c) => ({
            ahspId: createdAhsp.id,
            kategori: c.kategori,
            uraian: c.uraian,
            satuan: c.satuan,
            koefisien: c.koefisien,
            hargaDasar: c.hargaDasar,
            subtotal: c.subtotal,
          })),
        )
      }

      return { importedCount: groups.size }
    },
  })
}
