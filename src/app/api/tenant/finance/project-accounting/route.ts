import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  accountMappings,
  chartOfAccounts,
  customerInvoices,
  journalEntries,
  journalLines,
  projectCostEntries,
  projects,
  rabDocuments,
  revenueRecognitions,
  stockMovements,
  tenantProfiles,
  vendorInvoices,
  wbsItems,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { submitForApproval } from '@/lib/approval'
import { addMoney, subMoney, toNumber } from '@/lib/decimal'
import { createAndPostJournal, type JournalLineInput } from '@/lib/journal-engine'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { calculateProjectProgress } from '@/lib/project-calc'
import { allocateOverheadByWeight, calculateRevenueRecognition } from '@/lib/revenue-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'

const postSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create_revenue_recognition'),
    projectId: z.string().uuid(),
    periodeLabel: z.string().trim().min(2),
    metode: z.enum(['physical_progress', 'cost_to_cost']).default('physical_progress'),
    catatan: z.string().trim().optional().nullable(),
  }),
  z.object({
    action: z.literal('allocate_overhead'),
    totalOverhead: z.coerce.number().positive(),
    basis: z.enum(['contract_value', 'direct_cost']).default('contract_value'),
    deskripsi: z.string().trim().min(3),
  }),
])

const patchSchema = z.object({
  action: z.literal('post_revenue'),
  id: z.string().uuid(),
})

