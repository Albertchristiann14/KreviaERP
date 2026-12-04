import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import { desc, eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  tenantLoginHistory,
  tenantRoles,
  tenantUserInvitations,
  tenantUserRoles,
  tenantUsers,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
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

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [users, userRoles, roles, invitations, loginHistory] = await Promise.all([
      tdb
        .select({
          id: tenantUsers.id,
          nama: tenantUsers.nama,
          email: tenantUsers.email,
          telepon: tenantUsers.telepon,
          jabatan: tenantUsers.jabatan,
          status: tenantUsers.status,
          mustChangePassword: tenantUsers.mustChangePassword,
          lastLoginAt: tenantUsers.lastLoginAt,
          dibuatPada: tenantUsers.dibuatPada,
        })
        .from(tenantUsers)
        .orderBy(desc(tenantUsers.dibuatPada)),
      tdb.select().from(tenantUserRoles),
      tdb.select().from(tenantRoles),
      tdb
        .select()
        .from(tenantUserInvitations)
        .orderBy(desc(tenantUserInvitations.createdAt))
        .limit(20),
      tdb.select().from(tenantLoginHistory).orderBy(desc(tenantLoginHistory.loggedInAt)).limit(30),
    ])

    return { users, userRoles, roles, invitations, loginHistory }
  })

  return NextResponse.json(data)
}

const userActionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('invite'),
    email: z.string().email(),
    nama: z.string().min(2),
    jabatan: z.string().optional(),
    roleId: z.number().int().positive(),
  }),
  z.object({
    kind: z.literal('approve'),
    userId: z.string().uuid(),
    roleId: z.number().int().positive(),
  }),
  z.object({
    kind: z.literal('set_status'),
    userId: z.string().uuid(),
    status: z.enum(['aktif', 'nonaktif']),
  }),
  z.object({
    kind: z.literal('reset_password'),
    userId: z.string().uuid(),
    newPassword: z.string().min(6),
    forceChange: z.boolean().default(true),
  }),
])

export async function POST(request: NextRequest) {
  const rawBody = await request.json().catch(() => null)
  const host = request.headers.get('host') ?? 'localhost:3000'

  return executeTenantMutation({
    moduleSlug: 'user-security',
    action: 'edit',
    schema: userActionSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      if (input.kind === 'invite') {
        const token = crypto.randomBytes(24).toString('hex')
        const expiresAt = new Date(Date.now() + 7 * 86_400_000)

        const [inv] = await tdb
          .insert(tenantUserInvitations)
          .values({
            email: input.email.trim().toLowerCase(),
            nama: input.nama.trim(),
            jabatan: input.jabatan?.trim() || null,
            roleId: input.roleId,
            token,
            expiresAt,
            createdBy: session.userId,
          })
          .returning()

        await recordAuditTrail(tdb, {
          tableName: 'user_invitations',
          recordId: inv.id,
          action: 'INSERT',
          actorId: session.userId,
          actorEmail: session.email,
          newValues: { email: inv.email, roleId: input.roleId },
        })

        return {
          invitation: inv,
          inviteUrl: `http://${host}/register?invite=${token}`,
        }
      }

      if (input.kind === 'approve') {
        await tdb
          .update(tenantUsers)
          .set({ status: 'aktif' })
          .where(eq(tenantUsers.id, input.userId))

        await tdb.delete(tenantUserRoles).where(eq(tenantUserRoles.userId, input.userId))
        await tdb
          .insert(tenantUserRoles)
          .values({ userId: input.userId, roleId: input.roleId })

        await recordAuditTrail(tdb, {
          tableName: 'users',
          recordId: input.userId,
          action: 'APPROVE',
          actorId: session.userId,
          actorEmail: session.email,
          newValues: { status: 'aktif', roleId: input.roleId },
        })
        return { ok: true }
      }

      if (input.kind === 'set_status') {
        await tdb
          .update(tenantUsers)
          .set({ status: input.status })
          .where(eq(tenantUsers.id, input.userId))

        await recordAuditTrail(tdb, {
          tableName: 'users',
          recordId: input.userId,
          action: 'UPDATE',
          actorId: session.userId,
          actorEmail: session.email,
          newValues: { status: input.status },
        })
        return { ok: true }
      }

      const passwordHash = await bcrypt.hash(input.newPassword, 10)
      await tdb
        .update(tenantUsers)
        .set({ passwordHash, mustChangePassword: input.forceChange })
        .where(eq(tenantUsers.id, input.userId))

      await recordAuditTrail(tdb, {
        tableName: 'users',
        recordId: input.userId,
        action: 'UPDATE',
        actorId: session.userId,
        actorEmail: session.email,
        newValues: { passwordReset: true, mustChangePassword: input.forceChange },
      })
      return { ok: true }
    },
  })
}
