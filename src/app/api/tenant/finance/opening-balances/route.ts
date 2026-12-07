import { NextRequest, NextResponse } from 'next/server'
import { desc, inArray } from 'drizzle-orm'
import * as XLSX from 'xlsx'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import {
  chartOfAccounts,
  financeOpeningBalanceLines,
  financeOpeningBalances,
  tenantProfiles,
} from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { normalizeMoney } from '@/lib/decimal'
import { validateBalancedJournalLines } from '@/lib/finance-coa'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { getTenantAuthContext } from '@/lib/tenant-server'

const createOpeningSchema = z.object({
  tanggal: z.string().min(1),
  catatan: z.string().trim().max(300).optional().nullable(),
  lines: z
    .array(
      z.object({
        accountId: z.string().uuid(),
        projectId: z.string().uuid().optional().nullable(),
        vendorId: z.string().uuid().optional().nullable(),
        customerId: z.string().uuid().optional().nullable(),
        debit: z.coerce.number().min(0).default(0),
        kredit: z.coerce.number().min(0).default(0),
        catatan: z.string().trim().max(200).optional().nullable(),
      })
    )
    .min(2, 'Minimal harus ada 2 baris agar seimbang (Debit = Kredit).'),
})

export async function GET(req: NextRequest) {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  try {
    await assertModuleAccess(tenant.id, 'finance', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  if (req.nextUrl.searchParams.get('format') === 'template') {
    const wb = XLSX.utils.book_new()
    const rows = [
      ['kode_akun', 'debit', 'kredit', 'catatan'],
      ['1-1110', 500000000, 0, 'Saldo awal kas/bank'],
      ['3-1100', 0, 500000000, 'Modal disetor'],
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Saldo Awal Neraca')
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': 'attachment; filename="template-saldo-awal-finance.xlsx"',
      },
    })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const docs = await tdb
      .select()
      .from(financeOpeningBalances)
      .orderBy(desc(financeOpeningBalances.createdAt))
    const ids = docs.map((d) => d.id)
    const lines =
      ids.length > 0
        ? await tdb
            .select()
            .from(financeOpeningBalanceLines)
            .where(inArray(financeOpeningBalanceLines.openingId, ids))
        : []
    const coa = await tdb.select().from(chartOfAccounts)
    const coaMap = new Map(coa.map((c) => [c.id, c]))

    return {
      items: docs.map((d) => ({
        ...d,
        lines: lines
          .filter((l) => l.openingId === d.id)
          .map((l) => ({
            ...l,
            accountCode: coaMap.get(l.accountId)?.kode ?? '-',
            accountName: coaMap.get(l.accountId)?.nama ?? '-',
          })),
      })),
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'finance',
    action: 'create',
    schema: createOpeningSchema,
    rawBody,
    handler: async ({ tdb, client, session, input }) => {
      const check = validateBalancedJournalLines(input.lines)
      if (!check.balanced) {
        throw new BusinessRuleError(
          `Saldo awal tidak seimbang (Debit: ${check.totalDebit}, Kredit: ${check.totalKredit}).`
        )
      }

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const nomor = await nextDocumentNumber(client, {
        docType: 'finance_opening',
        defaultPrefix: 'SA-FIN',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [created] = await tdb
        .insert(financeOpeningBalances)
        .values({
          nomor,
          tanggal: new Date(input.tanggal),
          status: 'posted',
          totalDebit: check.totalDebit,
          totalKredit: check.totalKredit,
          catatan: input.catatan || null,
          postedAt: new Date(),
          postedBy: session.userId,
          createdBy: session.userId,
        })
        .returning()

      await tdb.insert(financeOpeningBalanceLines).values(
        input.lines.map((l) => ({
          openingId: created.id,
          accountId: l.accountId,
          projectId: l.projectId || null,
          vendorId: l.vendorId || null,
          customerId: l.customerId || null,
          debit: normalizeMoney(l.debit),
          kredit: normalizeMoney(l.kredit),
          catatan: l.catatan || null,
        }))
      )

      await recordAuditTrail(tdb, {
        tableName: 'finance_opening_balances',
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
