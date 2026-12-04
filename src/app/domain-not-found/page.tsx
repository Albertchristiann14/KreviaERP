import { GlobeLock } from 'lucide-react'
import { Logo } from '@/components/krevia/Logo'

export default function DomainNotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-page px-4 py-12">
      <div className="w-full max-w-md rounded-card border border-line bg-white p-8 text-center shadow-card animate-fade-in">
        <div className="mb-6 flex justify-center">
          <Logo size="md" withSubtext />
        </div>

        <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-tint text-primary">
          <GlobeLock className="h-6 w-6" aria-hidden="true" />
        </span>

        <h1 className="text-xl font-bold text-ink">Domain belum terdaftar</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Alamat domain ini belum terhubung ke perusahaan mana pun di sistem Krevia ERP.
          Pastikan URL sudah benar atau hubungi tim Krevia Digital.
        </p>

        <div className="mt-6 rounded-[10px] border border-line bg-page px-4 py-3 text-left text-xs text-muted">
          <p className="font-semibold text-ink">URL Lokal Tersedia:</p>
          <ul className="mt-1.5 space-y-1">
            <li>• Console Developer: console.localhost:3000</li>
            <li>• PT Bangun Jaya: bangunjaya.localhost:3000</li>
            <li>• PT Nusa Marga: nusamarga.localhost:3000</li>
            <li>• PT Mitra Teknik: mitrateknik.localhost:3000</li>
          </ul>
        </div>
      </div>
    </div>
  )
}
