import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  customerInvoices,
  masterCustomers,
  ownerBaps,
  ownerContractMilestones,
  ownerContracts,
  ownerProgressBillings,
  projects,
  tenantProfiles,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { addMoney, toNumber } from '@/lib/decimal'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { processOutboxQueue } from '@/lib/outbox-consumer'
import {
  calculateOwnerProgressBilling,
  finalizeOwnerBillingApproval,
} from '@/lib/owner-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createBillingSchema = z.object({
  contractId: z.string().uuid('Kontrak owner wajib dipilih.'),
  bapId: z.string().uuid().nullable().optional(),
  milestoneId: z.string().uuid().nullable().optional(),
  fakturPajakNomor: z.string().trim().optional(),
  tanggalFaktur: z.string().datetime().optional(),
  tanggalJatuhTempo: z.string().datetime().optional(),
  potonganLain: z.coerce.number().min(0).default(0),
  catatan: z.string().trim().optional(),
  submitImmediately: z.boolean().default(false),
})

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'termin-penagihan-owner', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const sp = req.nextUrl.searchParams
  const page = Math.max(1, Number(sp.get('page') ?? 1))
  const pageSize = Math.min(50, Math.max(5, Number(sp.get('pageSize') ?? 15)))
  const includeMeta = sp.get('includeMeta') === '1'

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [{ total }] = await tdb
      .select({ total: sql<number>`count(*)::int` })
      .from(ownerProgressBillings)
      .where(isNull(ownerProgressBillings.deletedAt))

    const rows = await tdb
      .select({
        billing: ownerProgressBillings,
        contractNomor: ownerContracts.nomor,
        projectNama: projects.nama,
        customerNama: masterCustomers.nama,
        arPaidAmount: customerInvoices.paidAmount,
        arSisaTagihan: customerInvoices.sisaTagihan,
        arStatus: customerInvoices.status,
      })
      .from(ownerProgressBillings)
      .leftJoin(ownerContracts, eq(ownerProgressBillings.contractId, ownerContracts.id))
      .leftJoin(projects, eq(ownerProgressBillings.projectId, projects.id))
      .leftJoin(masterCustomers, eq(ownerProgressBillings.customerId, masterCustomers.id))
      .leftJoin(customerInvoices, eq(ownerProgressBillings.customerInvoiceId, customerInvoices.id))
      .where(isNull(ownerProgressBillings.deletedAt))
      .orderBy(desc(ownerProgressBillings.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize)

    let eligibleBaps: Array<{
      id: string
      nomor: string
      periodeLabel: string
      nilaiPrestasiKumulatif: string
      contractId: string
      contractNomor: string
      customerNama: string
    }> = []
    let eligibleMilestones: Array<{
      id: string
      contractId: string
      contractNomor: string
      terminKe: number
      nama: string
      nilaiTagihan: string
    }> = []

    if (includeMeta) {
      const baps = await tdb
        .select({
          bap: ownerBaps,
          contractNomor: ownerContracts.nomor,
          customerNama: masterCustomers.nama,
        })
        .from(ownerBaps)
        .innerJoin(ownerContracts, eq(ownerBaps.contractId, ownerContracts.id))
        .leftJoin(masterCustomers, eq(ownerBaps.customerId, masterCustomers.id))
        .where(and(eq(ownerBaps.status, 'disetujui'), isNull(ownerBaps.deletedAt)))

      const usedBaps = await tdb
        .select({ bapId: ownerProgressBillings.bapId })
        .from(ownerProgressBillings)
        .where(isNull(ownerProgressBillings.deletedAt))
      const usedSet = new Set(usedBaps.map((u) => u.bapId).filter(Boolean))

      eligibleBaps = baps
        .filter((b) => !usedSet.has(b.bap.id))
        .map((b) => ({
          id: b.bap.id,
          nomor: b.bap.nomor,
          periodeLabel: b.bap.periodeLabel,
          nilaiPrestasiKumulatif: b.bap.nilaiPrestasiKumulatif,
          contractId: b.bap.contractId,
          contractNomor: b.contractNomor,
          customerNama: b.customerNama ?? '-',
        }))

      const ms = await tdb
        .select({
          m: ownerContractMilestones,
          contractNomor: ownerContracts.nomor,
        })
        .from(ownerContractMilestones)
        .innerJoin(ownerContracts, eq(ownerContractMilestones.contractId, ownerContracts.id))
        .where(eq(ownerContractMilestones.status, 'rencana'))

      eligibleMilestones = ms.map((x) => ({
        id: x.m.id,
        contractId: x.m.contractId,
        contractNomor: x.contractNomor,
        terminKe: x.m.terminKe,
        nama: x.m.nama,
        nilaiTagihan: x.m.nilaiTagihan,
      }))
    }

    return {
      rows: rows.map((r) => ({
        ...r.billing,
        contractNomor: r.contractNomor ?? '-',
        projectNama: r.projectNama ?? '-',
        customerNama: r.customerNama ?? '-',
        arPaidAmount: r.arPaidAmount ?? '0.00',
        arSisaTagihan: r.arSisaTagihan ?? r.billing.jumlahHarusDibayar,
        arStatus: r.arStatus ?? r.billing.status,
      })),
      total,
      page,
      pageSize,
      eligibleBaps,
      eligibleMilestones,
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'termin-penagihan-owner',
    action: 'create',
    schema: createBillingSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      // Lock kontrak untuk mencegah over-billing saat dua user menerbitkan faktur bersamaan
      const locked = await client.query<{ id: string }>(
        `SELECT id FROM owner_contracts WHERE id = $1 FOR UPDATE`,
        [input.contractId],
      )
      if (!locked.rows[0]) throw new BusinessRuleError('Kontrak owner tidak ditemukan.')

      const [contract] = await tdb
        .select()
        .from(ownerContracts)
        .where(and(eq(ownerContracts.id, input.contractId), isNull(ownerContracts.deletedAt)))
        .limit(1)
      if (!contract || !['disetujui', 'berjalan'].includes(contract.status)) {
        throw new BusinessRuleError('Kontrak owner harus berstatus disetujui/berjalan.')
      }

      const prevBillings = await tdb
        .select({ nilaiTagihanPeriodeIni: ownerProgressBillings.nilaiTagihanPeriodeIni })
        .from(ownerProgressBillings)
        .where(
          and(
            eq(ownerProgressBillings.contractId, contract.id),
            eq(ownerProgressBillings.status, 'disetujui'),
            isNull(ownerProgressBillings.deletedAt),
          ),
        )
      let prevTotal = '0.00'
      for (const pb of prevBillings) prevTotal = addMoney(prevTotal, pb.nilaiTagihanPeriodeIni)

      let kumulatifStr = '0.00'
      if (input.bapId) {
        const [bap] = await tdb
          .select()
          .from(ownerBaps)
          .where(and(eq(ownerBaps.id, input.bapId), isNull(ownerBaps.deletedAt)))
          .limit(1)
        if (!bap || bap.status !== 'disetujui') {
          throw new BusinessRuleError('BAP harus berstatus disetujui sebelum ditagihkan.')
        }
        kumulatifStr = bap.nilaiPrestasiKumulatif
      } else if (input.milestoneId) {
        const [ms] = await tdb
          .select()
          .from(ownerContractMilestones)
          .where(eq(ownerContractMilestones.id, input.milestoneId))
          .limit(1)
        if (!ms) throw new BusinessRuleError('Milestone kontrak tidak ditemukan.')
        kumulatifStr = addMoney(prevTotal, ms.nilaiTagihan)
      } else {
        throw new BusinessRuleError('Pilih BAP disetujui atau Milestone kontrak.')
      }

      const calc = calculateOwnerProgressBilling({
        nilaiPrestasiKumulatif: kumulatifStr,
        nilaiTagihanSebelumnya: prevTotal,
        nilaiKontrakEfektif: contract.nilaiKontrakEfektif,
        uangMukaPct: contract.uangMukaPct,
        retensiPct: contract.retensiPct,
        potonganLain: input.potonganLain,
        ppnRatePct: contract.ppnRatePct,
        pphRatePct: contract.pphRatePct,
      })

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const tgl = input.tanggalFaktur ? new Date(input.tanggalFaktur) : new Date()
      const jatuhTempo = input.tanggalJatuhTempo
        ? new Date(input.tanggalJatuhTempo)
        : new Date(tgl.getTime() + 30 * 86400000)

      const nomor = await nextDocumentNumber(client, {
        docType: 'owner_billing',
        defaultPrefix: 'TRM-OWN',
        companyCode: profile?.companyCode ?? 'KRV',
        date: tgl,
      })

      const [created] = await tdb
        .insert(ownerProgressBillings)
        .values({
          nomor,
          contractId: contract.id,
          projectId: contract.projectId,
          customerId: contract.customerId,
          bapId: input.bapId ?? null,
          milestoneId: input.milestoneId ?? null,
          terminKe: prevBillings.length + 1,
          fakturPajakNomor: input.fakturPajakNomor ?? null,
          tanggalFaktur: tgl,
          tanggalJatuhTempo: jatuhTempo,
          nilaiPrestasiKumulatif: calc.nilaiPrestasiKumulatif,
          nilaiTagihanSebelumnya: calc.nilaiTagihanSebelumnya,
          nilaiTagihanPeriodeIni: calc.nilaiTagihanPeriodeIni,
          potonganUangMuka: calc.potonganUangMuka,
          potonganRetensi: calc.potonganRetensi,
          potonganLain: calc.potonganLain,
          dppPeriodeIni: calc.dppPeriodeIni,
          ppnRatePct: contract.ppnRatePct,
          nilaiPpn: calc.nilaiPpn,
          pphRatePct: contract.pphRatePct,
          nilaiPph: calc.nilaiPph,
          jumlahHarusDibayar: calc.jumlahHarusDibayar,
          status: 'draft',
          catatan: input.catatan ?? null,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      let finalStatus = created.status
      if (input.submitImmediately) {
        const approval = await submitForApproval(tdb, {
          docType: 'OWNER_BILLING',
          entityId: created.id,
          docNumber: created.nomor,
          title: `Faktur Termin Owner ${created.nomor}`,
          amount: created.jumlahHarusDibayar,
          actorId: session.userId,
          actorEmail: session.email,
        })
        finalStatus = approval.status === 'disetujui' ? 'disetujui' : 'menunggu_approval'
        if (finalStatus === 'disetujui') {
          await finalizeOwnerBillingApproval(tdb, client, created.id, session.userId)
          await processOutboxQueue(tdb, client, {
            mode: 'pending',
            actor: { userId: session.userId, email: session.email },
          })
        } else {
          await tdb
            .update(ownerProgressBillings)
            .set({ status: finalStatus, updatedAt: new Date() })
            .where(eq(ownerProgressBillings.id, created.id))
        }
      }

      if (input.milestoneId && toNumber(calc.nilaiTagihanPeriodeIni) > 0) {
        await tdb
          .update(ownerContractMilestones)
          .set({ status: 'ditagih' })
          .where(eq(ownerContractMilestones.id, input.milestoneId))
      }

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'INSERT',
        tableName: 'owner_progress_billings',
        recordId: created.id,
        newValues: { nomor: created.nomor, jumlahHarusDibayar: created.jumlahHarusDibayar },
      })

      return { statusCode: 201, data: { billing: { ...created, status: finalStatus } } }
    },
  })
}
