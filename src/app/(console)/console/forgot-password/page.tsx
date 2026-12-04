'use client'

import { useState, type FormEvent } from 'react'
import Link from 'next/link'
import { ArrowLeft, CheckCircle2, Mail } from 'lucide-react'
import { Logo } from '@/components/krevia/Logo'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'

export default function ConsoleForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!email.includes('@')) {
      setError('Masukkan email developer yang valid.')
      return
    }
    setError('')
    setSent(true)
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-page px-4 py-10">
      <div className="mb-6">
        <Logo size="lg" withSubtext />
      </div>

      <Card className="w-full max-w-md p-7 animate-fade-in">
        {sent ? (
          <div className="text-center">
            <span className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-tint text-primary">
              <CheckCircle2 className="h-6 w-6" />
            </span>
            <h1 className="text-lg font-bold text-ink">Tautan reset terkirim</h1>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              Simulasi reset password untuk <span className="font-semibold text-ink">{email}</span>.
              Untuk pengembangan lokal, gunakan kredensial seed di README.
            </p>
            <Button asChild variant="secondary" className="mt-6 w-full">
              <Link href="/login">
                <ArrowLeft className="h-4 w-4" />
                Kembali ke Login
              </Link>
            </Button>
          </div>
        ) : (
          <>
            <h1 className="text-lg font-bold text-ink">Reset Password Console</h1>
            <p className="mt-1 text-xs text-muted">
              Masukkan email akun developer untuk mengirim instruksi reset.
            </p>

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label htmlFor="fp-email" className="mb-1.5 block text-sm font-medium text-ink">
                  Email Developer
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted" />
                  <Input
                    id="fp-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="developer@krevia.id"
                    className="pl-10"
                  />
                </div>
                {error && <p className="mt-1 text-xs font-medium text-status-danger">{error}</p>}
              </div>

              <Button type="submit" className="w-full">
                Kirim link reset
              </Button>
            </form>

            <Link
              href="/login"
              className="mt-5 flex items-center justify-center gap-1.5 text-xs font-semibold text-accent hover:text-primary"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Kembali ke Login
            </Link>
          </>
        )}
      </Card>
    </div>
  )
}
