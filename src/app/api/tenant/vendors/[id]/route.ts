import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  masterVendors,
  tenantNotifications,
  vendorEvaluations,
  vendorLegalDocs,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { BusinessRuleError, OptimisticLockError, executeTenantMutation } from '@/lib/mutate'
import { getTenantAuthContext } from '@/lib/tenant-server'
import { computeLegalDocStatus } from '@/lib/vendor-calc'

const updateVendorSchema = z.object({
  version: z.number().int().positive(),
  nama: z.string().trim().min(2).optional(),
  kategori: z.enum(['Material', 'Subkontraktor', 'Sewa Alat', 'Jasa']).optional(),
  npwp: z.string().trim().max(40).optional().nullable(),
  alamat: z.string().trim().max(300).optional().nullable(),
  picNama: z.string().trim().max(120).optional().nullable(),
  picTelepon: z.string().trim().max(50).optional().nullable(),
  picEmail: z.string().trim().email().or(z.literal('')).optional().nullable(),
  bankName: z.string().trim().max(100).optional().nullable(),
  bankAccount: z.string().trim().max(100).optional().nullable(),
  terminBayarHari: z.coerce.number().int().min(0).max(365).optional(),
  status: z.enum(['calon', 'terverifikasi', 'aktif', 'ditangguhkan', 'blacklist']).optional(),
  blacklistReason: z.string().trim().max(500).optional().nullable(),
})

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  try {
    await assertModuleAccess(tenant.id, 'vendor-management-system', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const { id } = await context.params

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [vendor] = await tdb
      .select()
      .from(masterVendors)
      .where(and(eq(masterVendors.id, id), isNull(masterVendors.deletedAt)))
      .limit(1)
    if (!vendor) return null

    const rawDocs = await tdb
      .select()
      .from(vendorLegalDocs)
      .where(eq(vendorLegalDocs.vendorId, id))
      .orderBy(desc(vendorLegalDocs.createdAt))

    const now = new Date()
    const legalDocs = rawDocs.map((d) => {
      const st = computeLegalDocStatus(d.expiresAt, now)
      return {
        ...d,
        legalStatus: st.status,
        daysRemaining: st.daysRemaining,
      }
    })

    const evaluations = await tdb
      .select()
      .from(vendorEvaluations)
      .where(eq(vendorEvaluations.vendorId, id))
      .orderBy(desc(vendorEvaluations.createdAt))

    const scorecard =
      evaluations.length > 0
        ? {
            count: evaluations.length,
            avgTotal: Number(
              (evaluations.reduce((s, e) => s + Number(e.skorTotal), 0) / evaluations.length).toFixed(2)
            ),
            avgKualitas: Number(
              (evaluations.reduce((s, e) => s + Number(e.skorKualitas), 0) / evaluations.length).toFixed(2)
            ),
            avgHarga: Number(
              (evaluations.reduce((s, e) => s + Number(e.skorHarga), 0) / evaluations.length).toFixed(2)
            ),
            avgKetepatan: Number(
              (evaluations.reduce((s, e) => s + Number(e.skorKetepatan), 0) / evaluations.length).toFixed(2)
            ),
            avgPelayanan: Number(
              (evaluations.reduce((s, e) => s + Number(e.skorPelayanan), 0) / evaluations.length).toFixed(2)
            ),
          }
        : null

    return { vendor, legalDocs, evaluations, scorecard }
  })

  if (!data) {
    return NextResponse.json({ message: 'Vendor tidak ditemukan.' }, { status: 404 })
  }
  return NextResponse.json(data)
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params
  const rawBody = await req.json().catch(() => null)

  return executeTenantMutation({
    moduleSlug: 'vendor-management-system',
    action: 'edit',
    schema: updateVendorSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      const [existing] = await tdb
        .select()
        .from(masterVendors)
        .where(and(eq(masterVendors.id, id), isNull(masterVendors.deletedAt)))
        .limit(1)
      if (!existing) {
        throw new BusinessRuleError('Vendor tidak ditemukan.')
      }

      if (input.status === 'blacklist' && !input.blacklistReason?.trim()) {
        throw new BusinessRuleError('Alasan wajib diisi saat mem-blacklist vendor.')
      }

      const nextStatus = input.status ?? existing.status
      const [updated] = await tdb
        .update(masterVendors)
        .set({
          nama: input.nama ?? existing.nama,
          kategori: input.kategori ?? existing.kategori,
          npwp: input.npwp !== undefined ? input.npwp : existing.npwp,
          alamat: input.alamat !== undefined ? input.alamat : existing.alamat,
          picNama: input.picNama !== undefined ? input.picNama : existing.picNama,
          picTelepon: input.picTelepon !== undefined ? input.picTelepon : existing.picTelepon,
          picEmail: input.picEmail !== undefined ? input.picEmail || null : existing.picEmail,
          bankName: input.bankName !== undefined ? input.bankName : existing.bankName,
          bankAccount: input.bankAccount !== undefined ? input.bankAccount : existing.bankAccount,
          terminBayarHari: input.terminBayarHari ?? existing.terminBayarHari,
          status: nextStatus,
          blacklistReason:
            nextStatus === 'blacklist'
              ? input.blacklistReason ?? existing.blacklistReason
              : null,
          isActive: nextStatus !== 'blacklist' && nextStatus !== 'ditangguhkan',
          version: sql`${masterVendors.version} + 1`,
          updatedAt: new Date(),
          updatedBy: session.userId,
        })
        .where(and(eq(masterVendors.id, id), eq(masterVendors.version, input.version)))
        .returning()

      if (!updated) {
        throw new OptimisticLockError()
      }

      if (input.status === 'blacklist' && existing.status !== 'blacklist') {
        await tdb.insert(tenantNotifications).values({
          judul: `Vendor di-blacklist: ${updated.nama}`,
          pesan: `Alasan: ${updated.blacklistReason ?? '-'}`,
          tautan: '/module/vendor-management-system',
        })
      }

      await recordAuditTrail(tdb, {
        tableName: 'master_vendors',
        recordId: id,
        action: 'UPDATE',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: existing as unknown as Record<string, unknown>,
        newValues: updated as unknown as Record<string, unknown>,
      })

      return { item: updated }
    },
  })
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params
  return executeTenantMutation({
    moduleSlug: 'vendor-management-system',
    action: 'delete',
    schema: z.object({}),
    rawBody: {},
    handler: async ({ tdb, session }) => {
      const [existing] = await tdb
        .select()
        .from(masterVendors)
        .where(and(eq(masterVendors.id, id), isNull(masterVendors.deletedAt)))
        .limit(1)
      if (!existing) {
        throw new BusinessRuleError('Vendor tidak ditemukan.')
      }

      await tdb
        .update(masterVendors)
        .set({ deletedAt: new Date(), isActive: false, updatedBy: session.userId })
        .where(eq(masterVendors.id, id))

      await recordAuditTrail(tdb, {
        tableName: 'master_vendors',
        recordId: id,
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
