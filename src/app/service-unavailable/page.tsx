import { ShieldOff } from 'lucide-react'
import { Logo } from '@/components/krevia/Logo'

export default function ServiceUnavailablePage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-page px-4 py-12">
      <div className="w-full max-w-md rounded-card border border-line bg-white p-8 text-center shadow-card animate-fade-in">
        <div className="mb-6 flex justify-center">
          <Logo size="md" withSubtext />
        </div>

        <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-status-danger">
          <ShieldOff className="h-6 w-6" aria-hidden="true" />
        </span>

        <h1 className="text-xl font-bold text-ink">Layanan tidak tersedia</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Akses ke workspace perusahaan ini sedang dihentikan. Silakan hubungi administrator
          perusahaan Anda atau tim dukungan Krevia Digital untuk informasi lebih lanjut.
        </p>
      </div>
    </div>
  )
}
