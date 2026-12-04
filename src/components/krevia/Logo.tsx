import Link from 'next/link'
import { cn } from '@/lib/utils'

interface LogoProps {
  variant?: 'light' | 'dark'
  size?: 'sm' | 'md' | 'lg'
  withSubtext?: boolean
  href?: string
  className?: string
}

const markSize = {
  sm: 'h-8 w-8 rounded-[9px]',
  md: 'h-9 w-9 rounded-[10px]',
  lg: 'h-11 w-11 rounded-[12px]',
} as const

const textSize = {
  sm: 'text-[17px]',
  md: 'text-[19px]',
  lg: 'text-2xl',
} as const

export function Logo({
  variant = 'dark',
  size = 'md',
  withSubtext = false,
  href,
  className,
}: LogoProps) {
  const inner = (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex shrink-0 items-center justify-center overflow-hidden',
          markSize[size],
          variant === 'light' ? 'bg-white/95 p-1.5 shadow-sm' : 'bg-transparent',
        )}
      >
        <img src="/krevia-logo.png" alt="" className="h-full w-full object-contain" />
      </span>
      <span className="flex flex-col leading-none">
        <span
          className={cn(
            'font-bold tracking-[-0.02em]',
            textSize[size],
            variant === 'light' ? 'text-white' : 'text-primary',
          )}
        >
          Krevia
        </span>
        {withSubtext && (
          <span
            className={cn(
              'mt-1 text-[11px] font-medium tracking-[0.02em]',
              variant === 'light' ? 'text-white/60' : 'text-muted',
            )}
          >
            by Krevia Digital
          </span>
        )}
      </span>
    </span>
  )

  if (href) {
    return (
      <Link href={href} className="inline-flex rounded-[10px] transition-opacity hover:opacity-90">
        {inner}
      </Link>
    )
  }

  return inner
}
