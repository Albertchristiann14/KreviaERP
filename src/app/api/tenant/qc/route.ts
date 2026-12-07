import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  masterVendors,
  projects,
  qcChecklistTemplateItems,
  qcChecklistTemplates,
  qcHoldPoints,
  qcInspectionItems,
  qcInspections,
  qcMaterialTests,
  qcNcrs,
  qcPunchLists,
  tenantProfiles,
  wbsItems,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { normalizeMoney, toNumber } from '@/lib/decimal'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { evaluateMaterialTestPass, evaluateQcInspectionResult } from '@/lib/qc-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createQcSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('template'),
    kode: z.string().trim().min(2),
    nama: z.string().trim().min(3),
    jenisPekerjaan: z.string().trim().default('umum'),
    items: z
      .array(
        z.object({
          uraian: z.string().trim().min(2),
          kriteria: z.string().trim().default(''),
          isKritis: z.boolean().default(false),
        }),
      )
      .min(1),
  }),
  z.object({
    kind: z.literal('inspection'),
    projectId: z.string().uuid(),
    wbsItemId: z.string().uuid().nullable().optional(),
    templateId: z.string().uuid().nullable().optional(),
    lokasi: z.string().trim().default(''),
    clientId: z.string().uuid().optional(),
    items: z
      .array(
        z.object({
          uraian: z.string().trim().min(2),
          isKritis: z.boolean().default(false),
          hasil: z.enum(['lulus', 'tidak_lulus', 'na']).default('lulus'),
          ukuranAktual: z.coerce.number().optional(),
          catatan: z.string().trim().optional(),
        }),
      )
      .min(1),
  }),
  z.object({
    kind: z.literal('hold_point'),
    projectId: z.string().uuid(),
    wbsItemId: z.string().uuid(),
    judul: z.string().trim().min(3),
    maxProgresTanpaQcPct: z.coerce.number().min(0).max(100).default(0),
    policy: z.enum(['block', 'warn']).default('block'),
  }),
  z.object({
    kind: z.literal('punch_list'),
    projectId: z.string().uuid(),
    lokasi: z.string().trim().default(''),
    uraian: z.string().trim().min(3),
    picVendorId: z.string().uuid().nullable().optional(),
    tenggat: z.string().datetime(),
  }),
  z.object({
    kind: z.literal('ncr'),
    projectId: z.string().uuid(),
    vendorId: z.string().uuid().nullable().optional(),
    sumber: z.enum(['inspeksi', 'uji_material', 'audit']).default('inspeksi'),
    uraian: z.string().trim().min(3),
    tingkatKeparahan: z.enum(['ringan', 'sedang', 'berat']).default('sedang'),
    akarMasalah: z.string().trim().optional(),
    capaTindakan: z.string().trim().optional(),
    estimasiBiaya: z.coerce.number().min(0).default(0),
    tenggat: z.string().datetime(),
  }),
  z.object({
    kind: z.literal('material_test'),
    projectId: z.string().uuid(),
    jenisUji: z.string().trim().min(2),
    hasilNilai: z.coerce.number(),
    syaratMinimum: z.coerce.number(),
    satuan: z.string().trim().default('MPa'),
    catatan: z.string().trim().optional(),
  }),
])

const patchQcSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('approve_inspection'), id: z.string().uuid() }),
  z.object({
    action: z.literal('update_punch_status'),
    id: z.string().uuid(),
    status: z.enum(['dikerjakan', 'diverifikasi', 'ditutup']),
  }),
  z.object({
    action: z.literal('update_ncr_status'),
    id: z.string().uuid(),
    status: z.enum(['dalam_perbaikan', 'diverifikasi', 'ditutup']),
  }),
])

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'qc-lapangan', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [templates, inspections, holdPoints, punchLists, ncrs, tests, projList, wbsList, vendors] =
      await Promise.all([
        tdb.select().from(qcChecklistTemplates).orderBy(desc(qcChecklistTemplates.createdAt)),
        tdb
          .select({ ins: qcInspections, projectNama: projects.nama })
          .from(qcInspections)
          .leftJoin(projects, eq(qcInspections.projectId, projects.id))
          .orderBy(desc(qcInspections.createdAt)),
        tdb
          .select({ hp: qcHoldPoints, projectNama: projects.nama, wbsNama: wbsItems.nama })
          .from(qcHoldPoints)
          .leftJoin(projects, eq(qcHoldPoints.projectId, projects.id))
          .leftJoin(wbsItems, eq(qcHoldPoints.wbsItemId, wbsItems.id)),
        tdb
          .select({ pl: qcPunchLists, projectNama: projects.nama })
          .from(qcPunchLists)
          .leftJoin(projects, eq(qcPunchLists.projectId, projects.id))
          .orderBy(desc(qcPunchLists.createdAt)),
        tdb
          .select({ ncr: qcNcrs, projectNama: projects.nama })
          .from(qcNcrs)
          .leftJoin(projects, eq(qcNcrs.projectId, projects.id))
          .orderBy(desc(qcNcrs.createdAt)),
        tdb
          .select({ t: qcMaterialTests, projectNama: projects.nama })
          .from(qcMaterialTests)
          .leftJoin(projects, eq(qcMaterialTests.projectId, projects.id))
          .orderBy(desc(qcMaterialTests.createdAt)),
        tdb.select({ id: projects.id, kode: projects.kode, nama: projects.nama }).from(projects).where(isNull(projects.deletedAt)),
        tdb.select({ id: wbsItems.id, projectId: wbsItems.projectId, kodeWbs: wbsItems.kodeWbs, nama: wbsItems.nama }).from(wbsItems),
        tdb.select({ id: masterVendors.id, nama: masterVendors.nama }).from(masterVendors).where(isNull(masterVendors.deletedAt)),
      ])

    const totalIns = inspections.length
    const passedIns = inspections.filter((i) => i.ins.hasilAkhir !== 'ditolak').length
    const passRatePct = totalIns > 0 ? Math.round((passedIns / totalIns) * 100) : 100
    const openPunchCount = punchLists.filter((p) => p.pl.status !== 'ditutup').length
    const openNcrCount = ncrs.filter((n) => n.ncr.status !== 'ditutup').length

    return {
      kpis: { totalIns, passRatePct, openPunchCount, openNcrCount },
      templates,
      inspections: inspections.map((x) => ({ ...x.ins, projectNama: x.projectNama ?? '-' })),
      holdPoints: holdPoints.map((x) => ({
        ...x.hp,
        projectNama: x.projectNama ?? '-',
        wbsNama: x.wbsNama ?? '-',
      })),
      punchLists: punchLists.map((x) => ({ ...x.pl, projectNama: x.projectNama ?? '-' })),
      ncrs: ncrs.map((x) => ({ ...x.ncr, projectNama: x.projectNama ?? '-' })),
      materialTests: tests.map((x) => ({ ...x.t, projectNama: x.projectNama ?? '-' })),
      meta: { projects: projList, wbsItems: wbsList, vendors },
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'qc-lapangan',
    action: 'create',
    schema: createQcSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const cc = profile?.companyCode ?? 'KRV'

      if (input.kind === 'template') {
        const [tpl] = await tdb
          .insert(qcChecklistTemplates)
          .values({
            kode: input.kode,
            nama: input.nama,
            jenisPekerjaan: input.jenisPekerjaan,
            createdBy: session.userId,
          })
          .returning()
        await tdb.insert(qcChecklistTemplateItems).values(
          input.items.map((it, idx) => ({
            templateId: tpl.id,
            uraian: it.uraian,
            kriteria: it.kriteria,
            isKritis: it.isKritis,
            urutan: idx,
          })),
        )
        return { statusCode: 201, data: { template: tpl } }
      }

      if (input.kind === 'inspection') {
        if (input.clientId) {
          const [dup] = await tdb
            .select()
            .from(qcInspections)
            .where(eq(qcInspections.clientId, input.clientId))
            .limit(1)
          if (dup) return { statusCode: 200, data: { inspection: dup, duplicateSkipped: true } }
        }
        const hasilAkhir = evaluateQcInspectionResult(input.items)
        const nomor = await nextDocumentNumber(client, {
          docType: 'qc_inspection',
          defaultPrefix: 'QC-INS',
          companyCode: cc,
        })
        const [ins] = await tdb
          .insert(qcInspections)
          .values({
            nomor,
            projectId: input.projectId,
            wbsItemId: input.wbsItemId ?? null,
            templateId: input.templateId ?? null,
            lokasi: input.lokasi,
            hasilAkhir,
            status: 'menunggu_approval',
            clientId: input.clientId ?? null,
            createdBy: session.userId,
          })
          .returning()

        await tdb.insert(qcInspectionItems).values(
          input.items.map((it) => ({
            inspectionId: ins.id,
            uraian: it.uraian,
            isKritis: it.isKritis,
            hasil: it.hasil,
            ukuranAktual: it.ukuranAktual !== undefined ? String(it.ukuranAktual) : null,
            catatan: it.catatan ?? null,
          })),
        )
        return { statusCode: 201, data: { inspection: ins } }
      }

      if (input.kind === 'hold_point') {
        const [hp] = await tdb
          .insert(qcHoldPoints)
          .values({
            projectId: input.projectId,
            wbsItemId: input.wbsItemId,
            judul: input.judul,
            maxProgresTanpaQcPct: toNumber(input.maxProgresTanpaQcPct).toFixed(4),
            policy: input.policy,
          })
          .returning()
        return { statusCode: 201, data: { holdPoint: hp } }
      }

      if (input.kind === 'punch_list') {
        const nomor = await nextDocumentNumber(client, {
          docType: 'qc_punch_list',
          defaultPrefix: 'PCH',
          companyCode: cc,
        })
        const [pl] = await tdb
          .insert(qcPunchLists)
          .values({
            nomor,
            projectId: input.projectId,
            lokasi: input.lokasi,
            uraian: input.uraian,
            picVendorId: input.picVendorId ?? null,
            tenggat: new Date(input.tenggat),
            createdBy: session.userId,
          })
          .returning()
        return { statusCode: 201, data: { punchList: pl } }
      }

      if (input.kind === 'ncr') {
        const nomor = await nextDocumentNumber(client, {
          docType: 'qc_ncr',
          defaultPrefix: 'NCR',
          companyCode: cc,
        })
        const [ncr] = await tdb
          .insert(qcNcrs)
          .values({
            nomor,
            projectId: input.projectId,
            vendorId: input.vendorId ?? null,
            sumber: input.sumber,
            uraian: input.uraian,
            tingkatKeparahan: input.tingkatKeparahan,
            akarMasalah: input.akarMasalah ?? null,
            capaTindakan: input.capaTindakan ?? null,
            estimasiBiaya: normalizeMoney(input.estimasiBiaya),
            tenggat: new Date(input.tenggat),
            createdBy: session.userId,
          })
          .returning()
        return { statusCode: 201, data: { ncr } }
      }

      // material_test
      const nomorSampel = await nextDocumentNumber(client, {
        docType: 'qc_material_test',
        defaultPrefix: 'UJI',
        companyCode: cc,
      })
      const statusLulus = evaluateMaterialTestPass(input.hasilNilai, input.syaratMinimum)
      const [test] = await tdb
        .insert(qcMaterialTests)
        .values({
          nomorSampel,
          projectId: input.projectId,
          jenisUji: input.jenisUji,
          hasilNilai: toNumber(input.hasilNilai).toFixed(4),
          syaratMinimum: toNumber(input.syaratMinimum).toFixed(4),
          satuan: input.satuan,
          statusLulus,
          catatan: input.catatan ?? null,
          createdBy: session.userId,
        })
        .returning()
      return { statusCode: 201, data: { materialTest: test } }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = (await req.json()) as { action?: string }
  const requiredAction = rawBody?.action === 'approve_inspection' ? 'approve' : 'edit'

  return executeTenantMutation({
    moduleSlug: 'qc-lapangan',
    action: requiredAction,
    schema: patchQcSchema,
    rawBody,
    handler: async ({ session, input, tdb }) => {
      if (input.action === 'approve_inspection') {
        const [ins] = await tdb
          .select()
          .from(qcInspections)
          .where(eq(qcInspections.id, input.id))
          .limit(1)
        if (!ins) throw new BusinessRuleError('Inspeksi QC tidak ditemukan.')
        if (ins.createdBy === session.userId) {
          throw new BusinessRuleError('Segregation of duties: pembuat inspeksi tidak boleh menyetujui sendiri.')
        }
        const nextStatus = ins.hasilAkhir === 'ditolak' ? 'ditolak' : 'disetujui'
        await tdb
          .update(qcInspections)
          .set({
            status: nextStatus,
            approvedBy: session.userId,
            approvedAt: new Date(),
            lockedAt: new Date(),
          })
          .where(eq(qcInspections.id, input.id))

        if (nextStatus === 'disetujui' && ins.wbsItemId) {
          await tdb
            .update(qcHoldPoints)
            .set({ isPassed: true, passedInspectionId: ins.id })
            .where(
              and(
                eq(qcHoldPoints.projectId, ins.projectId),
                eq(qcHoldPoints.wbsItemId, ins.wbsItemId),
              ),
            )
        }
        await recordAuditTrail(tdb, {
          actorId: session.userId,
          actorEmail: session.email,
          action: 'APPROVE',
          tableName: 'qc_inspections',
          recordId: ins.id,
          newValues: { status: nextStatus },
        })
        return { data: { status: nextStatus } }
      }

      if (input.action === 'update_punch_status') {
        await tdb
          .update(qcPunchLists)
          .set({
            status: input.status,
            closedAt: input.status === 'ditutup' ? new Date() : null,
          })
          .where(eq(qcPunchLists.id, input.id))
        return { data: { ok: true } }
      }

      await tdb
        .update(qcNcrs)
        .set({ status: input.status })
        .where(eq(qcNcrs.id, input.id))
      return { data: { ok: true } }
    },
  })
}
