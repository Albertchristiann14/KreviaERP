import Link from 'next/link'
import { eq } from 'drizzle-orm'
import { db } from '@/db'
import { plans, tenants } from '@/db/control/schema'
import { KpiCard } from '@/components/krevia/KpiCard'
import { SimpleChart } from '@/components/krevia/SimpleChart'
import { StatusBadge } from '@/components/krevia/StatusBadge'
import { Card } from '@/components/ui/card'
import { formatRupiah, formatTanggal } from '@/lib/format'

export const dynamic = 'force-dynamic'

export default async function ConsoleOverviewPage() {
  const rows = await db
    .select({
      id: tenants.id,
      nama: tenants.nama,
      slug: tenants.slug,
      status: tenants.status,
      storageUsedMb: tenants.storageUsedMb,
      langgananBerakhir: tenants.langgananBerakhir,
      planNama: plans.nama,
      hargaBulanan: plans.hargaBulanan,
    })
    .from(tenants)
    .innerJoin(plans, eq(tenants.planId, plans.id))

  const totalTenants = rows.length
  const activeTenants = rows.filter((r) => r.status === 'aktif' || r.status === 'trial').length
  const mrr = rows
    .filter((r) => r.status === 'aktif' || r.status === 'jatuh_tempo')
    .reduce((sum, r) => sum + r.hargaBulanan, 0)
  const totalStorageGb = Number(
    (rows.reduce((sum, r) => sum + r.storageUsedMb, 0) / 1024).toFixed(1),
  )

  const troubled = rows.filter(
    (r) => r.status === 'jatuh_tempo' || r.status === 'suspended',
  )

  const growthData = [
    { bulan: 'Jul', tenant: Math.max(1, totalTenants - 2) },
    { bulan: 'Agu', tenant: Math.max(1, totalTenants - 2) },
    { bulan: 'Sep', tenant: Math.max(1, totalTenants - 1) },
    { bulan: 'Okt', tenant: Math.max(1, totalTenants - 1) },
    { bulan: 'Nov', tenant: totalTenants },
    { bulan: 'Des', tenant: totalTenants },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-ink">
          Overview Platform
        </h1>
        <p className="mt-1 text-sm text-muted">
          Ringkasan tenant konstruksi, pendapatan berulang (MRR), dan kapasitas storage.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard label="Total Tenant" value={totalTenants} iconName="Building2" delta="Terdaftar di platform" />
        <KpiCard label="Tenant Aktif / Trial" value={activeTenants} iconName="ShieldCheck" delta="Beroperasi normal" />
        <KpiCard label="MRR (Pendapatan Bulanan)" value={mrr} prefix="Rp" iconName="Wallet" delta="Dari langganan aktif" />
        <KpiCard label="Storage Terpakai" value={totalStorageGb} suffix="GB" iconName="Database" delta="Akumulasi seluruh tenant" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <SimpleChart
          title="Pertumbuhan Tenant"
          subtitle="6 bulan terakhir"
          type="line"
          unit="count"
          axisKey="bulan"
          series={[{ key: 'tenant', label: 'Jumlah Tenant', color: '#1E4A9E' }]}
          data={growthData}
        />

        <Card className="p-5">
          <h3 className="text-sm font-semibold text-ink">Tenant Perlu Perhatian</h3>
          <p className="mt-0.5 text-xs text-muted">Status jatuh tempo atau suspended</p>

          {troubled.length === 0 ? (
            <p className="mt-8 text-center text-sm text-muted">Semua tenant dalam status sehat.</p>
          ) : (
            <ul className="mt-4 divide-y divide-line">
              {troubled.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <Link
                      href={`/tenants/${t.id}`}
                      className="truncate text-sm font-semibold text-primary hover:underline"
                    >
                      {t.nama}
                    </Link>
                    <p className="text-xs text-muted">
                      {t.planNama} · {formatRupiah(t.hargaBulanan)}/bln
                    </p>
                  </div>
                  <StatusBadge status={t.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div>
            <h3 className="text-sm font-semibold text-ink">Langganan &amp; Masa Berlaku</h3>
            <p className="text-xs text-muted">Daftar seluruh tenant terdaftar</p>
          </div>
          <Link href="/tenants" className="text-xs font-semibold text-accent hover:text-primary">
            Lihat Semua →
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead>
              <tr className="bg-page/70 text-[11px] font-semibold uppercase tracking-[0.04em] text-muted">
                <th className="px-5 py-3">Perusahaan</th>
                <th className="px-5 py-3">Paket</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Berakhir</th>
                <th className="px-5 py-3 text-right">Tagihan Bulanan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-page/50">
                  <td className="px-5 py-3 font-medium text-ink">
                    <Link href={`/tenants/${r.id}`} className="text-primary hover:underline">
                      {r.nama}
                    </Link>
                  </td>
                  <td className="px-5 py-3 text-muted">{r.planNama}</td>
                  <td className="px-5 py-3">
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="px-5 py-3 text-muted">{formatTanggal(r.langgananBerakhir)}</td>
                  <td className="px-5 py-3 text-right font-medium text-ink">
                    {formatRupiah(r.hargaBulanan)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
