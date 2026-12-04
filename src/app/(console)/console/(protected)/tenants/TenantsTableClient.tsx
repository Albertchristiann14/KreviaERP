'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Plus, Search } from 'lucide-react'
import { StatusBadge } from '@/components/krevia/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { formatTanggal } from '@/lib/format'

interface TenantRow {
  id: string
  nama: string
  slug: string
  status: string
  planNama: string
  storageQuotaGb: number
  storageUsedMb: number
  maxUser: number
  langgananBerakhir: string | null
}

export function TenantsTableClient({ tenants }: { tenants: TenantRow[] }) {
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('ALL')

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return tenants.filter((t) => {
      if (statusFilter !== 'ALL' && t.status !== statusFilter) return false
      if (!q) return true
      return `${t.nama} ${t.slug} ${t.planNama}`.toLowerCase().includes(q)
    })
  }, [tenants, search, statusFilter])

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-[-0.02em] text-ink">Daftar Tenant</h1>
          <p className="mt-1 text-sm text-muted">
            Kelola perusahaan konstruksi, kuota, modul aktif, dan domain kustom.
          </p>
        </div>

        <Button asChild>
          <Link href="/tenants/new">
            <Plus className="h-4 w-4" />
            Tenant Baru
          </Link>
        </Button>
      </div>

      <Card className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted" />
          <Input
            placeholder="Cari nama perusahaan atau slug…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-11 rounded-[10px] border border-line bg-white px-3 text-sm text-ink focus:border-accent focus:outline-none sm:w-48"
          aria-label="Filter status tenant"
        >
          <option value="ALL">Semua Status</option>
          <option value="aktif">Aktif</option>
          <option value="trial">Trial</option>
          <option value="jatuh_tempo">Jatuh Tempo</option>
          <option value="suspended">Suspended</option>
          <option value="dihentikan">Dihentikan</option>
        </select>
      </Card>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead>
              <tr className="bg-page/70 text-[11px] font-semibold uppercase tracking-[0.04em] text-muted">
                <th className="px-5 py-3">Perusahaan</th>
                <th className="px-5 py-3">Slug</th>
                <th className="px-5 py-3">Paket</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Berakhir</th>
                <th className="px-5 py-3 text-right">Kuota User</th>
                <th className="px-5 py-3 text-right">Storage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filtered.map((t) => (
                <tr key={t.id} className="hover:bg-page/50">
                  <td className="px-5 py-3.5 font-semibold text-primary">
                    <Link href={`/tenants/${t.id}`} className="hover:underline">
                      {t.nama}
                    </Link>
                  </td>
                  <td className="px-5 py-3.5 font-mono text-xs text-muted">{t.slug}</td>
                  <td className="px-5 py-3.5 text-ink">{t.planNama}</td>
                  <td className="px-5 py-3.5">
                    <StatusBadge status={t.status} />
                  </td>
                  <td className="px-5 py-3.5 text-muted">
                    {formatTanggal(t.langgananBerakhir)}
                  </td>
                  <td className="px-5 py-3.5 text-right text-ink">{t.maxUser} user</td>
                  <td className="px-5 py-3.5 text-right text-muted">
                    {(t.storageUsedMb / 1024).toFixed(1)} / {t.storageQuotaGb} GB
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-sm text-muted">
                    Tidak ada tenant yang sesuai dengan pencarian.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
