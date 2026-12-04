'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ExternalLink, Globe, RotateCcw, Search } from 'lucide-react'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/krevia/StatusBadge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatRupiah, formatTanggal, formatWaktu } from '@/lib/format'

interface TenantInfo {
  id: string
  nama: string
  slug: string
  status: string
  planNama: string
  hargaBulanan: number
  storageQuotaGb: number
  storageUsedMb: number
  maxUser: number
  jenisUsaha: string
  tampilModulUpgrade: boolean
  trialBerakhir: string | null
  langgananBerakhir: string | null
}

interface MatrixModule {
  id: number
  slug: string
  nama: string
  kategori: string
  tipe: 'standar' | 'konstruksi'
  aktifGlobal: boolean
  enabled: boolean
  source: 'plan' | 'override'
}

interface DomainItem {
  id: string
  domain: string
  isPrimary: boolean
  verified: boolean
  sslStatus: string
}

interface InvoiceItem {
  id: string
  nomor: string
  jumlah: number
  status: string
  jatuhTempo: string
  dibayarPada: string | null
}

interface UserItem {
  id: string
  nama: string
  email: string
  jabatan: string | null
  status: string
}

interface AuditItem {
  id: number
  actor: string
  aksi: string
  detail: string
  waktu: string
}

export function TenantDetailClient({
  tenant,
  moduleMatrix,
  domains,
  invoices,
  users,
  audits,
}: {
  tenant: TenantInfo
  moduleMatrix: MatrixModule[]
  domains: DomainItem[]
  invoices: InvoiceItem[]
  users: UserItem[]
  audits: AuditItem[]
}) {
  const router = useRouter()
  const [modSearch, setModSearch] = useState('')
  const [konstruksiOnly, setKonstruksiOnly] = useState(false)
  const [confirmMod, setConfirmMod] = useState<{
    mod: MatrixModule
    nextEnabled: boolean
  } | null>(null)
  const [newDomain, setNewDomain] = useState('')

  const filteredModules = useMemo(() => {
    const q = modSearch.trim().toLowerCase()
    return moduleMatrix.filter((m) => {
      if (konstruksiOnly && m.tipe !== 'konstruksi') return false
      if (!q) return true
      return `${m.nama} ${m.kategori}`.toLowerCase().includes(q)
    })
  }, [moduleMatrix, modSearch, konstruksiOnly])

  const categories = useMemo(
    () => Array.from(new Set(filteredModules.map((m) => m.kategori))),
    [filteredModules],
  )

  async function updateTenantStatus(status: string, extendDays?: number) {
    const res = await fetch(`/api/console/tenants/${tenant.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, extendDays }),
    })
    if (res.ok) {
      toast.success('Status tenant diperbarui.')
      router.refresh()
    } else {
      toast.error('Gagal memperbarui tenant.')
    }
  }

  async function handleImpersonate() {
    const res = await fetch(`/api/console/tenants/${tenant.id}`, { method: 'POST' })
    const data = (await res.json().catch(() => ({}))) as { targetUrl?: string; message?: string }
    if (!res.ok || !data.targetUrl) {
      toast.error(data.message ?? 'Gagal masuk sebagai admin tenant.')
      return
    }
    toast.success('Sesi impersonasi dibuat. Mengalihkan ke workspace tenant…')
    window.open(data.targetUrl, '_blank')
  }

  async function confirmModuleToggle() {
    if (!confirmMod) return
    const res = await fetch(`/api/console/tenants/${tenant.id}/modules`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'toggle',
        moduleId: confirmMod.mod.id,
        enabled: confirmMod.nextEnabled,
      }),
    })
    setConfirmMod(null)
    if (res.ok) {
      toast.success(`Modul ${confirmMod.mod.nama} diperbarui.`)
      router.refresh()
    } else {
      toast.error('Gagal memperbarui modul.')
    }
  }

  async function resetModulesToPlan() {
    const res = await fetch(`/api/console/tenants/${tenant.id}/modules`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reset' }),
    })
    if (res.ok) {
      toast.success('Seluruh override direset ke default paket.')
      router.refresh()
    }
  }

  async function addDomain() {
    if (!newDomain.trim()) return
    const res = await fetch(`/api/console/tenants/${tenant.id}/domains`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domain: newDomain.trim() }),
    })
    if (res.ok) {
      toast.success('Domain ditambahkan.')
      setNewDomain('')
      router.refresh()
    } else {
      toast.error('Gagal menambahkan domain.')
    }
  }

  async function domainAction(domainId: string, action: 'verify' | 'primary') {
    const res = await fetch(`/api/console/tenants/${tenant.id}/domains`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ domainId, action }),
    })
    if (res.ok) {
      toast.success(action === 'verify' ? 'Domain diverifikasi.' : 'Domain utama diperbarui.')
      router.refresh()
    }
  }

  async function markInvoicePaid(invoiceId: string) {
    const res = await fetch(`/api/console/tenants/${tenant.id}/invoices`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ invoiceId }),
    })
    if (res.ok) {
      toast.success('Tagihan ditandai Lunas.')
      router.refresh()
    }
  }

  async function resetUserPass(userId: string, email: string) {
    const res = await fetch(`/api/console/tenants/${tenant.id}/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, newPassword: 'Krevia123!' }),
    })
    if (res.ok) {
      toast.success(`Password ${email} direset ke "Krevia123!"`)
    }
  }

  return (
    <div className="space-y-6">
      <Link
        href="/tenants"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:text-primary"
      >
        <ArrowLeft className="h-4 w-4" />
        Daftar Tenant
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-[-0.02em] text-ink">{tenant.nama}</h1>
            <StatusBadge status={tenant.status} />
          </div>
          <p className="mt-1 text-sm text-muted">
            Slug: <span className="font-mono">{tenant.slug}</span> · Paket {tenant.planNama} ·{' '}
            {tenant.jenisUsaha}
          </p>
        </div>

        <Button type="button" onClick={handleImpersonate}>
          <ExternalLink className="h-4 w-4" />
          Masuk sebagai admin tenant
        </Button>
      </div>

      <Tabs defaultValue="ringkasan">
        <TabsList>
          <TabsTrigger value="ringkasan">Ringkasan</TabsTrigger>
          <TabsTrigger value="modul">Modul ({moduleMatrix.filter((m) => m.enabled).length})</TabsTrigger>
          <TabsTrigger value="domain">Domain ({domains.length})</TabsTrigger>
          <TabsTrigger value="tagihan">Langganan &amp; Tagihan</TabsTrigger>
          <TabsTrigger value="pengguna">Pengguna ({users.length})</TabsTrigger>
          <TabsTrigger value="aktivitas">Aktivitas</TabsTrigger>
        </TabsList>

        {/* Tab 1: Ringkasan */}
        <TabsContent value="ringkasan">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card className="space-y-3 p-5 text-sm">
              <h3 className="font-semibold text-ink">Informasi Langganan</h3>
              <div className="flex justify-between border-b border-line py-2">
                <span className="text-muted">Paket Saat Ini</span>
                <span className="font-semibold text-ink">
                  {tenant.planNama} ({formatRupiah(tenant.hargaBulanan)}/bln)
                </span>
              </div>
              <div className="flex justify-between border-b border-line py-2">
                <span className="text-muted">Penggunaan Storage</span>
                <span className="font-semibold text-ink">
                  {(tenant.storageUsedMb / 1024).toFixed(1)} GB / {tenant.storageQuotaGb} GB
                </span>
              </div>
              <div className="flex justify-between border-b border-line py-2">
                <span className="text-muted">Kuota Pengguna</span>
                <span className="font-semibold text-ink">
                  {users.length} / {tenant.maxUser} user
                </span>
              </div>
              <div className="flex justify-between py-2">
                <span className="text-muted">Masa Berlaku</span>
                <span className="font-semibold text-ink">
                  {formatTanggal(tenant.langgananBerakhir)}
                </span>
              </div>
            </Card>

            <Card className="space-y-4 p-5">
              <h3 className="text-sm font-semibold text-ink">Kontrol Status Tenant</h3>
              <p className="text-xs text-muted">
                Tenant berstatus <strong>suspended</strong> masuk mode baca saja (tidak bisa
                mutasi). Status <strong>dihentikan</strong> memblokir seluruh akses.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => updateTenantStatus('aktif', 30)}
                >
                  Aktifkan / Perpanjang +30 Hari
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => updateTenantStatus('suspended')}
                >
                  Suspend (Baca Saja)
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={() => updateTenantStatus('dihentikan')}
                >
                  Hentikan Layanan
                </Button>
              </div>
            </Card>
          </div>
        </TabsContent>

        {/* Tab 2: Matriks Modul */}
        <TabsContent value="modul" className="space-y-4">
          <Card className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="relative min-w-[220px] flex-1">
              <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted" />
              <Input
                placeholder="Cari modul…"
                value={modSearch}
                onChange={(e) => setModSearch(e.target.value)}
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
              Konstruksi saja
            </label>

            <Button type="button" variant="secondary" size="sm" onClick={resetModulesToPlan}>
              <RotateCcw className="h-3.5 w-3.5" />
              Reset ke paket
            </Button>
          </Card>

          {categories.map((cat) => (
            <Card key={cat} className="overflow-hidden">
              <div className="border-b border-line bg-page/70 px-5 py-3">
                <h3 className="text-xs font-bold uppercase tracking-[0.05em] text-primary">
                  {cat}
                </h3>
              </div>
              <div className="divide-y divide-line">
                {filteredModules
                  .filter((m) => m.kategori === cat)
                  .map((mod) => (
                    <div
                      key={mod.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-ink">{mod.nama}</span>
                          {mod.tipe === 'konstruksi' && (
                            <Badge variant="default">Konstruksi</Badge>
                          )}
                          <Badge variant={mod.source === 'override' ? 'warning' : 'muted'}>
                            {mod.source === 'override' ? 'Override' : 'Dari paket'}
                          </Badge>
                        </div>
                        {!mod.aktifGlobal && (
                          <p className="text-[11px] text-status-danger">
                            Dinonaktifkan secara global
                          </p>
                        )}
                      </div>

                      <Switch
                        checked={mod.enabled}
                        disabled={!mod.aktifGlobal}
                        onCheckedChange={(checked) =>
                          setConfirmMod({ mod, nextEnabled: checked })
                        }
                        aria-label={`Aktifkan modul ${mod.nama}`}
                      />
                    </div>
                  ))}
              </div>
            </Card>
          ))}
        </TabsContent>

        {/* Tab 3: Domain */}
        <TabsContent value="domain" className="space-y-4">
          <Card className="p-5">
            <h3 className="text-sm font-semibold text-ink">Petunjuk Domain Kustom</h3>
            <p className="mt-1 text-xs text-muted">
              Arahkan record <strong>CNAME</strong> domain perusahaan ke{' '}
              <code className="rounded bg-tint px-1.5 py-0.5 font-mono text-primary">
                tenants.krevia.id
              </code>
              , lalu tambahkan di bawah ini.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Input
                placeholder="erp.bangunjaya.co.id"
                value={newDomain}
                onChange={(e) => setNewDomain(e.target.value)}
                className="max-w-sm"
              />
              <Button type="button" onClick={addDomain}>
                <Globe className="h-4 w-4" />
                Tambah Domain
              </Button>
            </div>
          </Card>

          <Card className="overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-page/70 text-[11px] font-semibold uppercase text-muted">
                  <th className="px-5 py-3">Domain</th>
                  <th className="px-5 py-3">DNS</th>
                  <th className="px-5 py-3">SSL</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {domains.map((d) => (
                  <tr key={d.id}>
                    <td className="px-5 py-3 font-mono text-xs font-semibold text-ink">
                      {d.domain}{' '}
                      {d.isPrimary && <Badge variant="default">Utama</Badge>}
                    </td>
                    <td className="px-5 py-3">
                      <Badge variant={d.verified ? 'success' : 'warning'}>
                        {d.verified ? 'Terverifikasi' : 'Menunggu DNS'}
                      </Badge>
                    </td>
                    <td className="px-5 py-3 text-xs text-muted">{d.sslStatus}</td>
                    <td className="px-5 py-3 text-right space-x-2">
                      {!d.verified && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => domainAction(d.id, 'verify')}
                        >
                          Verifikasi
                        </Button>
                      )}
                      {!d.isPrimary && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => domainAction(d.id, 'primary')}
                        >
                          Jadikan Utama
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        {/* Tab 4: Langganan & Tagihan */}
        <TabsContent value="tagihan">
          <Card className="overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-page/70 text-[11px] font-semibold uppercase text-muted">
                  <th className="px-5 py-3">Nomor Invoice</th>
                  <th className="px-5 py-3">Jatuh Tempo</th>
                  <th className="px-5 py-3 text-right">Jumlah</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-5 py-3 font-semibold text-primary">{inv.nomor}</td>
                    <td className="px-5 py-3 text-muted">{formatTanggal(inv.jatuhTempo)}</td>
                    <td className="px-5 py-3 text-right font-medium text-ink">
                      {formatRupiah(inv.jumlah)}
                    </td>
                    <td className="px-5 py-3">
                      <StatusBadge status={inv.status} />
                    </td>
                    <td className="px-5 py-3 text-right">
                      {inv.status !== 'lunas' ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => markInvoicePaid(inv.id)}
                        >
                          Tandai Lunas
                        </Button>
                      ) : (
                        <span className="text-xs text-muted">
                          Dibayar {formatTanggal(inv.dibayarPada)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        {/* Tab 5: Pengguna */}
        <TabsContent value="pengguna">
          <Card className="overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-page/70 text-[11px] font-semibold uppercase text-muted">
                  <th className="px-5 py-3">Nama</th>
                  <th className="px-5 py-3">Email</th>
                  <th className="px-5 py-3">Jabatan</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-5 py-3 font-medium text-ink">{u.nama}</td>
                    <td className="px-5 py-3 text-muted">{u.email}</td>
                    <td className="px-5 py-3 text-muted">{u.jabatan ?? '—'}</td>
                    <td className="px-5 py-3">
                      <StatusBadge status={u.status} />
                    </td>
                    <td className="px-5 py-3 text-right">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => resetUserPass(u.id, u.email)}
                      >
                        Reset Password
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        {/* Tab 6: Aktivitas */}
        <TabsContent value="aktivitas">
          <Card className="overflow-hidden">
            <div className="divide-y divide-line">
              {audits.map((a) => (
                <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm">
                  <div>
                    <span className="font-semibold text-primary">{a.aksi}</span>{' '}
                    <span className="text-ink">— {a.detail}</span>
                    <p className="text-xs text-muted">Oleh: {a.actor}</p>
                  </div>
                  <span className="text-xs text-muted">{formatWaktu(a.waktu)}</span>
                </div>
              ))}
            </div>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Dialog Konfirmasi Perubahan Modul */}
      <Dialog open={Boolean(confirmMod)} onOpenChange={(o) => !o && setConfirmMod(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Konfirmasi Perubahan Modul</DialogTitle>
            <DialogDescription>
              {confirmMod
                ? `Anda akan ${confirmMod.nextEnabled ? 'mengaktifkan' : 'menonaktifkan'} modul "${confirmMod.mod.nama}" untuk ${tenant.nama}. Perubahan ini langsung berlaku di launcher dan server tenant.`
                : ''}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setConfirmMod(null)}>
              Batal
            </Button>
            <Button type="button" onClick={confirmModuleToggle}>
              Ya, Simpan Perubahan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
