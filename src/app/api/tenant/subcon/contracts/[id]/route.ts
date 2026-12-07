import { NextRequest, NextResponse } from 'next/server'
import { and, asc, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  approvalRequests,
  budgetExceptions,
  contractGuarantees,
  masterTaxes,
  masterVendors,
  projects,
  subconContractItems,
  subconContracts,
  tenantProfiles,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { processApprovalAction, submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { toNumber } from '@/lib/decimal'
import { BusinessRuleError, OptimisticLockError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import {
  calculateSubconContractTotals,
  classifyGuaranteeAlert,
  evaluateSubconContractBudget,
} from '@/lib/subcon-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'

const patchContractSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('update'),
    version: z.number().int().positive(),
    judul: z.string().trim().min(3),
    ruangLingkup: z.string().trim().default(''),
    jenisKontrak: z.enum(['unit_price', 'lump_sum']),
    tanggalMulai: z.string().datetime(),
    tanggalSelesai: z.string().datetime(),
    uangMukaPct: z.coerce.number().min(0).max(50),
    retensiPct: z.coerce.number().min(0).max(20),
    masaPemeliharaanHari: z.coerce.number().int().min(0).max(730),
    dendaPerHariPct: z.coerce.number().min(0).max(5),
    dendaMaxPct: z.coerce.number().min(0).max(20),
    ppnTaxId: z.string().uuid().nullable().optional(),
    pphTaxId: z.string().uuid().nullable().optional(),
    terminPembayaranDesc: z.string().trim().default(''),
    catatan: z.string().trim().optional(),
    items: z
      .array(
        z.object({
          rabItemId: z.string().uuid().nullable().optional(),
          wbsItemId: z.string().uuid().nullable().optional(),
          kode: z.string().trim().default(''),
          uraian: z.string().trim().min(2),
          satuan: z.string().trim().min(1).default('ls'),
          volumeAwal: z.coerce.number().positive(),
          hargaSatuan: z.coerce.number().min(0),
        }),
      )
      .min(1),
  }),
  z.object({
    action: z.literal('submit'),
    version: z.number().int().positive(),
  }),
  z.object({
    action: z.literal('approve'),
    comment: z.string().trim().optional(),
  }),
  z.object({
    action: z.literal('reject'),
    comment: z.string().trim().min(3, 'Alasan penolakan minimal 3 karakter.'),
  }),
  z.object({
    action: z.literal('activate'),
  }),
  z.object({
    action: z.literal('cancel'),
    reason: z.string().trim().min(3),
  }),
  z.object({
    action: z.literal('request_budget_exception'),
    alasan: z.string().trim().min(5, 'Alasan pengecualian budget wajib diisi.'),
  }),
])

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  try {
    await assertModuleAccess(tenant.id, 'subkontraktor-opname', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const { id } = await context.params

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [row] = await tdb
      .select({
        contract: subconContracts,
        projectNama: projects.nama,
        projectKode: projects.kode,
        vendorNama: masterVendors.nama,
        vendorKode: masterVendors.kode,
      })
      .from(subconContracts)
      .leftJoin(projects, eq(subconContracts.projectId, projects.id))
      .leftJoin(masterVendors, eq(subconContracts.vendorId, masterVendors.id))
      .where(and(eq(subconContracts.id, id), isNull(subconContracts.deletedAt)))
      .limit(1)

    if (!row) return null

    const items = await tdb
      .select()
      .from(subconContractItems)
      .where(eq(subconContractItems.contractId, id))
      .orderBy(asc(subconContractItems.sortOrder))

    const guarantees = await tdb
      .select()
      .from(contractGuarantees)
      .where(
        and(eq(contractGuarantees.contractType, 'subcon'), eq(contractGuarantees.contractId, id)),
      )

    const budgetEval = await evaluateSubconContractBudget(tdb, {
      projectId: row.contract.projectId,
      contractId: id,
      items: items.map((i) => ({
        rabItemId: i.rabItemId,
        uraian: i.uraian,
        subtotal: i.subtotalEfektif,
      })),
    })

    const [approvalRequest] = await tdb
      .select()
      .from(approvalRequests)
      .where(
        and(
          eq(approvalRequests.docType, 'SUBCON_CONTRACT'),
          eq(approvalRequests.entityId, id),
        ),
      )
      .limit(1)

    const now = new Date()
    return {
      contract: {
        ...row.contract,
        projectNama: row.projectNama ?? '-',
        projectKode: row.projectKode ?? '-',
        vendorNama: row.vendorNama ?? '-',
        vendorKode: row.vendorKode ?? '-',
      },
      items,
      guarantees: guarantees.map((g) => ({
        ...g,
        ...classifyGuaranteeAlert(g.berlakuSampai, g.status, now),
      })),
      budgetEvaluation: budgetEval,
      approvalRequest: approvalRequest ?? null,
    }
  })

  if (!data) {
    return NextResponse.json({ message: 'Kontrak subkon tidak ditemukan.' }, { status: 404 })
  }

  return NextResponse.json(data)
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  const rawBody = (await req.json()) as { action?: string }
  const requiredAction =
    rawBody?.action === 'approve' || rawBody?.action === 'reject' ? 'approve' : 'edit'

  return executeTenantMutation({
    moduleSlug: 'subkontraktor-opname',
    action: requiredAction,
    schema: patchContractSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const [existing] = await tdb
        .select()
        .from(subconContracts)
        .where(and(eq(subconContracts.id, id), isNull(subconContracts.deletedAt)))
        .limit(1)

      if (!existing) {
        throw new BusinessRuleError('Kontrak subkon tidak ditemukan.')
      }

      if (input.action === 'update') {
        if (existing.lockedAt || !['draft', 'ditolak'].includes(existing.status)) {
          throw new BusinessRuleError(
            'Kontrak yang sudah disetujui/terkunci tidak dapat diedit langsung. Gunakan Addendum Subkon.',
          )
        }
        if (existing.version !== input.version) {
          throw new OptimisticLockError()
        }

        const start = new Date(input.tanggalMulai)
        const end = new Date(input.tanggalSelesai)
        if (end < start) {
          throw new BusinessRuleError('Tanggal selesai tidak boleh lebih awal dari tanggal mulai.')
        }

        const computed = calculateSubconContractTotals(input.items)

        let ppnRatePct = '0.0000'
        if (input.ppnTaxId) {
          const [tax] = await tdb
            .select()
            .from(masterTaxes)
            .where(and(eq(masterTaxes.id, input.ppnTaxId), isNull(masterTaxes.deletedAt)))
            .limit(1)
          if (!tax) throw new BusinessRuleError('Konfigurasi PPN tidak ditemukan.')
          ppnRatePct = tax.ratePercent
        }

        let pphRatePct = '0.0000'
        if (input.pphTaxId) {
          const [tax] = await tdb
            .select()
            .from(masterTaxes)
            .where(and(eq(masterTaxes.id, input.pphTaxId), isNull(masterTaxes.deletedAt)))
            .limit(1)
          if (!tax) throw new BusinessRuleError('Konfigurasi PPh tidak ditemukan.')
          pphRatePct = tax.ratePercent
        }

        const [updated] = await tdb
          .update(subconContracts)
          .set({
            judul: input.judul,
            ruangLingkup: input.ruangLingkup,
            jenisKontrak: input.jenisKontrak,
            tanggalMulai: start,
            tanggalSelesai: end,
            nilaiKontrakAwal: computed.nilaiKontrakAwal,
            nilaiKontrakEfektif: computed.nilaiKontrakAwal,
            uangMukaPct: toNumber(input.uangMukaPct).toFixed(4),
            retensiPct: toNumber(input.retensiPct).toFixed(4),
            masaPemeliharaanHari: input.masaPemeliharaanHari,
            dendaPerHariPct: toNumber(input.dendaPerHariPct).toFixed(4),
            dendaMaxPct: toNumber(input.dendaMaxPct).toFixed(4),
            ppnTaxId: input.ppnTaxId ?? null,
            ppnRatePct,
            pphTaxId: input.pphTaxId ?? null,
            pphRatePct,
            terminPembayaranDesc: input.terminPembayaranDesc,
            catatan: input.catatan ?? null,
            status: 'draft',
            version: existing.version + 1,
            updatedAt: new Date(),
            updatedBy: session.userId,
          })
          .where(
            and(eq(subconContracts.id, id), eq(subconContracts.version, input.version)),
          )
          .returning()

        if (!updated) throw new OptimisticLockError()

        await tdb.delete(subconContractItems).where(eq(subconContractItems.contractId, id))
        await tdb.insert(subconContractItems).values(
          computed.items.map((i) => ({
            contractId: id,
            rabItemId: i.rabItemId ?? null,
            wbsItemId: i.wbsItemId ?? null,
            kode: i.kode ?? '',
            uraian: i.uraian,
            satuan: i.satuan,
            volumeAwal: i.volumeAwalStr,
            volumeAddendum: '0.0000',
            volumeEfektif: i.volumeAwalStr,
            hargaSatuan: i.hargaSatuanStr,
            subtotalAwal: i.subtotalAwalStr,
            subtotalEfektif: i.subtotalAwalStr,
            sortOrder: i.sortOrder ?? 0,
          })),
        )

        await recordAuditTrail(tdb, {
          actorId: session.userId,
          actorEmail: session.email,
          action: 'UPDATE',
          tableName: 'subcon_contracts',
          recordId: id,
          newValues: { nomor: existing.nomor, nilaiKontrakAwal: computed.nilaiKontrakAwal },
        })

        return { data: { contract: updated } }
      }

      if (input.action === 'submit') {
        if (!['draft', 'ditolak'].includes(existing.status)) {
          throw new BusinessRuleError('Hanya kontrak berstatus draft/ditolak yang dapat diajukan.')
        }
        if (existing.version !== input.version) {
          throw new OptimisticLockError()
        }

        const items = await tdb
          .select()
          .from(subconContractItems)
          .where(eq(subconContractItems.contractId, id))

        const budgetEval = await evaluateSubconContractBudget(tdb, {
          projectId: existing.projectId,
          contractId: id,
          items: items.map((i) => ({
            rabItemId: i.rabItemId,
            uraian: i.uraian,
            subtotal: i.subtotalEfektif,
          })),
        })

        if (!budgetEval.allowed) {
          throw new BusinessRuleError(
            budgetEval.blockedReason ??
              'Nilai kontrak subkon melebihi sisa budget RAB. Ajukan Pengecualian Budget terlebih dahulu.',
          )
        }

        const approval = await submitForApproval(tdb, {
          docType: 'SUBCON_CONTRACT',
          entityId: id,
          docNumber: existing.nomor,
          title: `Kontrak Subkon ${existing.nomor} - ${existing.judul}`,
          amount: existing.nilaiKontrakEfektif,
          actorId: session.userId,
          actorEmail: session.email,
        })

        const nextStatus = approval.status === 'disetujui' ? 'disetujui' : 'menunggu_approval'
        const [updated] = await tdb
          .update(subconContracts)
          .set({
            status: nextStatus,
            lockedAt: nextStatus === 'disetujui' ? new Date() : null,
            approvedAt: nextStatus === 'disetujui' ? new Date() : null,
            approvedBy: nextStatus === 'disetujui' ? session.userId : null,
            version: existing.version + 1,
            updatedAt: new Date(),
            updatedBy: session.userId,
          })
          .where(eq(subconContracts.id, id))
          .returning()

        await recordAuditTrail(tdb, {
          actorId: session.userId,
          actorEmail: session.email,
          action: 'SUBMIT',
          tableName: 'subcon_contracts',
          recordId: id,
          newValues: { nomor: existing.nomor, status: nextStatus },
        })

        return { data: { contract: updated, budgetEvaluation: budgetEval } }
      }

      if (input.action === 'approve' || input.action === 'reject') {
        if (existing.status !== 'menunggu_approval') {
          throw new BusinessRuleError('Kontrak tidak dalam status menunggu approval.')
        }

        // Segregation of duties: pembuat kontrak tidak boleh menyetujui kontraknya sendiri
        if (existing.createdBy === session.userId) {
          throw new BusinessRuleError(
            'Segregation of duties: pembuat kontrak tidak boleh menyetujui/menolak kontraknya sendiri.',
          )
        }

        const [pendingReq] = await tdb
          .select()
          .from(approvalRequests)
          .where(
            and(
              eq(approvalRequests.docType, 'SUBCON_CONTRACT'),
              eq(approvalRequests.entityId, id),
              eq(approvalRequests.status, 'menunggu'),
            ),
          )
          .limit(1)

        if (pendingReq) {
          await processApprovalAction(tdb, {
            requestId: pendingReq.id,
            action: input.action === 'approve' ? 'setuju' : 'tolak',
            comment: input.comment,
            actorId: session.userId,
            actorEmail: session.email,
          })
        } else {
          const nextStatus = input.action === 'approve' ? 'disetujui' : 'ditolak'
          await tdb
            .update(subconContracts)
            .set({
              status: nextStatus,
              lockedAt: nextStatus === 'disetujui' ? new Date() : null,
              approvedAt: nextStatus === 'disetujui' ? new Date() : null,
              approvedBy: nextStatus === 'disetujui' ? session.userId : null,
              updatedAt: new Date(),
              updatedBy: session.userId,
            })
            .where(eq(subconContracts.id, id))
        }

        const [latest] = await tdb
          .select()
          .from(subconContracts)
          .where(eq(subconContracts.id, id))
          .limit(1)

        await recordAuditTrail(tdb, {
          actorId: session.userId,
          actorEmail: session.email,
          action: input.action === 'approve' ? 'APPROVE' : 'REJECT',
          tableName: 'subcon_contracts',
          recordId: id,
          newValues: { nomor: existing.nomor, status: latest?.status ?? null },
        })

        return { data: { contract: latest } }
      }

      if (input.action === 'activate') {
        if (existing.status !== 'disetujui') {
          throw new BusinessRuleError('Hanya kontrak disetujui yang dapat diaktifkan (berjalan).')
        }
        const [updated] = await tdb
          .update(subconContracts)
          .set({ status: 'berjalan', updatedAt: new Date(), updatedBy: session.userId })
          .where(eq(subconContracts.id, id))
          .returning()

        await recordAuditTrail(tdb, {
          actorId: session.userId,
          actorEmail: session.email,
          action: 'UPDATE',
          tableName: 'subcon_contracts',
          recordId: id,
          newValues: { nomor: existing.nomor, status: 'berjalan' },
        })

        return { data: { contract: updated } }
      }

      if (input.action === 'cancel') {
        if (['selesai', 'dibatalkan'].includes(existing.status)) {
          throw new BusinessRuleError('Kontrak sudah selesai atau dibatalkan.')
        }
        const [updated] = await tdb
          .update(subconContracts)
          .set({
            status: 'dibatalkan',
            catatan: input.reason,
            updatedAt: new Date(),
            updatedBy: session.userId,
          })
          .where(eq(subconContracts.id, id))
          .returning()

        await recordAuditTrail(tdb, {
          actorId: session.userId,
          actorEmail: session.email,
          action: 'UPDATE',
          tableName: 'subcon_contracts',
          recordId: id,
          newValues: { nomor: existing.nomor, status: 'dibatalkan', reason: input.reason },
        })

        return { data: { contract: updated } }
      }

      // request_budget_exception
      const items = await tdb
        .select()
        .from(subconContractItems)
        .where(eq(subconContractItems.contractId, id))
      const budgetEval = await evaluateSubconContractBudget(tdb, {
        projectId: existing.projectId,
        contractId: id,
        items: items.map((i) => ({
          rabItemId: i.rabItemId,
          uraian: i.uraian,
          subtotal: i.subtotalEfektif,
        })),
      })

      if (toNumber(budgetEval.totalExceedAmount) <= 0) {
        throw new BusinessRuleError('Tidak ada kelebihan budget yang perlu pengecualian.')
      }

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const exNomor = await nextDocumentNumber(client, {
        docType: 'budget_exception',
        defaultPrefix: 'BEX',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const firstExceeded = budgetEval.evaluations.find((e) => e.isExceeded)
      const [createdEx] = await tdb
        .insert(budgetExceptions)
        .values({
          nomor: exNomor,
          projectId: existing.projectId,
          rabItemId: firstExceeded ? firstExceeded.key : null,
          kategoriBiaya: 'subkon',
          refDocType: 'subcon_contract',
          refDocId: id,
          nominalKelebihan: budgetEval.totalExceedAmount,
          alasan: input.alasan,
          status: 'menunggu',
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      await submitForApproval(tdb, {
        docType: 'BUDGET_EXCEPTION',
        entityId: createdEx.id,
        docNumber: createdEx.nomor,
        title: `Pengecualian Budget Kontrak Subkon ${existing.nomor}`,
        amount: createdEx.nominalKelebihan,
        actorId: session.userId,
        actorEmail: session.email,
      })

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'INSERT',
        tableName: 'budget_exceptions',
        recordId: createdEx.id,
        newValues: { nomor: createdEx.nomor, refDocId: id, nominalKelebihan: createdEx.nominalKelebihan },
      })

      return { data: { budgetException: createdEx } }
    },
  })
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  return executeTenantMutation({
    moduleSlug: 'subkontraktor-opname',
    action: 'delete',
    schema: z.object({}).default({}),
    rawBody: {},
    handler: async ({ session, tdb }) => {
      const [existing] = await tdb
        .select()
        .from(subconContracts)
        .where(and(eq(subconContracts.id, id), isNull(subconContracts.deletedAt)))
        .limit(1)

      if (!existing) {
        throw new BusinessRuleError('Kontrak subkon tidak ditemukan.')
      }
      if (existing.status !== 'draft') {
        throw new BusinessRuleError('Hanya kontrak berstatus draft yang dapat dihapus.')
      }

      await tdb
        .update(subconContracts)
        .set({ deletedAt: new Date(), updatedAt: new Date(), updatedBy: session.userId })
        .where(eq(subconContracts.id, id))

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'DELETE',
        tableName: 'subcon_contracts',
        recordId: id,
        oldValues: { nomor: existing.nomor },
      })

      return { data: { deleted: true } }
    },
  })
}
