'use client'

import NumberFlow from '@number-flow/react'
import { Card } from '@/components/ui/card'
import { IconByName } from './IconResolver'

interface KpiCardProps {
  label: string
  value: number
  prefix?: string
  suffix?: string
  delta?: string
  iconName: string
}

export function KpiCard({
  label,
  value,
  prefix,
  suffix,
  delta,
  iconName,
}: KpiCardProps) {
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] font-medium text-muted">{label}</p>
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-tint text-primary"
          aria-hidden="true"
        >
          <IconByName name={iconName} className="h-[17px] w-[17px]" />
        </span>
      </div>

      <div className="mt-3 text-[22px] font-bold leading-tight tracking-[-0.02em] text-ink">
        {prefix && <span className="mr-1">{prefix}</span>}
        <NumberFlow
          value={value}
          locales="id-ID"
          format={{ maximumFractionDigits: 1 }}
        />
        {suffix && <span className="ml-1 text-sm font-semibold text-muted">{suffix}</span>}
      </div>

      {delta && (
        <p className="mt-2 text-xs font-medium text-muted">{delta}</p>
      )}
    </Card>
  )
}
