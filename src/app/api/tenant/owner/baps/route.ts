import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  masterCustomers,
  ownerBapItems,
  ownerBaps,
  ownerContracts,
  projects,
  rabDocuments,
  rabItems,
  tenantProfiles,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { addMoney, mulMoneyPercent, subMoney, toNumber } from '@/lib/decimal'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import {
  calculateOwnerBapProgress,
  getProjectApprovedProgressPercent,
} from '@/lib/owner-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createBapSchema = z.object({
  contractId: z.string().uuid('Kontrak owner wajib dipilih.'),
  periodeLabel: z.string().trim().min(2, 'Periode BAP wajib diisi.'),
  tanggalBap: z.string().datetime().optional(),
  persenKumulatif: z.coerce.number().min(0).max(100),
  alasanPenyesuaian: z.string().trim().optional(),
  ownerSignerName: z.string().trim().optional(),
  catatan: z.string().trim().optional(),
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
      .from(ownerBaps)
      .where(isNull(ownerBaps.deletedAt))

    const rows = await tdb
      .select({
        bap: ownerBaps,
        contractNomor: ownerContracts.nomor,
        projectNama: projects.nama,
        customerNama: masterCustomers.nama,
      })
      .from(ownerBaps)
      .leftJoin(ownerContracts, eq(ownerBaps.contractId, ownerContracts.id))
      .leftJoin(projects, eq(ownerBaps.projectId, projects.id))
      .leftJoin(masterCustomers, eq(ownerBaps.customerId, masterCustomers.id))
      .where(isNull(ownerBaps.deletedAt))
      .orderBy(desc(ownerBaps.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize)

    let eligibleContracts: Array<{
      id: string
      nomor: string
      judul: string
      projectId: string
      projectNama: string
      customerNama: string
      nilaiKontrakEfektif: string
      projectProgressPct: number
      prevPrestasi: string
    }> = []

    if (includeMeta) {
      const contracts = await tdb
        .select({
          contract: ownerContracts,
          projectNama: projects.nama,
          customerNama: masterCustomers.nama,
        })
        .from(ownerContracts)
        .leftJoin(projects, eq(ownerContracts.projectId, projects.id))
        .leftJoin(masterCustomers, eq(ownerContracts.customerId, masterCustomers.id))
        .where(
          and(
            inArray(ownerContracts.status, ['disetujui', 'berjalan']),
            isNull(ownerContracts.deletedAt),
          ),
        )

      for (const c of contracts) {
        const pct = await getProjectApprovedProgressPercent(tdb, c.contract.projectId)
        const prevBaps = await tdb
          .select({ nilaiPeriodeIni: ownerBaps.nilaiPrestasiPeriodeIni })
          .from(ownerBaps)
          .where(
            and(
              eq(ownerBaps.contractId, c.contract.id),
              eq(ownerBaps.status, 'disetujui'),
              isNull(ownerBaps.deletedAt),
            ),
          )
        let prevPrestasi = '0.00'
        for (const pb of prevBaps) prevPrestasi = addMoney(prevPrestasi, pb.nilaiPeriodeIni)

        eligibleContracts.push({
          id: c.contract.id,
          nomor: c.contract.nomor,
          judul: c.contract.judul,
          projectId: c.contract.projectId,
          projectNama: c.projectNama ?? '-',
          customerNama: c.customerNama ?? '-',
          nilaiKontrakEfektif: c.contract.nilaiKontrakEfektif,
          projectProgressPct: pct,
          prevPrestasi,
        })
      }
    }

    return {
      rows: rows.map((r) => ({
        ...r.bap,
        contractNomor: r.contractNomor ?? '-',
        projectNama: r.projectNama ?? '-',
        customerNama: r.customerNama ?? '-',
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
    moduleSlug: 'termin-penagihan-owner',
    action: 'create',
    schema: createBapSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const [contract] = await tdb
        .select()
        .from(ownerContracts)
        .where(and(eq(ownerContracts.id, input.contractId), isNull(ownerContracts.deletedAt)))
        .limit(1)
      if (!contract || !['disetujui', 'berjalan'].includes(contract.status)) {
        throw new BusinessRuleError('Kontrak owner harus berstatus disetujui/berjalan.')
      }

      const projectPct = await getProjectApprovedProgressPercent(tdb, contract.projectId)
      const isAdjusted = Math.abs(input.persenKumulatif - projectPct) > 0.01
      if (isAdjusted && (!input.alasanPenyesuaian || input.alasanPenyesuaian.length < 3)) {
        throw new BusinessRuleError(
          `Persentase BAP (${input.persenKumulatif}%) berbeda dari progres Project (${projectPct}%). Alasan penyesuaian wajib diisi.`,
        )
      }

      const prevBaps = await tdb
        .select({ nilaiPeriodeIni: ownerBaps.nilaiPrestasiPeriodeIni })
        .from(ownerBaps)
        .where(
          and(
            eq(ownerBaps.contractId, contract.id),
            eq(ownerBaps.status, 'disetujui'),
            isNull(ownerBaps.deletedAt),
          ),
        )
      let prevPrestasi = '0.00'
      for (const pb of prevBaps) prevPrestasi = addMoney(prevPrestasi, pb.nilaiPeriodeIni)

      const calc = calculateOwnerBapProgress({
        nilaiKontrakEfektif: contract.nilaiKontrakEfektif,
        persenKumulatif: input.persenKumulatif,
        nilaiPrestasiSebelumnya: prevPrestasi,
      })

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const tgl = input.tanggalBap ? new Date(input.tanggalBap) : new Date()
      const nomor = await nextDocumentNumber(client, {
        docType: 'owner_bap',
        defaultPrefix: 'BAP',
        companyCode: profile?.companyCode ?? 'KRV',
        date: tgl,
      })

      const [created] = await tdb
        .insert(ownerBaps)
        .values({
          nomor,
          contractId: contract.id,
          projectId: contract.projectId,
          customerId: contract.customerId,
          periodeLabel: input.periodeLabel,
          tanggalBap: tgl,
          persenProgresProject: projectPct.toFixed(4),
          persenKumulatif: calc.persenKumulatif,
          nilaiPrestasiKumulatif: calc.nilaiPrestasiKumulatif,
          nilaiPrestasiSebelumnya: calc.nilaiPrestasiSebelumnya,
          nilaiPrestasiPeriodeIni: calc.nilaiPrestasiPeriodeIni,
          isAdjusted,
          alasanPenyesuaian: input.alasanPenyesuaian ?? null,
          ownerSignerName: input.ownerSignerName ?? null,
          status: 'draft',
          catatan: input.catatan ?? null,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      // Snapshot item BOQ dari RAB aktif jika tersedia
      const [approvedRab] = await tdb
        .select()
        .from(rabDocuments)
        .where(and(eq(rabDocuments.projectId, contract.projectId), inArray(rabDocuments.status, ['disetujui', 'aktif'])))
        .limit(1)

      if (approvedRab) {
        const items = await tdb
          .select()
          .from(rabItems)
          .where(and(eq(rabItems.rabId, approvedRab.id), eq(rabItems.isSectionHeader, false)))
          .limit(50)
        if (items.length > 0) {
          await tdb.insert(ownerBapItems).values(
            items.map((ri) => {
              const nilaiKum = mulMoneyPercent(ri.jumlah, input.persenKumulatif)
              const prevRatio =
                toNumber(contract.nilaiKontrakEfektif) > 0
                  ? toNumber(prevPrestasi) / toNumber(contract.nilaiKontrakEfektif)
                  : 0
              const nilaiLalu = mulMoneyPercent(ri.jumlah, prevRatio * 100)
              return {
                bapId: created.id,
                rabItemId: ri.id,
                kode: ri.kode,
                uraian: ri.uraian,
                satuan: ri.satuan,
                nilaiItem: ri.jumlah,
                persenKumulatif: calc.persenKumulatif,
                nilaiKumulatif: nilaiKum,
                nilaiPeriodeIni: subMoney(nilaiKum, nilaiLalu),
              }
            }),
          )
        }
      }

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'INSERT',
        tableName: 'owner_baps',
        recordId: created.id,
        newValues: { nomor: created.nomor, persenKumulatif: calc.persenKumulatif },
      })

      return { statusCode: 201, data: { bap: created } }
    },
  })
}
