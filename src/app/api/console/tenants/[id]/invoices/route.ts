import { eq } from 'drizzle-orm'
import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/db'
import { invoices } from '@/db/control/schema'
import { getConsoleSession } from '@/lib/auth'
import { logControlAudit } from '@/lib/audit'

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const session = await getConsoleSession()
  if (!session) return NextResponse.json({ message: 'Unauthorized' }, { status: 401 })

  const { id } = await context.params
  const body = (await request.json().catch(() => ({}))) as { invoiceId?: string }

  if (!body.invoiceId) {
    return NextResponse.json({ message: 'invoiceId wajib diisi.' }, { status: 400 })
  }

  const [updated] = await db
    .update(invoices)
    .set({ status: 'lunas', dibayarPada: new Date() })
    .where(eq(invoices.id, body.invoiceId))
    .returning()

  await logControlAudit({
    actor: session.email,
    tenantId: id,
    aksi: 'MARK_INVOICE_PAID',
    detail: `Invoice ${updated?.nomor ?? body.invoiceId} ditandai Lunas`,
  })

  return NextResponse.json({ invoice: updated })
}
