import { and, desc, eq } from 'drizzle-orm'
import type { TenantDb } from '@/db/tenant-context'
import {
  ownerAddendums,
  ownerContracts,
  projects,
  rabDocuments,
  rabItems,
  subconAddendumItems,
  subconAddendums,
  subconContractItems,
  subconContracts,
  variationOrderItems,
  variationOrders,
} from '@/db/tenant/schema'
import {
  addMoney,
  mulQtyMoney,
  normalizeMoney,
  normalizeQty,
  subMoney,
  toNumber,
} from './decimal'

export interface VoItemInput {
  rabItemId?: string | null
  wbsItemId?: string | null
  jenisPerubahan: 'tambah' | 'kurang' | 'ubah'
  kode?: string
  uraian: string
  satuan: string
  volumePerubahan: string | number
  hargaSatuanOwner: string | number
  hargaSatuanBiaya: string | number
}

export interface ComputedVoItem extends VoItemInput {
  volumePerubahanStr: string
  hargaSatuanOwnerStr: string
  hargaSatuanBiayaStr: string
  subtotalOwnerStr: string
  subtotalBiayaStr: string
}

/**
 * Evaluasi dampak Variation Order (VO) otomatis:
 * menghitung selisih nilai kontrak owner, selisih biaya RAB, dan selisih margin.
 */
export function evaluateVoImpact(
  items: VoItemInput[],
  tipeVo: 'owner_and_internal' | 'owner_only' | 'internal_only' = 'owner_and_internal',
): {
  items: ComputedVoItem[]
  deltaNilaiOwner: string
  deltaBiayaRab: string
  deltaMargin: string
} {
  let deltaOwner = '0.00'
  let deltaBiaya = '0.00'

  const computed: ComputedVoItem[] = items.map((it) => {
    const sign = it.jenisPerubahan === 'kurang' ? -1 : 1
    const absVol = Math.abs(toNumber(it.volumePerubahan))
    const rawOwner = tipeVo === 'internal_only' ? '0.00' : mulQtyMoney(absVol, it.hargaSatuanOwner)
    const rawBiaya = tipeVo === 'owner_only' ? '0.00' : mulQtyMoney(absVol, it.hargaSatuanBiaya)

    const signedOwner = normalizeMoney(sign * toNumber(rawOwner))
    const signedBiaya = normalizeMoney(sign * toNumber(rawBiaya))

    deltaOwner = addMoney(deltaOwner, signedOwner)
    deltaBiaya = addMoney(deltaBiaya, signedBiaya)

    return {
      ...it,
      volumePerubahanStr: normalizeQty(sign * absVol),
      hargaSatuanOwnerStr: normalizeMoney(it.hargaSatuanOwner),
      hargaSatuanBiayaStr: normalizeMoney(it.hargaSatuanBiaya),
      subtotalOwnerStr: signedOwner,
      subtotalBiayaStr: signedBiaya,
    }
  })

  return {
    items: computed,
    deltaNilaiOwner: deltaOwner,
    deltaBiayaRab: deltaBiaya,
    deltaMargin: subMoney(deltaOwner, deltaBiaya),
  }
}

/**
 * Menerbitkan Addendum Kontrak Owner dari VO disetujui:
 * 1. Memperbarui total_addendum, nilai_kontrak_efektif, dan tanggal_selesai pada owner_contracts & projects
 * 2. Membuat versi RAB baru berstatus DRAFT (isActiveBudget = false) agar budget resmi
 *    hanya berubah setelah melalui prosedur approval RAB Fase 2.
 */
