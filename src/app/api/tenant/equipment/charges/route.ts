import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, gte, lte, ne } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  equipmentOperationLogs,
  equipmentPeriodicCharges,
  equipmentRateHistories,
  equipmentVendorRentals,
  heavyEquipments,
  masterVendors,
  projects,
  tenantProfiles,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { processApprovalAction, submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { emitAccountingOutbox, recordProjectCostEntry } from '@/lib/cost-ledger'
import { mulQtyMoney, normalizeMoney } from '@/lib/decimal'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const updateRateSchema = z.object({
  actionType: z.literal('update_rate'),
  equipmentId: z.string().uuid(),
  tarifJam: z.coerce.number().min(0),
  tarifHari: z.coerce.number().min(0).default(0),
  berlakuMulai: z.string().optional(),
  catatan: z.string().trim().max(400).optional().nullable(),
})

const createPeriodicChargeSchema = z.object({
  actionType: z.literal('create_periodic_charge'),
  equipmentId: z.string().uuid(),
  projectId: z.string().uuid(),
  periodeMulai: z.string(),
  periodeSelesai: z.string(),
})

const createVendorRentalSchema = z.object({
  actionType: z.literal('create_vendor_rental'),
  equipmentId: z.string().uuid(),
  vendorId: z.string().uuid(),
  projectId: z.string().uuid(),
  nomorKontrakSewa: z.string().trim().max(100).optional().nullable(),
  tanggalMulai: z.string(),
  tanggalSelesai: z.string().optional().nullable(),
  tarifSewa: z.coerce.number().positive(),
  satuanSewa: z.enum(['jam', 'hari', 'bulan']).default('jam'),
  totalPemakaian: z.coerce.number().min(0).default(0),
  catatan: z.string().trim().max(400).optional().nullable(),
})

const postSchema = z.discriminatedUnion('actionType', [
  updateRateSchema,
  createPeriodicChargeSchema,
  createVendorRentalSchema,
])

const patchSchema = z.discriminatedUnion('actionType', [
  z.object({
    actionType: z.literal('submit_charge'),
    id: z.string().uuid(),
  }),
  z.object({
    actionType: z.literal('approve_charge'),
    id: z.string().uuid(),
    decision: z.enum(['setuju', 'tolak', 'kembalikan']).default('setuju'),
    comment: z.string().trim().max(400).optional().nullable(),
  }),
])

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'manajemen-alat-berat', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [rateHistories, periodicCharges, vendorRentals, eqRows, projRows, vendorRows] =
      await Promise.all([
        tdb
          .select()
          .from(equipmentRateHistories)
          .orderBy(desc(equipmentRateHistories.berlakuMulai))
          .limit(100),
        tdb
          .select()
          .from(equipmentPeriodicCharges)
          .orderBy(desc(equipmentPeriodicCharges.createdAt))
          .limit(100),
        tdb
          .select()
          .from(equipmentVendorRentals)
          .orderBy(desc(equipmentVendorRentals.createdAt))
          .limit(100),
        tdb.select({ id: heavyEquipments.id, kode: heavyEquipments.kode, nama: heavyEquipments.nama }).from(heavyEquipments),
        tdb.select({ id: projects.id, nama: projects.nama }).from(projects),
        tdb.select({ id: masterVendors.id, nama: masterVendors.nama }).from(masterVendors),
      ])

    const eqMap = new Map(eqRows.map((e) => [e.id, e]))
    const projMap = new Map(projRows.map((p) => [p.id, p]))
    const vendorMap = new Map(vendorRows.map((v) => [v.id, v]))

    return {
      rateHistories: rateHistories.map((r) => ({
        ...r,
        equipmentName: eqMap.get(r.equipmentId)?.nama ?? '-',
      })),
      periodicCharges: periodicCharges.map((c) => ({
        ...c,
        equipmentName: eqMap.get(c.equipmentId)?.nama ?? '-',
        equipmentKode: eqMap.get(c.equipmentId)?.kode ?? '-',
        projectName: projMap.get(c.projectId)?.nama ?? '-',
      })),
      vendorRentals: vendorRentals.map((v) => ({
        ...v,
        equipmentName: eqMap.get(v.equipmentId)?.nama ?? '-',
        vendorName: vendorMap.get(v.vendorId)?.nama ?? '-',
        projectName: projMap.get(v.projectId)?.nama ?? '-',
      })),
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'manajemen-alat-berat',
    action: 'create',
    schema: postSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const companyCode = profile?.companyCode ?? 'KRV'

      if (input.actionType === 'update_rate') {
        const tarifJam = normalizeMoney(input.tarifJam)
        const tarifHari = normalizeMoney(input.tarifHari)

        const [hist] = await tdb
          .insert(equipmentRateHistories)
          .values({
            equipmentId: input.equipmentId,
            tarifJam,
            tarifHari,
            berlakuMulai: input.berlakuMulai ? new Date(input.berlakuMulai) : new Date(),
            catatan: input.catatan || null,
            createdBy: session.userId,
          })
          .returning()

        await tdb
          .update(heavyEquipments)
          .set({ tarifSewaJam: tarifJam, tarifSewaHari: tarifHari })
          .where(eq(heavyEquipments.id, input.equipmentId))

        return { item: hist }
      }

      if (input.actionType === 'create_periodic_charge') {
        const [eqRow] = await tdb
          .select()
          .from(heavyEquipments)
          .where(eq(heavyEquipments.id, input.equipmentId))
          .limit(1)
        if (!eqRow) throw new BusinessRuleError('Alat berat tidak ditemukan.')

        const start = new Date(input.periodeMulai)
        const end = new Date(input.periodeSelesai)
        end.setHours(23, 59, 59, 999)

        const logs = await tdb
          .select()
          .from(equipmentOperationLogs)
          .where(
            and(
              eq(equipmentOperationLogs.equipmentId, input.equipmentId),
              eq(equipmentOperationLogs.projectId, input.projectId),
              gte(equipmentOperationLogs.tanggal, start),
              lte(equipmentOperationLogs.tanggal, end),
              ne(equipmentOperationLogs.status, 'dibebankan')
            )
          )

        const totalJam = logs.reduce((acc, l) => acc + Number(l.jamKerja), 0)
        if (totalJam <= 0) {
          throw new BusinessRuleError(
            'Tidak ada jam kerja alat yang belum dibebankan pada periode & proyek tersebut.'
          )
        }

        const tarifJam = normalizeMoney(eqRow.tarifSewaJam)
        const totalBiaya = mulQtyMoney(totalJam, tarifJam)

        const nomor = await nextDocumentNumber(client, {
          docType: 'pembebanan_alat',
          defaultPrefix: 'BBN',
          companyCode,
        })

        const [created] = await tdb
          .insert(equipmentPeriodicCharges)
          .values({
            nomor,
            equipmentId: input.equipmentId,
            projectId: input.projectId,
            periodeMulai: start,
            periodeSelesai: end,
            totalJamKerja: totalJam.toFixed(2),
            tarifJam,
            totalBiaya,
            status: 'draft',
            createdBy: session.userId,
          })
          .returning()

        for (const l of logs) {
          await tdb
            .update(equipmentOperationLogs)
            .set({ status: 'dibebankan' })
            .where(eq(equipmentOperationLogs.id, l.id))
        }

        return { item: created }
      }

      // create_vendor_rental
      const nomor = await nextDocumentNumber(client, {
        docType: 'sewa_alat_vendor',
        defaultPrefix: 'SWA',
        companyCode,
      })
      const tarifSewa = normalizeMoney(input.tarifSewa)
      const totalTagihan = mulQtyMoney(input.totalPemakaian, tarifSewa)

      const [created] = await tdb
        .insert(equipmentVendorRentals)
        .values({
          nomor,
          equipmentId: input.equipmentId,
          vendorId: input.vendorId,
          projectId: input.projectId,
          nomorKontrakSewa: input.nomorKontrakSewa || null,
          tanggalMulai: new Date(input.tanggalMulai),
          tanggalSelesai: input.tanggalSelesai ? new Date(input.tanggalSelesai) : null,
          tarifSewa,
          satuanSewa: input.satuanSewa,
          totalPemakaian: input.totalPemakaian.toFixed(2),
          totalTagihan,
          catatan: input.catatan || null,
          createdBy: session.userId,
        })
        .returning()

      return { item: created }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'manajemen-alat-berat',
    action: 'approve',
    schema: patchSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      const [charge] = await tdb
        .select()
        .from(equipmentPeriodicCharges)
        .where(eq(equipmentPeriodicCharges.id, input.id))
        .limit(1)
      if (!charge) throw new BusinessRuleError('Dokumen pembebanan alat tidak ditemukan.')

      if (input.actionType === 'submit_charge') {
        if (charge.status !== 'draft') {
          throw new BusinessRuleError('Hanya pembebanan berstatus draft yang dapat diajukan.')
        }
        const approvalReq = await submitForApproval(tdb, {
          docType: 'EQUIPMENT_CHARGE',
          entityId: charge.id,
          docNumber: charge.nomor,
          title: `Pembebanan Alat ${charge.nomor}`,
          amount: charge.totalBiaya,
          actorId: session.userId,
          actorEmail: session.email,
        })

        const [updated] = await tdb
          .update(equipmentPeriodicCharges)
          .set({
            status: approvalReq.status === 'disetujui' ? 'disetujui' : 'diajukan',
            approvalRequestId: approvalReq.requestId,
            version: charge.version + 1,
          })
          .where(eq(equipmentPeriodicCharges.id, charge.id))
          .returning()

        return { item: updated }
      }

      // approve_charge
      if (charge.createdBy === session.userId) {
        throw new BusinessRuleError(
          'Segregation of duties: pembuat pembebanan alat tidak dapat menyetujui dokumennya sendiri.'
        )
      }
      if (charge.status === 'posted') {
        throw new BusinessRuleError('Pembebanan alat ini sudah di-posting.')
      }

      let finalStatus: string = input.decision === 'setuju' ? 'disetujui' : 'ditolak'
      if (charge.approvalRequestId) {
        const res = await processApprovalAction(tdb, {
          requestId: charge.approvalRequestId,
          action: input.decision,
          actorId: session.userId,
          actorEmail: session.email,
          comment: input.comment ?? undefined,
        })
        finalStatus = res.finalStatus
      }

      if (finalStatus === 'disetujui') {
        const now = new Date()
        const [updated] = await tdb
          .update(equipmentPeriodicCharges)
          .set({
            status: 'posted',
            postedAt: now,
            version: charge.version + 1,
          })
          .where(eq(equipmentPeriodicCharges.id, charge.id))
          .returning()

        await recordProjectCostEntry(tdb, {
          projectId: charge.projectId,
          kategoriBiaya: 'alat',
          sourceType: 'pembebanan_alat',
          sourceId: charge.id,
          sourceNumber: charge.nomor,
          jumlah: charge.totalBiaya,
          tanggal: now,
          catatan: `Pembebanan alat periodik (${charge.totalJamKerja} HM)`,
          actorId: session.userId,
        })

        await emitAccountingOutbox(tdb, {
          eventType: 'equipment_charge_posted',
          sourceDocType: 'equipment_periodic_charge',
          sourceDocId: charge.id,
          sourceDocNumber: charge.nomor,
          payload: {
            projectId: charge.projectId,
            equipmentId: charge.equipmentId,
            totalBiaya: charge.totalBiaya,
          },
        })

        await recordAuditTrail(tdb, {
          tableName: 'equipment_periodic_charges',
          recordId: charge.id,
          action: 'APPROVE',
          actorId: session.userId,
          actorEmail: session.email,
          oldValues: charge as unknown as Record<string, unknown>,
          newValues: updated as unknown as Record<string, unknown>,
        })

        return { item: updated }
      }

      const [updated] = await tdb
        .update(equipmentPeriodicCharges)
        .set({
          status: finalStatus === 'ditolak' ? 'ditolak' : 'draft',
          version: charge.version + 1,
        })
        .where(eq(equipmentPeriodicCharges.id, charge.id))
        .returning()

      return { item: updated }
    },
  })
}
