import { and, desc, eq, isNull } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import { basicPriceHistories, masterBasicPrices } from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { normalizeMoney } from '@/lib/decimal'
import { executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }
  try {
    await assertModuleAccess(tenant.id, 'rab-estimasi-biaya', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const rows = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) =>
    tdb
      .select()
      .from(masterBasicPrices)
      .where(isNull(masterBasicPrices.deletedAt))
      .orderBy(desc(masterBasicPrices.updatedAt)),
  )

  return NextResponse.json({ items: rows })
}

const upsertSchema = z.object({
  id: z.string().uuid().optional(),
  kode: z.string().optional(),
  nama: z.string().min(2),
  kategori: z.enum(['material', 'upah', 'alat', 'subkon']),
  satuan: z.string().min(1),
  harga: z.union([z.string(), z.number()]),
  periodeBerlaku: z.string().default('2026-Q4'),
})

export async function POST(request: NextRequest) {
  const rawBody = await request.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'rab-estimasi-biaya',
    action: 'create',
    schema: upsertSchema,
    rawBody,
    handler: async ({ tdb, client, session, input, tenant }) => {
      const kode =
        input.kode?.trim() ||
        (await nextDocumentNumber(client, {
          docType: 'HARGA_DASAR',
          defaultPrefix: 'HD',
          companyCode: tenant.slug.slice(0, 4),
        }))

      const [created] = await tdb
        .insert(masterBasicPrices)
        .values({
          kode: kode.toUpperCase(),
          nama: input.nama.trim(),
          kategori: input.kategori,
          satuan: input.satuan.trim(),
          harga: normalizeMoney(input.harga),
          periodeBerlaku: input.periodeBerlaku,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      await recordAuditTrail(tdb, {
        tableName: 'master_basic_prices',
        recordId: created.id,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        newValues: created as unknown as Record<string, unknown>,
      })
      return { item: created }
    },
  })
}

export async function PUT(request: NextRequest) {
  const rawBody = await request.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'rab-estimasi-biaya',
    action: 'edit',
    schema: upsertSchema.extend({ id: z.string().uuid() }),
    rawBody,
    handler: async ({ tdb, session, input }) => {
      const [existing] = await tdb
        .select()
        .from(masterBasicPrices)
        .where(and(eq(masterBasicPrices.id, input.id), isNull(masterBasicPrices.deletedAt)))
        .limit(1)
      if (!existing) throw new Error('Harga dasar tidak ditemukan.')

      const newHarga = normalizeMoney(input.harga)
      const [updated] = await tdb
        .update(masterBasicPrices)
        .set({
          nama: input.nama.trim(),
          kategori: input.kategori,
          satuan: input.satuan.trim(),
          harga: newHarga,
          periodeBerlaku: input.periodeBerlaku,
          updatedAt: new Date(),
          updatedBy: session.userId,
        })
        .where(eq(masterBasicPrices.id, input.id))
        .returning()

      if (existing.harga !== newHarga) {
        await tdb.insert(basicPriceHistories).values({
          basicPriceId: input.id,
          hargaLama: existing.harga,
          hargaBaru: newHarga,
          diubahOleh: session.email,
        })
      }

      await recordAuditTrail(tdb, {
        tableName: 'master_basic_prices',
        recordId: input.id,
        action: 'UPDATE',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: existing as unknown as Record<string, unknown>,
        newValues: updated as unknown as Record<string, unknown>,
      })
      return { item: updated }
    },
  })
}
