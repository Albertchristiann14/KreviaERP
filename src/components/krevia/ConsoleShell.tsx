'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  Blocks,
  Building2,
  CreditCard,
  FileClock,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
} from 'lucide-react'
import { Drawer } from 'vaul'
import { toast } from 'sonner'
import { Logo } from './Logo'
import { CommandMenu, type CommandItemEntry } from './CommandMenu'
import { cn } from '@/lib/utils'

interface ConsoleShellProps {
  user: { nama: string; email: string }
  commandItems: CommandItemEntry[]
  children: ReactNode
}

const NAV_ITEMS = [
  { href: '/overview', label: 'Overview', icon: LayoutDashboard },
  { href: '/tenants', label: 'Tenants', icon: Building2 },
  { href: '/modules', label: 'Katalog Modul', icon: Blocks },
  { href: '/plans', label: 'Paket & Harga', icon: CreditCard },
  { href: '/audit', label: 'Audit Log Global', icon: FileClock },
]

export function ConsoleShell({ user, commandItems, children }: ConsoleShellProps) {
  const pathname = usePathname()
  const router = useRouter()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [cmdOpen, setCmdOpen] = useState(false)

  async function handleLogout() {
    await fetch('/api/console/auth/logout', { method: 'POST' })
    toast.success('Berhasil keluar dari Console.')
    router.push('/login')
    router.refresh()
  }

  const renderSidebar = (isCollapsed: boolean, onNavigate?: () => void) => (
    <div className="flex h-full flex-col bg-primary text-white">
      <div
        className={cn(
          'flex h-16 shrink-0 items-center border-b border-white/10',
          isCollapsed ? 'justify-center px-2' : 'justify-between px-4',
        )}
      >
        {!isCollapsed && <Logo variant="light" size="sm" href="/overview" />}
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="hidden h-9 w-9 items-center justify-center rounded-[9px] text-white/70 transition-colors hover:bg-white/10 hover:text-white lg:flex"
          aria-label={isCollapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
        >
          {isCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
      </div>

      {!isCollapsed && (
        <div className="px-4 pt-4">
          <span className="inline-flex rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-white/80">
            Krevia Console
          </span>
        </div>
      )}

      <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Menu Console">
        {NAV_ITEMS.map((item) => {
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`)
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={onNavigate}
              title={isCollapsed ? item.label : undefined}
              className={cn(
                'flex min-h-[40px] items-center rounded-[9px] py-2 text-[13px] transition-colors duration-150',
                isCollapsed ? 'justify-center px-2' : 'gap-2.5 px-3',
                active
                  ? 'bg-white/[0.15] font-semibold text-white'
                  : 'text-white/75 hover:bg-white/[0.08] hover:text-white',
              )}
            >
              <item.icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {!isCollapsed && <span>{item.label}</span>}
            </Link>
          )
        })}
      </nav>

      <div className="border-t border-white/10 p-3">
        <button
          type="button"
          onClick={handleLogout}
          title={isCollapsed ? 'Keluar' : undefined}
          className={cn(
            'flex min-h-[40px] w-full items-center rounded-[9px] py-2 text-[13px] font-medium text-white/80 transition-colors hover:bg-white/10 hover:text-white',
            isCollapsed ? 'justify-center px-2' : 'gap-2.5 px-3',
          )}
        >
          <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
          {!isCollapsed && <span>Keluar</span>}
        </button>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-screen bg-page">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden shrink-0 transition-[width] duration-200 ease-out lg:block',
          collapsed ? 'w-[72px]' : 'w-[252px]',
        )}
      >
        <div className="sticky top-0 h-screen">{renderSidebar(collapsed)}</div>
      </aside>

      {/* Mobile Vaul Drawer */}
      <Drawer.Root open={mobileOpen} onOpenChange={setMobileOpen} direction="left">
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-primary/45 lg:hidden" />
          <Drawer.Content className="fixed bottom-0 left-0 top-0 z-50 w-[264px] outline-none lg:hidden">
            <Drawer.Title className="sr-only">Menu Navigasi Console</Drawer.Title>
            {renderSidebar(false, () => setMobileOpen(false))}
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-line bg-white/95 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="flex h-10 w-10 items-center justify-center rounded-[10px] text-muted hover:bg-tint hover:text-primary lg:hidden"
              aria-label="Buka menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="flex h-10 w-full min-w-[200px] items-center justify-between gap-3 rounded-[10px] border border-line bg-page px-3 text-xs text-muted transition-colors hover:border-slate-300 sm:w-72"
            >
              <span className="flex items-center gap-2">
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                Lompat ke tenant / halaman…
              </span>
              <kbd className="hidden rounded border border-line bg-white px-1.5 py-0.5 text-[10px] font-semibold text-muted sm:inline">
                Ctrl+K
              </kbd>
            </button>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-xs font-semibold text-ink">{user.nama}</p>
              <p className="text-[11px] text-muted">{user.email}</p>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">
              DV
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] flex-1 animate-fade-in px-4 py-7 sm:px-6">
          {children}
        </main>
      </div>

      <CommandMenu
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        items={commandItems}
        placeholder="Cari tenant atau halaman Console…"
      />
    </div>
  )
}
