import type { TenantDb } from '@/db/tenant-context'
import { accountingOutbox, projectCostEntries } from '@/db/tenant/schema'
import { normalizeMoney, toNumber } from './decimal'

export type CostSourceType = 'grn' | 'grn_reversal' | 'retur' | 'pemakaian' | 'non_po' | 'pembebanan_alat'

export async function recordProjectCostEntry(
  tdb: TenantDb,
  input: {
    projectId: string
    rabItemId?: string | null
    kategoriBiaya: string
    sourceType: CostSourceType
    sourceId: string
    sourceNumber: string
    jumlah: string | number
    tanggal?: Date
    catatan?: string | null
    actorId: string
  }
): Promise<void> {
  const amt = normalizeMoney(input.jumlah)
  if (Math.abs(toNumber(amt)) <= 0.001) return

  await tdb.insert(projectCostEntries).values({
    projectId: input.projectId,
    rabItemId: input.rabItemId ?? null,
    kategoriBiaya: input.kategoriBiaya || 'material',
    sourceType: input.sourceType,
    sourceId: input.sourceId,
    sourceNumber: input.sourceNumber,
    jumlah: amt,
    tanggal: input.tanggal ?? new Date(),
    catatan: input.catatan ?? null,
    createdBy: input.actorId,
  })
}

export async function emitAccountingOutbox(
  tdb: TenantDb,
  input: {
    eventType: string
    sourceDocType: string
    sourceDocId: string
    sourceDocNumber: string
    payload: Record<string, unknown>
  }
): Promise<void> {
  await tdb.insert(accountingOutbox).values({
    eventType: input.eventType,
    sourceDocType: input.sourceDocType,
    sourceDocId: input.sourceDocId,
    sourceDocNumber: input.sourceDocNumber,
    payloadJson: input.payload,
    status: 'pending',
  })
}
