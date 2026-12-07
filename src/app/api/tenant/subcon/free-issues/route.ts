import { NextRequest, NextResponse } from 'next/server'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { withTenant } from '@/db/tenant-context'
import { materialIssues, projects, subconContracts } from '@/db/tenant/schema'
import { assertModuleAccess } from '@/lib/access'
import { recordAuditTrail } from '@/lib/audit-trail'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { getTenantAuthContext } from '@/lib/tenant-server'

const assignFreeIssueSchema = z.object({
  issueId: z.string().uuid('Dokumen pemakaian material wajib dipilih.'),
  contractId: z.string().uuid('Kontrak subkon wajib dipilih.').nullable(),
})

export async function GET() {
  const { tenant, session } = await getTenantAuthContext()
  if (!tenant || !session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })
  try {
    await assertModuleAccess(tenant.id, 'subkontraktor-opname', session.userId, 'view')
  } catch {
    return NextResponse.json({ message: 'Akses ditolak.' }, { status: 403 })
  }

  const data = await withTenant({ id: tenant.id, slug: tenant.slug }, async (tdb) => {
    const issues = await tdb
      .select({
        issue: materialIssues,
        projectNama: projects.nama,
        contractNomor: subconContracts.nomor,
      })
      .from(materialIssues)
      .leftJoin(projects, eq(materialIssues.projectId, projects.id))
      .leftJoin(subconContracts, eq(materialIssues.chargeToSubconContractId, subconContracts.id))
      .where(eq(materialIssues.status, 'posted'))
      .orderBy(desc(materialIssues.createdAt))
      .limit(100)

    return {
      rows: issues.map((i) => ({
        ...i.issue,
        projectNama: i.projectNama ?? '-',
        contractNomor: i.contractNomor ?? null,
      })),
    }
  })

  return NextResponse.json(data)
}

export async function POST(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'subkontraktor-opname',
    action: 'edit',
    schema: assignFreeIssueSchema,
    rawBody,
    handler: async ({ session, input, tdb }) => {
      const [issue] = await tdb
        .select()
        .from(materialIssues)
        .where(eq(materialIssues.id, input.issueId))
        .limit(1)
      if (!issue || issue.status !== 'posted') {
        throw new BusinessRuleError('Hanya pemakaian material berstatus posted yang dapat dibebankan.')
      }
      if (issue.chargedCertificateId) {
        throw new BusinessRuleError(
          'Pemakaian material ini sudah dipotong pada sertifikat pembayaran subkon.',
        )
      }

      if (input.contractId) {
        const [contract] = await tdb
          .select()
          .from(subconContracts)
          .where(and(eq(subconContracts.id, input.contractId), isNull(subconContracts.deletedAt)))
          .limit(1)
        if (!contract) throw new BusinessRuleError('Kontrak subkon tidak ditemukan.')
      }

      const [updated] = await tdb
        .update(materialIssues)
        .set({ chargeToSubconContractId: input.contractId })
        .where(eq(materialIssues.id, input.issueId))
        .returning()

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'UPDATE',
        tableName: 'material_issues',
        recordId: input.issueId,
        newValues: { chargeToSubconContractId: input.contractId },
      })

      return { data: { issue: updated } }
    },
  })
}
