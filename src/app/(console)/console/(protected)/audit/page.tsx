import { desc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { auditLogs, tenants } from '@/db/control/schema'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { formatWaktu } from '@/lib/format'

export const dynamic = 'force-dynamic'

export default async function ConsoleAuditPage() {
  const rows = await db
    .select({
      id: auditLogs.id,
      actor: auditLogs.actor,
      aksi: auditLogs.aksi,
      detail: auditLogs.detail,
      waktu: auditLogs.waktu,
      tenantNama: tenants.nama,
    })
    .from(auditLogs)
    .leftJoin(tenants, eq(auditLogs.tenantId, tenants.id))
    .orderBy(desc(auditLogs.waktu))
    .limit(100)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-ink">Audit Log Global</h1>
        <p className="mt-1 text-sm text-muted">
          Catatan aktivitas developer di seluruh tenant, modul, paket, dan sesi impersonasi.
        </p>
      </div>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-left text-sm">
            <thead>
              <tr className="bg-page/70 text-[11px] font-semibold uppercase text-muted">
                <th className="px-5 py-3">Waktu</th>
                <th className="px-5 py-3">Actor</th>
                <th className="px-5 py-3">Aksi</th>
                <th className="px-5 py-3">Tenant</th>
                <th className="px-5 py-3">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-page/50">
                  <td className="whitespace-nowrap px-5 py-3 text-xs text-muted">
                    {formatWaktu(r.waktu)}
                  </td>
                  <td className="whitespace-nowrap px-5 py-3 font-medium text-ink">{r.actor}</td>
                  <td className="whitespace-nowrap px-5 py-3">
                    <Badge variant="default">{r.aksi}</Badge>
                  </td>
                  <td className="whitespace-nowrap px-5 py-3 text-muted">
                    {r.tenantNama ?? 'Global'}
                  </td>
                  <td className="px-5 py-3 text-ink">{r.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
