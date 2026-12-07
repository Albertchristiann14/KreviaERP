import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  projectCorrespondences,
  projectDrawings,
  projectMeetingActions,
  projectMeetingMinutes,
  projectRfis,
  projectSubmittals,
  projectTransmittals,
  projects,
  tenantProfiles,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createDocSchema = z.discriminatedUnion('docKind', [
  z.object({
    docKind: z.literal('drawing'),
    projectId: z.string().uuid(),
    nomorGambar: z.string().trim().min(2),
    judul: z.string().trim().min(2),
    disiplin: z.enum(['arsitektur', 'struktur', 'mep', 'sipil']).default('struktur'),
    skala: z.string().trim().default('1:100'),
    revisi: z.string().trim().default('0'),
    status: z.enum(['for_review', 'ifc']).default('ifc'),
  }),
  z.object({
    docKind: z.literal('transmittal'),
    projectId: z.string().uuid(),
    tujuanPihak: z.enum(['owner', 'konsultan', 'subkon', 'vendor']).default('owner'),
    namaPenerima: z.string().trim().min(2),
    maksud: z.enum(['persetujuan', 'informasi', 'konstruksi']).default('persetujuan'),
    daftarDokumen: z.array(z.string().trim()).min(1),
    batasRespons: z.string().datetime().optional(),
  }),
  z.object({
    docKind: z.literal('rfi'),
    projectId: z.string().uuid(),
    drawingId: z.string().uuid().nullable().optional(),
    judul: z.string().trim().min(3),
    pertanyaan: z.string().trim().min(5),
    tenggatJawaban: z.string().datetime(),
  }),
  z.object({
    docKind: z.literal('submittal'),
    projectId: z.string().uuid(),
    jenis: z.enum(['material', 'shop_drawing', 'metode_kerja', 'sampel']).default('material'),
    judul: z.string().trim().min(3),
    tenggatReview: z.string().datetime(),
  }),
  z.object({
    docKind: z.literal('meeting'),
    projectId: z.string().uuid(),
    jenisRapat: z.enum(['mingguan', 'owner', 'koordinasi', 'k3']).default('mingguan'),
    judul: z.string().trim().min(3),
    peserta: z.string().trim().default(''),
    agenda: z.string().trim().default(''),
    keputusan: z.string().trim().default(''),
    actions: z
      .array(
        z.object({
          uraian: z.string().trim().min(2),
          picEmail: z.string().trim().email(),
          tenggat: z.string().datetime(),
        }),
      )
      .default([]),
  }),
  z.object({
    docKind: z.literal('correspondence'),
    projectId: z.string().uuid(),
    arah: z.enum(['masuk', 'keluar']).default('masuk'),
    pihak: z.string().trim().min(2),
    perihal: z.string().trim().min(3),
  }),
])

const patchDocSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('acknowledge_drawing'), id: z.string().uuid() }),
  z.object({
    action: z.literal('answer_rfi'),
    id: z.string().uuid(),
    jawaban: z.string().trim().min(3),
    hasCostTimeImpact: z.boolean().default(false),
  }),
  z.object({
    action: z.literal('review_submittal'),
    id: z.string().uuid(),
    status: z.enum(['disetujui', 'disetujui_catatan', 'ditolak']),
    catatanReview: z.string().trim().optional(),
  }),
  z.object({ action: z.literal('complete_action_item'), id: z.string().uuid() }),
])

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'dokumen-proyek', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const projectId = req.nextUrl.searchParams.get('projectId') || undefined

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [drawings, transmittals, rfis, submittals, meetings, actions, correspondences, projList] =
      await Promise.all([
        tdb
          .select({ d: projectDrawings, projectNama: projects.nama })
          .from(projectDrawings)
          .leftJoin(projects, eq(projectDrawings.projectId, projects.id))
          .where(
            and(
              isNull(projectDrawings.deletedAt),
              projectId ? eq(projectDrawings.projectId, projectId) : undefined,
            ),
          )
          .orderBy(desc(projectDrawings.createdAt)),
        tdb
          .select({ t: projectTransmittals, projectNama: projects.nama })
          .from(projectTransmittals)
          .leftJoin(projects, eq(projectTransmittals.projectId, projects.id))
          .where(projectId ? eq(projectTransmittals.projectId, projectId) : undefined)
          .orderBy(desc(projectTransmittals.createdAt)),
        tdb
          .select({ r: projectRfis, projectNama: projects.nama })
          .from(projectRfis)
          .leftJoin(projects, eq(projectRfis.projectId, projects.id))
          .where(projectId ? eq(projectRfis.projectId, projectId) : undefined)
          .orderBy(desc(projectRfis.createdAt)),
        tdb
          .select({ s: projectSubmittals, projectNama: projects.nama })
          .from(projectSubmittals)
          .leftJoin(projects, eq(projectSubmittals.projectId, projects.id))
          .where(projectId ? eq(projectSubmittals.projectId, projectId) : undefined)
          .orderBy(desc(projectSubmittals.createdAt)),
        tdb
          .select({ m: projectMeetingMinutes, projectNama: projects.nama })
          .from(projectMeetingMinutes)
          .leftJoin(projects, eq(projectMeetingMinutes.projectId, projects.id))
          .where(projectId ? eq(projectMeetingMinutes.projectId, projectId) : undefined)
          .orderBy(desc(projectMeetingMinutes.createdAt)),
        tdb.select().from(projectMeetingActions),
        tdb
          .select({ c: projectCorrespondences, projectNama: projects.nama })
          .from(projectCorrespondences)
          .leftJoin(projects, eq(projectCorrespondences.projectId, projects.id))
          .where(projectId ? eq(projectCorrespondences.projectId, projectId) : undefined)
          .orderBy(desc(projectCorrespondences.createdAt)),
        tdb
          .select({ id: projects.id, kode: projects.kode, nama: projects.nama })
          .from(projects)
          .where(isNull(projects.deletedAt)),
      ])

    const now = new Date()
    const activeDrawings = drawings.filter((x) => x.d.isCurrent).length
    const openRfis = rfis.filter((x) => x.r.status === 'terbuka').length
    const pendingSubmittals = submittals.filter((x) =>
      ['diajukan', 'direview'].includes(x.s.status),
    ).length
    const overdueActions = actions.filter(
      (a) => a.status === 'terbuka' && a.tenggat < now,
    ).length

    return {
      kpis: { activeDrawings, openRfis, pendingSubmittals, overdueActions },
      drawings: drawings.map((x) => ({ ...x.d, projectNama: x.projectNama ?? '-' })),
      transmittals: transmittals.map((x) => ({ ...x.t, projectNama: x.projectNama ?? '-' })),
      rfis: rfis.map((x) => ({ ...x.r, projectNama: x.projectNama ?? '-' })),
      submittals: submittals.map((x) => ({ ...x.s, projectNama: x.projectNama ?? '-' })),
      meetings: meetings.map((x) => ({
        ...x.m,
        projectNama: x.projectNama ?? '-',
        actions: actions.filter((a) => a.meetingId === x.m.id),
      })),
      correspondences: correspondences.map((x) => ({ ...x.c, projectNama: x.projectNama ?? '-' })),
      projects: projList,
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'dokumen-proyek',
    action: 'create',
    schema: createDocSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const cc = profile?.companyCode ?? 'KRV'

      if (input.docKind === 'drawing') {
        // Tandai revisi lama gambar yang sama sebagai Superseded
        await tdb
          .update(projectDrawings)
          .set({ isCurrent: false, status: 'superseded' })
          .where(
            and(
              eq(projectDrawings.projectId, input.projectId),
              eq(projectDrawings.nomorGambar, input.nomorGambar),
              eq(projectDrawings.isCurrent, true),
            ),
          )

        const [created] = await tdb
          .insert(projectDrawings)
          .values({
            projectId: input.projectId,
            nomorGambar: input.nomorGambar,
            judul: input.judul,
            disiplin: input.disiplin,
            skala: input.skala,
            revisi: input.revisi,
            status: input.status,
            isCurrent: true,
            createdBy: session.userId,
          })
          .returning()

        await recordAuditTrail(tdb, {
          actorId: session.userId,
          actorEmail: session.email,
          action: 'INSERT',
          tableName: 'project_drawings',
          recordId: created.id,
          newValues: { nomorGambar: created.nomorGambar, revisi: created.revisi },
        })

        return { statusCode: 201, data: { drawing: created } }
      }

      if (input.docKind === 'transmittal') {
        const nomor = await nextDocumentNumber(client, {
          docType: 'project_transmittal',
          defaultPrefix: 'TRN',
          companyCode: cc,
        })
        const [created] = await tdb
          .insert(projectTransmittals)
          .values({
            nomor,
            projectId: input.projectId,
            tujuanPihak: input.tujuanPihak,
            namaPenerima: input.namaPenerima,
            maksud: input.maksud,
            daftarDokumen: input.daftarDokumen,
            batasRespons: input.batasRespons ? new Date(input.batasRespons) : null,
            status: 'dikirim',
            createdBy: session.userId,
          })
          .returning()
        return { statusCode: 201, data: { transmittal: created } }
      }

      if (input.docKind === 'rfi') {
        const nomor = await nextDocumentNumber(client, {
          docType: 'project_rfi',
          defaultPrefix: 'RFI',
          companyCode: cc,
        })
        const [created] = await tdb
          .insert(projectRfis)
          .values({
            nomor,
            projectId: input.projectId,
            drawingId: input.drawingId ?? null,
            judul: input.judul,
            pertanyaan: input.pertanyaan,
            tenggatJawaban: new Date(input.tenggatJawaban),
            status: 'terbuka',
            createdBy: session.userId,
          })
          .returning()
        return { statusCode: 201, data: { rfi: created } }
      }

      if (input.docKind === 'submittal') {
        const nomor = await nextDocumentNumber(client, {
          docType: 'project_submittal',
          defaultPrefix: 'SBM',
          companyCode: cc,
        })
        const [created] = await tdb
          .insert(projectSubmittals)
          .values({
            nomor,
            projectId: input.projectId,
            jenis: input.jenis,
            judul: input.judul,
            tenggatReview: new Date(input.tenggatReview),
            status: 'diajukan',
            createdBy: session.userId,
          })
          .returning()
        return { statusCode: 201, data: { submittal: created } }
      }

      if (input.docKind === 'meeting') {
        const nomor = await nextDocumentNumber(client, {
          docType: 'project_meeting',
          defaultPrefix: 'MOM',
          companyCode: cc,
        })
        const [created] = await tdb
          .insert(projectMeetingMinutes)
          .values({
            nomor,
            projectId: input.projectId,
            jenisRapat: input.jenisRapat,
            judul: input.judul,
            peserta: input.peserta,
            agenda: input.agenda,
            keputusan: input.keputusan,
            createdBy: session.userId,
          })
          .returning()
        if (input.actions.length > 0) {
          await tdb.insert(projectMeetingActions).values(
            input.actions.map((a) => ({
              meetingId: created.id,
              uraian: a.uraian,
              picEmail: a.picEmail,
              tenggat: new Date(a.tenggat),
              status: 'terbuka',
            })),
          )
        }
        return { statusCode: 201, data: { meeting: created } }
      }

      // correspondence
      const nomor = await nextDocumentNumber(client, {
        docType: 'project_correspondence',
        defaultPrefix: input.arah === 'masuk' ? 'SRT-M' : 'SRT-K',
        companyCode: cc,
      })
      const [created] = await tdb
        .insert(projectCorrespondences)
        .values({
          nomor,
          projectId: input.projectId,
          arah: input.arah,
          pihak: input.pihak,
          perihal: input.perihal,
          createdBy: session.userId,
        })
        .returning()
      return { statusCode: 201, data: { correspondence: created } }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'dokumen-proyek',
    action: 'edit',
    schema: patchDocSchema,
    rawBody,
    handler: async ({ session, input, tdb }) => {
      if (input.action === 'acknowledge_drawing') {
        const [d] = await tdb
          .select()
          .from(projectDrawings)
          .where(eq(projectDrawings.id, input.id))
          .limit(1)
        if (!d) throw new BusinessRuleError('Gambar tidak ditemukan.')
        const list = Array.from(new Set([...(d.acknowledgedByEmails ?? []), session.email]))
        await tdb
          .update(projectDrawings)
          .set({ acknowledgedByEmails: list })
          .where(eq(projectDrawings.id, input.id))
        return { data: { acknowledgedByEmails: list } }
      }

      if (input.action === 'answer_rfi') {
        const [rfi] = await tdb
          .select()
          .from(projectRfis)
          .where(eq(projectRfis.id, input.id))
          .limit(1)
        if (!rfi) throw new BusinessRuleError('RFI tidak ditemukan.')
        if (rfi.createdBy === session.userId) {
          throw new BusinessRuleError('Segregation of duties: penjawab RFI tidak boleh sama dengan pembuat RFI.')
        }
        const [updated] = await tdb
          .update(projectRfis)
          .set({
            jawaban: input.jawaban,
            penjawab: session.email,
            answeredAt: new Date(),
            hasCostTimeImpact: input.hasCostTimeImpact,
            status: 'dijawab',
          })
          .where(eq(projectRfis.id, input.id))
          .returning()
        return { data: { rfi: updated } }
      }

      if (input.action === 'review_submittal') {
        const [updated] = await tdb
          .update(projectSubmittals)
          .set({ status: input.status, catatanReview: input.catatanReview ?? null })
          .where(eq(projectSubmittals.id, input.id))
          .returning()
        return { data: { submittal: updated } }
      }

      // complete_action_item
      await tdb
        .update(projectMeetingActions)
        .set({ status: 'selesai' })
        .where(eq(projectMeetingActions.id, input.id))
      return { data: { completed: true } }
    },
  })
}
