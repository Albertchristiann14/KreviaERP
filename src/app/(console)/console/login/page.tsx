'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Eye, EyeOff, Lock, Mail, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Logo } from '@/components/krevia/Logo'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'

const schema = z.object({
  email: z.string().email('Email tidak valid.'),
  password: z.string().min(6, 'Password minimal 6 karakter.'),
})

type FormValues = z.infer<typeof schema>

export default function ConsoleLoginPage() {
  const router = useRouter()
  const [showPass, setShowPass] = useState(false)
  const [serverError, setServerError] = useState('')

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  })

  async function onSubmit(values: FormValues) {
    setServerError('')
    const res = await fetch('/api/console/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    })

    const data = (await res.json().catch(() => ({}))) as { message?: string }
    if (!res.ok) {
      setServerError(data.message ?? 'Login gagal.')
      return
    }

    toast.success('Selamat datang di Krevia Console')
    router.push('/overview')
    router.refresh()
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-page px-4 py-10">
      <div className="mb-6">
        <Logo size="lg" withSubtext />
      </div>

      <Card className="w-full max-w-md p-7 animate-fade-in">
        <div className="mb-6 flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-tint text-primary">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <h1 className="text-lg font-bold text-ink">Krevia Console</h1>
            <p className="text-xs text-muted">Panel pengelola multi-tenant (Developer)</p>
          </div>
        </div>

        {serverError && (
          <div
            role="alert"
            className="mb-4 rounded-[10px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-status-danger"
          >
            {serverError}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div>
            <label htmlFor="console-email" className="mb-1.5 block text-sm font-medium text-ink">
              Email Developer
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted" />
              <Input
                id="console-email"
                type="email"
                placeholder="developer@krevia.id"
                className="pl-10"
                {...register('email')}
              />
            </div>
            {errors.email && (
              <p className="mt-1 text-xs font-medium text-status-danger">{errors.email.message}</p>
            )}
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="console-pass" className="text-sm font-medium text-ink">
                Password
              </label>
              <Link
                href="/forgot-password"
                className="text-xs font-semibold text-accent hover:text-primary"
              >
                Lupa password?
              </Link>
            </div>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted" />
              <Input
                id="console-pass"
                type={showPass ? 'text' : 'password'}
                placeholder="••••••••"
                className="pl-10 pr-10"
                {...register('password')}
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-2.5 top-2.5 flex h-6 w-6 items-center justify-center rounded text-muted hover:text-ink"
                aria-label={showPass ? 'Sembunyikan password' : 'Tampilkan password'}
              >
                {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {errors.password && (
              <p className="mt-1 text-xs font-medium text-status-danger">
                {errors.password.message}
              </p>
            )}
          </div>

          <Button type="submit" disabled={isSubmitting} className="w-full">
            {isSubmitting ? 'Memproses…' : 'Masuk ke Console'}
          </Button>
        </form>
      </Card>

      <p className="mt-6 text-xs text-muted">© 2026 Krevia Digital</p>
    </div>
  )
}
