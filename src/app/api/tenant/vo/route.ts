import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, ilike, isNull, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  ownerContracts,
  projects,
  tenantProfiles,
  variationOrderItems,
  variationOrders,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { addMoney, toNumber } from '@/lib/decimal'
import { executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'
import { evaluateVoImpact } from '@/lib/vo-calc'

const createVoSchema = z.object({
  projectId: z.string().uuid('Proyek wajib dipilih.'),
  ownerContractId: z.string().uuid().nullable().optional(),
  judul: z.string().trim().min(3, 'Judul VO minimal 3 karakter.'),
  pemicu: z
    .enum(['permintaan_owner', 'perubahan_desain', 'kondisi_lapangan', 'kesalahan_data'])
    .default('permintaan_owner'),
  tipeVo: z.enum(['owner_and_internal', 'owner_only', 'internal_only']).default('owner_and_internal'),
  uraian: z.string().trim().default(''),
  dampakWaktuHari: z.coerce.number().int().min(-365).max(730).default(0),
  isWorkStarted: z.boolean().default(false),
  items: z
    .array(
      z.object({
        rabItemId: z.string().uuid().nullable().optional(),
        wbsItemId: z.string().uuid().nullable().optional(),
        jenisPerubahan: z.enum(['tambah', 'kurang', 'ubah']).default('tambah'),
        kode: z.string().trim().default(''),
        uraian: z.string().trim().min(2),
        satuan: z.string().trim().min(1).default('ls'),
        volumePerubahan: z.coerce.number().positive(),
        hargaSatuanOwner: z.coerce.number().min(0),
        hargaSatuanBiaya: z.coerce.number().min(0),
      }),
    )
    .min(1, 'Minimal 1 item perubahan VO.'),
})

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'variation-order-addendum', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const sp = req.nextUrl.searchParams
  const page = Math.max(1, Number(sp.get('page') ?? 1))
  const pageSize = Math.min(50, Math.max(5, Number(sp.get('pageSize') ?? 15)))
  const search = (sp.get('search') ?? '').trim()
  const includeMeta = sp.get('includeMeta') === '1'

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const conds = [isNull(variationOrders.deletedAt)]
    if (search) {
      const q = `%${search}%`
      conds.push(or(ilike(variationOrders.nomor, q), ilike(variationOrders.judul, q))!)
    }

    const whereClause = and(...conds)
    const [{ total }] = await tdb
      .select({ total: sql<number>`count(*)::int` })
      .from(variationOrders)
      .where(whereClause)

    const rows = await tdb
      .select({
        vo: variationOrders,
        projectNama: projects.nama,
        projectKode: projects.kode,
        projectNilaiKontrak: projects.nilaiKontrak,
        ownerContractNomor: ownerContracts.nomor,
      })
      .from(variationOrders)
      .leftJoin(projects, eq(variationOrders.projectId, projects.id))
      .leftJoin(ownerContracts, eq(variationOrders.ownerContractId, ownerContracts.id))
      .where(whereClause)
      .orderBy(desc(variationOrders.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize)

    const allVos = await tdb
      .select()
      .from(variationOrders)
      .where(isNull(variationOrders.deletedAt))

    let approvedValue = '0.00'
    let pendingCount = 0
    let workStartedRiskCount = 0
    for (const v of allVos) {
      if (['disetujui_owner', 'addendum_diterbitkan'].includes(v.status)) {
        approvedValue = addMoney(approvedValue, v.nilaiDisepakati ?? v.deltaNilaiOwner)
      } else if (v.status !== 'ditolak_owner') {
        pendingCount += 1
        if (v.isWorkStarted) workStartedRiskCount += 1
      }
    }

    let meta = null
    if (includeMeta) {
      const projectList = await tdb
        .select({ id: projects.id, kode: projects.kode, nama: projects.nama, nilaiKontrak: projects.nilaiKontrak })
        .from(projects)
        .where(isNull(projects.deletedAt))
      const ocList = await tdb
        .select({
          id: ownerContracts.id,
          nomor: ownerContracts.nomor,
          projectId: ownerContracts.projectId,
          nilaiKontrakAwal: ownerContracts.nilaiKontrakAwal,
        })
        .from(ownerContracts)
        .where(isNull(ownerContracts.deletedAt))
      meta = { projects: projectList, ownerContracts: ocList }
    }

    return {
      rows: rows.map((r) => {
        const kontrak = toNumber(r.projectNilaiKontrak ?? 0)
        const voVal = toNumber(r.vo.nilaiDisepakati ?? r.vo.deltaNilaiOwner)
        const pct = kontrak > 0 ? Number(((voVal / kontrak) * 100).toFixed(2)) : 0
        return {
          ...r.vo,
          projectNama: r.projectNama ?? '-',
          projectKode: r.projectKode ?? '-',
          ownerContractNomor: r.ownerContractNomor ?? '-',
          voPercentOfContract: pct,
        }
      }),
      total,
      page,
      pageSize,
      kpis: {
        totalVoCount: allVos.length,
        approvedValue,
        pendingCount,
        workStartedRiskCount,
      },
      meta,
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'variation-order-addendum',
    action: 'create',
    schema: createVoSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const impact = evaluateVoImpact(input.items, input.tipeVo)
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const nomor = await nextDocumentNumber(client, {
        docType: 'variation_order',
        defaultPrefix: 'VO',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [created] = await tdb
        .insert(variationOrders)
        .values({
          nomor,
          projectId: input.projectId,
          ownerContractId: input.ownerContractId ?? null,
          judul: input.judul,
          pemicu: input.pemicu,
          tipeVo: input.tipeVo,
          uraian: input.uraian,
          dampakWaktuHari: input.dampakWaktuHari,
          deltaNilaiOwner: impact.deltaNilaiOwner,
          deltaBiayaRab: impact.deltaBiayaRab,
          deltaMargin: impact.deltaMargin,
          isWorkStarted: input.isWorkStarted,
          status: 'draft',
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      await tdb.insert(variationOrderItems).values(
        impact.items.map((it) => ({
          voId: created.id,
          rabItemId: it.rabItemId ?? null,
          wbsItemId: it.wbsItemId ?? null,
          jenisPerubahan: it.jenisPerubahan,
          kode: it.kode ?? '',
          uraian: it.uraian,
          satuan: it.satuan,
          volumePerubahan: it.volumePerubahanStr,
          hargaSatuanOwner: it.hargaSatuanOwnerStr,
          hargaSatuanBiaya: it.hargaSatuanBiayaStr,
          subtotalOwner: it.subtotalOwnerStr,
          subtotalBiaya: it.subtotalBiayaStr,
        })),
      )

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'INSERT',
        tableName: 'variation_orders',
        recordId: created.id,
        newValues: { nomor: created.nomor, deltaNilaiOwner: impact.deltaNilaiOwner },
      })

      return { statusCode: 201, data: { vo: created, impact } }
    },
  })
}
