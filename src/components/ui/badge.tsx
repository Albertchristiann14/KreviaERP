import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset',
  {
    variants: {
      variant: {
        default: 'bg-tint text-primary ring-line',
        success: 'bg-emerald-50 text-status-success ring-emerald-200',
        warning: 'bg-amber-50 text-status-warning ring-amber-200',
        danger: 'bg-red-50 text-status-danger ring-red-200',
        muted: 'bg-slate-100 text-slate-600 ring-slate-200',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />
}
