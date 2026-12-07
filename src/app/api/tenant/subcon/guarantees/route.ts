import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import { contractGuarantees, projects, subconContracts } from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { normalizeMoney } from '@/lib/decimal'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { classifyGuaranteeAlert } from '@/lib/subcon-calc'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createGuaranteeSchema = z.object({
  contractType: z.enum(['subcon', 'owner']).default('subcon'),
  contractId: z.string().uuid('Kontrak wajib dipilih.'),
  projectId: z.string().uuid('Proyek wajib dipilih.'),
  jenis: z.enum(['uang_muka', 'pelaksanaan', 'pemeliharaan']),
  nomor: z.string().trim().min(2, 'Nomor jaminan wajib diisi.'),
  penerbit: z.string().trim().min(2, 'Nama bank/asuransi penerbit wajib diisi.'),
  nilai: z.coerce.number().positive('Nilai jaminan harus > 0.'),
  tanggalTerbit: z.string().datetime(),
  berlakuSampai: z.string().datetime(),
  catatan: z.string().trim().optional(),
})

const patchGuaranteeSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(['aktif', 'kedaluwarsa', 'dikembalikan', 'dicairkan']),
  catatan: z.string().trim().optional(),
})

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  try {
    await assertModuleAccess(tenant.id, 'subkontraktor-opname', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const sp = req.nextUrl.searchParams
  const contractType = sp.get('contractType') ?? 'subcon'
  const contractId = sp.get('contractId') ?? ''
  const projectId = sp.get('projectId') ?? ''
  const expiringOnly = sp.get('expiringOnly') === '1'

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const conds = [eq(contractGuarantees.contractType, contractType)]
    if (contractId) conds.push(eq(contractGuarantees.contractId, contractId))
    if (projectId) conds.push(eq(contractGuarantees.projectId, projectId))

    const rows = await tdb
      .select({
        guarantee: contractGuarantees,
        projectNama: projects.nama,
        contractNomor: subconContracts.nomor,
        contractJudul: subconContracts.judul,
      })
      .from(contractGuarantees)
      .leftJoin(projects, eq(contractGuarantees.projectId, projects.id))
      .leftJoin(subconContracts, eq(contractGuarantees.contractId, subconContracts.id))
      .where(and(...conds))
      .orderBy(desc(contractGuarantees.berlakuSampai))

    const now = new Date()
    const mapped = rows.map((r) => ({
      ...r.guarantee,
      projectNama: r.projectNama ?? '-',
      contractNomor: r.contractNomor ?? '-',
      contractJudul: r.contractJudul ?? '-',
      ...classifyGuaranteeAlert(r.guarantee.berlakuSampai, r.guarantee.status, now),
    }))

    return expiringOnly
      ? mapped.filter((m) => m.alert === 'expiring_soon' || m.alert === 'expired')
      : mapped
  })

  return NextResponse.json({ rows: data })
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'subkontraktor-opname',
    action: 'create',
    schema: createGuaranteeSchema,
    rawBody,
    handler: async ({ session, input, tdb }) => {
      const issued = new Date(input.tanggalTerbit)
      const expires = new Date(input.berlakuSampai)
      if (expires <= issued) {
        throw new BusinessRuleError('Tanggal berlaku sampai harus setelah tanggal terbit.')
      }

      const [created] = await tdb
        .insert(contractGuarantees)
        .values({
          contractType: input.contractType,
          contractId: input.contractId,
          projectId: input.projectId,
          jenis: input.jenis,
          nomor: input.nomor,
          penerbit: input.penerbit,
          nilai: normalizeMoney(input.nilai),
          tanggalTerbit: issued,
          berlakuSampai: expires,
          status: 'aktif',
          catatan: input.catatan ?? null,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'INSERT',
        tableName: 'contract_guarantees',
        recordId: created.id,
        newValues: { nomor: created.nomor, jenis: created.jenis, penerbit: created.penerbit },
      })

      return { statusCode: 201, data: { guarantee: created } }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'subkontraktor-opname',
    action: 'edit',
    schema: patchGuaranteeSchema,
    rawBody,
    handler: async ({ session, input, tdb }) => {
      const [updated] = await tdb
        .update(contractGuarantees)
        .set({
          status: input.status,
          catatan: input.catatan ?? null,
          updatedAt: new Date(),
          updatedBy: session.userId,
        })
        .where(eq(contractGuarantees.id, input.id))
        .returning()

      if (!updated) {
        throw new BusinessRuleError('Jaminan kontrak tidak ditemukan.')
      }

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'UPDATE',
        tableName: 'contract_guarantees',
        recordId: updated.id,
        newValues: { nomor: updated.nomor, status: updated.status },
      })

      return { data: { guarantee: updated } }
    },
  })
}
