'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import {
  Bell,
  ChevronDown,
  ChevronRight,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
} from 'lucide-react'
import { Drawer } from 'vaul'
import { toast } from 'sonner'
import type { EnabledModule, ResolvedTenant } from '@/lib/access'
import { Logo } from './Logo'
import { IconByName } from './IconResolver'
import { CommandMenu, type CommandItemEntry } from './CommandMenu'
import { SubscriptionBanner } from './SubscriptionBanner'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

interface ModuleShellProps {
  tenant: ResolvedTenant
  user: { nama: string; email: string; impersonatedBy?: string }
  module: EnabledModule
  commandItems: CommandItemEntry[]
  children: ReactNode
}

export function ModuleShell({
  tenant,
  user,
  module,
  commandItems,
  children,
}: ModuleShellProps) {
  const pathname = usePathname()
  const router = useRouter()
  const [collapsed, setCollapsed] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [cmdOpen, setCmdOpen] = useState(false)

  const featureSlug = pathname.split('/')[3]
  const activeFeature = module.features.find((f) => f.slug === featureSlug)

  const initials = user.nama
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('')

  async function handleLogout() {
    await fetch('/api/tenant/auth/logout', { method: 'POST' })
    toast.success('Anda telah keluar.')
    router.push('/login')
    router.refresh()
  }

  const renderSidebar = (isCollapsed: boolean, onNavigate?: () => void) => (
    <div className="flex h-full flex-col overflow-hidden bg-primary text-white">
      <div
        className={cn(
          'flex h-16 shrink-0 items-center border-b border-white/10',
          isCollapsed ? 'justify-center px-2' : 'justify-between px-4',
        )}
      >
        {!isCollapsed && <Logo variant="light" size="sm" href="/home" />}
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="hidden h-9 w-9 items-center justify-center rounded-[9px] text-white/70 transition-colors hover:bg-white/10 hover:text-white lg:flex"
          aria-label={isCollapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
        >
          {isCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
      </div>

      {/* Identitas Modul */}
      <div className="px-3 pt-4 pb-3">
        <div
          className={cn(
            'flex items-center rounded-[10px] bg-white/[0.08] py-2.5',
            isCollapsed ? 'justify-center px-2' : 'gap-2.5 px-3',
          )}
          title={isCollapsed ? module.nama : undefined}
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-white/10">
            <IconByName name={module.ikon} className="h-4 w-4 text-white" />
          </span>
          {!isCollapsed && (
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-semibold text-white">
                {module.nama}
              </span>
              <span className="block text-[11px] text-white/55">
                {module.features.length} fitur
              </span>
            </span>
          )}
        </div>
      </div>

      {/* Navigasi */}
      <nav className="scroll-thin flex-1 overflow-y-auto px-3 pb-4" aria-label="Menu Modul">
        <Link
          href={`/module/${module.slug}`}
          onClick={onNavigate}
          title={isCollapsed ? 'Dashboard Utama' : undefined}
          className={cn(
            'mb-3 flex min-h-[40px] items-center rounded-[8px] py-2 text-[13px] transition-colors',
            isCollapsed ? 'justify-center px-2' : 'gap-2.5 px-2.5',
            !activeFeature
              ? 'bg-white/[0.15] font-semibold text-white'
              : 'text-white/80 hover:bg-white/[0.08] hover:text-white',
          )}
        >
          <LayoutDashboard className="h-4 w-4 shrink-0" aria-hidden="true" />
          {!isCollapsed && <span>Dashboard Utama</span>}
        </Link>

        {!isCollapsed && module.features.length > 0 && (
          <p className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-white/40">
            Fitur Modul
          </p>
        )}

        <ul className="space-y-0.5">
          {module.features.map((feat) => {
            const active = activeFeature?.slug === feat.slug
            return (
              <li key={feat.slug}>
                <Link
                  href={`/module/${module.slug}/${feat.slug}`}
                  onClick={onNavigate}
                  title={isCollapsed ? feat.nama : undefined}
                  className={cn(
                    'flex min-h-[40px] items-center rounded-[8px] py-2 text-[13px] transition-colors',
                    isCollapsed ? 'justify-center px-2' : 'gap-2.5 px-2.5',
                    active
                      ? 'bg-white/[0.15] font-semibold text-white'
                      : 'text-white/70 hover:bg-white/[0.08] hover:text-white',
                  )}
                >
                  <Layers className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {!isCollapsed && <span className="min-w-0 leading-snug">{feat.nama}</span>}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>

      {/* Semua Modul */}
      <div className="border-t border-white/10 p-3">
        <Link
          href="/home"
          onClick={onNavigate}
          title={isCollapsed ? 'Semua Modul' : undefined}
          className={cn(
            'flex min-h-[40px] items-center rounded-[8px] py-2 text-[13px] font-medium text-white/85 transition-colors hover:bg-white/10 hover:text-white',
            isCollapsed ? 'justify-center px-2' : 'gap-2.5 px-2.5',
          )}
        >
          <LayoutGrid className="h-4 w-4 shrink-0" aria-hidden="true" />
          {!isCollapsed && <span>Semua Modul</span>}
        </Link>
      </div>
    </div>
  )

  return (
    <div className="flex min-h-screen bg-page">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden shrink-0 transition-[width] duration-200 ease-out lg:block',
          collapsed ? 'w-[72px]' : 'w-[264px]',
        )}
      >
        <div className="sticky top-0 h-screen">{renderSidebar(collapsed)}</div>
      </aside>

      {/* Mobile Vaul Drawer */}
      <Drawer.Root open={mobileOpen} onOpenChange={setMobileOpen} direction="left">
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 z-50 bg-primary/45 lg:hidden" />
          <Drawer.Content className="fixed bottom-0 left-0 top-0 z-50 w-[272px] outline-none lg:hidden">
            <Drawer.Title className="sr-only">Menu {module.nama}</Drawer.Title>
            {renderSidebar(false, () => setMobileOpen(false))}
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* Main */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-line bg-white/95 px-4 backdrop-blur-sm sm:px-6">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            className="flex h-10 w-10 items-center justify-center rounded-[10px] text-muted hover:bg-tint hover:text-primary lg:hidden"
            aria-label="Buka menu modul"
          >
            <Menu className="h-5 w-5" />
          </button>

          {/* Breadcrumb */}
          <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
            <ol className="flex items-center gap-1.5 text-sm">
              <li>
                <Link href="/home" className="text-muted hover:text-primary">
                  Home
                </Link>
              </li>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300" />
              <li className="min-w-0">
                {activeFeature ? (
                  <Link
                    href={`/module/${module.slug}`}
                    className="truncate text-muted hover:text-primary"
                  >
                    {module.nama}
                  </Link>
                ) : (
                  <span className="truncate font-semibold text-ink">{module.nama}</span>
                )}
              </li>
              {activeFeature && (
                <>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                  <li className="truncate font-semibold text-ink">{activeFeature.nama}</li>
                </>
              )}
            </ol>
          </nav>

          <button
            type="button"
            onClick={() => setCmdOpen(true)}
            className="hidden h-10 w-64 items-center justify-between gap-2 rounded-[10px] border border-line bg-page px-3 text-xs text-muted transition-colors hover:border-slate-300 md:flex"
          >
            <span className="flex items-center gap-2">
              <Search className="h-3.5 w-3.5" />
              Cari modul / fitur…
            </span>
            <kbd className="rounded border border-line bg-white px-1.5 py-0.5 text-[10px] font-semibold">
              Ctrl+K
            </kbd>
          </button>

          <Link
            href="/home"
            className="flex h-10 w-10 items-center justify-center rounded-[10px] text-muted hover:bg-tint hover:text-primary"
            aria-label="Notifikasi"
          >
            <Bell className="h-[19px] w-[19px]" />
          </Link>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex min-h-[40px] items-center gap-1.5 rounded-[10px] pl-1 pr-1.5 hover:bg-tint"
                aria-label="Menu pengguna"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-xs font-semibold text-white">
                  {initials || 'US'}
                </span>
                <ChevronDown className="h-4 w-4 text-muted" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <div className="border-b border-line px-3 py-2">
                <p className="truncate text-xs font-semibold text-ink">{user.nama}</p>
                <p className="truncate text-[11px] text-muted">{user.email}</p>
              </div>
              <DropdownMenuItem onClick={handleLogout} className="text-status-danger">
                <LogOut className="h-4 w-4" />
                Keluar
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>

        <main className="mx-auto w-full max-w-[1400px] flex-1 animate-fade-in px-4 py-7 sm:px-6">
          <div className="mb-6">
            <SubscriptionBanner
              status={tenant.status}
              trialBerakhir={tenant.trialBerakhir}
              langgananBerakhir={tenant.langgananBerakhir}
              gracePeriodHari={tenant.gracePeriodHari}
              impersonatedBy={user.impersonatedBy}
            />
          </div>
          {children}
        </main>
      </div>

      <CommandMenu
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        items={commandItems}
        placeholder="Cari modul atau fitur…"
      />
    </div>
  )
}
