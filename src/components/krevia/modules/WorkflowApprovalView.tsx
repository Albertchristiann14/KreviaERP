'use client'

import { useEffect, useState } from 'react'
import { Check, Plus, RotateCcw, X } from 'lucide-react'
import { toast } from 'sonner'
import { StatusBadge } from '@/components/krevia/StatusBadge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatRupiah, formatTanggal, formatWaktu } from '@/lib/format'

interface ApprovalReq {
  id: string
  docType: string
  docNumber: string
  title: string
  amount: string
  currentStep: number
  status: string
  requestedAt: string
}

interface ApprovalFlow {
  id: string
  docType: string
  nama: string
  isActive: boolean
}

interface FlowStep {
  id: string
  flowId: string
  stepOrder: number
  approverType: string
  roleId: number | null
  userId: string | null
  minAmount: string
  maxAmount: string | null
}

interface Delegation {
  id: string
  delegatorId: string
  delegateId: string
  startDate: string
  endDate: string
  isActive: boolean
}

interface RoleOpt {
  id: number
  kode: string
  nama: string
}

interface UserOpt {
  id: string
  nama: string
  email: string
}

export function WorkflowApprovalView({ defaultTab = 'inbox' }: { defaultTab?: string }) {
  const [requests, setRequests] = useState<ApprovalReq[]>([])
  const [flows, setFlows] = useState<ApprovalFlow[]>([])
  const [steps, setSteps] = useState<FlowStep[]>([])
  const [delegations, setDelegations] = useState<Delegation[]>([])
  const [roles, setRoles] = useState<RoleOpt[]>([])
  const [users, setUsers] = useState<UserOpt[]>([])
  const [loading, setLoading] = useState(true)

  // Aksi dialog
  const [actTarget, setActTarget] = useState<{
    req: ApprovalReq
    action: 'setuju' | 'tolak' | 'kembalikan'
  } | null>(null)
  const [comment, setComment] = useState('')

  // Form alur approval
  const [docType, setDocType] = useState('RAB')
  const [flowName, setFlowName] = useState('Persetujuan RAB Proyek')
  const [flowSteps, setFlowSteps] = useState<
    Array<{ stepOrder: number; roleId: number; minAmount: string; maxAmount: string }>
  >([
    { stepOrder: 1, roleId: 3, minAmount: '0', maxAmount: '' },
    { stepOrder: 2, roleId: 2, minAmount: '500000000', maxAmount: '' },
  ])

  // Form delegasi
  const [delegateId, setDelegateId] = useState('')
  const [startDate, setStartDate] = useState('2026-12-04')
  const [endDate, setEndDate] = useState('2026-12-11')

  async function load() {
    setLoading(true)
    const res = await fetch('/api/tenant/approvals')
    if (res.ok) {
      const data = (await res.json()) as {
        requests: ApprovalReq[]
        flows: ApprovalFlow[]
        steps: FlowStep[]
        delegations: Delegation[]
        roles: RoleOpt[]
        users: UserOpt[]
      }
      setRequests(data.requests)
      setFlows(data.flows)
      setSteps(data.steps)
      setDelegations(data.delegations)
      setRoles(data.roles)
      setUsers(data.users)
      if (data.users[0] && !delegateId) setDelegateId(data.users[0].id)
      if (data.roles[0] && flowSteps[0].roleId === 3) {
        const pmRole = data.roles.find((r) => r.kode === 'manajer_proyek') ?? data.roles[0]
        const dirRole = data.roles.find((r) => r.kode === 'direktur') ?? data.roles[0]
        setFlowSteps([
          { stepOrder: 1, roleId: pmRole.id, minAmount: '0', maxAmount: '' },
          { stepOrder: 2, roleId: dirRole.id, minAmount: '500000000', maxAmount: '' },
        ])
      }
    }
    setLoading(false)
  }

  useEffect(() => {
    void load()
  }, [])

  async function submitAction() {
    if (!actTarget) return
    const res = await fetch('/api/tenant/approvals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'act',
        requestId: actTarget.req.id,
        action: actTarget.action,
        comment,
      }),
    })
    const data = (await res.json().catch(() => ({}))) as { message?: string }
    if (!res.ok) {
      toast.error(data.message ?? 'Gagal memproses persetujuan.')
      return
    }
    toast.success('Aksi persetujuan tersimpan.')
    setActTarget(null)
    setComment('')
    await load()
  }

  async function saveFlow() {
    const res = await fetch('/api/tenant/approvals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'save_flow',
        docType,
        nama: flowName,
        isActive: true,
        steps: flowSteps.map((s) => ({
          stepOrder: s.stepOrder,
          approverType: 'role',
          roleId: s.roleId,
          minAmount: s.minAmount || '0',
          maxAmount: s.maxAmount || null,
        })),
      }),
    })
    if (res.ok) {
      toast.success(`Alur approval ${docType} disimpan.`)
      await load()
    } else {
      const err = (await res.json().catch(() => ({}))) as { message?: string }
      toast.error(err.message ?? 'Gagal menyimpan alur.')
    }
  }

  async function createDelegation() {
    if (!delegateId) return
    const res = await fetch('/api/tenant/approvals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'create_delegation',
        delegateId,
        startDate,
        endDate,
      }),
    })
    if (res.ok) {
      toast.success('Delegasi approval dibuat.')
      await load()
    } else {
      toast.error('Gagal membuat delegasi.')
    }
  }

  const waiting = requests.filter((r) => r.status === 'menunggu')
  const history = requests.filter((r) => r.status !== 'menunggu')
  const userMap = new Map(users.map((u) => [u.id, u.nama]))
  const roleMap = new Map(roles.map((r) => [r.id, r.nama]))

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-ink">
          Workflow &amp; Approval
        </h1>
        <p className="mt-1 text-sm text-muted">
          Inbox persetujuan dokumen berjenjang, konfigurasi alur per nominal, dan delegasi cuti.
        </p>
      </div>

      <Tabs defaultValue={defaultTab}>
        <TabsList>
          <TabsTrigger value="inbox">Inbox Approval ({waiting.length})</TabsTrigger>
          <TabsTrigger value="riwayat">Riwayat ({history.length})</TabsTrigger>
          <TabsTrigger value="alur">Konfigurasi Alur</TabsTrigger>
          <TabsTrigger value="delegasi">Delegasi</TabsTrigger>
        </TabsList>

        <TabsContent value="inbox">
          <Card className="overflow-hidden">
            {loading ? (
              <p className="p-6 text-sm text-muted">Memuat antrean approval…</p>
            ) : waiting.length === 0 ? (
              <p className="p-10 text-center text-sm text-muted">
                Tidak ada dokumen yang menunggu persetujuan saat ini.
              </p>
            ) : (
              <div className="divide-y divide-line">
                {waiting.map((req) => (
                  <div
                    key={req.id}
                    className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Badge variant="default">{req.docType}</Badge>
                        <span className="font-semibold text-primary">{req.docNumber}</span>
                        <span className="text-xs text-muted">Tahap {req.currentStep}</span>
                      </div>
                      <p className="mt-1 text-sm font-medium text-ink">{req.title}</p>
                      <p className="mt-0.5 text-xs text-muted">
                        Nilai: <strong>{formatRupiah(Number(req.amount))}</strong> ·{' '}
                        {formatWaktu(req.requestedAt)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setActTarget({ req, action: 'setuju' })}
                      >
                        <Check className="h-3.5 w-3.5" />
                        Setujui
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => setActTarget({ req, action: 'kembalikan' })}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Kembalikan
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        onClick={() => setActTarget({ req, action: 'tolak' })}
                      >
                        <X className="h-3.5 w-3.5" />
                        Tolak
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="riwayat">
          <Card className="overflow-hidden">
            {history.length === 0 ? (
              <p className="p-10 text-center text-sm text-muted">Belum ada riwayat approval.</p>
            ) : (
              <div className="divide-y divide-line">
                {history.map((req) => (
                  <div key={req.id} className="flex items-center justify-between gap-4 px-5 py-3.5">
                    <div>
                      <p className="text-sm font-semibold text-ink">
                        {req.docNumber} — {req.title}
                      </p>
                      <p className="text-xs text-muted">
                        {req.docType} · {formatRupiah(Number(req.amount))} ·{' '}
                        {formatWaktu(req.requestedAt)}
                      </p>
                    </div>
                    <StatusBadge status={req.status} />
                  </div>
                ))}
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="alur" className="space-y-4">
          <Card className="space-y-4 p-6">
            <h3 className="text-sm font-semibold text-ink">Atur Alur Persetujuan</h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-ink">Jenis Dokumen</label>
                <select
                  value={docType}
                  onChange={(e) => setDocType(e.target.value)}
                  className="h-11 w-full rounded-[10px] border border-line bg-white px-3 text-sm"
                >
                  <option value="RAB">RAB (Rencana Anggaran Biaya)</option>
                  <option value="PROGRES_WBS">PROGRES_WBS (Progres Fisik)</option>
                  <option value="PO">PO (Purchase Order)</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-ink">Nama Alur</label>
                <Input value={flowName} onChange={(e) => setFlowName(e.target.value)} />
              </div>
            </div>

            <div className="space-y-2 border-t border-line pt-4">
              {flowSteps.map((s, idx) => (
                <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                  <div className="flex items-center text-xs font-semibold text-primary">
                    Tahap {s.stepOrder}
                  </div>
                  <select
                    value={s.roleId}
                    onChange={(e) => {
                      const next = [...flowSteps]
                      next[idx] = { ...s, roleId: Number(e.target.value) }
                      setFlowSteps(next)
                    }}
                    className="h-10 rounded-[9px] border border-line bg-white px-3 text-xs"
                  >
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.nama}
                      </option>
                    ))}
                  </select>
                  <Input
                    type="number"
                    placeholder="Min Nominal"
                    value={s.minAmount}
                    onChange={(e) => {
                      const next = [...flowSteps]
                      next[idx] = { ...s, minAmount: e.target.value }
                      setFlowSteps(next)
                    }}
                  />
                  <Input
                    type="number"
                    placeholder="Max Nominal (kosong = tak terbatas)"
                    value={s.maxAmount}
                    onChange={(e) => {
                      const next = [...flowSteps]
                      next[idx] = { ...s, maxAmount: e.target.value }
                      setFlowSteps(next)
                    }}
                  />
                </div>
              ))}

              <div className="flex flex-wrap gap-2 pt-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setFlowSteps((prev) => [
                      ...prev,
                      {
                        stepOrder: prev.length + 1,
                        roleId: roles[0]?.id ?? 1,
                        minAmount: '0',
                        maxAmount: '',
                      },
                    ])
                  }
                >
                  <Plus className="h-3.5 w-3.5" />
                  Tambah Tahap
                </Button>
                <Button type="button" size="sm" onClick={saveFlow}>
                  Simpan Alur
                </Button>
              </div>
            </div>
          </Card>

          {flows.length > 0 && (
            <Card className="p-5">
              <h3 className="mb-3 text-sm font-semibold text-ink">Alur Terdaftar</h3>
              <div className="space-y-3">
                {flows.map((f) => (
                  <div key={f.id} className="rounded-[10px] border border-line p-3 text-xs">
                    <p className="font-semibold text-primary">
                      {f.docType} — {f.nama}
                    </p>
                    <ul className="mt-1.5 space-y-1 text-muted">
                      {steps
                        .filter((s) => s.flowId === f.id)
                        .map((s) => (
                          <li key={s.id}>
                            Tahap {s.stepOrder}: {s.roleId ? roleMap.get(s.roleId) : 'User'} (Min{' '}
                            {formatRupiah(Number(s.minAmount))})
                          </li>
                        ))}
                    </ul>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="delegasi" className="space-y-4">
          <Card className="grid grid-cols-1 gap-4 p-6 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-ink">Delegasikan ke</label>
              <select
                value={delegateId}
                onChange={(e) => setDelegateId(e.target.value)}
                className="h-11 w-full rounded-[10px] border border-line bg-white px-3 text-sm"
              >
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.nama} ({u.email})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink">Mulai</label>
              <Input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink">Selesai</label>
              <Input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
            <div className="sm:col-span-4">
              <Button type="button" onClick={createDelegation}>
                Aktifkan Delegasi
              </Button>
            </div>
          </Card>

          <Card className="p-5">
            <h3 className="mb-3 text-sm font-semibold text-ink">Daftar Delegasi</h3>
            {delegations.length === 0 ? (
              <p className="text-xs text-muted">Belum ada delegasi aktif.</p>
            ) : (
              <div className="divide-y divide-line text-xs">
                {delegations.map((d) => (
                  <div key={d.id} className="flex items-center justify-between py-2.5">
                    <span>
                      <strong>{userMap.get(d.delegatorId) ?? d.delegatorId}</strong> →{' '}
                      <strong>{userMap.get(d.delegateId) ?? d.delegateId}</strong> (
                      {formatTanggal(d.startDate)} – {formatTanggal(d.endDate)})
                    </span>
                    <Badge variant={d.isActive ? 'success' : 'muted'}>
                      {d.isActive ? 'Aktif' : 'Nonaktif'}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={Boolean(actTarget)} onOpenChange={(o) => !o && setActTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Konfirmasi {actTarget?.action.toUpperCase()} — {actTarget?.req.docNumber}
            </DialogTitle>
          </DialogHeader>
          <Input
            placeholder="Tambahkan komentar / catatan (opsional)"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={() => setActTarget(null)}>
              Batal
            </Button>
            <Button type="button" onClick={submitAction}>
              Kirim Keputusan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
