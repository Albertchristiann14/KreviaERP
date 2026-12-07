import { NextRequest, NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  dailyReportActivities,
  dailyReportEquipments,
  dailyReportLabors,
  dailyReportPhotos,
  dailyReports,
  goodsReceipts,
  materialIssues,
  projects,
  tenantProfiles,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const patchDailySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('verify') }),
  z.object({
    action: z.literal('revise'),
    reason: z.string().trim().min(5, 'Alasan revisi wajib diisi (minimal 5 karakter).'),
    kendala: z.string().trim().optional(),
    rencanaBesok: z.string().trim().optional(),
  }),
])

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'laporan-harian-lapangan', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const { id } = await context.params
  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [row] = await tdb
      .select({ report: dailyReports, projectNama: projects.nama })
      .from(dailyReports)
      .leftJoin(projects, eq(dailyReports.projectId, projects.id))
      .where(and(eq(dailyReports.id, id), isNull(dailyReports.deletedAt)))
      .limit(1)
    if (!row) return null

    const [labors, equipments, activities, photos, grnRefs, issueRefs] = await Promise.all([
      tdb.select().from(dailyReportLabors).where(eq(dailyReportLabors.reportId, id)),
      tdb.select().from(dailyReportEquipments).where(eq(dailyReportEquipments.reportId, id)),
      tdb.select().from(dailyReportActivities).where(eq(dailyReportActivities.reportId, id)),
      tdb.select().from(dailyReportPhotos).where(eq(dailyReportPhotos.reportId, id)),
      // Referensi otomatis material masuk (GRN Fase 3) pada proyek
      tdb
        .select({ id: goodsReceipts.id, nomor: goodsReceipts.nomor, tanggal: goodsReceipts.tanggalTerima, status: goodsReceipts.status })
        .from(goodsReceipts)
        .where(eq(goodsReceipts.projectId, row.report.projectId))
        .limit(10),
      // Referensi otomatis material keluar (Pemakaian Fase 3) pada proyek
      tdb
        .select({ id: materialIssues.id, nomor: materialIssues.nomor, tanggal: materialIssues.tanggalKeluar, totalNilai: materialIssues.totalNilai })
        .from(materialIssues)
        .where(eq(materialIssues.projectId, row.report.projectId))
        .limit(10),
    ])

    return {
      report: { ...row.report, projectNama: row.projectNama ?? '-' },
      labors,
      equipments,
      activities,
      photos,
      materialReferences: { grns: grnRefs, issues: issueRefs },
    }
  })

  if (!data) return NextResponse.json({ message: 'Laporan harian tidak ditemukan.' }, { status: 404 })
  return NextResponse.json(data)
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params
  const rawBody = (await req.json()) as { action?: string }
  const requiredAction = rawBody?.action === 'verify' ? 'approve' : 'edit'

  return executeTenantMutation({
    moduleSlug: 'laporan-harian-lapangan',
    action: requiredAction,
    schema: patchDailySchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const [existing] = await tdb
        .select()
        .from(dailyReports)
        .where(and(eq(dailyReports.id, id), isNull(dailyReports.deletedAt)))
        .limit(1)
      if (!existing) throw new BusinessRuleError('Laporan harian tidak ditemukan.')

      if (input.action === 'verify') {
        if (existing.lockedAt || existing.status === 'disetujui') {
          throw new BusinessRuleError('Laporan harian sudah disetujui dan terkunci.')
        }
        if (existing.createdBy === session.userId) {
          throw new BusinessRuleError(
            'Segregation of duties: pembuat laporan harian tidak boleh memverifikasi laporannya sendiri.',
          )
        }
        const [updated] = await tdb
          .update(dailyReports)
          .set({
            status: 'disetujui',
            verifiedBy: session.userId,
            verifiedAt: new Date(),
            lockedAt: new Date(),
            updatedAt: new Date(),
            updatedBy: session.userId,
          })
          .where(eq(dailyReports.id, id))
          .returning()

        await recordAuditTrail(tdb, {
          actorId: session.userId,
          actorEmail: session.email,
          action: 'VERIFY',
          tableName: 'daily_reports',
          recordId: id,
          newValues: { status: 'disetujui' },
        })
        return { data: { report: updated } }
      }

      // revise locked report
      if (existing.status !== 'disetujui') {
        throw new BusinessRuleError('Hanya laporan disetujui yang memerlukan dokumen revisi.')
      }

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const revNomor = await nextDocumentNumber(client, {
        docType: 'daily_report',
        defaultPrefix: 'LHL-REV',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [rev] = await tdb
        .insert(dailyReports)
        .values({
          nomor: revNomor,
          projectId: existing.projectId,
          tanggal: existing.tanggal,
          tanggalStr: existing.tanggalStr,
          cuacaPagi: existing.cuacaPagi,
          cuacaSiang: existing.cuacaSiang,
          cuacaSore: existing.cuacaSore,
          jamKerjaEfektif: existing.jamKerjaEfektif,
          totalPekerja: existing.totalPekerja,
          totalManHours: existing.totalManHours,
          kendala: input.kendala ?? existing.kendala,
          rencanaBesok: input.rencanaBesok ?? existing.rencanaBesok,
          status: 'draft',
          isRevision: true,
          parentReportId: existing.id,
          revisionReason: input.reason,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'INSERT',
        tableName: 'daily_reports',
        recordId: rev.id,
        newValues: { nomor: rev.nomor, parentReportId: id, reason: input.reason },
      })

      return { data: { report: rev } }
    },
  })
}
