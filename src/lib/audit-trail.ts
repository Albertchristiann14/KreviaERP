import { and, desc, eq } from 'drizzle-orm'
import type { TenantDb } from '@/db/tenant-context'
import { auditTrails } from '@/db/tenant/schema'

export async function recordAuditTrail(
  tdb: TenantDb,
  input: {
    tableName: string
    recordId: string
    action: 'INSERT' | 'UPDATE' | 'DELETE' | 'APPROVE' | 'REJECT' | 'RETURN' | 'SUBMIT' | 'VERIFY'
    actorId?: string | null
    actorEmail: string
    oldValues?: Record<string, unknown> | null
    newValues?: Record<string, unknown> | null
  },
): Promise<void> {
  const oldObj = input.oldValues ?? null
  const newObj = input.newValues ?? null
  const changedFields: string[] = []

  if (oldObj && newObj) {
    const keys = new Set([...Object.keys(oldObj), ...Object.keys(newObj)])
    for (const key of keys) {
      if (JSON.stringify(oldObj[key]) !== JSON.stringify(newObj[key])) {
        changedFields.push(key)
      }
    }
  } else if (newObj) {
    changedFields.push(...Object.keys(newObj))
  } else if (oldObj) {
    changedFields.push(...Object.keys(oldObj))
  }

  await tdb.insert(auditTrails).values({
    tableName: input.tableName,
    recordId: input.recordId,
    action: input.action,
    actorId: input.actorId ?? null,
    actorEmail: input.actorEmail,
    oldValues: oldObj,
    newValues: newObj,
    changedFields,
  })
}

export async function getRecordAuditHistory(
  tdb: TenantDb,
  tableName: string,
  recordId: string,
) {
  return tdb
    .select()
    .from(auditTrails)
    .where(and(eq(auditTrails.tableName, tableName), eq(auditTrails.recordId, recordId)))
    .orderBy(desc(auditTrails.createdAt))
}
