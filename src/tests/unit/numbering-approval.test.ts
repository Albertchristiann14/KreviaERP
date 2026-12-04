import type { PoolClient } from 'pg'
import { describe, expect, it } from 'vitest'
import { resolveMatchingSteps, type FlowStepDef } from '@/lib/approval'
import { formatDocumentNumber, nextDocumentNumber } from '@/lib/numbering'

describe('Document numbering & concurrency', () => {
  it('memformat nomor dokumen sesuai pola template', () => {
    const result = formatDocumentNumber('{KODE}/{PERUSAHAAN}/{TAHUN}/{BULAN}/{URUT:4}', {
      prefix: 'RAB',
      companyCode: 'BJ',
      year: 2026,
      month: 4,
      seq: 7,
    })
    expect(result).toBe('RAB/BJ/2026/04/0007')
  })

  it('menjamin penomoran unik pada eksekusi konkuren dan reset bulanan', async () => {
    const state = {
      id: 'seq-1',
      prefix: 'RAB',
      format: '{KODE}/{PERUSAHAAN}/{TAHUN}/{BULAN}/{URUT:4}',
      reset_period: 'monthly',
      current_year: 2026,
      current_month: 4,
      last_number: 0,
    }

    // Simulasi mutex row-level FOR UPDATE (dilepas saat UPDATE selesai)
    let lockChain = Promise.resolve()
    let releaseCurrent: (() => void) | null = null
    const mockClient = {
      query: async (sql: string, params?: unknown[]) => {
        if (sql.includes('FOR UPDATE')) {
          const prev = lockChain
          let release!: () => void
          lockChain = new Promise<void>((r) => {
            release = r
          })
          await prev
          releaseCurrent = release
          return { rows: [{ ...state }] }
        }
        if (sql.startsWith('UPDATE document_sequences')) {
          state.last_number = Number(params?.[0])
          state.current_year = Number(params?.[1])
          state.current_month = Number(params?.[2])
          releaseCurrent?.()
          releaseCurrent = null
          return { rows: [] }
        }
        return { rows: [] }
      },
    } as unknown as PoolClient

    const aprilDate = new Date('2026-04-10T00:00:00Z')
    const concurrentNumbers = await Promise.all([
      nextDocumentNumber(mockClient, {
        docType: 'rab',
        defaultPrefix: 'RAB',
        companyCode: 'BJ',
        date: aprilDate,
      }),
      nextDocumentNumber(mockClient, {
        docType: 'rab',
        defaultPrefix: 'RAB',
        companyCode: 'BJ',
        date: aprilDate,
      }),
      nextDocumentNumber(mockClient, {
        docType: 'rab',
        defaultPrefix: 'RAB',
        companyCode: 'BJ',
        date: aprilDate,
      }),
    ])

    expect(new Set(concurrentNumbers).size).toBe(3)
    expect(concurrentNumbers).toEqual([
      'RAB/BJ/2026/04/0001',
      'RAB/BJ/2026/04/0002',
      'RAB/BJ/2026/04/0003',
    ])

    // Ganti bulan -> reset ke 0001
    const mayDate = new Date('2026-05-01T00:00:00Z')
    const mayNumber = await nextDocumentNumber(mockClient, {
      docType: 'rab',
      defaultPrefix: 'RAB',
      companyCode: 'BJ',
      date: mayDate,
    })
    expect(mayNumber).toBe('RAB/BJ/2026/05/0001')
  })
})

describe('Approval nominal-tiered step matching', () => {
  const steps: FlowStepDef[] = [
    {
      id: 's2',
      stepOrder: 2,
      approverType: 'role',
      roleId: 2,
      userId: null,
      minAmount: '100000000.00',
      maxAmount: '500000000.00',
    },
    {
      id: 's1',
      stepOrder: 1,
      approverType: 'role',
      roleId: 1,
      userId: null,
      minAmount: '0.00',
      maxAmount: null,
    },
    {
      id: 's3',
      stepOrder: 3,
      approverType: 'role',
      roleId: 3,
      userId: null,
      minAmount: '500000000.01',
      maxAmount: null,
    },
  ]

  it('memilih step yang sesuai nominal secara berurutan', () => {
    expect(resolveMatchingSteps(steps, '50000000.00').map((s) => s.stepOrder)).toEqual([1])
    expect(resolveMatchingSteps(steps, '250000000.00').map((s) => s.stepOrder)).toEqual([1, 2])
    expect(resolveMatchingSteps(steps, '1200000000.00').map((s) => s.stepOrder)).toEqual([1, 3])
  })
})
