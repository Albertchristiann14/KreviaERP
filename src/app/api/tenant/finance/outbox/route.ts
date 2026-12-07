import { NextRequest, NextResponse } from 'next/server'
import { desc, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import { accountingOutbox, journalEntries } from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { executeTenantMutation } from '@/lib/mutate'
import { processOutboxQueue, processSingleOutboxEvent } from '@/lib/outbox-consumer'
import { getTenantAuthContext } from '@/lib/tenant-server'

const outboxPostSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('process_pending') }),
  z.object({ action: z.literal('retry_failed') }),
  z.object({ action: z.literal('process_single'), eventId: z.string().uuid() }),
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
    const countsRows = await tdb
      .select({
        status: accountingOutbox.status,
        count: sql<number>`count(*)::int`,
      })
      .from(accountingOutbox)
      .groupBy(accountingOutbox.status)

    const counts = { pending: 0, processed: 0, failed: 0 }
    for (const r of countsRows) {
      if (r.status === 'pending') counts.pending = r.count
      if (r.status === 'processed') counts.processed = r.count
      if (r.status === 'failed') counts.failed = r.count
    }

    const items = await tdb
      .select()
      .from(accountingOutbox)
      .orderBy(desc(accountingOutbox.createdAt))
      .limit(100)

    const jIds = items.map((i) => i.journalId).filter((x): x is string => Boolean(x))
    const journals =
      jIds.length > 0
        ? await tdb
            .select({ id: journalEntries.id, nomor: journalEntries.nomor })
            .from(journalEntries)
            .where(inArray(journalEntries.id, jIds))
        : []
    const jMap = new Map(journals.map((j) => [j.id, j.nomor]))

    return {
      counts,
      items: items.map((i) => ({
        ...i,
        journalNomor: i.journalId ? jMap.get(i.journalId) ?? null : null,
      })),
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'finance',
    action: 'create',
    schema: outboxPostSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      if (input.action === 'process_single') {
        const res = await processSingleOutboxEvent(tdb, client, input.eventId, {
          userId: session.userId,
          email: session.email,
        })
        return res
      }

      const mode = input.action === 'retry_failed' ? 'failed' : 'pending'
      const summary = await processOutboxQueue(tdb, client, {
        mode,
        actor: { userId: session.userId, email: session.email },
      })
      return summary
    },
  })
}
