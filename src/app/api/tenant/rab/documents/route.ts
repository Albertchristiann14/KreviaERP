import { desc, eq, isNull } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import { projects, rabDocuments, rabItems, tenantProfiles } from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { toNumber } from '@/lib/decimal'
import { executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }
  try {
    await assertModuleAccess(tenant.id, 'rab-estimasi-biaya', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [docs, projectRows] = await Promise.all([
      tdb.select().from(rabDocuments).orderBy(desc(rabDocuments.updatedAt)),
      tdb
        .select({
          id: projects.id,
          kode: projects.kode,
          nama: projects.nama,
          nilaiKontrak: projects.nilaiKontrak,
        })
        .from(projects)
        .where(isNull(projects.deletedAt)),
    ])

    const projectMap = new Map(projectRows.map((p) => [p.id, p]))
    const enriched = docs.map((d) => {
      const p = projectMap.get(d.projectId)
      return {
        ...d,
        projectNama: p?.nama ?? '—',
        projectKode: p?.kode ?? '—',
        nilaiKontrak: p?.nilaiKontrak ?? '0.00',
      }
    })

    const totalRab = docs.reduce((s, d) => s + toNumber(d.grandTotal), 0)
    const approvedRab = docs
      .filter((d) => d.status === 'disetujui')
      .reduce((s, d) => s + toNumber(d.grandTotal), 0)
    const pendingRevision = docs.filter(
      (d) => d.status === 'dikembalikan' || d.status === 'ditolak',
    ).length
    const totalContract = projectRows.reduce((s, p) => s + toNumber(p.nilaiKontrak), 0)
    const variance = totalContract - approvedRab

    return {
      documents: enriched,
      projects: projectRows,
      kpis: { totalRab, approvedRab, pendingRevision, variance },
    }
  })

  return NextResponse.json(data)
}

const createRabSchema = z.object({
  projectId: z.string().uuid(),
  judul: z.string().min(3),
  sourceRabId: z.string().uuid().optional(),
  revisionReason: z.string().optional(),
})

export async function POST(request: NextRequest) {
  const rawBody = await request.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'rab-estimasi-biaya',
    action: 'create',
    schema: createRabSchema,
    rawBody,
    handler: async ({ tdb, client, session, input, tenant }) => {
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const rabCfg = profile?.rabConfig ?? {
        defaultOverheadPercent: '10.00',
        defaultProfitPercent: '5.00',
        defaultPpnPercent: '11.00',
        roundingMode: 'thousand' as const,
      }

      const existingDocs = await tdb
        .select()
        .from(rabDocuments)
        .where(eq(rabDocuments.projectId, input.projectId))

      const nextVersionNum =
        existingDocs.length > 0
          ? Math.max(...existingDocs.map((d) => d.versionNumber)) + 1
          : 1

      const nomor = await nextDocumentNumber(client, {
        docType: 'RAB',
        defaultPrefix: 'RAB',
        companyCode: profile?.companyCode ?? tenant.slug.slice(0, 4),
      })

      let sourceDoc: typeof rabDocuments.$inferSelect | undefined
      if (input.sourceRabId) {
        ;[sourceDoc] = await tdb
          .select()
          .from(rabDocuments)
          .where(eq(rabDocuments.id, input.sourceRabId))
          .limit(1)
      }

      const [created] = await tdb
        .insert(rabDocuments)
        .values({
          projectId: input.projectId,
          nomor,
          judul: input.judul.trim(),
          versionNumber: nextVersionNum,
          status: 'draft',
          isActiveBudget: false,
          overheadPercent: sourceDoc?.overheadPercent ?? rabCfg.defaultOverheadPercent,
          profitPercent: sourceDoc?.profitPercent ?? rabCfg.defaultProfitPercent,
          ppnPercent: sourceDoc?.ppnPercent ?? rabCfg.defaultPpnPercent,
          roundingMode: sourceDoc?.roundingMode ?? rabCfg.roundingMode,
          subtotalLangsung: sourceDoc?.subtotalLangsung ?? '0.00',
          nilaiOverheadProfit: sourceDoc?.nilaiOverheadProfit ?? '0.00',
          nilaiPpn: sourceDoc?.nilaiPpn ?? '0.00',
          grandTotal: sourceDoc?.grandTotal ?? '0.00',
          revisionReason: input.revisionReason?.trim() || null,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      // Salin item bila ini merupakan revisi dari versi sebelumnya
      if (sourceDoc) {
        const sourceItems = await tdb
          .select()
          .from(rabItems)
          .where(eq(rabItems.rabId, sourceDoc.id))
        if (sourceItems.length > 0) {
          await tdb.insert(rabItems).values(
            sourceItems.map((it) => ({
              rabId: created.id,
              wbsItemId: it.wbsItemId,
              sectionTitle: it.sectionTitle,
              kode: it.kode,
              uraian: it.uraian,
              satuan: it.satuan,
              kategoriBiaya: it.kategoriBiaya,
              ahspId: it.ahspId,
              volume: it.volume,
              hargaSatuan: it.hargaSatuan,
              jumlah: it.jumlah,
              bobotPercent: it.bobotPercent,
              isSectionHeader: it.isSectionHeader,
              urutan: it.urutan,
            })),
          )
        }
      }

      await recordAuditTrail(tdb, {
        tableName: 'rab_documents',
        recordId: created.id,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        newValues: created as unknown as Record<string, unknown>,
      })

      return { document: created }
    },
  })
}
