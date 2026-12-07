'use client'

import { useEffect, useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/button'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export function PwaRegisterAndInstall() {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)

  useEffect(() => {
    if (typeof window === 'undefined') return
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined)
    }

    const onPrompt = (e: Event) => {
      e.preventDefault()
      setInstallPrompt(e as BeforeInstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])

  if (!installPrompt) return null

  return (
    <div className="fixed bottom-4 right-4 z-50 flex items-center gap-3 rounded-xl border border-primary/20 bg-[#0F2942] px-4 py-3 text-white shadow-lg">
      <div className="text-xs">
        <div className="font-semibold">Pasang Krevia Field (PWA)</div>
        <div className="text-slate-300">Bekerja offline di lapangan</div>
      </div>
      <Button
        size="sm"
        className="bg-white text-[#0F2942] hover:bg-slate-100"
        onClick={async () => {
          await installPrompt.prompt()
          await installPrompt.userChoice
          setInstallPrompt(null)
        }}
      >
        <Download className="mr-1.5 h-3.5 w-3.5" /> Install
      </Button>
    </div>
  )
}
