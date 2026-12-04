import bcrypt from 'bcryptjs'
import { eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import { tenantNotifications, tenantUsers } from '@/db/tenant/schema'
import { getCurrentTenant } from '@/lib/tenant-server'

const registerSchema = z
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

export async function POST(request: NextRequest) {
  const tenant = await getCurrentTenant()
  if (!tenant) {
    return NextResponse.json({ message: 'Domain tenant tidak ditemukan.' }, { status: 404 })
  }

  if (tenant.status === 'suspended' || tenant.status === 'dihentikan') {
    return NextResponse.json(
      { message: 'Pendaftaran sementara tidak tersedia untuk perusahaan ini.' },
      { status: 403 },
    )
  }

  const body = await request.json().catch(() => null)
  const parsed = registerSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { message: parsed.error.issues[0]?.message ?? 'Data pendaftaran tidak valid.' },
      { status: 400 },
    )
  }

  const email = parsed.data.email.trim().toLowerCase()
  const passwordHash = await bcrypt.hash(parsed.data.password, 10)

  const result = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const [existing] = await tdb
      .select({ id: tenantUsers.id })
      .from(tenantUsers)
      .where(eq(tenantUsers.email, email))
      .limit(1)

    if (existing) {
      return { conflict: true as const }
    }

    await tdb.insert(tenantUsers).values({
      nama: parsed.data.nama.trim(),
      email,
      telepon: parsed.data.telepon.trim(),
      jabatan: parsed.data.jabatan.trim(),
      passwordHash,
      status: 'menunggu_persetujuan',
    })

    await tdb.insert(tenantNotifications).values({
      judul: 'Permintaan akun baru',
      pesan: `${parsed.data.nama.trim()} (${parsed.data.jabatan.trim()}) mendaftar dan menunggu persetujuan.`,
      tautan: '/module/user-security',
    })

    return { conflict: false as const }
  })

  if (result.conflict) {
    return NextResponse.json(
      { message: 'Email sudah terdaftar di perusahaan ini.' },
      { status: 409 },
    )
  }

  return NextResponse.json({
    ok: true,
    message: 'Pendaftaran berhasil. Akun Anda menunggu persetujuan admin perusahaan.',
  })
}
