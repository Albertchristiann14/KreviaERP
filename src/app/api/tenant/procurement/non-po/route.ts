import { NextRequest, NextResponse } from 'next/server'
import { desc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import { nonPoPurchases, tenantProfiles } from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { emitAccountingOutbox, recordProjectCostEntry } from '@/lib/cost-ledger'
import { mulQtyMoney, normalizeMoney, normalizeQty } from '@/lib/decimal'
import { executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const nonPoSchema = z.object({
  projectId: z.string().uuid().optional().nullable(),
  warehouseId: z.string().uuid().optional().nullable(),
  vendorId: z.string().uuid().optional().nullable(),
  isDirectToProject: z.boolean().default(true),
  rabItemId: z.string().uuid().optional().nullable(),
  kategoriBiaya: z.enum(['material', 'upah', 'alat', 'subkon', 'overhead']).default('material'),
  materialId: z.string().uuid().optional().nullable(),
  uraian: z.string().trim().min(2),
  satuan: z.string().trim().min(1).default('unit'),
  qty: z.coerce.number().positive(),
  hargaSatuan: z.coerce.number().min(0),
  alasan: z.string().trim().min(5, 'Alasan pembelian non-PO wajib diisi.'),
  attachmentId: z.string().uuid().optional().nullable(),
})

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }
  try {
    await assertModuleAccess(tenant.id, 'purchase-procurement', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const items = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) =>
    tdb.select().from(nonPoPurchases).orderBy(desc(nonPoPurchases.createdAt)).limit(50)
  )
  return NextResponse.json({ items })
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'purchase-procurement',
    action: 'create',
    schema: nonPoSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const nomor = await nextDocumentNumber(client, {
        docType: 'non_po',
        defaultPrefix: 'NPO',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const qty = normalizeQty(input.qty)
      const hargaSatuan = normalizeMoney(input.hargaSatuan)
      const totalNominal = mulQtyMoney(qty, hargaSatuan)

      const [created] = await tdb
        .insert(nonPoPurchases)
        .values({
          nomor,
          projectId: input.projectId || null,
          warehouseId: input.isDirectToProject ? null : input.warehouseId || null,
          vendorId: input.vendorId || null,
          isDirectToProject: input.isDirectToProject,
          rabItemId: input.rabItemId || null,
          kategoriBiaya: input.kategoriBiaya,
          materialId: input.materialId || null,
          uraian: input.uraian,
          satuan: input.satuan,
          qty,
          hargaSatuan,
          totalNominal,
          alasan: input.alasan,
          attachmentId: input.attachmentId || null,
          status: 'diajukan',
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      const appr = await submitForApproval(tdb, {
        docType: 'NON_PO',
        entityId: created.id,
        docNumber: nomor,
        title: `Pembelian Non-PO ${nomor}: ${input.uraian}`,
        amount: totalNominal,
        actorId: session.userId,
        actorEmail: session.email,
      })

      const finalStatus = appr.status === 'disetujui' ? 'disetujui' : 'diajukan'
      if (finalStatus !== created.status) {
        await tdb
          .update(nonPoPurchases)
          .set({
            status: finalStatus,
            postedAt: finalStatus === 'disetujui' ? new Date() : null,
          })
          .where(eq(nonPoPurchases.id, created.id))
      }

      if (finalStatus === 'disetujui') {
        if (input.projectId) {
          await recordProjectCostEntry(tdb, {
            projectId: input.projectId,
            rabItemId: input.rabItemId ?? null,
            kategoriBiaya: input.kategoriBiaya,
            sourceType: 'non_po',
            sourceId: created.id,
            sourceNumber: nomor,
            jumlah: totalNominal,
            catatan: `Non-PO: ${input.uraian}`,
            actorId: session.userId,
          })
        }
        await emitAccountingOutbox(tdb, {
          eventType: 'non_po_posted',
          sourceDocType: 'non_po_purchase',
          sourceDocId: created.id,
          sourceDocNumber: nomor,
          payload: { projectId: input.projectId ?? null, totalNominal },
        })
      }

      await recordAuditTrail(tdb, {
        tableName: 'non_po_purchases',
        recordId: created.id,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: null,
        newValues: { ...created, status: finalStatus } as unknown as Record<string, unknown>,
      })

      return { item: { ...created, status: finalStatus } }
    },
  })
}
