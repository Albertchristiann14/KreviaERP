import { NextRequest } from 'next/server'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { tenantRoles, tenantSettings, tenantUserRoles } from '@/db/tenant/schema'
import { recordAuditTrail } from '@/lib/audit-trail'
import { getInventoryValuationMethod } from '@/lib/inventory-calc'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'

const valuationSchema = z.object({
  method: z.enum(['average', 'fifo']),
  reason: z.string().trim().max(300).optional(),
})

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'inventory',
    action: 'edit',
    schema: valuationSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      const current = await getInventoryValuationMethod(tdb)
      if (current.method === input.method) {
        return { method: current.method, isLocked: current.isLocked }
      }

      if (current.isLocked) {
        const roles = await tdb
          .select({ kode: tenantRoles.kode })
          .from(tenantUserRoles)
          .innerJoin(tenantRoles, eq(tenantUserRoles.roleId, tenantRoles.id))
          .where(eq(tenantUserRoles.userId, session.userId))

        const isSuperAdmin = roles.some((r) => r.kode === 'super_admin')
        if (!isSuperAdmin) {
          throw new BusinessRuleError(
            'Metode valuasi terkunci setelah ada transaksi stok. Hanya Super Admin yang dapat mengubah dengan alasan.'
          )
        }
        if (!input.reason?.trim()) {
          throw new BusinessRuleError('Alasan wajib diisi untuk mengubah metode valuasi setelah ada transaksi.')
        }
      }

      await tdb
        .insert(tenantSettings)
        .values({
          key: 'inventory_valuation_method',
          value: input.method,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: tenantSettings.key,
          set: { value: input.method, updatedAt: new Date() },
        })

      await recordAuditTrail(tdb, {
        tableName: 'tenant_settings',
        recordId: 'inventory_valuation_method',
        action: 'UPDATE',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: { method: current.method },
        newValues: { method: input.method, reason: input.reason ?? null },
      })

      return { method: input.method, isLocked: current.isLocked }
    },
  })
}
