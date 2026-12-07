import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  cashBankAccounts,
  masterCustomers,
  masterTaxes,
  ownerContractMilestones,
  ownerContracts,
  projects,
  tenantProfiles,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { addMoney, normalizeMoney, toNumber } from '@/lib/decimal'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { computeContractMilestones } from '@/lib/owner-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createOwnerContractSchema = z.object({
  projectId: z.string().uuid('Proyek wajib dipilih.'),
  customerId: z.string().uuid('Owner/Customer wajib dipilih.'),
  judul: z.string().trim().min(3, 'Judul kontrak minimal 3 karakter.'),
  billingPattern: z.enum(['progress', 'milestone']).default('progress'),
  revenueModeRule: z.enum(['close_unbilled_ar', 'direct_revenue']).default('close_unbilled_ar'),
  tanggalKontrak: z.string().datetime().optional(),
  tanggalMulai: z.string().datetime(),
  tanggalSelesai: z.string().datetime(),
  nilaiKontrakAwal: z.coerce.number().positive('Nilai kontrak awal harus > 0.'),
  uangMukaPct: z.coerce.number().min(0).max(50).default(15),
  retensiPct: z.coerce.number().min(0).max(20).default(5),
  masaPemeliharaanHari: z.coerce.number().int().min(0).max(730).default(180),
  dendaPerHariPct: z.coerce.number().min(0).max(5).default(0.1),
  dendaMaxPct: z.coerce.number().min(0).max(20).default(5),
  ppnTaxId: z.string().uuid().nullable().optional(),
  pphTaxId: z.string().uuid().nullable().optional(),
  catatan: z.string().trim().optional(),
  submitImmediately: z.boolean().default(false),
  milestones: z
    .array(
      z.object({
        terminKe: z.coerce.number().int().positive(),
        nama: z.string().trim().min(2),
        persenTagihan: z.coerce.number().positive().max(100),
        targetTanggal: z.string().datetime(),
      }),
    )
    .optional()
    .default([]),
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
  const search = (sp.get('search') ?? '').trim()
  const includeMeta = sp.get('includeMeta') === '1'

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const conds = [isNull(ownerContracts.deletedAt)]
    if (search) {
      const q = `%${search}%`
      conds.push(or(ilike(ownerContracts.nomor, q), ilike(ownerContracts.judul, q))!)
    }

    const whereClause = and(...conds)
    const [{ total }] = await tdb
      .select({ total: sql<number>`count(*)::int` })
      .from(ownerContracts)
      .where(whereClause)

    const rows = await tdb
      .select({
        contract: ownerContracts,
        projectNama: projects.nama,
        projectKode: projects.kode,
        customerNama: masterCustomers.nama,
      })
      .from(ownerContracts)
      .leftJoin(projects, eq(ownerContracts.projectId, projects.id))
      .leftJoin(masterCustomers, eq(ownerContracts.customerId, masterCustomers.id))
      .where(whereClause)
      .orderBy(desc(ownerContracts.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize)

    const all = await tdb
      .select({
        status: ownerContracts.status,
        nilaiKontrakEfektif: ownerContracts.nilaiKontrakEfektif,
      })
      .from(ownerContracts)
      .where(isNull(ownerContracts.deletedAt))

    let totalNilaiKontrak = '0.00'
    let activeCount = 0
    for (const c of all) {
      if (['disetujui', 'berjalan', 'selesai'].includes(c.status)) {
        activeCount += 1
        totalNilaiKontrak = addMoney(totalNilaiKontrak, c.nilaiKontrakEfektif)
      }
    }

    let meta = null
    if (includeMeta) {
      const projectList = await tdb
        .select({
          id: projects.id,
          kode: projects.kode,
          nama: projects.nama,
          ownerId: projects.ownerId,
          nilaiKontrak: projects.nilaiKontrak,
        })
        .from(projects)
        .where(isNull(projects.deletedAt))

      const customerList = await tdb
        .select({
          id: masterCustomers.id,
          kode: masterCustomers.kode,
          nama: masterCustomers.nama,
        })
        .from(masterCustomers)
        .where(and(isNull(masterCustomers.deletedAt), eq(masterCustomers.isActive, true)))

      const taxList = await tdb
        .select({
          id: masterTaxes.id,
          kode: masterTaxes.kode,
          nama: masterTaxes.nama,
          jenis: masterTaxes.jenis,
          ratePercent: masterTaxes.ratePercent,
        })
        .from(masterTaxes)
        .where(and(isNull(masterTaxes.deletedAt), eq(masterTaxes.isActive, true)))

      const bankList = await tdb
        .select({
          id: cashBankAccounts.id,
          kode: cashBankAccounts.kode,
          nama: cashBankAccounts.nama,
        })
        .from(cashBankAccounts)
        .where(eq(cashBankAccounts.isActive, true))

      meta = {
        projects: projectList,
        customers: customerList,
        taxes: taxList,
        cashBankAccounts: bankList,
      }
    }

    return {
      rows: rows.map((r) => ({
        ...r.contract,
        projectNama: r.projectNama ?? '-',
        projectKode: r.projectKode ?? '-',
        customerNama: r.customerNama ?? '-',
      })),
      total,
      page,
      pageSize,
      kpis: { activeCount, totalNilaiKontrak },
      meta,
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'termin-penagihan-owner',
    action: 'create',
    schema: createOwnerContractSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const start = new Date(input.tanggalMulai)
      const end = new Date(input.tanggalSelesai)
      if (end < start) {
        throw new BusinessRuleError('Tanggal selesai tidak boleh lebih awal dari tanggal mulai.')
      }

      const nilaiAwal = normalizeMoney(input.nilaiKontrakAwal)
      const computedMilestones =
        input.billingPattern === 'milestone'
          ? computeContractMilestones(nilaiAwal, input.milestones)
          : []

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

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const tgl = input.tanggalKontrak ? new Date(input.tanggalKontrak) : new Date()
      const nomor = await nextDocumentNumber(client, {
        docType: 'owner_contract',
        defaultPrefix: 'KON-OWN',
        companyCode: profile?.companyCode ?? 'KRV',
        date: tgl,
      })

      const [created] = await tdb
        .insert(ownerContracts)
        .values({
          nomor,
          projectId: input.projectId,
          customerId: input.customerId,
          judul: input.judul,
          billingPattern: input.billingPattern,
          revenueModeRule: input.revenueModeRule,
          tanggalKontrak: tgl,
          tanggalMulai: start,
          tanggalSelesai: end,
          nilaiKontrakAwal: nilaiAwal,
          totalAddendum: '0.00',
          nilaiKontrakEfektif: nilaiAwal,
          uangMukaPct: toNumber(input.uangMukaPct).toFixed(4),
          retensiPct: toNumber(input.retensiPct).toFixed(4),
          masaPemeliharaanHari: input.masaPemeliharaanHari,
          dendaPerHariPct: toNumber(input.dendaPerHariPct).toFixed(4),
          dendaMaxPct: toNumber(input.dendaMaxPct).toFixed(4),
          ppnTaxId: input.ppnTaxId ?? null,
          ppnRatePct,
          pphTaxId: input.pphTaxId ?? null,
          pphRatePct,
          status: 'draft',
          catatan: input.catatan ?? null,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      if (computedMilestones.length > 0) {
        await tdb.insert(ownerContractMilestones).values(
          computedMilestones.map((m) => ({
            contractId: created.id,
            terminKe: m.terminKe,
            nama: m.nama,
            persenTagihan: m.persenTagihan,
            nilaiTagihan: m.nilaiTagihan,
            targetTanggal: m.targetTanggal,
            status: 'rencana',
          })),
        )
      }

      let finalStatus = created.status
      if (input.submitImmediately) {
        const approval = await submitForApproval(tdb, {
          docType: 'OWNER_CONTRACT',
          entityId: created.id,
          docNumber: created.nomor,
          title: `Kontrak Owner ${created.nomor} - ${created.judul}`,
          amount: created.nilaiKontrakEfektif,
          actorId: session.userId,
          actorEmail: session.email,
        })
        finalStatus = approval.status === 'disetujui' ? 'disetujui' : 'menunggu_approval'
        await tdb
          .update(ownerContracts)
          .set({
            status: finalStatus,
            lockedAt: finalStatus === 'disetujui' ? new Date() : null,
            approvedAt: finalStatus === 'disetujui' ? new Date() : null,
            approvedBy: finalStatus === 'disetujui' ? session.userId : null,
            updatedAt: new Date(),
          })
          .where(eq(ownerContracts.id, created.id))
      }

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'INSERT',
        tableName: 'owner_contracts',
        recordId: created.id,
        newValues: { nomor: created.nomor, nilaiKontrakAwal: nilaiAwal, status: finalStatus },
      })

      return { statusCode: 201, data: { contract: { ...created, status: finalStatus } } }
    },
  })
}