export async function applyApprovedOwnerAddendum(
  tdb: TenantDb,
  addendumId: string,
  actorId: string,
): Promise<{ draftRabId: string | null }> {
  const [addendum] = await tdb
    .select()
    .from(ownerAddendums)
    .where(eq(ownerAddendums.id, addendumId))
    .limit(1)
  if (!addendum) return { draftRabId: null }

  const [contract] = await tdb
    .select()
    .from(ownerContracts)
    .where(eq(ownerContracts.id, addendum.contractId))
    .limit(1)
  if (!contract) return { draftRabId: null }

  const newTotalAddendum = addMoney(contract.totalAddendum, addendum.nilaiPerubahan)
  const newEffective = addMoney(contract.nilaiKontrakAwal, newTotalAddendum)
  const newEndDate = new Date(
    contract.tanggalSelesai.getTime() + addendum.tambahanHari * 86400000,
  )

  await tdb
    .update(ownerContracts)
    .set({
      totalAddendum: newTotalAddendum,
      nilaiKontrakEfektif: newEffective,
      tanggalSelesai: newEndDate,
      updatedAt: new Date(),
      updatedBy: actorId,
    })
    .where(eq(ownerContracts.id, contract.id))

  await tdb
    .update(projects)
    .set({
      nilaiKontrak: newEffective,
      tanggalSelesai: newEndDate,
      updatedAt: new Date(),
      updatedBy: actorId,
    })
    .where(eq(projects.id, contract.projectId))

  // Buat versi RAB baru sebagai DRAFT (tidak mengubah budget aktif sebelum di-approve)
  let draftRabId: string | null = null
  const [activeRab] = await tdb
    .select()
    .from(rabDocuments)
    .where(and(eq(rabDocuments.projectId, contract.projectId), eq(rabDocuments.isActiveBudget, true)))
    .orderBy(desc(rabDocuments.versionNumber))
    .limit(1)

  const [latestRab] = await tdb
    .select({ versionNumber: rabDocuments.versionNumber })
    .from(rabDocuments)
    .where(eq(rabDocuments.projectId, contract.projectId))
    .orderBy(desc(rabDocuments.versionNumber))
    .limit(1)

  const nextVer = (latestRab?.versionNumber ?? 0) + 1
  const vo = addendum.voId
    ? (
        await tdb
          .select()
          .from(variationOrders)
          .where(eq(variationOrders.id, addendum.voId))
          .limit(1)
      )[0]
    : null

  const voItems = addendum.voId
    ? await tdb
        .select()
        .from(variationOrderItems)
        .where(eq(variationOrderItems.voId, addendum.voId))
    : []

  const baseSubtotal = activeRab ? activeRab.subtotalLangsung : '0.00'
  const voBiayaDelta = vo ? vo.deltaBiayaRab : '0.00'
  const nextSubtotal = addMoney(baseSubtotal, voBiayaDelta)

  const [newDraftRab] = await tdb
    .insert(rabDocuments)
    .values({
      nomor: `${activeRab?.nomor ?? `RAB-${contract.projectId.slice(0, 6).toUpperCase()}`}-V${nextVer}-${addendum.nomor}`,
      projectId: contract.projectId,
      judul: `${activeRab?.judul ?? 'RAB Proyek'} (Revisi ${vo?.nomor ?? addendum.nomor})`,
      versionNumber: nextVer,
      status: 'draft',
      isActiveBudget: false,
      overheadPercent: activeRab?.overheadPercent ?? '10.0000',
      profitPercent: activeRab?.profitPercent ?? '5.0000',
      ppnPercent: activeRab?.ppnPercent ?? '11.0000',
      roundingMode: activeRab?.roundingMode ?? 'thousand',
      subtotalLangsung: nextSubtotal,
      nilaiOverheadProfit: activeRab?.nilaiOverheadProfit ?? '0.00',
      nilaiPpn: activeRab?.nilaiPpn ?? '0.00',
      grandTotal: addMoney(activeRab?.grandTotal ?? '0.00', voBiayaDelta),
      revisionReason: `Otomatis dari Addendum ${addendum.nomor}${vo ? ` (${vo.nomor})` : ''}`,
      createdBy: actorId,
      updatedBy: actorId,
    })
    .returning()

  draftRabId = newDraftRab.id

  if (activeRab) {
    const existingItems = await tdb
      .select()
      .from(rabItems)
      .where(eq(rabItems.rabId, activeRab.id))
    if (existingItems.length > 0) {
      await tdb.insert(rabItems).values(
        existingItems.map((ei) => ({
          rabId: newDraftRab.id,
          wbsItemId: ei.wbsItemId,
          sectionTitle: ei.sectionTitle,
          kode: ei.kode,
          uraian: ei.uraian,
          satuan: ei.satuan,
          kategoriBiaya: ei.kategoriBiaya,
          ahspId: ei.ahspId,
          volume: ei.volume,
          hargaSatuan: ei.hargaSatuan,
          jumlah: ei.jumlah,
          bobotPercent: ei.bobotPercent,
          isSectionHeader: ei.isSectionHeader,
          urutan: ei.urutan,
        })),
      )
    }
  }

  if (voItems.length > 0) {
    await tdb.insert(rabItems).values(
      voItems.map((vi, idx) => ({
        rabId: newDraftRab.id,
        wbsItemId: vi.wbsItemId,
        sectionTitle: vo?.nomor ?? addendum.nomor,
        kode: vi.kode || `VO-${idx + 1}`,
        uraian: `[${vo?.nomor ?? addendum.nomor}] ${vi.uraian}`,
        satuan: vi.satuan,
        kategoriBiaya: 'material',
        volume: vi.volumePerubahan,
        hargaSatuan: vi.hargaSatuanBiaya,
        jumlah: vi.subtotalBiaya,
        bobotPercent: '0.0000',
        isSectionHeader: false,
        urutan: 1000 + idx,
      })),
    )
  }

  await tdb
    .update(ownerAddendums)
    .set({
      nilaiKontrakEfektifBaru: newEffective,
      tanggalSelesaiBaru: newEndDate,
      draftRabId,
      status: 'disetujui',
      lockedAt: new Date(),
      approvedBy: actorId,
      approvedAt: new Date(),
      updatedAt: new Date(),
      updatedBy: actorId,
    })
    .where(eq(ownerAddendums.id, addendum.id))

  if (vo) {
    await tdb
      .update(variationOrders)
      .set({ status: 'addendum_diterbitkan', updatedAt: new Date() })
      .where(eq(variationOrders.id, vo.id))
  }

  return { draftRabId }
}

