import { NextRequest, NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { masterVendors, tenantNotifications, vendorLegalDocs } from '@/db/tenant/schema'
import { recordAuditTrail } from '@/lib/audit-trail'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { computeLegalDocStatus } from '@/lib/vendor-calc'

const createLegalDocSchema = z.object({
  docType: z.enum(['NIB', 'SIUP', 'SBU', 'NPWP', 'AKTA', 'SERTIFIKAT', 'LAINNYA']),
  docNumber: z.string().trim().min(2, 'Nomor dokumen wajib diisi.'),
  issuedAt: z.string().optional().nullable(),
  expiresAt: z.string().optional().nullable(),
  attachmentId: z.string().uuid().optional().nullable(),
  catatan: z.string().trim().max(300).optional().nullable(),
})

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params
  const rawBody = await req.json().catch(() => null)

  return executeTenantMutation({
    moduleSlug: 'vendor-management-system',
    action: 'edit',
    schema: createLegalDocSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      const [vendor] = await tdb
        .select()
        .from(masterVendors)
        .where(and(eq(masterVendors.id, id), isNull(masterVendors.deletedAt)))
        .limit(1)
      if (!vendor) {
        throw new BusinessRuleError('Vendor tidak ditemukan.')
      }

      const issuedAt = input.issuedAt ? new Date(input.issuedAt) : null
      const expiresAt = input.expiresAt ? new Date(input.expiresAt) : null

      const [created] = await tdb
        .insert(vendorLegalDocs)
        .values({
          vendorId: id,
          docType: input.docType,
          docNumber: input.docNumber,
          issuedAt: issuedAt && !Number.isNaN(issuedAt.getTime()) ? issuedAt : null,
          expiresAt: expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt : null,
          attachmentId: input.attachmentId || null,
          catatan: input.catatan || null,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      // Sinkronkan ringkasan legal doc terbaru ke master_vendors
      await tdb
        .update(masterVendors)
        .set({
          legalDocNumber: `${input.docType} ${input.docNumber}`,
          legalDocExpiresAt: created.expiresAt,
          updatedAt: new Date(),
          updatedBy: session.userId,
        })
        .where(eq(masterVendors.id, id))

      const st = computeLegalDocStatus(created.expiresAt)
      if (st.status === 'segera_berakhir' || st.status === 'kedaluwarsa') {
        await tdb.insert(tenantNotifications).values({
          judul:
            st.status === 'kedaluwarsa'
              ? `Dokumen legal kedaluwarsa: ${vendor.nama}`
              : `Dokumen legal segera berakhir: ${vendor.nama}`,
          pesan: `${input.docType} (${input.docNumber}) ${
            st.status === 'kedaluwarsa'
              ? 'sudah kedaluwarsa.'
              : `akan berakhir dalam ${st.daysRemaining} hari.`
          }`,
          tautan: `/module/vendor-management-system`,
        })
      }

      await recordAuditTrail(tdb, {
        tableName: 'vendor_legal_docs',
        recordId: created.id,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: null,
        newValues: created as unknown as Record<string, unknown>,
      })

      return { item: { ...created, legalStatus: st.status, daysRemaining: st.daysRemaining } }
    },
  })
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params
  const docId = req.nextUrl.searchParams.get('docId') ?? ''
  if (!docId) {
    return NextResponse.json({ message: 'docId wajib diisi.' }, { status: 400 })
  }

  return executeTenantMutation({
    moduleSlug: 'vendor-management-system',
    action: 'edit',
    schema: z.object({}),
    rawBody: {},
    handler: async ({ tdb, session }) => {
      const [existing] = await tdb
        .select()
        .from(vendorLegalDocs)
        .where(and(eq(vendorLegalDocs.id, docId), eq(vendorLegalDocs.vendorId, id)))
        .limit(1)
      if (!existing) {
        throw new BusinessRuleError('Dokumen legal tidak ditemukan.')
      }

      await tdb.delete(vendorLegalDocs).where(eq(vendorLegalDocs.id, docId))

      await recordAuditTrail(tdb, {
        tableName: 'vendor_legal_docs',
        recordId: docId,
        action: 'DELETE',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: existing as unknown as Record<string, unknown>,
        newValues: null,
      })

      return { ok: true }
    },
  })
}
