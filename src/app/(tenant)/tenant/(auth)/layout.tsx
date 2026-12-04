import { redirect } from 'next/navigation'
import type { ReactNode } from 'react'
import { BarChart3, ShieldCheck, Workflow } from 'lucide-react'
import { Logo } from '@/components/krevia/Logo'
import { getTenantAuthContext } from '@/lib/tenant-server'

const highlights = [
  {
    icon: Workflow,
    title: 'Operasional proyek konstruksi terpadu',
    description: 'RAB, progres lapangan, subkon, termin, dan keuangan dalam satu alur.',
  },
  {
    icon: BarChart3,
    title: 'Kontrol biaya & progres real-time',
    description: 'Pantau S-Curve, selisih RAB vs realisasi, dan arus kas proyek.',
  },
  {
    icon: ShieldCheck,
    title: 'Isolasi data & hak akses berjenjang',
    description: 'Schema database khusus perusahaan dengan otorisasi per peran.',
  },
]

export default async function TenantAuthLayout({ children }: { children: ReactNode }) {
  const { tenant, session } = await getTenantAuthContext()

  if (!tenant) {
    redirect('/domain-not-found')
  }

  if (session) {
    redirect('/home')
  }

  return (
    <div className="flex min-h-screen bg-page">
      {/* Panel kiri biru tua — hanya desktop */}
      <aside className="relative hidden w-[46%] max-w-[620px] flex-col justify-between overflow-hidden bg-primary px-10 py-12 lg:flex xl:px-14">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-white/[0.04]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-32 -left-20 h-80 w-80 rounded-full bg-white/[0.03]"
        />

        <div className="relative z-10 space-y-3">
          <Logo variant="light" size="lg" withSubtext />
          <p className="inline-flex rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-white/90">
            {tenant.nama}
          </p>
        </div>

        <div className="relative z-10 max-w-md">
          <h1 className="text-[32px] font-bold leading-[1.2] tracking-[-0.02em] text-white xl:text-[36px]">
            Satu sistem untuk seluruh bisnis Anda
          </h1>
          <p className="mt-4 text-[15px] leading-relaxed text-white/70">
            Workspace ERP konstruksi untuk {tenant.nama}. Kelola proyek, RAB, pengadaan,
            lapangan, dan keuangan dengan rapi.
          </p>

          <ul className="mt-10 space-y-6">
            {highlights.map((item) => (
              <li key={item.title} className="flex gap-3.5">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-white/10 ring-1 ring-inset ring-white/15">
                  <item.icon className="h-[18px] w-[18px] text-white" aria-hidden="true" />
                </span>
                <span>
                  <span className="block text-sm font-semibold text-white">{item.title}</span>
                  <span className="mt-1 block text-[13px] leading-relaxed text-white/60">
                    {item.description}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative z-10 text-xs text-white/40">© 2026 Krevia Digital</p>
      </aside>

      {/* Panel kanan — form */}
      <main className="flex flex-1 flex-col bg-white lg:bg-page">
        <div className="flex flex-1 items-center justify-center px-5 py-10 sm:px-8">
          <div className="w-full max-w-[420px] animate-fade-in">
            <div className="mb-8 flex flex-col items-center gap-2 lg:hidden">
              <Logo variant="dark" size="md" withSubtext href="/login" />
              <span className="rounded-full bg-tint px-3 py-1 text-xs font-semibold text-primary">
                {tenant.nama}
              </span>
            </div>
            {children}
          </div>
        </div>

        <footer className="pb-6 text-center text-xs text-muted lg:hidden">
          © 2026 Krevia Digital
        </footer>
      </main>
    </div>
  )
}
