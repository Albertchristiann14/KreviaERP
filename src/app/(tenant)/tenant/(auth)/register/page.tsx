'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { ArrowLeft, Briefcase, CheckCircle2, Mail, Phone, User } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

const schema = z
  .object({
    nama: z.string().min(3, 'Nama lengkap minimal 3 karakter.'),
    email: z.string().email('Format email tidak valid.'),
    telepon: z.string().min(8, 'Nomor telepon minimal 8 digit.'),
    jabatan: z.string().min(2, 'Jabatan wajib diisi.'),
    password: z.string().min(8, 'Password minimal 8 karakter.'),
    confirmPassword: z.string(),
    agree: z.literal(true, {
      errorMap: () => ({ message: 'Anda harus menyetujui Syarat & Ketentuan.' }),
    }),
  })
  .refine((d) => d.password === d.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Konfirmasi password tidak sama.',
  })

type FormValues = z.infer<typeof schema>

export default function TenantRegisterPage() {
  const [submitted, setSubmitted] = useState(false)
  const [serverError, setServerError] = useState('')

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
  })

  async function onSubmit(values: FormValues) {
    setServerError('')
    const res = await fetch('/api/tenant/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(values),
    })

    const data = (await res.json().catch(() => ({}))) as { message?: string }
    if (!res.ok) {
      setServerError(data.message ?? 'Pendaftaran gagal.')
      return
    }

    setSubmitted(true)
  }

  if (submitted) {
    return (
      <div>
        <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-full bg-tint text-primary">
          <CheckCircle2 className="h-6 w-6" />
        </div>
        <h2 className="text-2xl font-bold tracking-[-0.02em] text-ink">
          Pendaftaran Menunggu Persetujuan
        </h2>
        <p className="mt-2.5 text-sm leading-relaxed text-muted">
          Permintaan akun Anda telah dikirim ke administrator perusahaan. Anda dapat masuk
          setelah akun disetujui dan diaktifkan.
        </p>
        <Button asChild variant="secondary" className="mt-6 w-full">
          <Link href="/login">
            <ArrowLeft className="h-4 w-4" />
            Kembali ke Halaman Masuk
          </Link>
        </Button>
      </div>
    )
  }

  return (
    <div>
      <header className="mb-6">
        <h2 className="text-2xl font-bold tracking-[-0.02em] text-ink">Daftar Akun Karyawan</h2>
        <p className="mt-1.5 text-sm text-muted">
          Akun baru akan berstatus menunggu persetujuan admin perusahaan.
        </p>
      </header>

      {serverError && (
        <div
          role="alert"
          className="mb-4 rounded-[10px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-status-danger"
        >
          {serverError}
        </div>
      )}

      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-3.5">
        <div>
          <label className="mb-1 block text-xs font-medium text-ink">Nama lengkap</label>
          <div className="relative">
            <User className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted" />
            <Input placeholder="Nama sesuai identitas" className="pl-10" {...register('nama')} />
          </div>
          {errors.nama && (
            <p className="mt-1 text-xs text-status-danger">{errors.nama.message}</p>
          )}
        </div>

        <div>
          <label className="mb-1 block text-xs font-medium text-ink">Email</label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted" />
            <Input
              type="email"
              placeholder="nama@perusahaan.co.id"
              className="pl-10"
              {...register('email')}
            />
          </div>
          {errors.email && (
            <p className="mt-1 text-xs text-status-danger">{errors.email.message}</p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-ink">Nomor telepon</label>
            <div className="relative">
              <Phone className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted" />
              <Input placeholder="08123456789" className="pl-10" {...register('telepon')} />
            </div>
            {errors.telepon && (
              <p className="mt-1 text-xs text-status-danger">{errors.telepon.message}</p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-ink">Jabatan</label>
            <div className="relative">
              <Briefcase className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-muted" />
              <Input placeholder="Site Engineer" className="pl-10" {...register('jabatan')} />
            </div>
            {errors.jabatan && (
              <p className="mt-1 text-xs text-status-danger">{errors.jabatan.message}</p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-ink">Password</label>
            <Input type="password" placeholder="Min. 8 karakter" {...register('password')} />
            {errors.password && (
              <p className="mt-1 text-xs text-status-danger">{errors.password.message}</p>
            )}
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink">Konfirmasi</label>
            <Input type="password" placeholder="Ulangi password" {...register('confirmPassword')} />
            {errors.confirmPassword && (
              <p className="mt-1 text-xs text-status-danger">{errors.confirmPassword.message}</p>
            )}
          </div>
        </div>

        <div>
          <label className="flex cursor-pointer items-start gap-2.5 py-1 text-xs text-ink">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 rounded accent-accent"
              {...register('agree')}
            />
            <span>Saya menyetujui Syarat &amp; Ketentuan serta Kebijakan Privasi Krevia.</span>
          </label>
          {errors.agree && (
            <p className="mt-1 text-xs text-status-danger">{errors.agree.message}</p>
          )}
        </div>

        <Button type="submit" disabled={isSubmitting} className="w-full">
          {isSubmitting ? 'Mendaftarkan…' : 'Daftar'}
        </Button>
      </form>

      <p className="mt-5 text-center text-sm text-muted">
        Sudah punya akun?{' '}
        <Link href="/login" className="font-semibold text-accent hover:text-primary">
          Masuk di sini
        </Link>
      </p>
    </div>
  )
}
