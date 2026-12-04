'use client'

import { useState, type FormEvent } from 'react'
import Link from 'next/link'
import { ArrowLeft, CheckCircle2, Mail } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export default function TenantForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!email.includes('@')) {
      setError('Masukkan email yang valid.')
      return
    }
    setError('')
    await fetch('/api/tenant/auth/forgot-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    })
    setSent(true)
  }

  if (sent) {
    return (
      <div>
        <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-full bg-tint text-primary">
          <CheckCircle2 className="h-6 w-6" />
        </div>
        <h2 className="text-2xl font-bold text-ink">Tautan reset terkirim</h2>
        <p className="mt-2 text-sm text-muted">
          Jika <span className="font-semibold text-ink">{email}</span> terdaftar, tautan reset
          password telah dikirim (simulasi lokal).
        </p>
        <Button asChild variant="secondary" className="mt-6 w-full">
          <Link href="/login">
            <ArrowLeft className="h-4 w-4" />
            Kembali ke Login
          </Link>
        </Button>
      </div>
    )
  }

  return (
    <div>
      <header className="mb-6">
        <h2 className="text-2xl font-bold tracking-[-0.02em] text-ink">Lupa password?</h2>
        <p className="mt-1.5 text-sm text-muted">
          Masukkan email terdaftar Anda untuk menerima tautan reset password.
        </p>
      </header>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="fp-email" className="mb-1.5 block text-sm font-medium text-ink">
            Email terdaftar
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted" />
            <Input
              id="fp-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="nama@perusahaan.co.id"
              className="pl-10"
            />
          </div>
          {error && <p className="mt-1 text-xs text-status-danger">{error}</p>}
        </div>

        <Button type="submit" className="w-full">
          Kirim link reset
        </Button>
      </form>

      <Link
        href="/login"
        className="mt-6 flex items-center justify-center gap-1.5 text-sm font-semibold text-accent hover:text-primary"
      >
        <ArrowLeft className="h-4 w-4" />
        Kembali ke halaman masuk
      </Link>
    </div>
  )
}
