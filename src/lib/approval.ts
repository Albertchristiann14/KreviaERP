import { and, asc, eq, gte, lte } from 'drizzle-orm'
import type { TenantDb } from '@/db/tenant-context'
import {
  approvalActions,
  approvalDelegations,
  approvalFlows,
  approvalFlowSteps,
  approvalRequests,
  apPayments,
  budgetExceptions,
  cashAdvances,
  cashBankTransactions,
  equipmentPeriodicCharges,
  journalEntries,
  materialRequests,
  nonPoPurchases,
  ownerAddendums,
  ownerBaps,
  ownerContracts,
  ownerDownPayments,
  ownerProgressBillings,
  ownerRetentionReleases,
  projectHandovers,
  purchaseOrders,
  purchaseRequests,
  reimbursements,
  revenueRecognitions,
  stockOpnames,
  subconAddendums,
  subconContracts,
  subconOpnames,
  subconPaymentCertificates,
  subconPenalties,
  subconRetentionReleases,
  tenantNotifications,
  tenantUserRoles,
  variationOrders,
  vendorInvoices,
} from '@/db/tenant/schema'
import { recordAuditTrail } from './audit-trail'
import { toNumber } from './decimal'
import { BusinessRuleError } from './mutate'
import { getProcurementConfig } from './vendor-calc'

export interface FlowStepDef {
  id: string
  stepOrder: number
  approverType: string
  roleId: number | null
  userId: string | null
  minAmount: string
  maxAmount: string | null
}

/**
 * Menentukan langkah approval yang berlaku berdasarkan nominal dokumen.
 * Fungsi murni agar mudah diuji secara unit.
 */
export function resolveMatchingSteps(steps: FlowStepDef[], amount: string | number): FlowStepDef[] {
  const numAmount = toNumber(amount)
  return [...steps]
    .sort((a, b) => a.stepOrder - b.stepOrder)
    .filter((s) => {
      const min = toNumber(s.minAmount)
      const max = s.maxAmount !== null ? toNumber(s.maxAmount) : Infinity
      return numAmount >= min && numAmount <= max
    })
}

export async function submitForApproval(
  tdb: TenantDb,
  input: {
    docType: string
    entityId: string
    docNumber: string
    title: string
    amount: string
    actorId: string
    actorEmail: string
  },
): Promise<{ status: 'menunggu' | 'disetujui'; requestId: string | null }> {
  const [flow] = await tdb
    .select()
    .from(approvalFlows)
    .where(and(eq(approvalFlows.docType, input.docType), eq(approvalFlows.isActive, true)))
    .limit(1)

  if (!flow) {
    // Jika belum ada alur approval aktif untuk jenis dokumen ini, langsung disetujui
    return { status: 'disetujui', requestId: null }
  }

  const rawSteps = await tdb
    .select()
    .from(approvalFlowSteps)
    .where(eq(approvalFlowSteps.flowId, flow.id))
    .orderBy(asc(approvalFlowSteps.stepOrder))

  const matching = resolveMatchingSteps(rawSteps, input.amount)
  if (matching.length === 0) {
    return { status: 'disetujui', requestId: null }
  }

  const [created] = await tdb
    .insert(approvalRequests)
    .values({
      flowId: flow.id,
      docType: input.docType,
      entityId: input.entityId,
      docNumber: input.docNumber,
      title: input.title,
      amount: input.amount,
      currentStep: matching[0].stepOrder,
      status: 'menunggu',
      requestedBy: input.actorId,
    })
    .returning()

  await tdb.insert(tenantNotifications).values({
    judul: `Approval baru: ${input.docNumber}`,
    pesan: `${input.title} menunggu persetujuan Anda.`,
    tautan: '/module/workflow-approval/pusat-persetujuan',
  })

  await recordAuditTrail(tdb, {
    tableName: 'approval_requests',
    recordId: created.id,
    action: 'SUBMIT',
    actorId: input.actorId,
    actorEmail: input.actorEmail,
    newValues: { docNumber: input.docNumber, amount: input.amount, step: matching[0].stepOrder },
  })

  return { status: 'menunggu', requestId: created.id }
}

