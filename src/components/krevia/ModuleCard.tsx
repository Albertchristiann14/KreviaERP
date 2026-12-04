import Link from 'next/link'
import { ArrowUpRight, Lock } from 'lucide-react'
import { IconByName } from './IconResolver'
import { cn } from '@/lib/utils'

interface ModuleCardProps {
  slug: string
  nama: string
  deskripsi: string
  ikon: string
  featureCount?: number
  tipe?: 'standar' | 'konstruksi'
  locked?: boolean
  onUpgradeClick?: () => void
}

export function ModuleCard({
  slug,
  nama,
  deskripsi,
  ikon,
  featureCount,
  tipe,
  locked = false,
  onUpgradeClick,
}: ModuleCardProps) {
  const inner = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] bg-tint text-primary">
          <IconByName name={ikon} className="h-[22px] w-[22px]" />
        </span>

        {locked ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-page px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.04em] text-muted ring-1 ring-inset ring-line">
            <Lock className="h-3 w-3" aria-hidden="true" />
            Upgrade paket
          </span>
        ) : (
          <ArrowUpRight
            className="mt-1 h-4 w-4 shrink-0 text-slate-300 transition-colors duration-150 group-hover:text-accent"
            aria-hidden="true"
          />
        )}
      </div>

      <div className="mt-4">
        <div className="flex items-center gap-2">
          <h3 className="text-[15px] font-semibold leading-snug text-ink">{nama}</h3>
          {tipe === 'konstruksi' && !locked && (
            <span className="rounded bg-tint px-1.5 py-0.5 text-[10px] font-semibold text-accent">
              Konstruksi
            </span>
          )}
        </div>
        <p className="mt-1 line-clamp-1 text-[13px] text-muted">{deskripsi}</p>
      </div>

      {!locked && typeof featureCount === 'number' && (
        <p className="mt-3 text-[11px] font-medium text-slate-400">{featureCount} fitur</p>
      )}
    </>
  )

  if (locked) {
    return (
      <button
        type="button"
        onClick={onUpgradeClick}
        className={cn(
          'flex flex-col rounded-card border border-line bg-white p-5 text-left opacity-70 shadow-card transition-colors hover:border-slate-300 hover:opacity-90',
        )}
      >
        {inner}
      </button>
    )
  }

  return (
    <Link
      href={`/module/${slug}`}
      className={cn(
        'group flex flex-col rounded-card border border-line bg-white p-5 shadow-card',
        'transition-[transform,box-shadow,border-color] duration-200 ease-out',
        'hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-card-hover',
      )}
    >
      {inner}
    </Link>
  )
}
