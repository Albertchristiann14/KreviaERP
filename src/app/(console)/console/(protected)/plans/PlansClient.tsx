'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { formatRupiah } from '@/lib/format'

interface PlanData {
  id: number
  kode: string
  nama: string
  hargaBulanan: number
  storageGb: number
  maxUser: number
  maxDomain: number
  moduleIds: number[]
}

export function PlansClient({
  plans,
  modules,
}: {
  plans: PlanData[]
  modules: Array<{ id: number; nama: string; tipe: string }>
}) {
  const router = useRouter()
  const [editing, setEditing] = useState<Record<number, PlanData>>(() =>
    Object.fromEntries(plans.map((p) => [p.id, p])),
  )

  async function savePlan(planId: number) {
    const p = editing[planId]
    const res = await fetch('/api/console/plans', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: p.id,
        hargaBulanan: p.hargaBulanan,
        storageGb: p.storageGb,
        maxUser: p.maxUser,
        maxDomain: p.maxDomain,
      }),
    })
    if (res.ok) {
      toast.success(`Paket ${p.nama} diperbarui.`)
      router.refresh()
    } else {
      toast.error('Gagal menyimpan paket.')
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-[-0.02em] text-ink">Paket &amp; Harga</h1>
        <p className="mt-1 text-sm text-muted">
          Sesuaikan harga bulanan, kuota user, dan storage untuk paket Starter, Professional, dan
          Enterprise ({modules.length} modul tersedia).
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {plans.map((plan) => {
          const current = editing[plan.id]
          return (
            <Card key={plan.id} className="flex flex-col justify-between p-6">
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold text-ink">{plan.nama}</h2>
                  <Badge variant="default">{plan.moduleIds.length} modul</Badge>
                </div>

                <p className="text-xl font-bold text-primary">
                  {formatRupiah(current.hargaBulanan)}
                  <span className="text-xs font-normal text-muted"> / bulan</span>
                </p>

                <div className="space-y-3 pt-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-muted">
                      Harga Bulanan (Rp)
                    </label>
                    <Input
                      type="number"
                      value={current.hargaBulanan}
                      onChange={(e) =>
                        setEditing((prev) => ({
                          ...prev,
                          [plan.id]: { ...current, hargaBulanan: Number(e.target.value) },
                        }))
                      }
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-muted">
                        Maks User
                      </label>
                      <Input
                        type="number"
                        value={current.maxUser}
                        onChange={(e) =>
                          setEditing((prev) => ({
                            ...prev,
                            [plan.id]: { ...current, maxUser: Number(e.target.value) },
                          }))
                        }
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-muted">
                        Storage (GB)
                      </label>
                      <Input
                        type="number"
                        value={current.storageGb}
                        onChange={(e) =>
                          setEditing((prev) => ({
                            ...prev,
                            [plan.id]: { ...current, storageGb: Number(e.target.value) },
                          }))
                        }
                      />
                    </div>
                  </div>
                </div>
              </div>

              <Button type="button" onClick={() => savePlan(plan.id)} className="mt-6 w-full">
                Simpan Paket
              </Button>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