export async function processApprovalAction(
  tdb: TenantDb,
  input: {
    requestId: string
    actorId: string
    actorEmail: string
    action: 'setuju' | 'tolak' | 'kembalikan'
    comment?: string
  },
): Promise<{
  request: typeof approvalRequests.$inferSelect
  finalStatus: 'menunggu' | 'disetujui' | 'ditolak' | 'dikembalikan'
}> {
  const [req] = await tdb
    .select()
    .from(approvalRequests)
    .where(eq(approvalRequests.id, input.requestId))
    .limit(1)

  if (!req) {
    throw new BusinessRuleError('Permintaan approval tidak ditemukan.')
  }
  if (req.status !== 'menunggu') {
    throw new BusinessRuleError('Permintaan approval ini sudah diproses.')
  }

  if (input.action === 'setuju' && req.requestedBy === input.actorId) {
    const procCfg = await getProcurementConfig(tdb)
    if (procCfg.segregationOfDuties) {
      throw new BusinessRuleError(
        'Segregation of Duties: Pembuat/pengaju dokumen tidak boleh menyetujui dokumennya sendiri.'
      )
    }
  }

  // Cek otorisasi step saat ini (user langsung, role user, atau delegasi aktif)
  if (req.flowId) {
    const steps = await tdb
      .select()
      .from(approvalFlowSteps)
      .where(eq(approvalFlowSteps.flowId, req.flowId))
      .orderBy(asc(approvalFlowSteps.stepOrder))

    const matching = resolveMatchingSteps(steps, req.amount)
    const currentStepDef = matching.find((s) => s.stepOrder === req.currentStep)

    if (currentStepDef) {
      const userRoles = await tdb
        .select({ roleId: tenantUserRoles.roleId })
        .from(tenantUserRoles)
        .where(eq(tenantUserRoles.userId, input.actorId))
      const actorRoleIds = new Set(userRoles.map((r) => r.roleId))

      const now = new Date()
      const activeDelegations = await tdb
        .select()
        .from(approvalDelegations)
        .where(
          and(
            eq(approvalDelegations.delegateId, input.actorId),
            eq(approvalDelegations.isActive, true),
            lte(approvalDelegations.startDate, now),
            gte(approvalDelegations.endDate, now),
          ),
        )
      const delegatorIds = new Set(activeDelegations.map((d) => d.delegatorId))

      const isAuthorized =
        (currentStepDef.approverType === 'user' &&
          currentStepDef.userId !== null &&
          (currentStepDef.userId === input.actorId || delegatorIds.has(currentStepDef.userId))) ||
        (currentStepDef.approverType === 'role' &&
          currentStepDef.roleId !== null &&
          actorRoleIds.has(currentStepDef.roleId))

      if (!isAuthorized) {
        throw new BusinessRuleError('Anda bukan approver untuk tahap persetujuan saat ini.')
      }
    }
  }

  await tdb.insert(approvalActions).values({
    requestId: req.id,
    stepOrder: req.currentStep,
    actorId: input.actorId,
    actorEmail: input.actorEmail,
    action: input.action,
    comment: input.comment?.trim() || null,
  })

  let nextStatus: 'menunggu' | 'disetujui' | 'ditolak' | 'dikembalikan' = 'menunggu'
  let nextStep = req.currentStep
  let completedAt: Date | null = null

  if (input.action === 'tolak') {
    nextStatus = 'ditolak'
    completedAt = new Date()
  } else if (input.action === 'kembalikan') {
    nextStatus = 'dikembalikan'
    completedAt = new Date()
  } else {
    // Setuju: cari step berikutnya
    const steps = req.flowId
      ? resolveMatchingSteps(
          await tdb
            .select()
            .from(approvalFlowSteps)
            .where(eq(approvalFlowSteps.flowId, req.flowId))
            .orderBy(asc(approvalFlowSteps.stepOrder)),
          req.amount,
        )
      : []

    const currentIdx = steps.findIndex((s) => s.stepOrder === req.currentStep)
    if (currentIdx >= 0 && currentIdx + 1 < steps.length) {
      nextStep = steps[currentIdx + 1].stepOrder
      nextStatus = 'menunggu'
    } else {
      nextStatus = 'disetujui'
      completedAt = new Date()
    }
  }

  const [updated] = await tdb
    .update(approvalRequests)
    .set({
      status: nextStatus,
      currentStep: nextStep,
      completedAt,
    })
    .where(eq(approvalRequests.id, req.id))
    .returning()

  // Sinkronkan status dokumen sumber saat keputusan final tercapai
  if (nextStatus !== 'menunggu') {
    const docTypeUpper = req.docType.toUpperCase()
    if (docTypeUpper === 'MR') {
      await tdb
        .update(materialRequests)
        .set({ status: nextStatus, updatedAt: new Date() })
        .where(eq(materialRequests.id, req.entityId))
    } else if (docTypeUpper === 'PR') {
      await tdb
        .update(purchaseRequests)
        .set({
          status: nextStatus,
          lockedAt: nextStatus === 'disetujui' ? new Date() : null,
          updatedAt: new Date(),
        })
        .where(eq(purchaseRequests.id, req.entityId))
    } else if (docTypeUpper === 'BUDGET_EXCEPTION') {
      await tdb
        .update(budgetExceptions)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : 'ditolak',
          updatedAt: new Date(),
        })
        .where(eq(budgetExceptions.id, req.entityId))
    } else if (docTypeUpper === 'PO' || docTypeUpper === 'PO_REVISION') {
      await tdb
        .update(purchaseOrders)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : nextStatus === 'ditolak' ? 'dibatalkan' : 'draft',
          lockedAt: nextStatus === 'disetujui' ? new Date() : null,
          updatedAt: new Date(),
        })
        .where(eq(purchaseOrders.id, req.entityId))
    } else if (docTypeUpper === 'NON_PO') {
      await tdb
        .update(nonPoPurchases)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : 'ditolak',
          updatedAt: new Date(),
        })
        .where(eq(nonPoPurchases.id, req.entityId))
    } else if (docTypeUpper === 'OPNAME') {
      await tdb
        .update(stockOpnames)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : 'draft',
        })
        .where(eq(stockOpnames.id, req.entityId))
    } else if (docTypeUpper === 'JOURNAL_MANUAL') {
      await tdb
        .update(journalEntries)
        .set({
          status: nextStatus === 'disetujui' ? 'posted' : 'draft',
          postedAt: nextStatus === 'disetujui' ? new Date() : null,
          postedBy: nextStatus === 'disetujui' ? input.actorId : null,
          updatedAt: new Date(),
        })
        .where(eq(journalEntries.id, req.entityId))
    } else if (docTypeUpper === 'INVOICE_VENDOR') {
      await tdb
        .update(vendorInvoices)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : 'draft',
          updatedAt: new Date(),
        })
        .where(eq(vendorInvoices.id, req.entityId))
    } else if (docTypeUpper === 'AP_PAYMENT') {
      await tdb
        .update(apPayments)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : 'ditolak',
        })
        .where(eq(apPayments.id, req.entityId))
    } else if (docTypeUpper === 'CASH_BANK_TX') {
      await tdb
        .update(cashBankTransactions)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : 'ditolak',
        })
        .where(eq(cashBankTransactions.id, req.entityId))
    } else if (docTypeUpper === 'CASH_ADVANCE') {
      await tdb
        .update(cashAdvances)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : 'ditolak',
        })
        .where(eq(cashAdvances.id, req.entityId))
    } else if (docTypeUpper === 'REIMBURSEMENT') {
      await tdb
        .update(reimbursements)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : 'ditolak',
        })
        .where(eq(reimbursements.id, req.entityId))
    } else if (docTypeUpper === 'REVENUE_RECOGNITION') {
      await tdb
        .update(revenueRecognitions)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : 'ditolak',
        })
        .where(eq(revenueRecognitions.id, req.entityId))
    } else if (docTypeUpper === 'SUBCON_CONTRACT') {
      await tdb
        .update(subconContracts)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : nextStatus === 'ditolak' ? 'ditolak' : 'draft',
          lockedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedBy: nextStatus === 'disetujui' ? input.actorId : null,
          updatedAt: new Date(),
        })
        .where(eq(subconContracts.id, req.entityId))
    } else if (docTypeUpper === 'SUBCON_OPNAME') {
      await tdb
        .update(subconOpnames)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : nextStatus === 'ditolak' ? 'ditolak' : 'draft',
          lockedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedBy: nextStatus === 'disetujui' ? input.actorId : null,
          updatedAt: new Date(),
        })
        .where(eq(subconOpnames.id, req.entityId))
    } else if (docTypeUpper === 'SUBCON_TERMIN') {
      await tdb
        .update(subconPaymentCertificates)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : nextStatus === 'ditolak' ? 'ditolak' : 'draft',
          lockedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedBy: nextStatus === 'disetujui' ? input.actorId : null,
          updatedAt: new Date(),
        })
        .where(eq(subconPaymentCertificates.id, req.entityId))
    } else if (docTypeUpper === 'SUBCON_RETENTION_RELEASE') {
      await tdb
        .update(subconRetentionReleases)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : nextStatus === 'ditolak' ? 'ditolak' : 'draft',
          lockedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedBy: nextStatus === 'disetujui' ? input.actorId : null,
          updatedAt: new Date(),
        })
        .where(eq(subconRetentionReleases.id, req.entityId))
    } else if (docTypeUpper === 'SUBCON_PENALTY') {
      await tdb
        .update(subconPenalties)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : nextStatus === 'ditolak' ? 'ditolak' : 'draft',
          approvedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedBy: nextStatus === 'disetujui' ? input.actorId : null,
          updatedAt: new Date(),
        })
        .where(eq(subconPenalties.id, req.entityId))
    } else if (docTypeUpper === 'OWNER_CONTRACT') {
      await tdb
        .update(ownerContracts)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : nextStatus === 'ditolak' ? 'ditolak' : 'draft',
          lockedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedBy: nextStatus === 'disetujui' ? input.actorId : null,
          updatedAt: new Date(),
        })
        .where(eq(ownerContracts.id, req.entityId))
    } else if (docTypeUpper === 'OWNER_DOWN_PAYMENT') {
      await tdb
        .update(ownerDownPayments)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : nextStatus === 'ditolak' ? 'ditolak' : 'draft',
          lockedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedBy: nextStatus === 'disetujui' ? input.actorId : null,
          updatedAt: new Date(),
        })
        .where(eq(ownerDownPayments.id, req.entityId))
    } else if (docTypeUpper === 'OWNER_BAP') {
      await tdb
        .update(ownerBaps)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : nextStatus === 'ditolak' ? 'ditolak' : 'draft',
          lockedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedBy: nextStatus === 'disetujui' ? input.actorId : null,
          updatedAt: new Date(),
        })
        .where(eq(ownerBaps.id, req.entityId))
    } else if (docTypeUpper === 'OWNER_BILLING') {
      await tdb
        .update(ownerProgressBillings)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : nextStatus === 'ditolak' ? 'ditolak' : 'draft',
          lockedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedBy: nextStatus === 'disetujui' ? input.actorId : null,
          updatedAt: new Date(),
        })
        .where(eq(ownerProgressBillings.id, req.entityId))
    } else if (docTypeUpper === 'OWNER_RETENTION_RELEASE') {
      await tdb
        .update(ownerRetentionReleases)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : nextStatus === 'ditolak' ? 'ditolak' : 'draft',
          lockedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedBy: nextStatus === 'disetujui' ? input.actorId : null,
          updatedAt: new Date(),
        })
        .where(eq(ownerRetentionReleases.id, req.entityId))
    } else if (docTypeUpper === 'PROJECT_HANDOVER') {
      await tdb
        .update(projectHandovers)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : nextStatus === 'ditolak' ? 'ditolak' : 'draft',
          lockedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedBy: nextStatus === 'disetujui' ? input.actorId : null,
          updatedAt: new Date(),
        })
        .where(eq(projectHandovers.id, req.entityId))
    } else if (docTypeUpper === 'VARIATION_ORDER') {
      await tdb
        .update(variationOrders)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui_internal' : 'draft',
          approvedInternalAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedInternalBy: nextStatus === 'disetujui' ? input.actorId : null,
          updatedAt: new Date(),
        })
        .where(eq(variationOrders.id, req.entityId))
    } else if (docTypeUpper === 'OWNER_ADDENDUM') {
      await tdb
        .update(ownerAddendums)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : nextStatus === 'ditolak' ? 'ditolak' : 'draft',
          lockedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedBy: nextStatus === 'disetujui' ? input.actorId : null,
          updatedAt: new Date(),
        })
        .where(eq(ownerAddendums.id, req.entityId))
    } else if (docTypeUpper === 'SUBCON_ADDENDUM') {
      await tdb
        .update(subconAddendums)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : nextStatus === 'ditolak' ? 'ditolak' : 'draft',
          lockedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedAt: nextStatus === 'disetujui' ? new Date() : null,
          approvedBy: nextStatus === 'disetujui' ? input.actorId : null,
          updatedAt: new Date(),
        })
        .where(eq(subconAddendums.id, req.entityId))
    } else if (docTypeUpper === 'EQUIPMENT_CHARGE') {
      await tdb
        .update(equipmentPeriodicCharges)
        .set({
          status: nextStatus === 'disetujui' ? 'disetujui' : nextStatus === 'ditolak' ? 'ditolak' : 'draft',
        })
        .where(eq(equipmentPeriodicCharges.id, req.entityId))
    }
  }

  await tdb.insert(tenantNotifications).values({
    userId: req.requestedBy,
    judul: `Dokumen ${req.docNumber}: ${nextStatus.toUpperCase()}`,
    pesan: `${input.actorEmail} memberikan aksi "${input.action}"${input.comment ? `: ${input.comment}` : '.'}`,
    tautan: '/module/workflow-approval/pusat-persetujuan',
  })

  await recordAuditTrail(tdb, {
    tableName: 'approval_requests',
    recordId: req.id,
    action:
      input.action === 'setuju' ? 'APPROVE' : input.action === 'tolak' ? 'REJECT' : 'RETURN',
    actorId: input.actorId,
    actorEmail: input.actorEmail,
    oldValues: { status: req.status, currentStep: req.currentStep },
    newValues: { status: nextStatus, currentStep: nextStep, comment: input.comment ?? null },
  })

  return { request: updated, finalStatus: nextStatus }
}
