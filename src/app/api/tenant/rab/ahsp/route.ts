import { desc, eq, isNull } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import { ahspComponents, ahspItems, masterBasicPrices } from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { mulQtyMoney, sumMoney } from '@/lib/decimal'
import { executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { calculateAhsp } from '@/lib/rab-calc'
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

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [items, components] = await Promise.all([
      tdb
        .select()
        .from(ahspItems)
        .where(isNull(ahspItems.deletedAt))
        .orderBy(desc(ahspItems.updatedAt)),
      tdb.select().from(ahspComponents),
    ])
    return { items, components }
  })

  return NextResponse.json(data)
}

const createAhspSchema = z.object({
  kode: z.string().optional(),
  uraian: z.string().min(2),
  satuan: z.string().min(1),
  sumberReferensi: z.string().default('Internal'),
  tahun: z.number().int().default(2026),
  components: z
    .array(
      z.object({
        basicPriceId: z.string().uuid().nullable().optional(),
        kategori: z.enum(['material', 'upah', 'alat', 'subkon']),
        uraian: z.string().min(1),
        satuan: z.string().min(1),
        koefisien: z.union([z.string(), z.number()]),
        hargaDasar: z.union([z.string(), z.number()]),
      }),
    )
    .min(1, 'Minimal 1 komponen koefisien.'),
})

export async function POST(request: NextRequest) {
  const rawBody = await request.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'rab-estimasi-biaya',
    action: 'create',
    schema: createAhspSchema,
    rawBody,
    handler: async ({ tdb, client, session, input, tenant }) => {
      const kode =
        input.kode?.trim() ||
        (await nextDocumentNumber(client, {
          docType: 'AHSP',
          defaultPrefix: 'AHSP',
          companyCode: tenant.slug.slice(0, 4),
        }))

      const calc = calculateAhsp(input.components)

      const [created] = await tdb
        .insert(ahspItems)
        .values({
          kode: kode.toUpperCase(),
          uraian: input.uraian.trim(),
          satuan: input.satuan.trim(),
          sumberReferensi: input.sumberReferensi.trim(),
          tahun: input.tahun,
          isVerified: false,
          isSample: false,
          totalHarga: calc.totalHarga,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      await tdb.insert(ahspComponents).values(
        calc.components.map((c) => ({
          ahspId: created.id,
          basicPriceId: c.basicPriceId ?? null,
          kategori: c.kategori,
          uraian: c.uraian,
          satuan: c.satuan,
          koefisien: c.koefisien,
          hargaDasar: c.hargaDasar,
          subtotal: c.subtotal,
        })),
      )

      await recordAuditTrail(tdb, {
        tableName: 'ahsp_items',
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

const patchAhspSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('verify'), ahspId: z.string().uuid() }),
  z.object({ kind: z.literal('recalculate') }),
])

export async function PATCH(request: NextRequest) {
  const rawBody = await request.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'rab-estimasi-biaya',
    action: 'edit',
    schema: patchAhspSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      if (input.kind === 'verify') {
        const [updated] = await tdb
          .update(ahspItems)
          .set({
            isVerified: true,
            isSample: false,
            verifiedBy: session.email,
            verifiedAt: new Date(),
            updatedAt: new Date(),
            updatedBy: session.userId,
          })
          .where(eq(ahspItems.id, input.ahspId))
          .returning()

        await recordAuditTrail(tdb, {
          tableName: 'ahsp_items',
          recordId: input.ahspId,
          action: 'VERIFY',
          actorId: session.userId,
          actorEmail: session.email,
          newValues: { isVerified: true, verifiedBy: session.email },
        })
        return { item: updated }
      }

      // Hitung ulang Master AHSP dari Master Harga Dasar terbaru (TIDAK mengubah RAB yang sudah disetujui)
      const [basicPrices, allAhsp, allComps] = await Promise.all([
        tdb.select().from(masterBasicPrices).where(isNull(masterBasicPrices.deletedAt)),
        tdb.select().from(ahspItems).where(isNull(ahspItems.deletedAt)),
        tdb.select().from(ahspComponents),
      ])

      const priceMap = new Map(basicPrices.map((bp) => [bp.id, bp.harga]))
      let updatedCount = 0

      for (const ahsp of allAhsp) {
        const comps = allComps.filter((c) => c.ahspId === ahsp.id)
        if (comps.length === 0) continue

        const subtotals: string[] = []
        for (const c of comps) {
          const latestPrice = c.basicPriceId ? (priceMap.get(c.basicPriceId) ?? c.hargaDasar) : c.hargaDasar
          const sub = mulQtyMoney(c.koefisien, latestPrice)
          subtotals.push(sub)
          if (latestPrice !== c.hargaDasar || sub !== c.subtotal) {
            await tdb
              .update(ahspComponents)
              .set({ hargaDasar: latestPrice, subtotal: sub })
              .where(eq(ahspComponents.id, c.id))
          }
        }

        const totalHarga = sumMoney(subtotals)
        if (totalHarga !== ahsp.totalHarga) {
          await tdb
            .update(ahspItems)
            .set({ totalHarga, updatedAt: new Date(), updatedBy: session.userId })
            .where(eq(ahspItems.id, ahsp.id))
          updatedCount += 1
        }
      }

      return { ok: true, updatedCount }
    },
  })
}
