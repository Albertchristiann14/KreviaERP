'use client'

import { useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Search } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'

interface CatalogItem {
  id: number
  slug: string
  nama: string
  kategori: string
  deskripsi: string
  tipe: 'standar' | 'konstruksi'
  aktifGlobal: boolean
  featureCount: number
}

export function ModulesCatalogClient({ modules }: { modules: CatalogItem[] }) {
  const router = useRouter()
  const [search, setSearch] = useState('')
  const [konstruksiOnly, setKonstruksiOnly] = useState(false)

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return modules.filter((m) => {
      if (konstruksiOnly && m.tipe !== 'konstruksi') return false
      if (!q) return true
      return `${m.nama} ${m.kategori} ${m.slug}`.toLowerCase().includes(q)
    })
  }, [modules, search, konstruksiOnly])

  async function toggleGlobal(id: number, aktifGlobal: boolean, nama: string) {
    const res = await fetch('/api/console/modules', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, aktifGlobal }),
    })
    if (res.ok) {
      toast.success(`Modul "${nama}" ${aktifGlobal ? 'diaktifkan' : 'dinonaktifkan'} secara global.`)
      router.refresh()
    } else {
      toast.error('Gagal memperbarui modul.')
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-ink">
          Katalog Modul ({modules.length})
        </h1>
        <p className="mt-1 text-sm text-muted">
          Kontrol ketersediaan modul secara global untuk seluruh tenant Krevia.
        </p>
      </div>

      <Card className="flex flex-wrap items-center gap-4 p-4">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted" />
          <Input
            placeholder="Cari modul atau kategori…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-10"
          />
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink">
          <input
            type="checkbox"
            checked={konstruksiOnly}
            onChange={(e) => setKonstruksiOnly(e.target.checked)}
            className="h-4 w-4 rounded accent-primary"
          />
          Khusus Konstruksi (9)
        </label>
      </Card>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-left text-sm">
            <thead>
              <tr className="bg-page/70 text-[11px] font-semibold uppercase text-muted">
                <th className="px-5 py-3">Modul</th>
                <th className="px-5 py-3">Kategori</th>
                <th className="px-5 py-3">Tipe</th>
                <th className="px-5 py-3 text-right">Fitur</th>
                <th className="px-5 py-3 text-right">Aktif Global</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filtered.map((m) => (
                <tr key={m.id} className="hover:bg-page/50">
                  <td className="px-5 py-3">
                    <p className="font-semibold text-ink">{m.nama}</p>
                    <p className="text-xs text-muted">{m.deskripsi}</p>
                  </td>
                  <td className="px-5 py-3 text-muted">{m.kategori}</td>
                  <td className="px-5 py-3">
                    <Badge variant={m.tipe === 'konstruksi' ? 'default' : 'muted'}>
                      {m.tipe === 'konstruksi' ? 'Konstruksi' : 'Standar'}
                    </Badge>
                  </td>
                  <td className="px-5 py-3 text-right text-muted">{m.featureCount}</td>
                  <td className="px-5 py-3 text-right">
                    <Switch
                      checked={m.aktifGlobal}
                      onCheckedChange={(v) => toggleGlobal(m.id, v, m.nama)}
                      aria-label={`Aktif global ${m.nama}`}
                    />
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
