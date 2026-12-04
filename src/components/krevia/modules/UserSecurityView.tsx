'use client'

import { useEffect, useState } from 'react'
import { Check, Copy, KeyRound, UserPlus } from 'lucide-react'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/krevia/StatusBadge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatWaktu } from '@/lib/format'

interface TenantUserRow {
  id: string
  nama: string
  email: string
  jabatan: string | null
  status: string
  lastLoginAt: string | null
}

interface RoleRow {
  id: number
  kode: string
  nama: string
}

interface PermRow {
  roleId: number
  moduleSlug: string
  canView: boolean
  canCreate: boolean
  canEdit: boolean
  canDelete: boolean
  canApprove: boolean
  canExport: boolean
}

interface LoginHistoryRow {
  id: number
  email: string
  ipAddress: string | null
  loggedInAt: string
}

export function UserSecurityView({ defaultTab = 'pengguna' }: { defaultTab?: string }) {
  const [users, setUsers] = useState<TenantUserRow[]>([])
  const [roles, setRoles] = useState<RoleRow[]>([])
  const [userRoles, setUserRoles] = useState<Array<{ userId: string; roleId: number }>>([])
  const [modules, setModules] = useState<Array<{ slug: string; nama: string }>>([])
  const [permissions, setPermissions] = useState<PermRow[]>([])
  const [loginHistory, setLoginHistory] = useState<LoginHistoryRow[]>([])

  const [invEmail, setInvEmail] = useState('')
  const [invNama, setInvNama] = useState('')
  const [invJabatan, setInvJabatan] = useState('')
  const [invRoleId, setInvRoleId] = useState<number>(1)
  const [lastInviteUrl, setLastInviteUrl] = useState('')

  const [selectedRoleId, setSelectedRoleId] = useState<number>(1)

  async function loadAll() {
    const [uRes, rRes] = await Promise.all([fetch('/api/tenant/users'), fetch('/api/tenant/rbac')])
    if (uRes.ok) {
      const uData = (await uRes.json()) as {
        users: TenantUserRow[]
        roles: RoleRow[]
        userRoles: Array<{ userId: string; roleId: number }>
        loginHistory: LoginHistoryRow[]
      }
      setUsers(uData.users)
      setRoles(uData.roles)
      setUserRoles(uData.userRoles)
      setLoginHistory(uData.loginHistory)
      if (uData.roles[0]) {
        setInvRoleId((prev) => prev || uData.roles[0].id)
        setSelectedRoleId((prev) => prev || uData.roles[0].id)
      }
    }
    if (rRes.ok) {
      const rData = (await rRes.json()) as {
        modules: Array<{ slug: string; nama: string }>
        permissions: PermRow[]
      }
      setModules(rData.modules)
      setPermissions(rData.permissions)
    }
  }

  useEffect(() => {
    void loadAll()
  }, [])

  async function handleInvite() {
    if (!invEmail.includes('@') || !invNama.trim()) {
      toast.error('Nama dan email wajib diisi.')
      return
    }
    const res = await fetch('/api/tenant/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'invite',
        email: invEmail,
        nama: invNama,
        jabatan: invJabatan,
        roleId: invRoleId,
      }),
    })
    const data = (await res.json().catch(() => ({}))) as { inviteUrl?: string; message?: string }
    if (!res.ok) {
      toast.error(data.message ?? 'Gagal membuat undangan.')
      return
    }
    setLastInviteUrl(data.inviteUrl ?? '')
    setInvEmail('')
    setInvNama('')
    setInvJabatan('')
    toast.success('Undangan sekali pakai berhasil dibuat.')
    await loadAll()
  }

  async function approveUser(userId: string) {
    const roleId = roles.find((r) => r.kode === 'viewer')?.id ?? roles[0]?.id ?? 1
    const res = await fetch('/api/tenant/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'approve', userId, roleId }),
    })
    if (res.ok) {
      toast.success('Akun pengguna disetujui.')
      await loadAll()
    }
  }

  async function resetPass(userId: string, email: string) {
    const res = await fetch('/api/tenant/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'reset_password',
        userId,
        newPassword: 'Krevia123!',
        forceChange: true,
      }),
    })
    if (res.ok) {
      toast.success(`Password ${email} direset ke "Krevia123!" (wajib ganti saat login).`)
    }
  }

  async function savePermissions() {
    const rolePerms = permissions.filter((p) => p.roleId === selectedRoleId)
    const res = await fetch('/api/tenant/rbac', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'permissions',
        roleId: selectedRoleId,
        permissions: rolePerms,
      }),
    })
    if (res.ok) toast.success('Matriks izin RBAC disimpan.')
    else toast.error('Gagal menyimpan izin.')
  }

  function togglePerm(moduleSlug: string, field: keyof Omit<PermRow, 'roleId' | 'moduleSlug'>) {
    setPermissions((prev) => {
      const idx = prev.findIndex((p) => p.roleId === selectedRoleId && p.moduleSlug === moduleSlug)
      if (idx === -1) {
        return [
          ...prev,
          {
            roleId: selectedRoleId,
            moduleSlug,
            canView: field === 'canView',
            canCreate: field === 'canCreate',
            canEdit: field === 'canEdit',
            canDelete: field === 'canDelete',
            canApprove: field === 'canApprove',
            canExport: field === 'canExport',
          },
        ]
      }
      const next = [...prev]
      next[idx] = { ...next[idx], [field]: !next[idx][field] }
      return next
    })
  }

  const roleMap = new Map(roles.map((r) => [r.id, r.nama]))

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-ink">User &amp; Security</h1>
        <p className="mt-1 text-sm text-muted">
          Kelola undangan pengguna, persetujuan pendaftaran, matriks RBAC per aksi, dan riwayat login.
        </p>
      </div>

      <Tabs defaultValue={defaultTab}>
        <TabsList>
          <TabsTrigger value="pengguna">Pengguna ({users.length})</TabsTrigger>
          <TabsTrigger value="rbac">Matriks RBAC</TabsTrigger>
          <TabsTrigger value="login-log">Riwayat Login</TabsTrigger>
        </TabsList>

        <TabsContent value="pengguna" className="space-y-4">
          <Card className="space-y-4 p-5">
            <h3 className="text-sm font-semibold text-ink">Undang Pengguna Baru</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <Input
                placeholder="Nama lengkap"
                value={invNama}
                onChange={(e) => setInvNama(e.target.value)}
              />
              <Input
                type="email"
                placeholder="email@perusahaan.co.id"
                value={invEmail}
                onChange={(e) => setInvEmail(e.target.value)}
              />
              <Input
                placeholder="Jabatan"
                value={invJabatan}
                onChange={(e) => setInvJabatan(e.target.value)}
              />
              <select
                value={invRoleId}
                onChange={(e) => setInvRoleId(Number(e.target.value))}
                className="h-11 rounded-[10px] border border-line bg-white px-3 text-sm"
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nama}
                  </option>
                ))}
              </select>
            </div>
            <Button type="button" onClick={handleInvite}>
              <UserPlus className="h-4 w-4" />
              Buat Tautan Undangan
            </Button>

            {lastInviteUrl && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line bg-tint/60 px-3.5 py-2.5 text-xs">
                <span className="truncate font-mono text-primary">{lastInviteUrl}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    void navigator.clipboard.writeText(lastInviteUrl)
                    toast.success('Tautan disalin.')
                  }}
                >
                  <Copy className="h-3.5 w-3.5" />
                  Salin Tautan
                </Button>
              </div>
            )}
          </Card>

          <Card className="overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="bg-page/70 text-[11px] font-semibold uppercase text-muted">
                  <th className="px-5 py-3">Pengguna</th>
                  <th className="px-5 py-3">Role</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3">Login Terakhir</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {users.map((u) => {
                  const assigned = userRoles.find((ur) => ur.userId === u.id)
                  return (
                    <tr key={u.id}>
                      <td className="px-5 py-3">
                        <p className="font-semibold text-ink">{u.nama}</p>
                        <p className="text-xs text-muted">{u.email}</p>
                      </td>
                      <td className="px-5 py-3 text-xs text-ink">
                        {assigned ? roleMap.get(assigned.roleId) : '—'}
                      </td>
                      <td className="px-5 py-3">
                        <StatusBadge status={u.status} />
                      </td>
                      <td className="px-5 py-3 text-xs text-muted">{formatWaktu(u.lastLoginAt)}</td>
                      <td className="px-5 py-3 text-right space-x-2">
                        {u.status === 'menunggu_persetujuan' && (
                          <Button type="button" size="sm" onClick={() => approveUser(u.id)}>
                            <Check className="h-3.5 w-3.5" />
                            Setujui
                          </Button>
                        )}
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() => resetPass(u.id, u.email)}
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          Reset
                        </Button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </Card>
        </TabsContent>

        <TabsContent value="rbac" className="space-y-4">
          <Card className="flex flex-wrap items-center justify-between gap-4 p-4">
            <div className="flex items-center gap-3">
              <label className="text-xs font-semibold text-ink">Pilih Role:</label>
              <select
                value={selectedRoleId}
                onChange={(e) => setSelectedRoleId(Number(e.target.value))}
                className="h-10 rounded-[9px] border border-line bg-white px-3 text-sm"
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.nama}
                  </option>
                ))}
              </select>
            </div>
            <Button type="button" size="sm" onClick={savePermissions}>
              Simpan Matriks RBAC
            </Button>
          </Card>

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-xs">
                <thead>
                  <tr className="bg-page/70 font-semibold uppercase text-muted">
                    <th className="px-4 py-3">Modul</th>
                    <th className="px-3 py-3 text-center">Lihat</th>
                    <th className="px-3 py-3 text-center">Buat</th>
                    <th className="px-3 py-3 text-center">Ubah</th>
                    <th className="px-3 py-3 text-center">Hapus</th>
                    <th className="px-3 py-3 text-center">Setujui</th>
                    <th className="px-3 py-3 text-center">Ekspor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {modules.map((m) => {
                    const p = permissions.find(
                      (row) => row.roleId === selectedRoleId && row.moduleSlug === m.slug,
                    )
                    return (
                      <tr key={m.slug} className="hover:bg-page/50">
                        <td className="px-4 py-2.5 font-medium text-ink">{m.nama}</td>
                        {(
                          ['canView', 'canCreate', 'canEdit', 'canDelete', 'canApprove', 'canExport'] as const
                        ).map((col) => (
                          <td key={col} className="px-3 py-2.5 text-center">
                            <input
                              type="checkbox"
                              checked={Boolean(p?.[col])}
                              onChange={() => togglePerm(m.slug, col)}
                              className="h-4 w-4 cursor-pointer rounded accent-primary"
                            />
                          </td>
                        ))}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="login-log">
          <Card className="overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-page/70 font-semibold uppercase text-muted">
                  <th className="px-5 py-3">Email</th>
                  <th className="px-5 py-3">IP Address</th>
                  <th className="px-5 py-3 text-right">Waktu Login</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {loginHistory.map((h) => (
                  <tr key={h.id}>
                    <td className="px-5 py-3 font-medium text-ink">{h.email}</td>
                    <td className="px-5 py-3 font-mono text-muted">{h.ipAddress ?? '—'}</td>
                    <td className="px-5 py-3 text-right text-muted">
                      {formatWaktu(h.loggedInAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
