'use client'

import { useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import type { CatalogModuleSummary, EnabledModule } from '@/lib/access'
import { ModuleCard } from './ModuleCard'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

interface ModuleGridProps {
  enabledModules: EnabledModule[]
  upgradeModules: CatalogModuleSummary[]
  showUpgrade: boolean
}

export function ModuleGrid({
  enabledModules,
  upgradeModules,
  showUpgrade,
}: ModuleGridProps) {
  const [collapsedCats, setCollapsedCats] = useState<Record<string, boolean>>({})
  const [upgradeTarget, setUpgradeTarget] = useState<CatalogModuleSummary | null>(null)

  const orderedCategories = useMemo(() => {
    const cats = Array.from(new Set(enabledModules.map((m) => m.kategori)))
    // Pastikan kategori Konstruksi selalu tampil paling atas
    return cats.sort((a, b) => {
      if (a === 'Konstruksi') return -1
      if (b === 'Konstruksi') return 1
      return 0
    })
  }, [enabledModules])

  function toggleCategory(cat: string) {
    setCollapsedCats((prev) => ({ ...prev, [cat]: !prev[cat] }))
  }

  if (enabledModules.length === 0) {
    return (
      <div className="rounded-card border border-line bg-white p-12 text-center shadow-card">
        <p className="text-base font-semibold text-ink">Belum ada modul aktif</p>
        <p className="mt-1 text-sm text-muted">
          Hubungi administrator perusahaan Anda untuk mengaktifkan akses modul.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-9">
      {orderedCategories.map((cat) => {
        const mods = enabledModules.filter((m) => m.kategori === cat)
        const isCollapsed = Boolean(collapsedCats[cat])

        return (
          <section key={cat} aria-labelledby={`cat-${cat}`}>
            <button
              type="button"
              onClick={() => toggleCategory(cat)}
              className="mb-4 flex w-full items-center justify-between gap-2 text-left sm:pointer-events-none"
            >
              <div className="flex items-center gap-2.5">
                <h2
                  id={`cat-${cat}`}
                  className="text-[15px] font-semibold tracking-[-0.01em] text-ink sm:text-base"
                >
                  {cat}
                </h2>
                <span className="rounded-full bg-tint px-2 py-0.5 text-[11px] font-semibold text-primary">
                  {mods.length}
                </span>
              </div>

              <ChevronDown
                className={cn(
                  'h-4 w-4 text-muted transition-transform duration-150 sm:hidden',
                  isCollapsed && '-rotate-90',
                )}
              />
            </button>

            <div
              className={cn(
                'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4',
                isCollapsed && 'hidden sm:grid',
              )}
            >
              {mods.map((mod) => (
                <ModuleCard
                  key={mod.id}
                  slug={mod.slug}
                  nama={mod.nama}
                  deskripsi={mod.deskripsi}
                  ikon={mod.ikon}
                  featureCount={mod.features.length}
                  tipe={mod.tipe}
                />
              ))}
            </div>
          </section>
        )
      })}

      {showUpgrade && upgradeModules.length > 0 && (
        <section aria-labelledby="cat-upgrade" className="pt-2">
          <h2 id="cat-upgrade" className="mb-4 text-sm font-semibold text-muted">
            Tersedia di Paket Lebih Tinggi ({upgradeModules.length})
          </h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {upgradeModules.slice(0, 8).map((mod) => (
              <ModuleCard
                key={mod.id}
                slug={mod.slug}
                nama={mod.nama}
                deskripsi={mod.deskripsi}
                ikon={mod.ikon}
                locked
                onUpgradeClick={() => setUpgradeTarget(mod)}
              />
            ))}
          </div>
        </section>
      )}

      <Dialog open={Boolean(upgradeTarget)} onOpenChange={(o) => !o && setUpgradeTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Upgrade Paket untuk Modul {upgradeTarget?.nama}</DialogTitle>
            <DialogDescription>
              Modul ini tidak termasuk dalam paket perusahaan Anda saat ini. Hubungi administrator
              perusahaan atau tim Krevia Digital (halo@kreviadigital.co.id) untuk aktivasi modul.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" onClick={() => setUpgradeTarget(null)}>
              Mengerti
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
