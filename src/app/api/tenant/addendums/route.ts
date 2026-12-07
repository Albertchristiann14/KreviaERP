import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  approvalRequests,
  ownerAddendums,
  ownerContracts,
  projects,
  subconAddendumItems,
  subconAddendums,
  subconContractItems,
  subconContracts,
  tenantProfiles,
  variationOrders,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { processApprovalAction, submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { addMoney, mulQtyMoney, normalizeMoney, normalizeQty } from '@/lib/decimal'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'
import { applyApprovedOwnerAddendum, applyApprovedSubconAddendum } from '@/lib/vo-calc'

const createAddendumSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('owner'),
    contractId: z.string().uuid('Kontrak owner wajib dipilih.'),
    voId: z.string().uuid('VO disetujui owner wajib dipilih.'),
    catatan: z.string().trim().optional(),
    submitImmediately: z.boolean().default(true),
  }),
  z.object({
    kind: z.literal('subcon'),
    contractId: z.string().uuid('Kontrak subkon wajib dipilih.'),
    voId: z.string().uuid().nullable().optional(),
    tambahanHari: z.coerce.number().int().min(-365).max(730).default(0),
    alasan: z.string().trim().min(3, 'Alasan addendum subkon wajib diisi.'),
    submitImmediately: z.boolean().default(true),
    items: z
      .array(
        z.object({
          contractItemId: z.string().uuid().nullable().optional(),
          uraian: z.string().trim().min(2),
          volumePerubahan: z.coerce.number(),
          hargaSatuan: z.coerce.number().min(0),
        }),
      )
      .min(1),
  }),
])

