import { NextRequest, NextResponse } from 'next/server'
import { asc, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  projects,
  tenantProfiles,
  tenantRoles,
  tenantUserRoles,
  tenantUsers,
  warehouseUserAccess,
  warehouses,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createWarehouseSchema = z.object({
  kode: z.string().trim().max(40).optional(),
  nama: z.string().trim().min(2, 'Nama gudang wajib diisi.'),
  tipe: z.enum(['pusat', 'proyek']).default('pusat'),
  projectId: z.string().uuid().optional().nullable(),
  alamat: z.string().trim().max(300).optional().nullable(),
  rakBin: z.string().trim().max(120).optional().nullable(),
  allowedUserIds: z.array(z.string().uuid()).optional(),
})

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  try {
    await assertModuleAccess(tenant.id, 'inventory', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const userRoles = await tdb
      .select({ kode: tenantRoles.kode })
      .from(tenantUserRoles)
      .innerJoin(tenantRoles, eq(tenantUserRoles.roleId, tenantRoles.id))
      .where(eq(tenantUserRoles.userId, session.userId))

    const isPrivileged = userRoles.some(
      (r) => r.kode === 'super_admin' || r.kode === 'admin' || r.kode === 'auditor'
    )

    const allWarehouses = await tdb
      .select()
      .from(warehouses)
      .where(isNull(warehouses.deletedAt))
      .orderBy(asc(warehouses.kode))

    const accessRows = await tdb.select().from(warehouseUserAccess)
    const projectRows = await tdb
      .select({ id: projects.id, kode: projects.kode, nama: projects.nama })
      .from(projects)
      .where(isNull(projects.deletedAt))
      .orderBy(asc(projects.kode))

    const users = await tdb
      .select({ id: tenantUsers.id, nama: tenantUsers.nama, email: tenantUsers.email })
      .from(tenantUsers)
      .where(eq(tenantUsers.status, 'aktif'))

    const visibleWarehouses = allWarehouses.filter((w) => {
      if (isPrivileged) return true
      const whAccess = accessRows.filter((a) => a.warehouseId === w.id)
      return whAccess.length === 0 || whAccess.some((a) => a.userId === session.userId)
    })

    return {
      items: visibleWarehouses.map((w) => ({
        ...w,
        allowedUserIds: accessRows
          .filter((a) => a.warehouseId === w.id)
          .map((a) => a.userId),
      })),
      projects: projectRows,
      users,
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'inventory',
    action: 'create',
    schema: createWarehouseSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const kode =
        input.kode && input.kode.length > 0
          ? input.kode.toUpperCase()
          : await nextDocumentNumber(client, {
              docType: 'warehouse',
              defaultPrefix: 'GDG',
              companyCode: profile?.companyCode ?? 'KRV',
            })

      const [created] = await tdb
        .insert(warehouses)
        .values({
          kode,
          nama: input.nama,
          tipe: input.tipe,
          projectId: input.tipe === 'proyek' ? input.projectId || null : null,
          alamat: input.alamat || null,
          rakBin: input.rakBin || null,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      if (input.allowedUserIds && input.allowedUserIds.length > 0) {
        await tdb.insert(warehouseUserAccess).values(
          input.allowedUserIds.map((userId) => ({
            warehouseId: created.id,
            userId,
          }))
        )
      }

      await recordAuditTrail(tdb, {
        tableName: 'warehouses',
        recordId: created.id,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: null,
        newValues: created as unknown as Record<string, unknown>,
      })

      return { item: created }
    },
  })
}

export async function DELETE(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id') ?? ''
  if (!id) {
    return NextResponse.json({ message: 'id gudang wajib diisi.' }, { status: 400 })
  }

  return executeTenantMutation({
    moduleSlug: 'inventory',
    action: 'delete',
    schema: z.object({}),
    rawBody: {},
    handler: async ({ tdb, session }) => {
      const [existing] = await tdb
        .select()
        .from(warehouses)
        .where(eq(warehouses.id, id))
        .limit(1)
      if (!existing || existing.deletedAt) {
        throw new BusinessRuleError('Gudang tidak ditemukan.')
      }

      await tdb
        .update(warehouses)
        .set({ deletedAt: new Date(), isActive: false, updatedBy: session.userId })
        .where(eq(warehouses.id, id))

      await recordAuditTrail(tdb, {
        tableName: 'warehouses',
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
