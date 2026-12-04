import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { db } from '@/db'
import { tenants } from '@/db/control/schema'
import { getConsoleSession } from '@/lib/auth'
import { ConsoleShell } from '@/components/krevia/ConsoleShell'
import type { CommandItemEntry } from '@/components/krevia/CommandMenu'

export default async function ConsoleProtectedLayout({ children }: { children: ReactNode }) {
  const session = await getConsoleSession()
  if (!session) {
    redirect('/login')
  }

  const tenantRows = await db
    .select({ id: tenants.id, nama: tenants.nama, slug: tenants.slug, status: tenants.status })
    .from(tenants)

  const commandItems: CommandItemEntry[] = [
    { id: 'nav-overview', label: 'Overview', group: 'Halaman Console', href: '/overview', iconName: 'LayoutDashboard' },
    { id: 'nav-tenants', label: 'Daftar Tenant', group: 'Halaman Console', href: '/tenants', iconName: 'Building2' },
    { id: 'nav-new', label: 'Buat Tenant Baru', group: 'Halaman Console', href: '/tenants/new', iconName: 'Building' },
    { id: 'nav-modules', label: 'Katalog Modul', group: 'Halaman Console', href: '/modules', iconName: 'Database' },
    { id: 'nav-plans', label: 'Paket & Harga', group: 'Halaman Console', href: '/plans', iconName: 'Receipt' },
    { id: 'nav-audit', label: 'Audit Log Global', group: 'Halaman Console', href: '/audit', iconName: 'FileCheck2' },
    ...tenantRows.map((t) => ({
      id: `tenant-${t.id}`,
      label: t.nama,
      subtitle: `${t.slug}.localhost · ${t.status}`,
      group: 'Tenants',
      href: `/tenants/${t.id}`,
      iconName: 'Building2',
    })),
  ]

  return (
    <ConsoleShell
      user={{ nama: session.nama, email: session.email }}
      commandItems={commandItems}
    >
      {children}
    </ConsoleShell>
  )
}
