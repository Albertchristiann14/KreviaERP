import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  approvalRequests,
  ownerContracts,
  projects,
  variationOrderItems,
  variationOrderNegotiations,
  variationOrders,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { processApprovalAction, submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { normalizeMoney } from '@/lib/decimal'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { getTenantAuthContext } from '@/lib/tenant-server'

const patchVoSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('evaluate') }),
  z.object({ action: z.literal('submit_internal') }),
  z.object({ action: z.literal('approve_internal'), comment: z.string().trim().optional() }),
  z.object({ action: z.literal('reject_internal'), comment: z.string().trim().min(3) }),
  z.object({ action: z.literal('submit_owner') }),
  z.object({
    action: z.literal('record_negotiation'),
    nilaiUsulanOwner: z.coerce.number(),
    nilaiDisepakati: z.coerce.number().optional(),
    catatan: z.string().trim().min(2),
  }),
  z.object({
    action: z.literal('approve_owner'),
    nilaiDisepakati: z.coerce.number().optional(),
  }),
  z.object({ action: z.literal('reject_owner'), catatan: z.string().trim().optional() }),
  z.object({ action: z.literal('toggle_work_started'), isWorkStarted: z.boolean() }),
])

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'variation-order-addendum', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const { id } = await context.params
  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [row] = await tdb
      .select({
        vo: variationOrders,
        projectNama: projects.nama,
        projectNilaiKontrak: projects.nilaiKontrak,
        projectEnd: projects.tanggalSelesai,
        ownerContractNomor: ownerContracts.nomor,
      })
      .from(variationOrders)
      .leftJoin(projects, eq(variationOrders.projectId, projects.id))
      .leftJoin(ownerContracts, eq(variationOrders.ownerContractId, ownerContracts.id))
      .where(and(eq(variationOrders.id, id), isNull(variationOrders.deletedAt)))
      .limit(1)
    if (!row) return null

    const items = await tdb
      .select()
      .from(variationOrderItems)
      .where(eq(variationOrderItems.voId, id))
    const negotiations = await tdb
      .select()
      .from(variationOrderNegotiations)
      .where(eq(variationOrderNegotiations.voId, id))
      .orderBy(desc(variationOrderNegotiations.tanggal))

    return {
      vo: {
        ...row.vo,
        projectNama: row.projectNama ?? '-',
        projectNilaiKontrak: row.projectNilaiKontrak ?? '0.00',
        projectEnd: row.projectEnd,
        ownerContractNomor: row.ownerContractNomor ?? '-',
      },
      items,
      negotiations,
    }
  })

  if (!data) return NextResponse.json({ message: 'VO tidak ditemukan.' }, { status: 404 })
  return NextResponse.json(data)
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  const rawBody = (await req.json()) as { action?: string }
  const requiredAction =
    rawBody?.action === 'approve_internal' ||
    rawBody?.action === 'reject_internal' ||
    rawBody?.action === 'approve_owner'
      ? 'approve'
      : 'edit'

  return executeTenantMutation({
    moduleSlug: 'variation-order-addendum',
    action: requiredAction,
    schema: patchVoSchema,
    rawBody,
    handler: async ({ session, input, tdb }) => {
      const [existing] = await tdb
        .select()
        .from(variationOrders)
        .where(and(eq(variationOrders.id, id), isNull(variationOrders.deletedAt)))
        .limit(1)
      if (!existing) throw new BusinessRuleError('VO tidak ditemukan.')

      if (input.action === 'toggle_work_started') {
        const [updated] = await tdb
          .update(variationOrders)
          .set({ isWorkStarted: input.isWorkStarted, updatedAt: new Date() })
          .where(eq(variationOrders.id, id))
          .returning()
        return { data: { vo: updated } }
      }

      if (input.action === 'evaluate') {
        if (existing.status !== 'draft') {
          throw new BusinessRuleError('Hanya VO draft yang dapat ditandai dievaluasi.')
        }
        const [updated] = await tdb
          .update(variationOrders)
          .set({ status: 'dievaluasi', updatedAt: new Date(), updatedBy: session.userId })
          .where(eq(variationOrders.id, id))
          .returning()
        return { data: { vo: updated } }
      }

      if (input.action === 'submit_internal') {
        if (!['draft', 'dievaluasi'].includes(existing.status)) {
          throw new BusinessRuleError('Status VO tidak valid untuk pengajuan internal.')
        }
        const approval = await submitForApproval(tdb, {
          docType: 'VARIATION_ORDER',
          entityId: id,
          docNumber: existing.nomor,
          title: `VO ${existing.nomor} - ${existing.judul}`,
          amount: String(Math.abs(Number(existing.deltaNilaiOwner))),
          actorId: session.userId,
          actorEmail: session.email,
        })
        const nextStatus =
          approval.status === 'disetujui' ? 'disetujui_internal' : 'diajukan_internal'
        const [updated] = await tdb
          .update(variationOrders)
          .set({
            status: nextStatus,
            approvedInternalAt: nextStatus === 'disetujui_internal' ? new Date() : null,
            approvedInternalBy: nextStatus === 'disetujui_internal' ? session.userId : null,
            updatedAt: new Date(),
          })
          .where(eq(variationOrders.id, id))
          .returning()
        return { data: { vo: updated } }
      }

      if (input.action === 'approve_internal' || input.action === 'reject_internal') {
        if (existing.createdBy === session.userId) {
          throw new BusinessRuleError('Segregation of duties: pembuat VO tidak boleh menyetujui sendiri.')
        }
        const [pendingReq] = await tdb
          .select()
          .from(approvalRequests)
          .where(
            and(
              eq(approvalRequests.docType, 'VARIATION_ORDER'),
              eq(approvalRequests.entityId, id),
              eq(approvalRequests.status, 'menunggu'),
            ),
          )
          .limit(1)
        if (pendingReq) {
          await processApprovalAction(tdb, {
            requestId: pendingReq.id,
            action: input.action === 'approve_internal' ? 'setuju' : 'tolak',
            comment: input.comment,
            actorId: session.userId,
            actorEmail: session.email,
          })
        } else {
          await tdb
            .update(variationOrders)
            .set({
              status: input.action === 'approve_internal' ? 'disetujui_internal' : 'draft',
              approvedInternalAt: input.action === 'approve_internal' ? new Date() : null,
              approvedInternalBy: input.action === 'approve_internal' ? session.userId : null,
              updatedAt: new Date(),
            })
            .where(eq(variationOrders.id, id))
        }
        const [latest] = await tdb
          .select()
          .from(variationOrders)
          .where(eq(variationOrders.id, id))
          .limit(1)
        return { data: { vo: latest } }
      }

      if (input.action === 'submit_owner') {
        if (existing.status !== 'disetujui_internal') {
          throw new BusinessRuleError('VO harus disetujui internal sebelum diajukan ke Owner.')
        }
        const [updated] = await tdb
          .update(variationOrders)
          .set({ status: 'diajukan_owner', updatedAt: new Date() })
          .where(eq(variationOrders.id, id))
          .returning()
        return { data: { vo: updated } }
      }

      if (input.action === 'record_negotiation') {
        await tdb.insert(variationOrderNegotiations).values({
          voId: id,
          nilaiUsulanOwner: normalizeMoney(input.nilaiUsulanOwner),
          nilaiDisepakati:
            input.nilaiDisepakati !== undefined ? normalizeMoney(input.nilaiDisepakati) : null,
          catatan: input.catatan,
          actorEmail: session.email,
        })
        const [updated] = await tdb
          .update(variationOrders)
          .set({
            status: 'negosiasi',
            ...(input.nilaiDisepakati !== undefined
              ? { nilaiDisepakati: normalizeMoney(input.nilaiDisepakati) }
              : {}),
            updatedAt: new Date(),
          })
          .where(eq(variationOrders.id, id))
          .returning()
        return { data: { vo: updated } }
      }

      if (input.action === 'approve_owner') {
        const agreed =
          input.nilaiDisepakati !== undefined
            ? normalizeMoney(input.nilaiDisepakati)
            : existing.nilaiDisepakati ?? existing.deltaNilaiOwner
        const [updated] = await tdb
          .update(variationOrders)
          .set({
            status: 'disetujui_owner',
            nilaiDisepakati: agreed,
            approvedOwnerAt: new Date(),
            lockedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(variationOrders.id, id))
          .returning()

        await recordAuditTrail(tdb, {
          actorId: session.userId,
          actorEmail: session.email,
          action: 'APPROVE',
          tableName: 'variation_orders',
          recordId: id,
          newValues: { status: 'disetujui_owner', nilaiDisepakati: agreed },
        })
        return { data: { vo: updated } }
      }

      // reject_owner
      const [updated] = await tdb
        .update(variationOrders)
        .set({
          status: 'ditolak_owner',
          catatan: input.catatan ?? existing.catatan,
          updatedAt: new Date(),
        })
        .where(eq(variationOrders.id, id))
        .returning()
      return { data: { vo: updated } }
    },
  })
}