export async function applyApprovedSubconAddendum(
  tdb: TenantDb,
  addendumId: string,
  actorId: string,
): Promise<void> {
  const [addendum] = await tdb
    .select()
    .from(subconAddendums)
    .where(eq(subconAddendums.id, addendumId))
    .limit(1)
  if (!addendum) return

  const [contract] = await tdb
    .select()
    .from(subconContracts)
    .where(eq(subconContracts.id, addendum.contractId))
    .limit(1)
  if (!contract) return

  const newTotalAdd = addMoney(contract.totalAddendum, addendum.nilaiPerubahan)
  const newEffective = addMoney(contract.nilaiKontrakAwal, newTotalAdd)
  const newEndDate = new Date(
    contract.tanggalSelesai.getTime() + addendum.tambahanHari * 86400000,
  )

  await tdb
    .update(subconContracts)
    .set({
      totalAddendum: newTotalAdd,
      nilaiKontrakEfektif: newEffective,
      tanggalSelesai: newEndDate,
      updatedAt: new Date(),
      updatedBy: actorId,
    })
    .where(eq(subconContracts.id, contract.id))

  const items = await tdb
    .select()
    .from(subconAddendumItems)
    .where(eq(subconAddendumItems.addendumId, addendum.id))

  for (const it of items) {
    if (!it.contractItemId) continue
    const [ci] = await tdb
      .select()
      .from(subconContractItems)
      .where(eq(subconContractItems.id, it.contractItemId))
      .limit(1)
    if (!ci) continue
    const nextVolAdd = toNumber(ci.volumeAddendum) + toNumber(it.volumePerubahan)
    const nextVolEff = toNumber(ci.volumeAwal) + nextVolAdd
    const nextSubEff = mulQtyMoney(nextVolEff, ci.hargaSatuan)
    await tdb
      .update(subconContractItems)
      .set({
        volumeAddendum: normalizeQty(nextVolAdd),
        volumeEfektif: normalizeQty(nextVolEff),
        subtotalEfektif: nextSubEff,
      })
      .where(eq(subconContractItems.id, ci.id))
  }

  await tdb
    .update(subconAddendums)
    .set({
      nilaiKontrakEfektifBaru: newEffective,
      tanggalSelesaiBaru: newEndDate,
      status: 'disetujui',
      lockedAt: new Date(),
      approvedBy: actorId,
      approvedAt: new Date(),
      updatedAt: new Date(),
      updatedBy: actorId,
    })
    .where(eq(subconAddendums.id, addendum.id))
}
