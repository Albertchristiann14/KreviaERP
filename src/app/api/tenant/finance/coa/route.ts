import { NextRequest, NextResponse } from 'next/server'
import { and, asc, eq, ilike, isNull, or, sql } from 'drizzle-orm'
import * as XLSX from 'xlsx'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import { accountMappings, chartOfAccounts } from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import {
  CONSTRUCTION_COA_TEMPLATE,
  DEFAULT_ACCOUNT_MAPPING_DEFS,
} from '@/lib/finance-coa'
import { BusinessRuleError, OptimisticLockError, executeTenantMutation } from '@/lib/mutate'
import { getTenantAuthContext } from '@/lib/tenant-server'

const coaPostSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('install_template') }),
  z.object({
    action: z.literal('create'),
    kode: z.string().trim().min(2),
    nama: z.string().trim().min(2),
    parentId: z.string().uuid().optional().nullable(),
    kategori: z.enum(['aset', 'kewajiban', 'ekuitas', 'pendapatan', 'beban_pokok', 'beban_usaha']),
    normalBalance: z.enum(['debit', 'kredit']),
    isHeader: z.boolean().default(false),
  }),
  z.object({
    action: z.literal('import_excel'),
    rows: z
      .array(
        z.object({
          kode: z.string().trim().min(2),
          nama: z.string().trim().min(2),
          kategori: z.enum(['aset', 'kewajiban', 'ekuitas', 'pendapatan', 'beban_pokok', 'beban_usaha']),
          normalBalance: z.enum(['debit', 'kredit']),
          isHeader: z.boolean().default(false),
        })
      )
      .min(1),
  }),
])

const coaPatchSchema = z.object({
  id: z.string().uuid(),
  version: z.number().int().positive(),
  nama: z.string().trim().min(2).optional(),
  isActive: z.boolean().optional(),
})

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  try {
    await assertModuleAccess(tenant.id, 'finance', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const sp = req.nextUrl.searchParams
  if (sp.get('format') === 'template') {
    const wb = XLSX.utils.book_new()
    const rows = [
      ['kode', 'nama', 'kategori', 'normal_balance', 'is_header'],
      ...CONSTRUCTION_COA_TEMPLATE.map((c) => [
        c.kode,
        c.nama,
        c.kategori,
        c.normalBalance,
        c.isHeader ? 'YA' : 'TIDAK',
      ]),
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Template COA')
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="template-coa-konstruksi.xlsx"',
      },
    })
  }

  const q = sp.get('q')?.trim() ?? ''
  const kategori = sp.get('kategori')?.trim() ?? ''

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const conds = [isNull(chartOfAccounts.deletedAt)]
    if (q) conds.push(or(ilike(chartOfAccounts.kode, `%${q}%`), ilike(chartOfAccounts.nama, `%${q}%`))!)
    if (kategori) conds.push(eq(chartOfAccounts.kategori, kategori))

    const items = await tdb
      .select()
      .from(chartOfAccounts)
      .where(and(...conds))
      .orderBy(asc(chartOfAccounts.kode))

    return { items }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'finance',
    action: 'create',
    schema: coaPostSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      if (input.action === 'install_template') {
        const codeToId = new Map<string, string>()

        for (const item of CONSTRUCTION_COA_TEMPLATE) {
          const parentId = item.parentKode ? codeToId.get(item.parentKode) ?? null : null
          const [existing] = await tdb
            .select()
            .from(chartOfAccounts)
            .where(eq(chartOfAccounts.kode, item.kode))
            .limit(1)

          if (existing) {
            codeToId.set(item.kode, existing.id)
          } else {
            const [created] = await tdb
              .insert(chartOfAccounts)
              .values({
                kode: item.kode,
                nama: item.nama,
                parentId,
                kategori: item.kategori,
                normalBalance: item.normalBalance,
                isHeader: item.isHeader,
                createdBy: session.userId,
                updatedBy: session.userId,
              })
              .returning()
            codeToId.set(item.kode, created.id)
          }
        }

        for (const def of DEFAULT_ACCOUNT_MAPPING_DEFS) {
          const accountId = codeToId.get(def.defaultCoaCode) ?? null
          await tdb
            .insert(accountMappings)
            .values({
              mappingKey: def.mappingKey,
              label: def.label,
              accountId,
              updatedBy: session.userId,
            })
            .onConflictDoUpdate({
              target: accountMappings.mappingKey,
              set: {
                accountId: sql`COALESCE(${accountMappings.accountId}, ${accountId})`,
                updatedAt: new Date(),
              },
            })
        }

        await recordAuditTrail(tdb, {
          tableName: 'chart_of_accounts',
          recordId: 'TEMPLATE_INSTALL',
          action: 'INSERT',
          actorId: session.userId,
          actorEmail: session.email,
          oldValues: null,
          newValues: { count: CONSTRUCTION_COA_TEMPLATE.length },
        })

        return { ok: true, count: CONSTRUCTION_COA_TEMPLATE.length }
      }

      if (input.action === 'import_excel') {
        let imported = 0
        for (const row of input.rows) {
          await tdb
            .insert(chartOfAccounts)
            .values({
              kode: row.kode,
              nama: row.nama,
              kategori: row.kategori,
              normalBalance: row.normalBalance,
              isHeader: row.isHeader,
              createdBy: session.userId,
              updatedBy: session.userId,
            })
            .onConflictDoNothing()
          imported += 1
        }
        return { ok: true, imported }
      }

      const [created] = await tdb
        .insert(chartOfAccounts)
        .values({
          kode: input.kode,
          nama: input.nama,
          parentId: input.parentId || null,
          kategori: input.kategori,
          normalBalance: input.normalBalance,
          isHeader: input.isHeader,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      await recordAuditTrail(tdb, {
        tableName: 'chart_of_accounts',
        recordId: created.id,
        action: 'INSERT',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: null,
        newValues: created as unknown as Record<string, unknown>,
      })

      return { item: created }
    },
  })
}

export async function PATCH(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'finance',
    action: 'edit',
    schema: coaPatchSchema,
    rawBody,
    handler: async ({ tdb, session, input }) => {
      const [existing] = await tdb
        .select()
        .from(chartOfAccounts)
        .where(eq(chartOfAccounts.id, input.id))
        .limit(1)
      if (!existing) throw new BusinessRuleError('Akun COA tidak ditemukan.')

      const [updated] = await tdb
        .update(chartOfAccounts)
        .set({
          nama: input.nama ?? existing.nama,
          isActive: input.isActive ?? existing.isActive,
          version: sql`${chartOfAccounts.version} + 1`,
          updatedAt: new Date(),
          updatedBy: session.userId,
        })
        .where(and(eq(chartOfAccounts.id, input.id), eq(chartOfAccounts.version, input.version)))
        .returning()
      if (!updated) throw new OptimisticLockError()

      await recordAuditTrail(tdb, {
        tableName: 'chart_of_accounts',
        recordId: input.id,
        action: 'UPDATE',
        actorId: session.userId,
        actorEmail: session.email,
        oldValues: existing as unknown as Record<string, unknown>,
        newValues: updated as unknown as Record<string, unknown>,
      })

      return { item: updated }
    },
  })
}
