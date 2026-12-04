import type { ReactNode } from 'react'
import Link from 'next/link'
import { ArrowLeft, ShieldAlert } from 'lucide-react'
import { assertModuleAccess, getEnabledModules } from '@/lib/access'
import { getTenantAuthContext } from '@/lib/tenant-server'
import { ModuleShell } from '@/components/krevia/ModuleShell'
import type { CommandItemEntry } from '@/components/krevia/CommandMenu'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'

export default async function ModuleLayout({
  children,
  params,
}: {
  children: ReactNode
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return null

  try {
    const { module } = await assertModuleAccess(tenant.id, slug, session.userId, 'view')
    const { enabledModules } = await getEnabledModules(tenant.id, session.userId)

    const commandItems: CommandItemEntry[] = [
      ...enabledModules.map((m) => ({
        id: `mod-${m.slug}`,
        label: m.nama,
        subtitle: m.kategori,
        group: 'Modul Aktif',
        href: `/module/${m.slug}`,
        iconName: m.ikon,
      })),
      ...module.features.map((f) => ({
        id: `feat-${module.slug}-${f.slug}`,
        label: f.nama,
        subtitle: module.nama,
        group: `Fitur ${module.nama}`,
        href: `/module/${module.slug}/${f.slug}`,
        iconName: module.ikon,
      })),
    ]

    return (
      <ModuleShell
        tenant={tenant}
        user={{
          nama: session.nama,
          email: session.email,
          impersonatedBy: session.impersonatedBy,
        }}
        module={module}
        commandItems={commandItems}
      >
        {children}
      </ModuleShell>
    )
  } catch {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-page px-4 py-12">
        <Card className="w-full max-w-md p-8 text-center animate-fade-in">
          <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-status-danger">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </span>
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
            Error 403 · Akses Ditolak
          </p>
          <h1 className="mt-2 text-xl font-bold text-ink">Modul Tidak Tersedia</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Modul ini tidak aktif pada paket perusahaan Anda atau peran Anda belum memiliki izin
            untuk membukanya.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-2.5">
            <Button asChild variant="secondary">
              <Link href="/home">
                <ArrowLeft className="h-4 w-4" />
                Semua Modul
              </Link>
            </Button>
            <Button asChild>
              <a href="mailto:admin@kreviadigital.co.id?subject=Permintaan%20Akses%20Modul">
                Hubungi administrator
              </a>
            </Button>
          </div>
        </Card>
      </div>
    )
  }
}
