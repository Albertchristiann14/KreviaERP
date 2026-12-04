import { eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import { tenantPermissions, tenantRoles, tenantUserRoles } from '@/db/tenant/schema'
import { assertModuleAccess, getEnabledModules } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { executeTenantMutation } from '@/lib/mutate'
import { getTenantAuthContext } from '@/lib/tenant-server'

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  try {
    await assertModuleAccess(tenant.id, 'user-security', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const [{ enabledModules }, rbac] = await Promise.all([
    getEnabledModules(tenant.id),
    withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
      const [roles, permissions, userRoles] = await Promise.all([
        tdb.select().from(tenantRoles),
        tdb.select().from(tenantPermissions),
        tdb.select().from(tenantUserRoles),
      ])
      return { roles, permissions, userRoles }
    }),
  ])

  return NextResponse.json({
    modules: enabledModules.map((m) => ({ slug: m.slug, nama: m.nama, kategori: m.kategori })),
    ...rbac,
  })
}

const updateRbacSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('permissions'),
    roleId: z.number().int().positive(),
    permissions: z.array(
      z.object({
        moduleSlug: z.string().min(1),
        canView: z.boolean(),
        canCreate: z.boolean(),
        canEdit: z.boolean(),
        canDelete: z.boolean(),
        canApprove: z.boolean(),
        canExport: z.boolean(),
      }),
    ),
  }),
  z.object({
    kind: z.literal('assign_role'),
    userId: z.string().uuid(),
    roleId: z.number().int().positive(),
  }),
])

export async function PUT(request: NextRequest) {
  const rawBody = await request.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'user-security',
    action: 'edit',
    schema: updateRbacSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      if (input.kind === 'assign_role') {
        await tdb.delete(tenantUserRoles).where(eq(tenantUserRoles.userId, input.userId))
        await tdb.insert(tenantUserRoles).values({
          userId: input.userId,
          roleId: input.roleId,
        })
        await recordAuditTrail(tdb, {
          tableName: 'user_roles',
          recordId: input.userId,
          action: 'UPDATE',
          actorId: session.userId,
          actorEmail: session.email,
          newValues: { roleId: input.roleId },
        })
        return { ok: true }
      }

      await tdb.delete(tenantPermissions).where(eq(tenantPermissions.roleId, input.roleId))
      if (input.permissions.length > 0) {
        await tdb.insert(tenantPermissions).values(
          input.permissions.map((p) => ({
            roleId: input.roleId,
            moduleSlug: p.moduleSlug,
            canView: p.canView,
            canCreate: p.canCreate,
            canEdit: p.canEdit,
            canDelete: p.canDelete,
            canApprove: p.canApprove,
            canExport: p.canExport,
          })),
        )
      }

      await recordAuditTrail(tdb, {
        tableName: 'permissions',
        recordId: String(input.roleId),
        action: 'UPDATE',
        actorId: session.userId,
        actorEmail: session.email,
        newValues: { roleId: input.roleId, count: input.permissions.length },
      })

      return { ok: true }
    },
  })
}
