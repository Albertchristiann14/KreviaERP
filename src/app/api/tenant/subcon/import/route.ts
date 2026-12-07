import { NextRequest } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import {
  subconContractItems,
  subconContracts,
  subconOpnames,
  subconPaymentCertificates,
  tenantProfiles,
} from '@/db/tenant/schema'
import { recordAuditTrail } from '@/lib/audit-trail'
import { addMoney, normalizeMoney, toNumber } from '@/lib/decimal'
import { BusinessRuleError, executeTenantMutation } from '@/lib/mutate'
import { nextDocumentNumber } from '@/lib/numbering'
import { calculateSubconContractTotals } from '@/lib/subcon-calc'

const importSubconSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('boq_items'),
    contractId: z.string().uuid(),
    items: z
      .array(
        z.object({
          kode: z.string().trim().default(''),
          uraian: z.string().trim().min(2),
          satuan: z.string().trim().default('ls'),
          volumeAwal: z.coerce.number().positive(),
          hargaSatuan: z.coerce.number().min(0),
        }),
      )
      .min(1),
  }),
  z.object({
    mode: z.literal('opening_balance'),
    contractId: z.string().uuid(),
    progresKumulatifNilai: z.coerce.number().min(0),
    terminTerbayarNilai: z.coerce.number().min(0),
    retensiTertahanNilai: z.coerce.number().min(0),
    uangMukaDipotongNilai: z.coerce.number().min(0),
    catatan: z.string().trim().default('Saldo Awal Kontrak Berjalan'),
  }),
])

export async function POST(req: NextRequest) {
  const rawBody = await req.json()
  return executeTenantMutation({
    moduleSlug: 'subkontraktor-opname',
    action: 'create',
    schema: importSubconSchema,
    rawBody,
    handler: async ({ session, input, tdb, client }) => {
      const [contract] = await tdb
        .select()
        .from(subconContracts)
        .where(and(eq(subconContracts.id, input.contractId), isNull(subconContracts.deletedAt)))
        .limit(1)
      if (!contract) throw new BusinessRuleError('Kontrak subkon tidak ditemukan.')

      if (input.mode === 'boq_items') {
        if (contract.lockedAt || contract.status !== 'draft') {
          throw new BusinessRuleError('Impor BOQ hanya dapat dilakukan pada kontrak berstatus draft.')
        }
        const computed = calculateSubconContractTotals(input.items)
        await tdb.insert(subconContractItems).values(
          computed.items.map((i) => ({
            contractId: contract.id,
            kode: i.kode ?? '',
            uraian: i.uraian,
            satuan: i.satuan,
            volumeAwal: i.volumeAwalStr,
            volumeAddendum: '0.0000',
            volumeEfektif: i.volumeAwalStr,
            hargaSatuan: i.hargaSatuanStr,
            subtotalAwal: i.subtotalAwalStr,
            subtotalEfektif: i.subtotalAwalStr,
            sortOrder: i.sortOrder ?? 0,
          })),
        )
        const nextAwal = addMoney(contract.nilaiKontrakAwal, computed.nilaiKontrakAwal)
        const nextEff = addMoney(nextAwal, contract.totalAddendum)
        await tdb
          .update(subconContracts)
          .set({
            nilaiKontrakAwal: nextAwal,
            nilaiKontrakEfektif: nextEff,
            updatedAt: new Date(),
            updatedBy: session.userId,
          })
          .where(eq(subconContracts.id, contract.id))

        return { statusCode: 201, data: { importedItems: computed.items.length, nilaiKontrakEfektif: nextEff } }
      }

      // opening_balance untuk kontrak yang sudah berjalan sebelum memakai sistem
      if (toNumber(input.progresKumulatifNilai) > toNumber(contract.nilaiKontrakEfektif) + 0.009) {
        throw new BusinessRuleError('Progres saldo awal tidak boleh melebihi nilai kontrak efektif.')
      }

      const [profile] = await tdb.select().from(tenantProfiles).limit(1)
      const opnNomor = await nextDocumentNumber(client, {
        docType: 'subcon_opname',
        defaultPrefix: 'OPN',
        companyCode: profile?.companyCode ?? 'KRV',
      })
      const pct =
        toNumber(contract.nilaiKontrakEfektif) > 0
          ? (toNumber(input.progresKumulatifNilai) / toNumber(contract.nilaiKontrakEfektif)) * 100
          : 0

      const [opn] = await tdb
        .insert(subconOpnames)
        .values({
          nomor: opnNomor,
          contractId: contract.id,
          projectId: contract.projectId,
          periodeLabel: 'Saldo Awal Kontrak Berjalan',
          nilaiKumulatif: normalizeMoney(input.progresKumulatifNilai),
          nilaiSebelumnya: '0.00',
          nilaiPeriodeIni: normalizeMoney(input.progresKumulatifNilai),
          persenKumulatif: pct.toFixed(4),
          status: 'disetujui',
          lockedAt: new Date(),
          approvedAt: new Date(),
          approvedBy: session.userId,
          catatan: input.catatan,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      const certNomor = await nextDocumentNumber(client, {
        docType: 'subcon_termin',
        defaultPrefix: 'TRM-SUB',
        companyCode: profile?.companyCode ?? 'KRV',
      })

      const [cert] = await tdb
        .insert(subconPaymentCertificates)
        .values({
          nomor: certNomor,
          contractId: contract.id,
          projectId: contract.projectId,
          vendorId: contract.vendorId,
          opnameId: opn.id,
          terminKe: 0,
          tanggalJatuhTempo: new Date(),
          nilaiPekerjaanKumulatif: normalizeMoney(input.progresKumulatifNilai),
          nilaiPekerjaanSebelumnya: '0.00',
          nilaiPekerjaanPeriodeIni: normalizeMoney(input.terminTerbayarNilai),
          potonganUangMuka: normalizeMoney(input.uangMukaDipotongNilai),
          potonganRetensi: normalizeMoney(input.retensiTertahanNilai),
          dppPeriodeIni: normalizeMoney(input.terminTerbayarNilai),
          nilaiDibayar: normalizeMoney(input.terminTerbayarNilai),
          status: 'disetujui',
          lockedAt: new Date(),
          approvedAt: new Date(),
          approvedBy: session.userId,
          catatan: input.catatan,
          createdBy: session.userId,
          updatedBy: session.userId,
        })
        .returning()

      await recordAuditTrail(tdb, {
        actorId: session.userId,
        actorEmail: session.email,
        action: 'INSERT',
        tableName: 'subcon_payment_certificates',
        recordId: cert.id,
        newValues: { nomor: cert.nomor, mode: 'opening_balance' },
      })

      return { statusCode: 201, data: { opname: opn, certificate: cert } }
    },
  })
}
