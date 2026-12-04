import { eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import { documentSequences, tenantProfiles } from '@/db/tenant/schema'
import { recordAuditTrail } from '@/lib/audit-trail'
import { executeTenantMutation } from '@/lib/mutate'
import { getTenantAuthContext } from '@/lib/tenant-server'

const DEFAULT_PRINT_CONFIG = {
  preset: 'ringkas' as const,
  showCode: true,
  showUnit: true,
  showVolume: true,
  showUnitPrice: true,
  showAnalysisBreakdown: false,
  showTerbilang: true,
  showPageNumbers: true,
  showLetterhead: true,
  signersOrder: ['Disusun Oleh', 'Diperiksa Oleh', 'Disetujui Oleh'],
}

const DEFAULT_RAB_CONFIG = {
  defaultOverheadPercent: '10.00',
  defaultProfitPercent: '5.00',
  defaultPpnPercent: '11.00',
  roundingMode: 'thousand' as const,
  sectionOrder: [] as string[],
}

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) {
    return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    let [profile] = await tdb.select().from(tenantProfiles).limit(1)
    if (!profile) {
      ;[profile] = await tdb
        .insert(tenantProfiles)
        .values({
          companyName: tenant.nama,
          companyCode: tenant.slug.slice(0, 4).toUpperCase(),
          printConfig: DEFAULT_PRINT_CONFIG,
          rabConfig: DEFAULT_RAB_CONFIG,
        })
        .returning()
    }
    const sequences = await tdb.select().from(documentSequences)
    return { profile, sequences }
  })

  return NextResponse.json(data)
}

const updateSettingsSchema = z.object({
  companyName: z.string().min(2),
  companyCode: z.string().min(2).max(10),
  npwp: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  email: z.string().optional().nullable(),
  logoUrl: z.string().optional().nullable(),
  currency: z.string().min(3).max(6).default('IDR'),
  fiscalYearStart: z.number().int().min(1).max(12).default(1),
  printConfig: z
    .object({
      preset: z.enum(['ringkas', 'rinci']),
      showCode: z.boolean(),
      showUnit: z.boolean(),
      showVolume: z.boolean(),
      showUnitPrice: z.boolean(),
      showAnalysisBreakdown: z.boolean(),
      showTerbilang: z.boolean(),
      showPageNumbers: z.boolean(),
      showLetterhead: z.boolean(),
      signersOrder: z.array(z.string()),
    })
    .optional(),
  rabConfig: z
    .object({
      defaultOverheadPercent: z.string(),
      defaultProfitPercent: z.string(),
      defaultPpnPercent: z.string(),
      roundingMode: z.enum(['none', 'hundred', 'thousand']),
      sectionOrder: z.array(z.string()),
    })
    .optional(),
  sequences: z
    .array(
      z.object({
        docType: z.string().min(2),
        prefix: z.string().min(1),
        format: z.string().min(3),
        resetPeriod: z.enum(['never', 'yearly', 'monthly']),
      }),
    )
    .optional(),
})

export async function PUT(request: NextRequest) {
  const rawBody = await request.json().catch(() => null)
  return executeTenantMutation({
    moduleSlug: 'user-security',
    action: 'edit',
    schema: updateSettingsSchema,
    rawBody,
    handler: async ({ tdb, session, input, tenant }) => {
      const [existing] = await tdb.select().from(tenantProfiles).limit(1)
      let updatedProfile

      if (existing) {
        ;[updatedProfile] = await tdb
          .update(tenantProfiles)
          .set({
            companyName: input.companyName.trim(),
            companyCode: input.companyCode.trim().toUpperCase(),
            npwp: input.npwp ?? null,
            address: input.address ?? null,
            phone: input.phone ?? null,
            email: input.email ?? null,
            logoUrl: input.logoUrl ?? existing.logoUrl,
            currency: input.currency,
            fiscalYearStart: input.fiscalYearStart,
            printConfig: input.printConfig ?? existing.printConfig,
            rabConfig: input.rabConfig ?? existing.rabConfig,
            updatedAt: new Date(),
            updatedBy: session.userId,
          })
          .where(eq(tenantProfiles.id, existing.id))
          .returning()

        await recordAuditTrail(tdb, {
          tableName: 'tenant_profiles',
          recordId: existing.id,
          action: 'UPDATE',
          actorId: session.userId,
          actorEmail: session.email,
          oldValues: existing as unknown as Record<string, unknown>,
          newValues: updatedProfile as unknown as Record<string, unknown>,
        })
      } else {
        ;[updatedProfile] = await tdb
          .insert(tenantProfiles)
          .values({
            companyName: input.companyName.trim() || tenant.nama,
            companyCode: input.companyCode.trim().toUpperCase(),
            npwp: input.npwp ?? null,
            address: input.address ?? null,
            phone: input.phone ?? null,
            email: input.email ?? null,
            logoUrl: input.logoUrl ?? null,
            currency: input.currency,
            fiscalYearStart: input.fiscalYearStart,
            printConfig: input.printConfig ?? DEFAULT_PRINT_CONFIG,
            rabConfig: input.rabConfig ?? DEFAULT_RAB_CONFIG,
            updatedBy: session.userId,
          })
          .returning()
      }

      if (input.sequences) {
        const now = new Date()
        for (const seq of input.sequences) {
          await tdb
            .insert(documentSequences)
            .values({
              docType: seq.docType,
              prefix: seq.prefix.trim().toUpperCase(),
              format: seq.format.trim(),
              resetPeriod: seq.resetPeriod,
              currentYear: now.getFullYear(),
              currentMonth: now.getMonth() + 1,
              lastNumber: 0,
            })
            .onConflictDoUpdate({
              target: documentSequences.docType,
              set: {
                prefix: seq.prefix.trim().toUpperCase(),
                format: seq.format.trim(),
                resetPeriod: seq.resetPeriod,
                updatedAt: now,
              },
            })
        }
      }

      return { profile: updatedProfile }
    },
  })
}
