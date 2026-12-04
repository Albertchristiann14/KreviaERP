import { db } from '@/db'
import { auditLogs } from '@/db/control/schema'
import { withTenant } from '@/db/tenant-context'
import { tenantAuditLogs } from '@/db/tenant/schema'

export async function logControlAudit(input: {
  actor: string
  tenantId?: string | null
  aksi: string
  detail: string
}): Promise<void> {
  await db.insert(auditLogs).values({
    actor: input.actor,
    tenantId: input.tenantId ?? null,
    aksi: input.aksi,
    detail: input.detail,
  })
}

export async function logTenantAudit(
  tenantSlug: string,
  input: {
    actorEmail: string
    aksi: string
    detail: string
  },
): Promise<void> {
  await withTenant(tenantSlug, async (tdb) => {
    await tdb.insert(tenantAuditLogs).values({
      actorEmail: input.actorEmail,
      aksi: input.aksi,
      detail: input.detail,
    })
  })
}
