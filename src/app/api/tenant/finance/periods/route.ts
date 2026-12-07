import { NextRequest, NextResponse } from 'next/server'
import { asc, eq } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import { accountingPeriods, tenantRoles, tenantUserRoles } from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { getTenantAuthContext } from '@/lib/tenant-server'

const MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
]

const generateSchema = z.object({
  tahun: z.coerce.number().int().min(2020).max(2099),
})

const patchPeriodSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('close'), id: z.string().uuid() }),
  z.object({
    action: z.literal('reopen'),
    id: z.string().uuid(),
    reason: z.string().trim().min(5, 'Alasan pembukaan kembali periode wajib diisi.'),
  }),
])

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  try {
    await assertModuleAccess(tenant.id, 'finance', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const tahun = Number(req.nextUrl.searchParams.get('tahun') ?? new Date().getFullYear())
  const items = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) =>
    tdb
      .select()
      .from(accountingPeriods)
      .where(eq(accountingPeriods.tahun, tahun))
      .orderBy(asc(accountingPeriods.bulan))
  )

  return NextResponse.json({ items, tahun })
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'finance',
    action: 'create',
    schema: generateSchema,
    rawBody,
    handler: async ({ tdb, input }) => {
      for (let m = 1; m <= 12; m++) {
        const startDate = new Date(Date.UTC(input.tahun, m - 1, 1, 0, 0, 0))
        const endDate = new Date(Date.UTC(input.tahun, m, 0, 23, 59, 59, 999))
        await tdb
          .insert(accountingPeriods)
          .values({
            tahun: input.tahun,
            bulan: m,
            nama: `${MONTH_NAMES[m - 1]} ${input.tahun}`,
            startDate,
            endDate,
            status: 'terbuka',
          })
          .onConflictDoNothing()
      }
      const items = await tdb
        .select()
        .from(accountingPeriods)
        .where(eq(accountingPeriods.tahun, input.tahun))
        .orderBy(asc(accountingPeriods.bulan))
      return { items }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'finance',
    action: 'edit',
    schema: patchPeriodSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      const [period] = await tdb
        .select()
        .from(accountingPeriods)
        .where(eq(accountingPeriods.id, input.id))
        .limit(1)
      if (!period) throw new BusinessRuleError('Periode akuntansi tidak ditemukan.')

      if (input.action === 'close') {
        const [updated] = await tdb
          .update(accountingPeriods)
          .set({ status: 'tertutup', closedAt: new Date(), closedBy: session.userId })
          .where(eq(accountingPeriods.id, input.id))
          .returning()

        await recordAuditTrail(tdb, {
          tableName: 'accounting_periods',
          recordId: input.id,
          action: 'UPDATE',
          actorId: session.userId,
          actorEmail: session.email,
          oldValues: { status: period.status },
          newValues: { status: 'tertutup' },
        })
        return { item: updated }
      }

      // Reopen hanya role khusus
      const roles = await tdb
        .select({ kode: tenantRoles.kode })
        .from(tenantUserRoles)
        .innerJoin(tenantRoles, eq(tenantUserRoles.roleId, tenantRoles.id))
        .where(eq(tenantUserRoles.userId, session.userId))
      const allowed = roles.some((r) =>
        ['super_admin', 'admin', 'finance_manager'].includes(r.kode)
      )
      if (!allowed) {
        throw new BusinessRuleError(
          'Hanya Super Admin atau Finance Manager yang dapat membuka kembali periode tertutup.'
        )
      }

      const [updated] = await tdb
        .update(accountingPeriods)
        .set({
          status: 'terbuka',
          reopenedAt: new Date(),
          reopenedBy: session.userId,
          reopenReason: input.reason,
        })
        .where(eq(accountingPeriods.id, input.id))
        .returning()

      await recordAuditTrail(tdb, {
        tableName: 'accounting_periods',
        recordId: input.id,
        action: 'UPDATE',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: { status: period.status },
        newValues: { status: 'terbuka', reopenReason: input.reason },
      })

      return { item: updated }
    },
  })
}
