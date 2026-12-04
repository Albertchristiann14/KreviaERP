import { NextResponse } from 'next/server'
import { desc, sql } from 'drizzle-orm'
import { withTenant } from '@/db/tenant-context'
import { accountingOutbox, projectCostEntries } from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { toNumber } from '@/lib/decimal'
import { getTenantAuthContext } from '@/lib/tenant-server'

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  try {
    await assertModuleAccess(tenant.id, 'purchase-procurement', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const ledgerBySource = await tdb
      .select({
        sourceType: projectCostEntries.sourceType,
        total: sql<string>`COALESCE(SUM(${projectCostEntries.jumlah}), 0)::numeric(20,2)::text`,
        count: sql<number>`count(*)::int`,
      })
      .from(projectCostEntries)
      .groupBy(projectCostEntries.sourceType)

    const issueDocRes = await tdb.execute<{ total: string }>(sql`
      SELECT COALESCE(SUM(total_nilai), 0)::numeric(20,2)::text AS total
      FROM material_issues
      WHERE status = 'posted'
    `)

    const nonPoDocRes = await tdb.execute<{ total: string }>(sql`
      SELECT COALESCE(SUM(total_nominal), 0)::numeric(20,2)::text AS total
      FROM non_po_purchases
      WHERE status = 'disetujui' AND project_id IS NOT NULL
    `)

    const ledgerMap = new Map(ledgerBySource.map((r) => [r.sourceType, toNumber(r.total)]))
    const issueSourceTotal = toNumber(issueDocRes.rows[0]?.total ?? '0')
    const nonPoSourceTotal = toNumber(nonPoDocRes.rows[0]?.total ?? '0')

    const checks = [
      {
        label: 'Pemakaian Material (pemakaian)',
        ledgerTotal: ledgerMap.get('pemakaian') ?? 0,
        sourceTotal: issueSourceTotal,
        diff: Number(((ledgerMap.get('pemakaian') ?? 0) - issueSourceTotal).toFixed(2)),
      },
      {
        label: 'Pembelian Non-PO Proyek (non_po)',
        ledgerTotal: ledgerMap.get('non_po') ?? 0,
        sourceTotal: nonPoSourceTotal,
        diff: Number(((ledgerMap.get('non_po') ?? 0) - nonPoSourceTotal).toFixed(2)),
      },
    ]

    const outbox = await tdb
      .select()
      .from(accountingOutbox)
      .orderBy(desc(accountingOutbox.createdAt))
      .limit(50)

    return {
      isConsistent: checks.every((c) => Math.abs(c.diff) <= 0.01),
      checks,
      ledgerSummary: ledgerBySource,
      outbox,
    }
  })

  return NextResponse.json(data)
}
