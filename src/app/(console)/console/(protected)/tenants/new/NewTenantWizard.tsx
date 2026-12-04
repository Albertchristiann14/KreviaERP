'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ArrowRight, Check } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { formatRupiah } from '@/lib/format'
import { cn } from '@/lib/utils'

interface PlanOption {
  id: number
  kode: string
  nama: string
  hargaBulanan: number
  storageGb: number
  maxUser: number
}

export function NewTenantWizard({ plans }: { plans: PlanOption[] }) {
  const router = useRouter()
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [submitting, setSubmitting] = useState(false)

  const [nama, setNama] = useState('')
  const [slug, setSlug] = useState('')
  const [jenisUsaha, setJenisUsaha] = useState('Konstruksi Gedung & Infrastruktur')

  const defaultPlan = plans[0]
  const [planId, setPlanId] = useState<number>(defaultPlan?.id ?? 1)
  const [storageQuotaGb, setStorageQuotaGb] = useState<number>(defaultPlan?.storageGb ?? 10)
  const [maxUser, setMaxUser] = useState<number>(defaultPlan?.maxUser ?? 10)
  const [status, setStatus] = useState<'trial' | 'aktif'>('trial')

  const [domain, setDomain] = useState('')
  const [adminNama, setAdminNama] = useState('')
  const [adminEmail, setAdminEmail] = useState('')
  const [adminPassword, setAdminPassword] = useState('Krevia123!')

  function handleNameChange(val: string) {
    setNama(val)
    const generated = val
      .toLowerCase()
      .replace(/^pt\s+/i, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 30)
    setSlug(generated)
    setDomain(generated ? `${generated}.localhost` : '')
    if (generated && !adminEmail) {
      setAdminEmail(`admin@${generated}.test`)
    }
  }

  function handlePlanSelect(id: number) {
    setPlanId(id)
    const found = plans.find((p) => p.id === id)
    if (found) {
      setStorageQuotaGb(found.storageGb)
      setMaxUser(found.maxUser)
    }
  }

  async function handleSubmit() {
    setSubmitting(true)
    try {
      const res = await fetch('/api/console/tenants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nama,
          slug,
          jenisUsaha,
          planId,
          storageQuotaGb,
          maxUser,
          status,
          domain,
          adminNama,
          adminEmail,
          adminPassword,
        }),
      })

      const data = (await res.json().catch(() => ({}))) as {
        message?: string
        tenant?: { id: string }
      }

      if (!res.ok) {
        toast.error(data.message ?? 'Gagal membuat tenant baru.')
        setSubmitting(false)
        return
      }

      toast.success(`Tenant ${nama} & schema PostgreSQL berhasil dibuat!`)
      router.push(`/tenants/${data.tenant?.id ?? ''}`)
      router.refresh()
    } catch {
      toast.error('Terjadi kesalahan jaringan.')
      setSubmitting(false)
    }
  }

  const steps = [
    { num: 1, label: 'Data Perusahaan' },
    { num: 2, label: 'Paket & Kuota' },
    { num: 3, label: 'Domain & Admin Awal' },
  ]

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Link
        href="/tenants"
        className="inline-flex items-center gap-1.5 text-sm font-semibold text-accent hover:text-primary"
      >
        <ArrowLeft className="h-4 w-4" />
        Kembali ke Daftar Tenant
      </Link>

      <div>
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-ink">
          Provisioning Tenant Baru
        </h1>
        <p className="mt-1 text-sm text-muted">
          Otomatis membuat schema PostgreSQL terisolasi, role konstruksi, dan akun Super Admin.
        </p>
      </div>

      {/* Stepper */}
      <div className="grid grid-cols-3 gap-3">
        {steps.map((s) => (
          <div
            key={s.num}
            className={cn(
              'flex items-center gap-2.5 rounded-[10px] border px-3.5 py-2.5 text-xs font-semibold',
              step === s.num
                ? 'border-primary bg-tint text-primary'
                : step > s.num
                  ? 'border-emerald-200 bg-emerald-50 text-status-success'
                  : 'border-line bg-white text-muted',
            )}
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-bold shadow-sm">
              {step > s.num ? <Check className="h-3.5 w-3.5" /> : s.num}
            </span>
            <span className="truncate">{s.label}</span>
          </div>
        ))}
      </div>

      <Card className="p-6">
        {step === 1 && (
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-ink">Nama Perusahaan</label>
              <Input
                placeholder="Contoh: PT Karya Konstruksi Mandiri"
                value={nama}
                onChange={(e) => handleNameChange(e.target.value)}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-ink">
                Slug Tenant (Schema: tenant_{slug.replace(/-/g, '_') || '...'})
              </label>
              <Input
                placeholder="karya-konstruksi"
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase())}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-ink">Bidang Usaha</label>
              <Input
                value={jenisUsaha}
                onChange={(e) => setJenisUsaha(e.target.value)}
              />
            </div>

            <div className="flex justify-end pt-2">
              <Button
                type="button"
                disabled={nama.trim().length < 3 || slug.trim().length < 3}
                onClick={() => setStep(2)}
              >
                Lanjut
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {plans.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handlePlanSelect(p.id)}
                  className={cn(
                    'rounded-card border p-4 text-left transition-colors',
                    planId === p.id
                      ? 'border-primary bg-tint/40 ring-1 ring-primary'
                      : 'border-line bg-white hover:border-slate-300',
                  )}
                >
                  <p className="text-sm font-bold text-ink">{p.nama}</p>
                  <p className="mt-1 text-xs font-semibold text-accent">
                    {formatRupiah(p.hargaBulanan)}/bln
                  </p>
                  <p className="mt-2 text-[11px] text-muted">
                    {p.maxUser} user · {p.storageGb} GB
                  </p>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-ink">Kuota User</label>
                <Input
                  type="number"
                  value={maxUser}
                  onChange={(e) => setMaxUser(Number(e.target.value))}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-ink">Storage (GB)</label>
                <Input
                  type="number"
                  value={storageQuotaGb}
                  onChange={(e) => setStorageQuotaGb(Number(e.target.value))}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-ink">Status Awal</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'trial' | 'aktif')}
                  className="h-11 w-full rounded-[10px] border border-line bg-white px-3 text-sm"
                >
                  <option value="trial">Trial (14 hari)</option>
                  <option value="aktif">Aktif</option>
                </select>
              </div>
            </div>

            <div className="flex justify-between pt-2">
              <Button type="button" variant="secondary" onClick={() => setStep(1)}>
                Kembali
              </Button>
              <Button type="button" onClick={() => setStep(3)}>
                Lanjut
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-sm font-medium text-ink">Domain Utama</label>
              <Input
                placeholder="karya.localhost"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-ink">
                  Nama Super Admin
                </label>
                <Input
                  placeholder="Admin Utama"
                  value={adminNama}
                  onChange={(e) => setAdminNama(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-ink">
                  Email Super Admin
                </label>
                <Input
                  type="email"
                  placeholder="admin@karya.test"
                  value={adminEmail}
                  onChange={(e) => setAdminEmail(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-ink">Password Awal</label>
              <Input
                type="text"
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
              />
            </div>

            <div className="flex justify-between pt-2">
              <Button type="button" variant="secondary" onClick={() => setStep(2)}>
                Kembali
              </Button>
              <Button
                type="button"
                disabled={submitting || !domain.trim() || !adminNama.trim() || !adminEmail.includes('@')}
                onClick={handleSubmit}
              >
                {submitting ? 'Membuat Schema & Seed…' : 'Buat Tenant'}
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}
