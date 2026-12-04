import { desc } from 'drizzle-orm'
import { withTenant } from '@/db/tenant-context'
import { tenantNotifications } from '@/db/tenant/schema'
import { getEnabledModules } from '@/lib/access'
import { getTenantAuthContext } from '@/lib/tenant-server'
import { TenantHeader } from '@/components/krevia/TenantHeader'
import { SubscriptionBanner } from '@/components/krevia/SubscriptionBanner'
import { ModuleGrid } from '@/components/krevia/ModuleGrid'
import type { CommandItemEntry } from '@/components/krevia/CommandMenu'

export const dynamic = 'force-dynamic'

export default async function TenantHomePage() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return null

  const [{ enabledModules, upgradeModules }, notifications] = await Promise.all([
    getEnabledModules(tenant.id, session.userId),
    withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
      return tdb
        .select({
          id: tenantNotifications.id,
          judul: tenantNotifications.judul,
          pesan: tenantNotifications.pesan,
          tautan: tenantNotifications.tautan,
          dibaca: tenantNotifications.dibaca,
        })
        .from(tenantNotifications)
        .orderBy(desc(tenantNotifications.dibuatPada))
        .limit(10)
    }).catch(() => []),
  ])

  const commandItems: CommandItemEntry[] = [
    ...enabledModules.map((m) => ({
      id: `mod-${m.slug}`,
      label: m.nama,
      subtitle: m.kategori,
      group: 'Modul Aktif',
      href: `/module/${m.slug}`,
      iconName: m.ikon,
    })),
    ...enabledModules.flatMap((m) =>
      m.features.map((f) => ({
        id: `feat-${m.slug}-${f.slug}`,
        label: f.nama,
        subtitle: m.nama,
        group: 'Fitur Modul',
        href: `/module/${m.slug}/${f.slug}`,
        iconName: m.ikon,
      })),
    ),
  ]

  return (
    <div className="flex min-h-screen flex-col bg-page">
      <TenantHeader
        tenantNama={tenant.nama}
        user={{ nama: session.nama, email: session.email }}
        commandItems={commandItems}
        notifications={notifications}
      />

      <main className="mx-auto w-full max-w-[1400px] flex-1 animate-fade-in px-4 py-7 sm:px-6 sm:py-9 lg:px-8">
        <div className="mb-6">
          <SubscriptionBanner
            status={tenant.status}
            trialBerakhir={tenant.trialBerakhir}
            langgananBerakhir={tenant.langgananBerakhir}
            gracePeriodHari={tenant.gracePeriodHari}
            impersonatedBy={session.impersonatedBy}
          />
        </div>

        <header className="mb-8">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-accent">
            {tenant.nama} · Paket {tenant.planNama}
          </p>
          <h1 className="mt-1.5 text-[26px] font-bold leading-tight tracking-[-0.02em] text-ink sm:text-[32px]">
            Welcome, {session.nama}
          </h1>
          <p className="mt-1.5 text-sm text-muted">Pilih modul untuk memulai</p>
        </header>

        <ModuleGrid
          enabledModules={enabledModules}
          upgradeModules={upgradeModules}
          showUpgrade={tenant.tampilModulUpgrade}
        />
      </main>

      <footer className="border-t border-line bg-white py-5">
        <p className="text-center text-xs text-muted">© 2026 Krevia Digital</p>
      </footer>
    </div>
  )
}
