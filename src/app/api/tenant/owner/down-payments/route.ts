import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  approvalRequests,
  cashBankAccounts,
  masterCustomers,
  ownerContracts,
  ownerDownPayments,
  tenantProfiles,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { processApprovalAction, submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { normalizeMoney } from '@/lib/decimal'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { processOutboxQueue } from '@/lib/outbox-consumer'
import { finalizeOwnerDpApproval, getOwnerDownPaymentBalance } from '@/lib/owner-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createDpSchema = z.object({
  contractId: z.string().uuid('Kontrak owner wajib dipilih.'),
  nilaiUangMuka: z.coerce.number().positive('Nilai uang muka harus > 0.'),
  cashBankAccountId: z.string().uuid().nullable().optional(),
  tanggalTerima: z.string().datetime().optional(),
  catatan: z.string().trim().optional(),
  submitImmediately: z.boolean().default(false),
})

const patchDpSchema = z.object({
  id: z.string().uuid(),
  action: z.enum(['submit', 'approve', 'reject']),
  comment: z.string().trim().optional(),
})

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'termin-penagihan-owner', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const rows = await tdb
      .select({
        dp: ownerDownPayments,
        contractNomor: ownerContracts.nomor,
        customerNama: masterCustomers.nama,
        bankNama: cashBankAccounts.nama,
      })
      .from(ownerDownPayments)
      .leftJoin(ownerContracts, eq(ownerDownPayments.contractId, ownerContracts.id))
      .leftJoin(masterCustomers, eq(ownerDownPayments.customerId, masterCustomers.id))
      .leftJoin(cashBankAccounts, eq(ownerDownPayments.cashBankAccountId, cashBankAccounts.id))
      .orderBy(desc(ownerDownPayments.createdAt))

    const contracts = await tdb
      .select({
        id: ownerContracts.id,
        nomor: ownerContracts.nomor,
        judul: ownerContracts.judul,
      })
      .from(ownerContracts)
      .where(isNull(ownerContracts.deletedAt))

    const balances = []
    for (const c of contracts) {
      const bal = await getOwnerDownPaymentBalance(tdb, c.id)
      balances.push({ contractId: c.id, contractNomor: c.nomor, ...bal })
    }

    return {
      rows: rows.map((r) => ({
        ...r.dp,
        contractNomor: r.contractNomor ?? '-',
        customerNama: r.customerNama ?? '-',
        bankNama: r.bankNama ?? '-',
      })),
      balances,
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'termin-penagihan-owner',
    action: 'create',
    schema: createDpSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const [contract] = await tdb
        .select()
        .from(ownerContracts)
        .where(and(eq(ownerContracts.id, input.contractId), isNull(ownerContracts.deletedAt)))
        .limit(1)
      if (!contract) throw new BusinessRuleError('Kontrak owner tidak ditemukan.')

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const tgl = input.tanggalTerima ? new Date(input.tanggalTerima) : new Date()
      const nomor = await nextDocumentNumber(client, {
        docType: 'owner_dp',
        defaultPrefix: 'UM-OWN',
        companyCode: profile?.companyCode ?? 'KRV',
        date: tgl,
      })

      const [created] = await tdb
        .insert(ownerDownPayments)
        .values({
          nomor,
          contractId: contract.id,
          projectId: contract.projectId,
          customerId: contract.customerId,
          tanggalTerima: tgl,
          nilaiUangMuka: normalizeMoney(input.nilaiUangMuka),
          nilaiTerpakai: '0.00',
          cashBankAccountId: input.cashBankAccountId ?? null,
          status: 'draft',
          catatan: input.catatan ?? null,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      let finalStatus = created.status
      if (input.submitImmediately) {
        const approval = await submitForApproval(tdb, {
          docType: 'OWNER_DOWN_PAYMENT',
          entityId: created.id,
          docNumber: created.nomor,
          title: `Uang Muka Owner ${created.nomor}`,
          amount: created.nilaiUangMuka,
          actorId: session.userId,
          actorEmail: session.email,
        })
        finalStatus = approval.status === 'disetujui' ? 'disetujui' : 'menunggu_approval'
        if (finalStatus === 'disetujui') {
          await finalizeOwnerDpApproval(tdb, client, created.id, session.userId)
          await processOutboxQueue(tdb, client, {
            mode: 'pending',
            actor: { userId: session.userId, email: session.email },
          })
        } else {
          await tdb
            .update(ownerDownPayments)
            .set({ status: finalStatus, updatedAt: new Date() })
            .where(eq(ownerDownPayments.id, created.id))
        }
      }

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'INSERT',
        tableName: 'owner_down_payments',
        recordId: created.id,
        newValues: { nomor: created.nomor, nilaiUangMuka: created.nilaiUangMuka, status: finalStatus },
      })

      return { statusCode: 201, data: { downPayment: { ...created, status: finalStatus } } }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = (await req.json()) as { action?: string }
  const requiredAction =
    rawBody?.action === 'approve' || rawBody?.action === 'reject' ? 'approve' : 'edit'

  return executeTenantMutation({
    moduleSlug: 'termin-penagihan-owner',
    action: requiredAction,
    schema: patchDpSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const [existing] = await tdb
        .select()
        .from(ownerDownPayments)
        .where(eq(ownerDownPayments.id, input.id))
        .limit(1)
      if (!existing) throw new BusinessRuleError('Uang muka owner tidak ditemukan.')

      if (input.action === 'submit') {
        const approval = await submitForApproval(tdb, {
          docType: 'OWNER_DOWN_PAYMENT',
          entityId: existing.id,
          docNumber: existing.nomor,
          title: `Uang Muka Owner ${existing.nomor}`,
          amount: existing.nilaiUangMuka,
          actorId: session.userId,
          actorEmail: session.email,
        })
        const nextStatus = approval.status === 'disetujui' ? 'disetujui' : 'menunggu_approval'
        if (nextStatus === 'disetujui') {
          await finalizeOwnerDpApproval(tdb, client, existing.id, session.userId)
          await processOutboxQueue(tdb, client, {
            mode: 'pending',
            actor: { userId: session.userId, email: session.email },
          })
        } else {
          await tdb
            .update(ownerDownPayments)
            .set({ status: nextStatus, updatedAt: new Date() })
            .where(eq(ownerDownPayments.id, existing.id))
        }
        return { data: { status: nextStatus } }
      }

      if (existing.createdBy === session.userId) {
        throw new BusinessRuleError('Segregation of duties: pembuat tidak boleh menyetujui sendiri.')
      }

      const [pendingReq] = await tdb
        .select()
        .from(approvalRequests)
        .where(
          and(
            eq(approvalRequests.docType, 'OWNER_DOWN_PAYMENT'),
            eq(approvalRequests.entityId, existing.id),
            eq(approvalRequests.status, 'menunggu'),
          ),
        )
        .limit(1)

      if (pendingReq) {
        const res = await processApprovalAction(tdb, {
          requestId: pendingReq.id,
          action: input.action === 'approve' ? 'setuju' : 'tolak',
          comment: input.comment,
          actorId: session.userId,
          actorEmail: session.email,
        })
        if (res.finalStatus === 'disetujui') {
          await finalizeOwnerDpApproval(tdb, client, existing.id, session.userId)
          await processOutboxQueue(tdb, client, {
            mode: 'pending',
            actor: { userId: session.userId, email: session.email },
          })
        }
      } else if (input.action === 'approve') {
        await finalizeOwnerDpApproval(tdb, client, existing.id, session.userId)
        await processOutboxQueue(tdb, client, {
          mode: 'pending',
          actor: { userId: session.userId, email: session.email },
        })
      } else {
        await tdb
          .update(ownerDownPayments)
          .set({ status: 'ditolak', updatedAt: new Date() })
          .where(eq(ownerDownPayments.id, existing.id))
      }

      return { data: { ok: true } }
    },
  })
}
