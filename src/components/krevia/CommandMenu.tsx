'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { Command } from 'cmdk'
import { Search } from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { IconByName } from './IconResolver'

export interface CommandItemEntry {
  id: string
  label: string
  group: string
  subtitle?: string
  href: string
  iconName?: string
}

interface CommandMenuProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  items: CommandItemEntry[]
  placeholder?: string
}

export function CommandMenu({
  open,
  onOpenChange,
  items,
  placeholder = 'Ketik untuk mencari…',
}: CommandMenuProps) {
  const router = useRouter()

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        onOpenChange(!open)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onOpenChange])

  const groups = Array.from(new Set(items.map((i) => i.group)))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">Pencarian Cepat</DialogTitle>
        <Command className="flex flex-col">
          <div className="flex items-center border-b border-line px-3.5">
            <Search className="mr-2.5 h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
            <Command.Input
              placeholder={placeholder}
              className="h-12 w-full bg-transparent text-sm text-ink placeholder:text-slate-400 focus:outline-none"
            />
          </div>

          <Command.List className="scroll-thin max-h-80 overflow-y-auto p-2">
            <Command.Empty className="py-8 text-center text-sm text-muted">
              Tidak ada hasil yang cocok.
            </Command.Empty>

            {groups.map((group) => (
              <Command.Group
                key={group}
                heading={group}
                className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-[0.05em] [&_[cmdk-group-heading]]:text-muted"
              >
                {items
                  .filter((i) => i.group === group)
                  .map((item) => (
                    <Command.Item
                      key={item.id}
                      value={`${item.label} ${item.subtitle ?? ''} ${item.group}`}
                      onSelect={() => {
                        onOpenChange(false)
                        router.push(item.href)
                      }}
                      className="flex min-h-[42px] cursor-pointer items-center gap-3 rounded-[9px] px-2.5 py-2 text-sm text-ink aria-selected:bg-tint aria-selected:text-primary"
                    >
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-tint text-primary">
                        <IconByName name={item.iconName ?? 'Layers'} className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{item.label}</span>
                        {item.subtitle && (
                          <span className="block truncate text-xs text-muted">{item.subtitle}</span>
                        )}
                      </span>
                    </Command.Item>
                  ))}
              </Command.Group>
            ))}
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  )
}