async function postRevenueJournal(
  tdb: Parameters<typeof createAndPostJournal>[0],
  client: Parameters<typeof createAndPostJournal>[1],
  recId: string,
  actor: { userId: string; email: string }
) {
  const [rec] = await tdb
    .select()
    .from(revenueRecognitions)
    .where(eq(revenueRecognitions.id, recId))
    .limit(1)
  if (!rec) throw new BusinessRuleError('Dokumen pengakuan pendapatan tidak ditemukan.')
  if (rec.journalId) throw new BusinessRuleError('Sudah diposting ke jurnal.')

  const mRows = await tdb.select().from(accountMappings)
  const map = new Map(mRows.filter((r) => r.accountId).map((r) => [r.mappingKey, r.accountId!]))
  const unbilledAcc = map.get('piutang_belum_ditagih')
  const revAcc = map.get('pendapatan_kontrak')
  if (!unbilledAcc || !revAcc) {
    throw new BusinessRuleError('Pemetaan akun piutang_belum_ditagih / pendapatan_kontrak belum diatur.')
  }

  if (toNumber(rec.pendapatanPeriodeIni) <= 0) {
    await tdb
      .update(revenueRecognitions)
      .set({ status: 'posted' })
      .where(eq(revenueRecognitions.id, rec.id))
    return null
  }

  const journal = await createAndPostJournal(tdb, client, {
    tanggal: new Date(),
    sourceDocType: 'revenue_recognition',
    sourceDocId: rec.id,
    sourceDocNumber: rec.nomor,
    journalType: 'otomatis',
    deskripsi: `Pengakuan Pendapatan ${rec.nomor} (${rec.periodeLabel})`,
    lines: [
      {
        accountId: unbilledAcc,
        projectId: rec.projectId,
        debit: rec.pendapatanPeriodeIni,
        kredit: '0.00',
      },
      {
        accountId: revAcc,
        projectId: rec.projectId,
        debit: '0.00',
        kredit: rec.pendapatanPeriodeIni,
      },
    ],
    actorId: actor.userId,
    actorEmail: actor.email,
  })

  await tdb
    .update(revenueRecognitions)
    .set({ status: 'posted', journalId: journal.id })
    .where(eq(revenueRecognitions.id, rec.id))

  return journal
}

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  try {
    await assertModuleAccess(tenant.id, 'finance', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const projs = await tdb.select().from(projects).where(isNull(projects.deletedAt))
    const coa = await tdb.select().from(chartOfAccounts).where(isNull(chartOfAccounts.deletedAt))
    const mRows = await tdb.select().from(accountMappings)
    const map = new Map(mRows.filter((r) => r.accountId).map((r) => [r.mappingKey, r.accountId!]))
    const coaMap = new Map(coa.map((c) => [c.id, c]))

    const postedJournals = await tdb
      .select({ id: journalEntries.id })
      .from(journalEntries)
      .where(eq(journalEntries.status, 'posted'))
    const postedIds = new Set(postedJournals.map((j) => j.id))
    const allLines = await tdb.select().from(journalLines)

    // Hitung saldo GL per akun & biaya proyek dari jurnal
    const glByAccount = new Map<string, string>()
    const glProjectCost = new Map<string, string>()
    const glProjectRevenue = new Map<string, string>()

    for (const l of allLines) {
      if (!postedIds.has(l.journalId)) continue
      const acc = coaMap.get(l.accountId)
      if (!acc) continue

      const prevAcc = glByAccount.get(l.accountId) ?? '0.00'
      const delta =
        acc.normalBalance === 'debit'
          ? subMoney(l.debit, l.kredit)
          : subMoney(l.kredit, l.debit)
      glByAccount.set(l.accountId, addMoney(prevAcc, delta))

      if (l.projectId && (acc.kategori === 'beban_pokok' || l.accountId === map.get('wip_proyek'))) {
        glProjectCost.set(
          l.projectId,
          addMoney(glProjectCost.get(l.projectId) ?? '0.00', subMoney(l.debit, l.kredit))
        )
      }
      if (l.projectId && acc.kategori === 'pendapatan') {
        glProjectRevenue.set(
          l.projectId,
          addMoney(glProjectRevenue.get(l.projectId) ?? '0.00', subMoney(l.kredit, l.debit))
        )
      }
    }

    // Subledger project_cost_entries
    const costEntries = await tdb.select().from(projectCostEntries)
    const subProjectCost = new Map<string, string>()
    for (const ce of costEntries) {
      subProjectCost.set(ce.projectId, addMoney(subProjectCost.get(ce.projectId) ?? '0.00', ce.jumlah))
    }

    const rabs = await tdb
      .select()
      .from(rabDocuments)
      .where(and(eq(rabDocuments.isActiveBudget, true), eq(rabDocuments.status, 'disetujui')))
    const rabMap = new Map(rabs.map((r) => [r.projectId, r]))

    const projectSummaries = projs.map((p) => {
      const ledgerCost = toNumber(glProjectCost.get(p.id) ?? '0.00')
      const subledgerCost = toNumber(subProjectCost.get(p.id) ?? '0.00')
      const recognizedRev = toNumber(glProjectRevenue.get(p.id) ?? '0.00')
      const grossProfit = Number((recognizedRev - ledgerCost).toFixed(2))
      const marginPct =
        recognizedRev > 0 ? Number(((grossProfit / recognizedRev) * 100).toFixed(2)) : 0
      const activeRab = rabMap.get(p.id)
      const kontrakNum = toNumber(p.nilaiKontrak)
      const rabCost = activeRab ? toNumber(activeRab.subtotalLangsung) : 0
      const rabMarginPct =
        kontrakNum > 0 && rabCost > 0
          ? Number((((kontrakNum - rabCost) / kontrakNum) * 100).toFixed(2))
          : 0

      return {
        id: p.id,
        kode: p.kode,
        nama: p.nama,
        nilaiKontrak: kontrakNum,
        ledgerCost,
        subledgerCost,
        costDiff: Number((ledgerCost - subledgerCost).toFixed(2)),
        recognizedRev,
        grossProfit,
        marginPct,
        rabMarginPct,
      }
    })

    // Rekonsiliasi Antar Modul
    const moves = await tdb
      .select()
      .from(stockMovements)
      .orderBy(desc(stockMovements.createdAt), desc(stockMovements.id))
    const seenWhMat = new Set<string>()
    let invSubledger = '0.00'
    for (const m of moves) {
      const k = `${m.warehouseId}:${m.materialId}`
      if (seenWhMat.has(k)) continue
      seenWhMat.add(k)
      invSubledger = addMoney(invSubledger, m.balanceValueAfter)
    }

    const [apSub] = await tdb
      .select({
        total: sql<string>`COALESCE(SUM(${vendorInvoices.sisaTagihan}), 0)::numeric(20,2)::text`,
      })
      .from(vendorInvoices)
      .where(sql`${vendorInvoices.status} NOT IN ('draft', 'dibatalkan')`)

    const [arSub] = await tdb
      .select({
        total: sql<string>`COALESCE(SUM(${customerInvoices.sisaTagihan}), 0)::numeric(20,2)::text`,
      })
      .from(customerInvoices)
      .where(sql`${customerInvoices.status} NOT IN ('draft', 'dibatalkan')`)

    const invGl = toNumber(glByAccount.get(map.get('persediaan_material') ?? '') ?? '0.00')
    const apGl = toNumber(glByAccount.get(map.get('hutang_usaha') ?? '') ?? '0.00')
    const arGl = toNumber(glByAccount.get(map.get('piutang_usaha') ?? '') ?? '0.00')
    const totalCostSub = Array.from(subProjectCost.values()).reduce((s, v) => s + toNumber(v), 0)
    const totalCostGl = Array.from(glProjectCost.values()).reduce((s, v) => s + toNumber(v), 0)

    const reconciliations = [
      {
        module: 'Persediaan (Inventory vs Akun Persediaan)',
        subledger: toNumber(invSubledger),
        generalLedger: invGl,
        diff: Number((toNumber(invSubledger) - invGl).toFixed(2)),
      },
      {
        module: 'Hutang Usaha (AP Subledger vs Akun Hutang)',
        subledger: toNumber(apSub?.total ?? '0'),
        generalLedger: apGl,
        diff: Number((toNumber(apSub?.total ?? '0') - apGl).toFixed(2)),
      },
      {
        module: 'Piutang Usaha (AR Subledger vs Akun Piutang)',
        subledger: toNumber(arSub?.total ?? '0'),
        generalLedger: arGl,
        diff: Number((toNumber(arSub?.total ?? '0') - arGl).toFixed(2)),
      },
      {
        module: 'Biaya Proyek (project_cost_entries vs Buku Besar)',
        subledger: Number(totalCostSub.toFixed(2)),
        generalLedger: Number(totalCostGl.toFixed(2)),
        diff: Number((totalCostSub - totalCostGl).toFixed(2)),
      },
    ]

    const recognitions = await tdb
      .select()
      .from(revenueRecognitions)
      .orderBy(desc(revenueRecognitions.createdAt))
      .limit(50)

    return {
      projectSummaries,
      reconciliations,
      recognitions,
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'finance',
    action: 'create',
    schema: postSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)

      if (input.action === 'allocate_overhead') {
        const projs = await tdb
          .select()
          .from(projects)
          .where(and(eq(projects.status, 'berjalan'), isNull(projects.deletedAt)))
        if (projs.length === 0) {
          throw new BusinessRuleError('Tidak ada proyek aktif (berjalan) untuk menerima alokasi overhead.')
        }

        const allocations = allocateOverheadByWeight(
          input.totalOverhead,
          projs.map((p) => ({ id: p.id, weight: Math.max(1, toNumber(p.nilaiKontrak)) }))
        )

        const mRows = await tdb.select().from(accountMappings)
        const map = new Map(mRows.filter((r) => r.accountId).map((r) => [r.mappingKey, r.accountId!]))
        const ohProjAcc = map.get('beban_overhead')
        const ohOfficeAcc = map.get('beban_usaha_umum')
        if (!ohProjAcc || !ohOfficeAcc) {
          throw new BusinessRuleError('Pemetaan akun beban_overhead / beban_usaha_umum belum diatur.')
        }

        const lines: JournalLineInput[] = allocations.map((a) => ({
          accountId: ohProjAcc,
          projectId: a.projectId,
          debit: a.amount,
          kredit: '0.00',
          deskripsi: input.deskripsi,
        }))
        lines.push({
          accountId: ohOfficeAcc,
          debit: input.totalOverhead,
          kredit: '0.00',
        })
        // Fix credit on office overhead
        lines[lines.length - 1] = {
          accountId: ohOfficeAcc,
          debit: '0.00',
          kredit: input.totalOverhead,
          deskripsi: `Alokasi Overhead: ${input.deskripsi}`,
        }

        const journal = await createAndPostJournal(tdb, client, {
          tanggal: new Date(),
          sourceDocType: 'overhead_allocation',
          sourceDocId: `OH-${Date.now()}`,
          sourceDocNumber: 'OH-ALLOC',
          journalType: 'otomatis',
          deskripsi: `Alokasi Overhead ke Proyek: ${input.deskripsi}`,
          lines,
          actorId: session.userId,
          actorEmail: session.email,
        })
        return { journal }
      }

      // create_revenue_recognition
      const [proj] = await tdb
        .select()
        .from(projects)
        .where(eq(projects.id, input.projectId))
        .limit(1)
      if (!proj) throw new BusinessRuleError('Proyek tidak ditemukan.')

      const wbsRows = await tdb.select().from(wbsItems).where(eq(wbsItems.projectId, proj.id))
      const prog = calculateProjectProgress(
        wbsRows.map((w) => ({
          id: w.id,
          parentId: w.parentId,
          bobotPercent: w.bobotPercent,
          progresAktual: w.progresAktual,
        }))
      )

      const [rab] = await tdb
        .select()
        .from(rabDocuments)
        .where(and(eq(rabDocuments.projectId, proj.id), eq(rabDocuments.isActiveBudget, true)))
        .limit(1)

      const [costRes] = await tdb
        .select({
          total: sql<string>`COALESCE(SUM(${projectCostEntries.jumlah}), 0)::numeric(20,2)::text`,
        })
        .from(projectCostEntries)
        .where(eq(projectCostEntries.projectId, proj.id))

      const [prevRev] = await tdb
        .select({
          total: sql<string>`COALESCE(SUM(${revenueRecognitions.pendapatanPeriodeIni}), 0)::numeric(20,2)::text`,
        })
        .from(revenueRecognitions)
        .where(and(eq(revenueRecognitions.projectId, proj.id), eq(revenueRecognitions.status, 'posted')))

      const calc = calculateRevenueRecognition({
        metode: input.metode,
        nilaiKontrak: proj.nilaiKontrak,
        physicalProgressPercent: prog.overallProgress,
        actualCost: costRes?.total ?? '0.00',
        estimatedTotalCost: rab?.subtotalLangsung ?? proj.nilaiKontrak,
        previouslyRecognized: prevRev?.total ?? '0.00',
      })

      const nomor = await nextDocumentNumber(client, {
        docType: 'revenue_recognition',
        defaultPrefix: 'REV-PSAK72',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [created] = await tdb
        .insert(revenueRecognitions)
        .values({
          nomor,
          projectId: proj.id,
          periodeLabel: input.periodeLabel,
          metode: calc.metode,
          nilaiKontrak: proj.nilaiKontrak,
          persenProgres: calc.persenProgres,
          pendapatanKumulatif: calc.pendapatanKumulatif,
          pendapatanSebelumnya: calc.pendapatanSebelumnya,
          pendapatanPeriodeIni: calc.pendapatanPeriodeIni,
          biayaAktual: calc.biayaAktual,
          labaKotor: calc.labaKotor,
          status: 'diajukan',
          catatan: input.catatan || null,
          createdBy: session.userId,
        })
        .returning()

      const appr = await submitForApproval(tdb, {
        docType: 'REVENUE_RECOGNITION',
        entityId: created.id,
        docNumber: nomor,
        title: `Pengakuan Pendapatan ${nomor} (${proj.kode})`,
        amount: calc.pendapatanPeriodeIni,
        actorId: session.userId,
        actorEmail: session.email,
      })

      if (appr.status === 'disetujui') {
        await postRevenueJournal(tdb, client, created.id, {
          userId: session.userId,
          email: session.email,
        })
      }

      return { item: created, approvalStatus: appr.status }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'finance',
    action: 'edit',
    schema: patchSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const journal = await postRevenueJournal(tdb, client, input.id, {
        userId: session.userId,
        email: session.email,
      })
      return { journal }
    },
  })
}
