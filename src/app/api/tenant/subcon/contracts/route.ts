import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  contractGuarantees,
  masterTaxes,
  masterVendors,
  projects,
  rabDocuments,
  rabItems,
  subconContractItems,
  subconContracts,
  tenantProfiles,
  wbsItems,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { submitForApproval } from '@/lib/approval'
import { recordAuditTrail } from '@/lib/audit-trail'
import { addMoney, toNumber } from '@/lib/decimal'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import {
  calculateSubconContractTotals,
  classifyGuaranteeAlert,
  evaluateSubconContractBudget,
} from '@/lib/subcon-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createContractSchema = z.object({
  projectId: z.string().uuid('Proyek wajib dipilih.'),
  vendorId: z.string().uuid('Subkontraktor wajib dipilih.'),
  judul: z.string().trim().min(3, 'Judul kontrak minimal 3 karakter.'),
  ruangLingkup: z.string().trim().default(''),
  jenisKontrak: z.enum(['unit_price', 'lump_sum']).default('unit_price'),
  tanggalKontrak: z.string().datetime().optional(),
  tanggalMulai: z.string().datetime('Tanggal mulai wajib diisi.'),
  tanggalSelesai: z.string().datetime('Tanggal selesai wajib diisi.'),
  uangMukaPct: z.coerce.number().min(0).max(50).default(0),
  retensiPct: z.coerce.number().min(0).max(20).default(5),
  masaPemeliharaanHari: z.coerce.number().int().min(0).max(730).default(180),
  dendaPerHariPct: z.coerce.number().min(0).max(5).default(0.1),
  dendaMaxPct: z.coerce.number().min(0).max(20).default(5),
  ppnTaxId: z.string().uuid().nullable().optional(),
  pphTaxId: z.string().uuid().nullable().optional(),
  terminPembayaranDesc: z.string().trim().default(''),
  catatan: z.string().trim().optional(),
  submitImmediately: z.boolean().default(false),
  items: z
    .array(
      z.object({
        rabItemId: z.string().uuid().nullable().optional(),
        wbsItemId: z.string().uuid().nullable().optional(),
        kode: z.string().trim().default(''),
        uraian: z.string().trim().min(2, 'Uraian item wajib diisi.'),
        satuan: z.string().trim().min(1).default('ls'),
        volumeAwal: z.coerce.number().positive('Volume harus > 0.'),
        hargaSatuan: z.coerce.number().min(0, 'Harga satuan tidak boleh negatif.'),
      }),
    )
    .min(1, 'Minimal 1 item pekerjaan kontrak.'),
})

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  try {
    await assertModuleAccess(tenant.id, 'subkontraktor-opname', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const sp = req.nextUrl.searchParams
  const page = Math.max(1, Number(sp.get('page') ?? 1))
  const pageSize = Math.min(50, Math.max(5, Number(sp.get('pageSize') ?? 15)))
  const search = (sp.get('search') ?? '').trim()
  const projectId = sp.get('projectId') ?? ''
  const status = sp.get('status') ?? ''
  const includeMeta = sp.get('includeMeta') === '1'

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const conditions = [isNull(subconContracts.deletedAt)]
    if (projectId) conditions.push(eq(subconContracts.projectId, projectId))
    if (status) conditions.push(eq(subconContracts.status, status))
    if (search) {
      const q = `%${search}%`
      conditions.push(or(ilike(subconContracts.nomor, q), ilike(subconContracts.judul, q))!)
    }

    const whereClause = and(...conditions)
    const [{ total }] = await tdb
      .select({ total: sql<number>`count(*)::int` })
      .from(subconContracts)
      .where(whereClause)

    const rows = await tdb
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
      .where(whereClause)
      .orderBy(desc(subconContracts.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize)

    // KPI nyata
    const allContracts = await tdb
      .select({
        status: subconContracts.status,
        nilaiKontrakEfektif: subconContracts.nilaiKontrakEfektif,
      })
      .from(subconContracts)
      .where(isNull(subconContracts.deletedAt))

    let activeCount = 0
    let pendingApprovalCount = 0
    let totalContractValue = '0.00'
    for (const c of allContracts) {
      if (c.status === 'disetujui' || c.status === 'berjalan') {
        activeCount += 1
        totalContractValue = addMoney(totalContractValue, c.nilaiKontrakEfektif)
      } else if (c.status === 'selesai') {
        totalContractValue = addMoney(totalContractValue, c.nilaiKontrakEfektif)
      } else if (c.status === 'menunggu_approval') {
        pendingApprovalCount += 1
      }
    }

    const guarantees = await tdb
      .select()
      .from(contractGuarantees)
      .where(eq(contractGuarantees.contractType, 'subcon'))

    const now = new Date()
    let expiringGuaranteesCount = 0
    for (const g of guarantees) {
      const cls = classifyGuaranteeAlert(g.berlakuSampai, g.status, now)
      if (cls.alert === 'expiring_soon' || cls.alert === 'expired') {
        expiringGuaranteesCount += 1
      }
    }

    let meta: {
      projects: Array<{ id: string; kode: string; nama: string }>
      vendors: Array<{ id: string; kode: string; nama: string; kategori: string }>
      taxes: Array<{ id: string; kode: string; nama: string; jenis: string; ratePercent: string }>
      rabItems: Array<{
        id: string
        projectId: string
        kode: string
        uraian: string
        satuan: string
        kategoriBiaya: string
        totalHarga: string
      }>
      wbsItems: Array<{ id: string; projectId: string; kode: string; nama: string }>
    } | null = null

    if (includeMeta) {
      const projectList = await tdb
        .select({ id: projects.id, kode: projects.kode, nama: projects.nama })
        .from(projects)
        .where(isNull(projects.deletedAt))
      const vendorList = await tdb
        .select({
          id: masterVendors.id,
          kode: masterVendors.kode,
          nama: masterVendors.nama,
          kategori: masterVendors.kategori,
        })
        .from(masterVendors)
        .where(and(isNull(masterVendors.deletedAt), eq(masterVendors.isActive, true)))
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

      const approvedRabs = await tdb
        .select({ id: rabDocuments.id, projectId: rabDocuments.projectId })
        .from(rabDocuments)
        .where(inArray(rabDocuments.status, ['disetujui', 'aktif']))

      const rabDocProject = new Map(approvedRabs.map((r) => [r.id, r.projectId]))
      const rawRabItems =
        approvedRabs.length > 0
          ? await tdb
              .select({
                id: rabItems.id,
                rabId: rabItems.rabId,
                kode: rabItems.kode,
                uraian: rabItems.uraian,
                satuan: rabItems.satuan,
                kategoriBiaya: rabItems.kategoriBiaya,
                jumlah: rabItems.jumlah,
              })
              .from(rabItems)
              .where(
                inArray(
                  rabItems.rabId,
                  approvedRabs.map((r) => r.id),
                ),
              )
          : []

      const wbsList = await tdb
        .select({
          id: wbsItems.id,
          projectId: wbsItems.projectId,
          kode: wbsItems.kodeWbs,
          nama: wbsItems.nama,
        })
        .from(wbsItems)

      meta = {
        projects: projectList,
        vendors: vendorList,
        taxes: taxList,
        rabItems: rawRabItems.map((ri) => ({
          id: ri.id,
          projectId: rabDocProject.get(ri.rabId) ?? '',
          kode: ri.kode,
          uraian: ri.uraian,
          satuan: ri.satuan,
          kategoriBiaya: ri.kategoriBiaya,
          totalHarga: ri.jumlah,
        })),
        wbsItems: wbsList,
      }
    }

    return {
      rows: rows.map((r) => ({
        ...r.contract,
        projectNama: r.projectNama ?? '-',
        projectKode: r.projectKode ?? '-',
        vendorNama: r.vendorNama ?? '-',
        vendorKode: r.vendorKode ?? '-',
      })),
      total,
      page,
      pageSize,
      kpis: {
        activeCount,
        pendingApprovalCount,
        totalContractValue,
        expiringGuaranteesCount,
      },
      meta,
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'subkontraktor-opname',
    action: 'create',
    schema: createContractSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const start = new Date(input.tanggalMulai)
      const end = new Date(input.tanggalSelesai)
      if (end < start) {
        throw new BusinessRuleError('Tanggal selesai tidak boleh lebih awal dari tanggal mulai.')
      }

      const [vendor] = await tdb
        .select()
        .from(masterVendors)
        .where(and(eq(masterVendors.id, input.vendorId), isNull(masterVendors.deletedAt)))
        .limit(1)
      if (!vendor) {
        throw new BusinessRuleError('Vendor subkontraktor tidak ditemukan.')
      }
      if (vendor.status === 'blacklist') {
        throw new BusinessRuleError('Vendor berstatus blacklist dan tidak dapat dikontrak.')
      }

      const computed = calculateSubconContractTotals(input.items)

      // Lookup tarif pajak dari tabel konfigurasi master_taxes (tidak hardcode)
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

      const budgetEval = await evaluateSubconContractBudget(tdb, {
        projectId: input.projectId,
        items: computed.items.map((i) => ({
          rabItemId: i.rabItemId,
          uraian: i.uraian,
          subtotal: i.subtotalAwalStr,
        })),
      })

      if (input.submitImmediately && !budgetEval.allowed) {
        throw new BusinessRuleError(
          budgetEval.blockedReason ??
            'Kontrak subkon melebihi budget RAB. Simpan sebagai draft lalu ajukan pengecualian budget.',
        )
      }

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const tanggalKontrak = input.tanggalKontrak ? new Date(input.tanggalKontrak) : new Date()
      const nomor = await nextDocumentNumber(client, {
        docType: 'subcon_contract',
        defaultPrefix: 'SPK',
        companyCode: profile?.companyCode ?? 'KRV',
        date: tanggalKontrak,
      })

      const [created] = await tdb
        .insert(subconContracts)
        .values({
          nomor,
          projectId: input.projectId,
          vendorId: input.vendorId,
          judul: input.judul,
          ruangLingkup: input.ruangLingkup,
          jenisKontrak: input.jenisKontrak,
          tanggalKontrak,
          tanggalMulai: start,
          tanggalSelesai: end,
          nilaiKontrakAwal: computed.nilaiKontrakAwal,
          totalAddendum: '0.00',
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
          status: 'draft',
          catatan: input.catatan ?? null,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      await tdb.insert(subconContractItems).values(
        computed.items.map((i) => ({
          contractId: created.id,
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

      let finalStatus = created.status
      if (input.submitImmediately) {
        const approval = await submitForApproval(tdb, {
          docType: 'SUBCON_CONTRACT',
          entityId: created.id,
          docNumber: created.nomor,
          title: `Kontrak Subkon ${created.nomor} - ${created.judul}`,
          amount: created.nilaiKontrakEfektif,
          actorId: session.userId,
          actorEmail: session.email,
        })
        finalStatus = approval.status === 'disetujui' ? 'disetujui' : 'menunggu_approval'
        await tdb
          .update(subconContracts)
          .set({
            status: finalStatus,
            lockedAt: finalStatus === 'disetujui' ? new Date() : null,
            approvedAt: finalStatus === 'disetujui' ? new Date() : null,
            approvedBy: finalStatus === 'disetujui' ? session.userId : null,
            updatedAt: new Date(),
          })
          .where(eq(subconContracts.id, created.id))
      }

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'INSERT',
        tableName: 'subcon_contracts',
        recordId: created.id,
        newValues: {
          nomor: created.nomor,
          status: finalStatus,
          nilaiKontrakAwal: created.nilaiKontrakAwal,
        },
      })

      return {
        statusCode: 201,
        data: {
          contract: { ...created, status: finalStatus },
          budgetEvaluation: budgetEval,
        },
      }
    },
  })
}
