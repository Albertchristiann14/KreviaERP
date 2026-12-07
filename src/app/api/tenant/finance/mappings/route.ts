import { NextRequest, NextResponse } from 'next/server'
import { and, asc, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import { accountMappings, chartOfAccounts, tenantSettings } from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { DEFAULT_ACCOUNT_MAPPING_DEFS, getFinanceConfig } from '@/lib/finance-coa'
import { executeTenantMutation } from '@/lib/mutate'
import { getTenantAuthContext } from '@/lib/tenant-server'

const patchMappingSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('mapping'),
    mappingKey: z.string().min(1),
    accountId: z.string().uuid().nullable(),
  }),
  z.object({
    kind: z.literal('config'),
    fiscalYearStartMonth: z.coerce.number().int().min(1).max(12),
    segregationOfDuties: z.boolean(),
    threeWayMatchTolerancePercent: z.string().min(1),
  }),
])

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  try {
    await assertModuleAccess(tenant.id, 'finance', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    for (const def of DEFAULT_ACCOUNT_MAPPING_DEFS) {
      await tdb
        .insert(accountMappings)
        .values({ mappingKey: def.mappingKey, label: def.label, accountId: null })
        .onConflictDoNothing()
    }

    const mappings = await tdb.select().from(accountMappings).orderBy(asc(accountMappings.mappingKey))
    const accounts = await tdb
      .select()
      .from(chartOfAccounts)
      .where(
        and(
          eq(chartOfAccounts.isHeader, false),
          eq(chartOfAccounts.isActive, true),
          isNull(chartOfAccounts.deletedAt)
        )
      )
      .orderBy(asc(chartOfAccounts.kode))
    const config = await getFinanceConfig(tdb)

    return { mappings, accounts, config }
  })

  return NextResponse.json(data)
}

export async function PATCH(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'finance',
    action: 'edit',
    schema: patchMappingSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      if (input.kind === 'mapping') {
        const [updated] = await tdb
          .update(accountMappings)
          .set({
            accountId: input.accountId,
            updatedAt: new Date(),
            updatedBy: session.userId,
          })
          .where(eq(accountMappings.mappingKey, input.mappingKey))
          .returning()

        await recordAuditTrail(tdb, {
          tableName: 'account_mappings',
          recordId: input.mappingKey,
          action: 'UPDATE',
          actorId: session.userId,
          actorEmail: session.email,
          oldValues: null,
          newValues: { accountId: input.accountId },
        })
        return { item: updated }
      }

      const current = await getFinanceConfig(tdb)
      const next = {
        ...current,
        fiscalYearStartMonth: input.fiscalYearStartMonth,
        segregationOfDuties: input.segregationOfDuties,
        threeWayMatchTolerancePercent: input.threeWayMatchTolerancePercent,
      }
      await tdb
        .insert(tenantSettings)
        .values({ key: 'finance_config', value: JSON.stringify(next), updatedAt: new Date() })
        .onConflictDoUpdate({
          target: tenantSettings.key,
          set: { value: JSON.stringify(next), updatedAt: new Date() },
        })
      return { config: next }
    },
  })
}
