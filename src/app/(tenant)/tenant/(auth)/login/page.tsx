'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { AlertCircle, ArrowRight, Eye, EyeOff, Lock, User } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

const schema = z.object({
  identity: z.string().min(3, 'Email atau username minimal 3 karakter.'),
  password: z.string().min(6, 'Password minimal 6 karakter.'),
  remember: z.boolean().optional(),
})

type FormValues = z.infer<typeof schema>

export default function TenantLoginPage() {
  const router = useRouter()
  const [showPass, setShowPass] = useState(false)
  const [serverError, setServerError] = useState('')

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { identity: '', password: '', remember: false },
  })

  async function onSubmit(values: FormValues) {
    setServerError('')
    const res = await fetch('/api/tenant/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    })

    const data = (await res.json().catch(() => ({}))) as { message?: string }
    if (!res.ok) {
      setServerError(data.message ?? 'Gagal masuk.')
      return
    }

    toast.success('Berhasil masuk ke workspace.')
    router.push('/home')
    router.refresh()
  }

  return (
    <div>
      <header className="mb-7">
        <h2 className="text-2xl font-bold tracking-[-0.02em] text-ink sm:text-[28px]">
          Masuk ke akun Anda
        </h2>
        <p className="mt-2 text-sm text-muted">
          Gunakan email atau username yang terdaftar di perusahaan Anda.
        </p>
      </header>

      {serverError && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-[10px] border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-status-danger"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{serverError}</span>
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <div>
          <label htmlFor="identity" className="mb-1.5 block text-sm font-medium text-ink">
            Email / Username
          </label>
          <div className="relative">
            <User className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted" />
            <Input
              id="identity"
              placeholder="admin@bangunjaya.test"
              className="pl-10"
              {...register('identity')}
            />
          </div>
          {errors.identity && (
            <p className="mt-1 text-xs font-medium text-status-danger">
              {errors.identity.message}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="password" className="mb-1.5 block text-sm font-medium text-ink">
            Password
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted" />
            <Input
              id="password"
              type={showPass ? 'text' : 'password'}
              placeholder="Masukkan password"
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

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex min-h-[40px] cursor-pointer select-none items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              className="h-4 w-4 cursor-pointer rounded border-line accent-accent"
              {...register('remember')}
            />
            Ingat saya
          </label>

          <Link href="/forgot-password" className="text-sm font-semibold text-accent hover:text-primary">
            Lupa password?
          </Link>
        </div>

        <Button type="submit" disabled={isSubmitting} className="w-full">
          {isSubmitting ? 'Memproses…' : 'Masuk'}
          {!isSubmitting && <ArrowRight className="h-4 w-4" />}
        </Button>
      </form>

      <p className="mt-7 text-center text-sm text-muted">
        Belum punya akun?{' '}
        <Link href="/register" className="font-semibold text-accent hover:text-primary">
          Ajukan pendaftaran
        </Link>
      </p>
    </div>
  )
}
