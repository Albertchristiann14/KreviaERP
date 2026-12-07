import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  masterVendors,
  projects,
  subconContractItems,
  subconContracts,
  subconOpnameItems,
  subconOpnames,
  tenantProfiles,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { toNumber } from '@/lib/decimal'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { calculateOpnameItems } from '@/lib/subcon-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createOpnameSchema = z.object({
  contractId: z.string().uuid('Kontrak subkon wajib dipilih.'),
  periodeLabel: z.string().trim().min(2, 'Periode opname wajib diisi.'),
  tanggalOpname: z.string().datetime().optional(),
  catatan: z.string().trim().optional(),
  items: z
    .array(
      z.object({
        contractItemId: z.string().uuid(),
        volumePeriodeIni: z.coerce.number().min(0, 'Volume periode ini tidak boleh negatif.'),
        catatan: z.string().trim().optional(),
      }),
    )
    .min(1, 'Minimal 1 item opname.'),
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
  const contractId = sp.get('contractId') ?? ''
  const search = (sp.get('search') ?? '').trim()
  const includeMeta = sp.get('includeMeta') === '1'

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const conds = [isNull(subconOpnames.deletedAt)]
    if (contractId) conds.push(eq(subconOpnames.contractId, contractId))
    if (search) {
      const q = `%${search}%`
      conds.push(or(ilike(subconOpnames.nomor, q), ilike(subconOpnames.periodeLabel, q))!)
    }

    const whereClause = and(...conds)
    const [{ total }] = await tdb
      .select({ total: sql<number>`count(*)::int` })
      .from(subconOpnames)
      .where(whereClause)

    const rows = await tdb
      .select({
        opname: subconOpnames,
        contractNomor: subconContracts.nomor,
        contractJudul: subconContracts.judul,
        projectNama: projects.nama,
        vendorNama: masterVendors.nama,
      })
      .from(subconOpnames)
      .leftJoin(subconContracts, eq(subconOpnames.contractId, subconContracts.id))
      .leftJoin(projects, eq(subconOpnames.projectId, projects.id))
      .leftJoin(masterVendors, eq(subconContracts.vendorId, masterVendors.id))
      .where(whereClause)
      .orderBy(desc(subconOpnames.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize)

    let eligibleContracts: Array<{
      id: string
      nomor: string
      judul: string
      projectId: string
      projectNama: string
      vendorNama: string
      nilaiKontrakEfektif: string
      items: Array<{
        id: string
        kode: string
        uraian: string
        satuan: string
        volumeEfektif: string
        hargaSatuan: string
        volumeLalu: string
      }>
    }> = []

    if (includeMeta) {
      const activeContracts = await tdb
        .select({
          contract: subconContracts,
          projectNama: projects.nama,
          vendorNama: masterVendors.nama,
        })
        .from(subconContracts)
        .leftJoin(projects, eq(subconContracts.projectId, projects.id))
        .leftJoin(masterVendors, eq(subconContracts.vendorId, masterVendors.id))
        .where(
          and(
            inArray(subconContracts.status, ['disetujui', 'berjalan']),
            isNull(subconContracts.deletedAt),
          ),
        )

      for (const ac of activeContracts) {
        const cItems = await tdb
          .select()
          .from(subconContractItems)
          .where(eq(subconContractItems.contractId, ac.contract.id))

        const approvedOpnames = await tdb
          .select({ id: subconOpnames.id })
          .from(subconOpnames)
          .where(
            and(
              eq(subconOpnames.contractId, ac.contract.id),
              eq(subconOpnames.status, 'disetujui'),
              isNull(subconOpnames.deletedAt),
            ),
          )

        const prevByItem = new Map<string, number>()
        if (approvedOpnames.length > 0) {
          const prevLines = await tdb
            .select()
            .from(subconOpnameItems)
            .where(
              inArray(
                subconOpnameItems.opnameId,
                approvedOpnames.map((o) => o.id),
              ),
            )
          for (const pl of prevLines) {
            prevByItem.set(
              pl.contractItemId,
              (prevByItem.get(pl.contractItemId) ?? 0) + toNumber(pl.volumePeriodeIni),
            )
          }
        }

        eligibleContracts.push({
          id: ac.contract.id,
          nomor: ac.contract.nomor,
          judul: ac.contract.judul,
          projectId: ac.contract.projectId,
          projectNama: ac.projectNama ?? '-',
          vendorNama: ac.vendorNama ?? '-',
          nilaiKontrakEfektif: ac.contract.nilaiKontrakEfektif,
          items: cItems.map((ci) => ({
            id: ci.id,
            kode: ci.kode,
            uraian: ci.uraian,
            satuan: ci.satuan,
            volumeEfektif: ci.volumeEfektif,
            hargaSatuan: ci.hargaSatuan,
            volumeLalu: (prevByItem.get(ci.id) ?? 0).toFixed(4),
          })),
        })
      }
    }

    return {
      rows: rows.map((r) => ({
        ...r.opname,
        contractNomor: r.contractNomor ?? '-',
        contractJudul: r.contractJudul ?? '-',
        projectNama: r.projectNama ?? '-',
        vendorNama: r.vendorNama ?? '-',
      })),
      total,
      page,
      pageSize,
      eligibleContracts,
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'subkontraktor-opname',
    action: 'create',
    schema: createOpnameSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const [contract] = await tdb
        .select()
        .from(subconContracts)
        .where(and(eq(subconContracts.id, input.contractId), isNull(subconContracts.deletedAt)))
        .limit(1)

      if (!contract || !['disetujui', 'berjalan'].includes(contract.status)) {
        throw new BusinessRuleError(
          'Opname hanya dapat dibuat untuk kontrak subkon yang sudah disetujui/berjalan.',
        )
      }

      const cItems = await tdb
        .select()
        .from(subconContractItems)
        .where(eq(subconContractItems.contractId, contract.id))
      const itemMap = new Map(cItems.map((ci) => [ci.id, ci]))

      const approvedOpnames = await tdb
        .select({ id: subconOpnames.id })
        .from(subconOpnames)
        .where(
          and(
            eq(subconOpnames.contractId, contract.id),
            eq(subconOpnames.status, 'disetujui'),
            isNull(subconOpnames.deletedAt),
          ),
        )

      const prevByItem = new Map<string, number>()
      if (approvedOpnames.length > 0) {
        const prevLines = await tdb
          .select()
          .from(subconOpnameItems)
          .where(
            inArray(
              subconOpnameItems.opnameId,
              approvedOpnames.map((o) => o.id),
            ),
          )
        for (const pl of prevLines) {
          prevByItem.set(
            pl.contractItemId,
            (prevByItem.get(pl.contractItemId) ?? 0) + toNumber(pl.volumePeriodeIni),
          )
        }
      }

      const calc = calculateOpnameItems(
        input.items.map((line) => {
          const ci = itemMap.get(line.contractItemId)
          if (!ci) throw new BusinessRuleError('Item kontrak tidak valid.')
          return {
            contractItemId: ci.id,
            uraian: ci.uraian,
            volumeKontrakEfektif: ci.volumeEfektif,
            volumeLalu: prevByItem.get(ci.id) ?? 0,
            volumePeriodeIni: line.volumePeriodeIni,
            hargaSatuan: ci.hargaSatuan,
          }
        }),
      )

      if (toNumber(calc.nilaiPeriodeIni) <= 0) {
        throw new BusinessRuleError('Total nilai opname periode ini harus lebih besar dari 0.')
      }

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const tgl = input.tanggalOpname ? new Date(input.tanggalOpname) : new Date()
      const nomor = await nextDocumentNumber(client, {
        docType: 'subcon_opname',
        defaultPrefix: 'OPN',
        companyCode: profile?.companyCode ?? 'KRV',
        date: tgl,
      })

      const totalKontrak = toNumber(contract.nilaiKontrakEfektif)
      const pctKum = totalKontrak > 0 ? Math.min(100, (toNumber(calc.nilaiKumulatif) / totalKontrak) * 100) : 0

      const [created] = await tdb
        .insert(subconOpnames)
        .values({
          nomor,
          contractId: contract.id,
          projectId: contract.projectId,
          periodeLabel: input.periodeLabel,
          tanggalOpname: tgl,
          nilaiKumulatif: calc.nilaiKumulatif,
          nilaiSebelumnya: calc.nilaiSebelumnya,
          nilaiPeriodeIni: calc.nilaiPeriodeIni,
          persenKumulatif: pctKum.toFixed(4),
          status: 'draft',
          catatan: input.catatan ?? null,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      await tdb.insert(subconOpnameItems).values(
        calc.items.map((it, idx) => ({
          opnameId: created.id,
          contractItemId: it.contractItemId,
          volumeKontrakEfektif: it.volumeKontrakEfektif,
          volumeLalu: it.volumeLalu,
          volumePeriodeIni: it.volumePeriodeIni,
          volumeKumulatif: it.volumeKumulatif,
          persenKumulatif: it.persenKumulatif,
          hargaSatuan: it.hargaSatuan,
          nilaiKumulatif: it.nilaiKumulatif,
          nilaiPeriodeIni: it.nilaiPeriodeIni,
          catatan: input.items[idx]?.catatan ?? null,
        })),
      )

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'INSERT',
        tableName: 'subcon_opnames',
        recordId: created.id,
        newValues: {
          nomor: created.nomor,
          contractId: contract.id,
          nilaiPeriodeIni: created.nilaiPeriodeIni,
        },
      })

      return { statusCode: 201, data: { opname: created } }
    },
  })
}
