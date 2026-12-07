'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Home, RefreshCw, Wifi, WifiOff } from 'lucide-react'
import { listOfflinePhotos, listSyncQueue } from '@/lib/pwa/indexeddb'

export function FieldMobileShell({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  const pathname = usePathname()
  const [online, setOnline] = useState(true)
  const [pendingCount, setPendingCount] = useState(0)
  const [dataSaver, setDataSaver] = useState(true)

  useEffect(() => {
    if (typeof window === 'undefined') return
    setOnline(navigator.onLine)
    const onOnline = () => setOnline(true)
    const onOffline = () => setOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)

    const refreshCount = async () => {
      try {
        const [q, p] = await Promise.all([listSyncQueue(), listOfflinePhotos()])
        const qCount = q.filter((x) => x.status !== 'synced').length
        const pCount = p.filter((x) => x.status !== 'synced').length
        setPendingCount(qCount + pCount)
      } catch {
        // ignore if SSR/no IDB
      }
    }
    refreshCount()
    const timer = setInterval(refreshCount, 4000)

    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      clearInterval(timer)
    }
  }, [])

  return (
    <div className="mx-auto min-h-screen max-w-lg bg-slate-50 pb-20">
      <header className="sticky top-0 z-30 flex items-center justify-between bg-[#0F2942] px-4 py-3 text-white shadow">
        <div>
          <div className="text-[11px] uppercase tracking-wider text-slate-300">
            Krevia Field PWA
          </div>
          <h1 className="text-base font-bold leading-tight">{title}</h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setDataSaver((v) => !v)}
            className="rounded-md bg-white/10 px-2 py-1 text-[11px] font-medium"
          >
            {dataSaver ? 'Hemat Data: ON' : 'Hemat Data: OFF'}
          </button>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
              online ? 'bg-emerald-500/20 text-emerald-200' : 'bg-amber-500/20 text-amber-200'
            }`}
          >
            {online ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {online ? 'Online' : 'Offline'}
          </span>
        </div>
      </header>

      <main className="p-4">{children}</main>

      <nav className="fixed bottom-0 left-0 right-0 z-30 mx-auto flex max-w-lg border-t border-border bg-white">
        <Link
          href="/m"
          className={`flex flex-1 flex-col items-center justify-center py-2.5 text-xs font-medium ${
            pathname?.endsWith('/m') ? 'text-[#0F2942]' : 'text-muted'
          }`}
        >
          <Home className="mb-0.5 h-5 w-5" />
          Beranda
        </Link>
        <Link
          href="/m/sync"
          className={`relative flex flex-1 flex-col items-center justify-center py-2.5 text-xs font-medium ${
            pathname?.includes('/m/sync') ? 'text-[#0F2942]' : 'text-muted'
          }`}
        >
          <RefreshCw className="mb-0.5 h-5 w-5" />
          Antrean Sinkron
          {pendingCount > 0 && (
            <span className="ml-1 inline-flex rounded-full bg-amber-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
              {pendingCount}
            </span>
          )}
        </Link>
      </nav>
    </div>
  )
}