const patchAddendumSchema = z.object({
  kind: z.enum(['owner', 'subcon']),
  id: z.string().uuid(),
  action: z.enum(['approve', 'reject']),
  comment: z.string().trim().optional(),
})

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'variation-order-addendum', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const ownerAdds = await tdb
      .select({
        addendum: ownerAddendums,
        contractNomor: ownerContracts.nomor,
        projectNama: projects.nama,
        voNomor: variationOrders.nomor,
      })
      .from(ownerAddendums)
      .leftJoin(ownerContracts, eq(ownerAddendums.contractId, ownerContracts.id))
      .leftJoin(projects, eq(ownerAddendums.projectId, projects.id))
      .leftJoin(variationOrders, eq(ownerAddendums.voId, variationOrders.id))
      .orderBy(desc(ownerAddendums.createdAt))

    const subconAdds = await tdb
      .select({
        addendum: subconAddendums,
        contractNomor: subconContracts.nomor,
        projectNama: projects.nama,
      })
      .from(subconAddendums)
      .leftJoin(subconContracts, eq(subconAddendums.contractId, subconContracts.id))
      .leftJoin(projects, eq(subconAddendums.projectId, projects.id))
      .orderBy(desc(subconAddendums.createdAt))

    const approvedVos = await tdb
      .select()
      .from(variationOrders)
      .where(and(eq(variationOrders.status, 'disetujui_owner'), isNull(variationOrders.deletedAt)))

    const subconList = await tdb
      .select({
        id: subconContracts.id,
        nomor: subconContracts.nomor,
        judul: subconContracts.judul,
      })
      .from(subconContracts)
      .where(isNull(subconContracts.deletedAt))

    const subconItemsList = await tdb.select().from(subconContractItems)

    return {
      ownerAddendums: ownerAdds.map((a) => ({
        ...a.addendum,
        contractNomor: a.contractNomor ?? '-',
        projectNama: a.projectNama ?? '-',
        voNomor: a.voNomor ?? '-',
      })),
      subconAddendums: subconAdds.map((a) => ({
        ...a.addendum,
        contractNomor: a.contractNomor ?? '-',
        projectNama: a.projectNama ?? '-',
      })),
      approvedVos,
      subconContracts: subconList,
      subconContractItems: subconItemsList,
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'variation-order-addendum',
    action: 'create',
    schema: createAddendumSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)

      if (input.kind === 'owner') {
        const [contract] = await tdb
          .select()
          .from(ownerContracts)
          .where(and(eq(ownerContracts.id, input.contractId), isNull(ownerContracts.deletedAt)))
          .limit(1)
        if (!contract) throw new BusinessRuleError('Kontrak owner tidak ditemukan.')

        const [vo] = await tdb
          .select()
          .from(variationOrders)
          .where(and(eq(variationOrders.id, input.voId), isNull(variationOrders.deletedAt)))
          .limit(1)
        if (!vo || vo.status !== 'disetujui_owner') {
          throw new BusinessRuleError('Addendum owner hanya dapat diterbitkan dari VO yang disetujui Owner.')
        }

        const existingCount = await tdb
          .select({ id: ownerAddendums.id })
          .from(ownerAddendums)
          .where(eq(ownerAddendums.contractId, contract.id))

        const nilaiPerubahan = vo.nilaiDisepakati ?? vo.deltaNilaiOwner
        const newEffective = addMoney(contract.nilaiKontrakEfektif, nilaiPerubahan)
        const newEnd = new Date(contract.tanggalSelesai.getTime() + vo.dampakWaktuHari * 86400000)

        const nomor = await nextDocumentNumber(client, {
          docType: 'owner_addendum',
          defaultPrefix: 'ADD-OWN',
          companyCode: profile?.companyCode ?? 'KRV',
        })

        const [created] = await tdb
          .insert(ownerAddendums)
          .values({
            nomor,
            contractId: contract.id,
            projectId: contract.projectId,
            voId: vo.id,
            addendumKe: existingCount.length + 1,
            nilaiPerubahan,
            nilaiKontrakEfektifBaru: newEffective,
            tambahanHari: vo.dampakWaktuHari,
            tanggalSelesaiBaru: newEnd,
            catatan: input.catatan ?? null,
            status: 'draft',
            createdBy: session.userId,
            updatedBy: session.userId,
          })
          .returning()

        let finalStatus = created.status
        if (input.submitImmediately) {
          const approval = await submitForApproval(tdb, {
            docType: 'OWNER_ADDENDUM',
            entityId: created.id,
            docNumber: created.nomor,
            title: `Addendum Kontrak Owner ${created.nomor}`,
            amount: String(Math.abs(Number(nilaiPerubahan))),
            actorId: session.userId,
            actorEmail: session.email,
          })
          finalStatus = approval.status === 'disetujui' ? 'disetujui' : 'menunggu_approval'
          if (finalStatus === 'disetujui') {
            await applyApprovedOwnerAddendum(tdb, created.id, session.userId)
          } else {
            await tdb
              .update(ownerAddendums)
              .set({ status: finalStatus })
              .where(eq(ownerAddendums.id, created.id))
          }
        }

        await recordAuditTrail(tdb, {
          actorId: session.userId,
          actorEmail: session.email,
          action: 'INSERT',
          tableName: 'owner_addendums',
          recordId: created.id,
          newValues: { nomor: created.nomor, status: finalStatus },
        })

        return { statusCode: 201, data: { addendum: { ...created, status: finalStatus } } }
      }

      // subcon addendum
      const [subContract] = await tdb
        .select()
        .from(subconContracts)
        .where(and(eq(subconContracts.id, input.contractId), isNull(subconContracts.deletedAt)))
        .limit(1)
      if (!subContract) throw new BusinessRuleError('Kontrak subkon tidak ditemukan.')

      let nilaiPerubahan = '0.00'
      const itemRows = input.items.map((it) => {
        const sub = mulQtyMoney(it.volumePerubahan, it.hargaSatuan)
        nilaiPerubahan = addMoney(nilaiPerubahan, sub)
        return {
          contractItemId: it.contractItemId ?? null,
          uraian: it.uraian,
          volumePerubahan: normalizeQty(it.volumePerubahan),
          hargaSatuan: normalizeMoney(it.hargaSatuan),
          subtotalPerubahan: sub,
        }
      })

      const existingCount = await tdb
        .select({ id: subconAddendums.id })
        .from(subconAddendums)
        .where(eq(subconAddendums.contractId, subContract.id))

      const newEffective = addMoney(subContract.nilaiKontrakEfektif, nilaiPerubahan)
      const newEnd = new Date(
        subContract.tanggalSelesai.getTime() + input.tambahanHari * 86400000,
      )

      const nomor = await nextDocumentNumber(client, {
        docType: 'subcon_addendum',
        defaultPrefix: 'ADD-SUB',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [created] = await tdb
        .insert(subconAddendums)
        .values({
          nomor,
          contractId: subContract.id,
          projectId: subContract.projectId,
          voId: input.voId ?? null,
          addendumKe: existingCount.length + 1,
          nilaiPerubahan,
          nilaiKontrakEfektifBaru: newEffective,
          tambahanHari: input.tambahanHari,
          tanggalSelesaiBaru: newEnd,
          alasan: input.alasan,
          status: 'draft',
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      await tdb
        .insert(subconAddendumItems)
        .values(itemRows.map((ir) => ({ addendumId: created.id, ...ir })))

      let finalStatus = created.status
      if (input.submitImmediately) {
        const approval = await submitForApproval(tdb, {
          docType: 'SUBCON_ADDENDUM',
          entityId: created.id,
          docNumber: created.nomor,
          title: `Addendum Kontrak Subkon ${created.nomor}`,
          amount: String(Math.abs(Number(nilaiPerubahan))),
          actorId: session.userId,
          actorEmail: session.email,
        })
        finalStatus = approval.status === 'disetujui' ? 'disetujui' : 'menunggu_approval'
        if (finalStatus === 'disetujui') {
          await applyApprovedSubconAddendum(tdb, created.id, session.userId)
        } else {
          await tdb
            .update(subconAddendums)
            .set({ status: finalStatus })
            .where(eq(subconAddendums.id, created.id))
        }
      }

      return { statusCode: 201, data: { addendum: { ...created, status: finalStatus } } }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'variation-order-addendum',
    action: 'approve',
    schema: patchAddendumSchema,
    rawBody,
    handler: async ({ session, input, tdb }) => {
      const docType = input.kind === 'owner' ? 'OWNER_ADDENDUM' : 'SUBCON_ADDENDUM'
      const [pendingReq] = await tdb
        .select()
        .from(approvalRequests)
        .where(
          and(
            eq(approvalRequests.docType, docType),
            eq(approvalRequests.entityId, input.id),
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
          if (input.kind === 'owner') {
            await applyApprovedOwnerAddendum(tdb, input.id, session.userId)
          } else {
            await applyApprovedSubconAddendum(tdb, input.id, session.userId)
          }
        }
      } else if (input.action === 'approve') {
        if (input.kind === 'owner') {
          await applyApprovedOwnerAddendum(tdb, input.id, session.userId)
        } else {
          await applyApprovedSubconAddendum(tdb, input.id, session.userId)
        }
      }

      return { data: { ok: true } }
    },
  })
}
