'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Bell, ChevronDown, LogOut, Menu, Search, Settings, User } from 'lucide-react'
import { Drawer } from 'vaul'
import { toast } from 'sonner'
import { Logo } from './Logo'
import { CommandMenu, type CommandItemEntry } from './CommandMenu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

interface NotificationEntry {
  id: number
  judul: string
  pesan: string
  tautan: string | null
  dibaca: boolean
}

interface TenantHeaderProps {
  tenantNama: string
  user: { nama: string; email: string }
  commandItems: CommandItemEntry[]
  notifications: NotificationEntry[]
}

export function TenantHeader({
  tenantNama,
  user,
  commandItems,
  notifications,
}: TenantHeaderProps) {
  const router = useRouter()
  const [cmdOpen, setCmdOpen] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)

  const initials = user.nama
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('')

  const unreadCount = notifications.filter((n) => !n.dibaca).length

  async function handleLogout() {
    await fetch('/api/tenant/auth/logout', { method: 'POST' })
    toast.success('Anda telah keluar.')
    router.push('/login')
    router.refresh()
  }

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-3 px-4 sm:gap-5 sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex h-10 w-10 items-center justify-center rounded-[10px] text-muted hover:bg-tint hover:text-primary sm:hidden"
            aria-label="Buka menu"
          >
            <Menu className="h-5 w-5" />
          </button>

          <Logo href="/home" size="md" withSubtext className="shrink-0" />

          <div className="hidden flex-1 justify-center sm:flex">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="flex h-10 w-full max-w-[460px] items-center justify-between gap-3 rounded-[10px] border border-line bg-page px-3.5 text-xs text-muted transition-colors hover:border-slate-300"
            >
              <span className="flex items-center gap-2">
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                Cari modul atau fitur…
              </span>
              <kbd className="rounded border border-line bg-white px-1.5 py-0.5 text-[10px] font-semibold text-muted">
                Ctrl+K
              </kbd>
            </button>
          </div>

          <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:ml-0">
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="flex h-10 w-10 items-center justify-center rounded-[10px] text-muted hover:bg-tint hover:text-primary sm:hidden"
              aria-label="Cari modul"
            >
              <Search className="h-[19px] w-[19px]" />
            </button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="relative flex h-10 w-10 items-center justify-center rounded-[10px] text-muted transition-colors hover:bg-tint hover:text-primary"
                  aria-label="Notifikasi"
                >
                  <Bell className="h-[19px] w-[19px]" aria-hidden="true" />
                  {unreadCount > 0 && (
                    <span className="absolute right-[9px] top-[9px] h-2 w-2 rounded-full bg-accent ring-2 ring-white" />
                  )}
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-80 p-0">
                <div className="border-b border-line px-4 py-3">
                  <p className="text-sm font-semibold text-ink">Notifikasi</p>
                  <p className="text-[11px] text-muted">{tenantNama}</p>
                </div>
                <div className="max-h-72 divide-y divide-line overflow-y-auto">
                  {notifications.length === 0 ? (
                    <p className="px-4 py-6 text-center text-xs text-muted">
                      Belum ada notifikasi.
                    </p>
                  ) : (
                    notifications.map((n) => (
                      <Link
                        key={n.id}
                        href={n.tautan ?? '/home'}
                        className="block px-4 py-3 transition-colors hover:bg-page"
                      >
                        <p className="text-xs font-semibold text-ink">{n.judul}</p>
                        <p className="mt-0.5 text-[11px] text-muted">{n.pesan}</p>
                      </Link>
                    ))
                  )}
                </div>
              </DropdownMenuContent>
            </DropdownMenu>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="flex min-h-[40px] items-center gap-2 rounded-[10px] pl-1 pr-1.5 transition-colors hover:bg-tint"
                  aria-label="Menu pengguna"
                >
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-xs font-semibold text-white">
                    {initials || 'US'}
                  </span>
                  <span className="hidden max-w-[140px] truncate text-sm font-medium text-ink lg:block">
                    {user.nama}
                  </span>
                  <ChevronDown className="h-4 w-4 text-muted" aria-hidden="true" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <div className="border-b border-line px-3 py-2.5">
                  <p className="truncate text-sm font-semibold text-ink">{user.nama}</p>
                  <p className="truncate text-xs text-muted">{user.email}</p>
                </div>
                <DropdownMenuItem asChild>
                  <Link href="/home">
                    <User className="h-4 w-4 text-muted" />
                    Profil
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/settings">
                    <Settings className="h-4 w-4 text-muted" />
                    Pengaturan
                  </Link>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleLogout} className="text-status-danger focus:bg-red-50 focus:text-status-danger">
                  <LogOut className="h-4 w-4" />
                  Keluar
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      {/* Mobile Vaul Drawer */}
      <Drawer.Root open={mobileOpen} onOpenChange={setMobileOpen} direction="left">
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-primary/45 sm:hidden" />
          <Drawer.Content className="fixed bottom-0 left-0 top-0 z-50 flex w-[264px] flex-col bg-primary p-5 text-white outline-none sm:hidden">
            <Drawer.Title className="sr-only">Menu Workspace</Drawer.Title>
            <Logo variant="light" size="md" withSubtext href="/home" />
            <p className="mt-3 text-xs text-white/70">{tenantNama}</p>
            <div className="mt-6 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false)
                  setCmdOpen(true)
                }}
                className="flex min-h-[40px] w-full items-center gap-2.5 rounded-[8px] bg-white/10 px-3 text-sm font-medium"
              >
                <Search className="h-4 w-4" />
                Cari Modul
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="flex min-h-[40px] w-full items-center gap-2.5 rounded-[8px] px-3 text-sm font-medium text-white/80 hover:bg-white/10"
              >
                <LogOut className="h-4 w-4" />
                Keluar
              </button>
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      <CommandMenu
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        items={commandItems}
        placeholder="Cari modul atau fitur konstruksi…"
      />
    </>
  )
}
