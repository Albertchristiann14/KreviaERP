import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  masterVendors,
  subconContracts,
  subconPenalties,
  tenantProfiles,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { normalizeMoney } from '@/lib/decimal'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { calculateSubconDelayPenalty } from '@/lib/subcon-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createPenaltySchema = z.object({
  contractId: z.string().uuid('Kontrak subkon wajib dipilih.'),
  tanggalRealisasi: z.string().datetime(),
  dendaFinalOverride: z.coerce.number().min(0).optional(),
  alasanPenyesuaian: z.string().trim().optional(),
})

const patchPenaltySchema = z.object({
  id: z.string().uuid(),
  action: z.enum(['approve', 'reject']),
})

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'subkontraktor-opname', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const rows = await tdb
      .select({
        penalty: subconPenalties,
        contractNomor: subconContracts.nomor,
        vendorNama: masterVendors.nama,
      })
      .from(subconPenalties)
      .leftJoin(subconContracts, eq(subconPenalties.contractId, subconContracts.id))
      .leftJoin(masterVendors, eq(subconPenalties.vendorId, masterVendors.id))
      .orderBy(desc(subconPenalties.createdAt))

    return {
      rows: rows.map((r) => ({
        ...r.penalty,
        contractNomor: r.contractNomor ?? '-',
        vendorNama: r.vendorNama ?? '-',
      })),
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'subkontraktor-opname',
    action: 'create',
    schema: createPenaltySchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const [contract] = await tdb
        .select()
        .from(subconContracts)
        .where(and(eq(subconContracts.id, input.contractId), isNull(subconContracts.deletedAt)))
        .limit(1)
      if (!contract) throw new BusinessRuleError('Kontrak subkon tidak ditemukan.')

      const realisasi = new Date(input.tanggalRealisasi)
      const calc = calculateSubconDelayPenalty({
        nilaiKontrakEfektif: contract.nilaiKontrakEfektif,
        tanggalRencanaSelesai: contract.tanggalSelesai,
        tanggalRealisasi: realisasi,
        dendaPerHariPct: contract.dendaPerHariPct,
        dendaMaxPct: contract.dendaMaxPct,
      })

      const isOverride = input.dendaFinalOverride !== undefined
      if (isOverride && (!input.alasanPenyesuaian || input.alasanPenyesuaian.length < 3)) {
        throw new BusinessRuleError('Penyesuaian manual denda wajib menyertakan alasan.')
      }

      const finalDenda = isOverride
        ? normalizeMoney(input.dendaFinalOverride ?? 0)
        : calc.dendaOtomatis

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const nomor = await nextDocumentNumber(client, {
        docType: 'subcon_penalty',
        defaultPrefix: 'DND-SUB',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [created] = await tdb
        .insert(subconPenalties)
        .values({
          nomor,
          contractId: contract.id,
          projectId: contract.projectId,
          vendorId: contract.vendorId,
          tanggalRencanaSelesai: contract.tanggalSelesai,
          tanggalRealisasi: realisasi,
          hariTerlambat: calc.hariTerlambat,
          dendaOtomatis: calc.dendaOtomatis,
          dendaFinal: finalDenda,
          isManualOverride: isOverride,
          alasanPenyesuaian: input.alasanPenyesuaian ?? null,
          status: isOverride ? 'menunggu_approval' : 'disetujui',
          approvedBy: isOverride ? null : session.userId,
          approvedAt: isOverride ? null : new Date(),
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      if (isOverride) {
        await submitForApproval(tdb, {
          docType: 'SUBCON_PENALTY',
          entityId: created.id,
          docNumber: created.nomor,
          title: `Penyesuaian Denda Subkon ${created.nomor}`,
          amount: created.dendaFinal,
          actorId: session.userId,
          actorEmail: session.email,
        })
      }

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'INSERT',
        tableName: 'subcon_penalties',
        recordId: created.id,
        newValues: { nomor: created.nomor, hariTerlambat: calc.hariTerlambat, dendaFinal: finalDenda },
      })

      return { statusCode: 201, data: { penalty: created } }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'subkontraktor-opname',
    action: 'approve',
    schema: patchPenaltySchema,
    rawBody,
    handler: async ({ session, input, tdb }) => {
      const [existing] = await tdb
        .select()
        .from(subconPenalties)
        .where(eq(subconPenalties.id, input.id))
        .limit(1)
      if (!existing) throw new BusinessRuleError('Data denda tidak ditemukan.')
      if (existing.createdBy === session.userId) {
        throw new BusinessRuleError('Segregation of duties: pembuat tidak boleh menyetujui sendiri.')
      }

      const nextStatus = input.action === 'approve' ? 'disetujui' : 'ditolak'
      const [updated] = await tdb
        .update(subconPenalties)
        .set({
          status: nextStatus,
          approvedBy: input.action === 'approve' ? session.userId : null,
          approvedAt: input.action === 'approve' ? new Date() : null,
          updatedAt: new Date(),
          updatedBy: session.userId,
        })
        .where(eq(subconPenalties.id, input.id))
        .returning()

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: input.action === 'approve' ? 'APPROVE' : 'REJECT',
        tableName: 'subcon_penalties',
        recordId: input.id,
      })

      return { data: { penalty: updated } }
    },
  })
}
