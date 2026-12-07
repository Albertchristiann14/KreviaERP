import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  masterVendors,
  materialIssues,
  projects,
  subconContracts,
  subconOpnames,
  subconPaymentCertificates,
  subconPenalties,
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
  calculateSubconPaymentCertificate,
  finalizeSubconTerminApproval,
} from '@/lib/subcon-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createCertSchema = z.object({
  opnameId: z.string().uuid('Opname disetujui wajib dipilih.'),
  tanggalSertifikat: z.string().datetime().optional(),
  tanggalJatuhTempo: z.string().datetime().optional(),
  potonganDenda: z.coerce.number().min(0).default(0),
  potonganMaterial: z.coerce.number().min(0).default(0),
  potonganLain: z.coerce.number().min(0).default(0),
  catatan: z.string().trim().optional(),
  submitImmediately: z.boolean().default(false),
})

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'subkontraktor-opname', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const sp = req.nextUrl.searchParams
  const page = Math.max(1, Number(sp.get('page') ?? 1))
  const pageSize = Math.min(50, Math.max(5, Number(sp.get('pageSize') ?? 15)))
  const search = (sp.get('search') ?? '').trim()
  const includeMeta = sp.get('includeMeta') === '1'

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const conds = [isNull(subconPaymentCertificates.deletedAt)]
    if (search) {
      const q = `%${search}%`
      conds.push(or(ilike(subconPaymentCertificates.nomor, q))!)
    }

    const whereClause = and(...conds)
    const [{ total }] = await tdb
      .select({ total: sql<number>`count(*)::int` })
      .from(subconPaymentCertificates)
      .where(whereClause)

    const rows = await tdb
      .select({
        cert: subconPaymentCertificates,
        contractNomor: subconContracts.nomor,
        contractJudul: subconContracts.judul,
        projectNama: projects.nama,
        vendorNama: masterVendors.nama,
        opnameNomor: subconOpnames.nomor,
      })
      .from(subconPaymentCertificates)
      .leftJoin(subconContracts, eq(subconPaymentCertificates.contractId, subconContracts.id))
      .leftJoin(projects, eq(subconPaymentCertificates.projectId, projects.id))
      .leftJoin(masterVendors, eq(subconPaymentCertificates.vendorId, masterVendors.id))
      .leftJoin(subconOpnames, eq(subconPaymentCertificates.opnameId, subconOpnames.id))
      .where(whereClause)
      .orderBy(desc(subconPaymentCertificates.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize)

    let eligibleOpnames: Array<{
      id: string
      nomor: string
      periodeLabel: string
      nilaiKumulatif: string
      contractId: string
      contractNomor: string
      contractJudul: string
      nilaiKontrakEfektif: string
      uangMukaPct: string
      retensiPct: string
      ppnRatePct: string
      pphRatePct: string
      sudahDitagihSebelumnya: string
    }> = []

    if (includeMeta) {
      const approvedOpnames = await tdb
        .select({
          opname: subconOpnames,
          contract: subconContracts,
        })
        .from(subconOpnames)
        .innerJoin(subconContracts, eq(subconOpnames.contractId, subconContracts.id))
        .where(
          and(
            eq(subconOpnames.status, 'disetujui'),
            eq(subconOpnames.isReversal, false),
            isNull(subconOpnames.deletedAt),
          ),
        )

      const usedOpnames = await tdb
        .select({ opnameId: subconPaymentCertificates.opnameId })
        .from(subconPaymentCertificates)
        .where(
          and(
            eq(subconPaymentCertificates.isReversal, false),
            isNull(subconPaymentCertificates.deletedAt),
          ),
        )
      const usedSet = new Set(usedOpnames.map((u) => u.opnameId).filter(Boolean))

      const approvedCerts = await tdb
        .select({
          contractId: subconPaymentCertificates.contractId,
          nilaiPekerjaanPeriodeIni: subconPaymentCertificates.nilaiPekerjaanPeriodeIni,
        })
        .from(subconPaymentCertificates)
        .where(
          and(
            eq(subconPaymentCertificates.status, 'disetujui'),
            isNull(subconPaymentCertificates.deletedAt),
          ),
        )
      const billedByContract = new Map<string, string>()
      for (const c of approvedCerts) {
        billedByContract.set(
          c.contractId,
          addMoney(billedByContract.get(c.contractId) ?? '0.00', c.nilaiPekerjaanPeriodeIni),
        )
      }

      eligibleOpnames = approvedOpnames
        .filter((o) => !usedSet.has(o.opname.id))
        .map((o) => ({
          id: o.opname.id,
          nomor: o.opname.nomor,
          periodeLabel: o.opname.periodeLabel,
          nilaiKumulatif: o.opname.nilaiKumulatif,
          contractId: o.contract.id,
          contractNomor: o.contract.nomor,
          contractJudul: o.contract.judul,
          nilaiKontrakEfektif: o.contract.nilaiKontrakEfektif,
          uangMukaPct: o.contract.uangMukaPct,
          retensiPct: o.contract.retensiPct,
          ppnRatePct: o.contract.ppnRatePct,
          pphRatePct: o.contract.pphRatePct,
          sudahDitagihSebelumnya: billedByContract.get(o.contract.id) ?? '0.00',
        }))
    }

    return {
      rows: rows.map((r) => ({
        ...r.cert,
        contractNomor: r.contractNomor ?? '-',
        contractJudul: r.contractJudul ?? '-',
        projectNama: r.projectNama ?? '-',
        vendorNama: r.vendorNama ?? '-',
        opnameNomor: r.opnameNomor ?? '-',
      })),
      total,
      page,
      pageSize,
      eligibleOpnames,
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'subkontraktor-opname',
    action: 'create',
    schema: createCertSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const [opname] = await tdb
        .select()
        .from(subconOpnames)
        .where(and(eq(subconOpnames.id, input.opnameId), isNull(subconOpnames.deletedAt)))
        .limit(1)
      if (!opname || opname.status !== 'disetujui') {
        throw new BusinessRuleError(
          'Termin hanya dapat dibuat dari Opname yang sudah berstatus disetujui.',
        )
      }

      const [contract] = await tdb
        .select()
        .from(subconContracts)
        .where(eq(subconContracts.id, opname.contractId))
        .limit(1)
      if (!contract) throw new BusinessRuleError('Kontrak subkon tidak ditemukan.')

      const prevCerts = await tdb
        .select()
        .from(subconPaymentCertificates)
        .where(
          and(
            eq(subconPaymentCertificates.contractId, contract.id),
            eq(subconPaymentCertificates.status, 'disetujui'),
            isNull(subconPaymentCertificates.deletedAt),
          ),
        )

      let prevTotal = '0.00'
      for (const pc of prevCerts) {
        prevTotal = addMoney(prevTotal, pc.nilaiPekerjaanPeriodeIni)
      }

      if (toNumber(opname.nilaiKumulatif) <= toNumber(prevTotal)) {
        throw new BusinessRuleError(
          'Nilai opname disetujui tidak lebih besar dari akumulasi termin yang sudah ditagihkan.',
        )
      }

      // Tarik denda disetujui yang belum dipotong & free issue material yang belum ditagih
      const openPenalties = await tdb
        .select()
        .from(subconPenalties)
        .where(
          and(
            eq(subconPenalties.contractId, contract.id),
            eq(subconPenalties.status, 'disetujui'),
            isNull(subconPenalties.certificateId),
          ),
        )
      const openFreeIssues = await tdb
        .select()
        .from(materialIssues)
        .where(
          and(
            eq(materialIssues.chargeToSubconContractId, contract.id),
            eq(materialIssues.status, 'posted'),
            isNull(materialIssues.chargedCertificateId),
          ),
        )

      let autoDenda = '0.00'
      for (const p of openPenalties) autoDenda = addMoney(autoDenda, p.dendaFinal)
      let autoMaterial = '0.00'
      for (const fi of openFreeIssues) autoMaterial = addMoney(autoMaterial, fi.totalNilai)

      const finalPotDenda = input.potonganDenda > 0 ? input.potonganDenda : toNumber(autoDenda)
      const finalPotMaterial =
        input.potonganMaterial > 0 ? input.potonganMaterial : toNumber(autoMaterial)

      const calc = calculateSubconPaymentCertificate({
        nilaiPekerjaanKumulatif: opname.nilaiKumulatif,
        nilaiPekerjaanSebelumnya: prevTotal,
        nilaiKontrakEfektif: contract.nilaiKontrakEfektif,
        uangMukaPct: contract.uangMukaPct,
        retensiPct: contract.retensiPct,
        potonganDenda: finalPotDenda,
        potonganMaterial: finalPotMaterial,
        potonganLain: input.potonganLain,
        ppnRatePct: contract.ppnRatePct,
        pphRatePct: contract.pphRatePct,
      })

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const tgl = input.tanggalSertifikat ? new Date(input.tanggalSertifikat) : new Date()
      const jatuhTempo = input.tanggalJatuhTempo
        ? new Date(input.tanggalJatuhTempo)
        : new Date(tgl.getTime() + 30 * 86400000)

      const nomor = await nextDocumentNumber(client, {
        docType: 'subcon_termin',
        defaultPrefix: 'TRM-SUB',
        companyCode: profile?.companyCode ?? 'KRV',
        date: tgl,
      })

      const [created] = await tdb
        .insert(subconPaymentCertificates)
        .values({
          nomor,
          contractId: contract.id,
          projectId: contract.projectId,
          vendorId: contract.vendorId,
          opnameId: opname.id,
          terminKe: prevCerts.filter((c) => !c.isReversal).length + 1,
          tanggalSertifikat: tgl,
          tanggalJatuhTempo: jatuhTempo,
          nilaiPekerjaanKumulatif: calc.nilaiPekerjaanKumulatif,
          nilaiPekerjaanSebelumnya: calc.nilaiPekerjaanSebelumnya,
          nilaiPekerjaanPeriodeIni: calc.nilaiPekerjaanPeriodeIni,
          potonganUangMuka: calc.potonganUangMuka,
          potonganRetensi: calc.potonganRetensi,
          potonganDenda: calc.potonganDenda,
          potonganMaterial: calc.potonganMaterial,
          potonganLain: calc.potonganLain,
          dppPeriodeIni: calc.dppPeriodeIni,
          ppnRatePct: contract.ppnRatePct,
          nilaiPpn: calc.nilaiPpn,
          pphRatePct: contract.pphRatePct,
          nilaiPph: calc.nilaiPph,
          nilaiDibayar: calc.nilaiDibayar,
          status: 'draft',
          catatan: input.catatan ?? null,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      if (input.potonganDenda === 0 && openPenalties.length > 0) {
        await tdb
          .update(subconPenalties)
          .set({ certificateId: created.id })
          .where(
            inArray(
              subconPenalties.id,
              openPenalties.map((p) => p.id),
            ),
          )
      }
      if (input.potonganMaterial === 0 && openFreeIssues.length > 0) {
        await tdb
          .update(materialIssues)
          .set({ chargedCertificateId: created.id })
          .where(
            inArray(
              materialIssues.id,
              openFreeIssues.map((fi) => fi.id),
            ),
          )
      }

      let finalStatus = created.status
      if (input.submitImmediately) {
        const approval = await submitForApproval(tdb, {
          docType: 'SUBCON_TERMIN',
          entityId: created.id,
          docNumber: created.nomor,
          title: `Termin Subkon ${created.nomor}`,
          amount: created.nilaiDibayar,
          actorId: session.userId,
          actorEmail: session.email,
        })
        finalStatus = approval.status === 'disetujui' ? 'disetujui' : 'menunggu_approval'
        if (finalStatus === 'disetujui') {
          await finalizeSubconTerminApproval(tdb, client, created.id, session.userId)
          await processOutboxQueue(tdb, client, {
            mode: 'pending',
            actor: { userId: session.userId, email: session.email },
          })
        } else {
          await tdb
            .update(subconPaymentCertificates)
            .set({ status: finalStatus, updatedAt: new Date() })
            .where(eq(subconPaymentCertificates.id, created.id))
        }
      }

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'INSERT',
        tableName: 'subcon_payment_certificates',
        recordId: created.id,
        newValues: {
          nomor: created.nomor,
          status: finalStatus,
          nilaiDibayar: created.nilaiDibayar,
        },
      })

      return { statusCode: 201, data: { certificate: { ...created, status: finalStatus } } }
    },
  })
}
