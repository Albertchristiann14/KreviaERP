import { and, eq, isNull } from 'drizzle-orm'
import type { TenantDb } from '@/db/tenant-context'
import {
  contractGuarantees,
  customerInvoices,
  ownerContracts,
  ownerProgressBillings,
  ownerRetentionReleases,
  projects,
  subconContracts,
  subconOpnames,
  subconPaymentCertificates,
  subconRetentionReleases,
  variationOrders,
  vendorInvoices,
} from '@/db/tenant/schema'
import { addMoney, subMoney, sumMoney, toNumber } from './decimal'
import { classifyGuaranteeAlert } from './subcon-calc'

export interface CashflowBucket {
  bulan: string
  kasMasuk: number
  kasKeluar: number
  netto: number
}

export interface EarlyWarningItem {
  severity: 'danger' | 'warning'
  kategori: string
  judul: string
  detail: string
  tautan: string
}

export async function getProjectContractCashflow(
  tdb: TenantDb,
  projectId?: string,
): Promise<{
  buckets: CashflowBucket[]
  summary: {
    totalTagihanOwner: string
    totalTerbayarOwner: string
    totalHutangSubkon: string
    retensiMasukSaldo: string
    retensiKeluarSaldo: string
    totalVoDisetujui: string
  }
}> {
  const arConds = projectId ? [eq(customerInvoices.projectId, projectId)] : []
  const arRows = await tdb
    .select()
    .from(customerInvoices)
    .where(arConds.length ? and(...arConds) : undefined)

  const apConds = projectId ? [eq(vendorInvoices.projectId, projectId)] : []
  const apRows = await tdb
    .select()
    .from(vendorInvoices)
    .where(apConds.length ? and(...apConds) : undefined)

  const map = new Map<string, { inAmt: number; outAmt: number }>()
  const addBucket = (date: Date, inVal: number, outVal: number) => {
    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
    const cur = map.get(key) ?? { inAmt: 0, outAmt: 0 }
    cur.inAmt += inVal
    cur.outAmt += outVal
    map.set(key, cur)
  }

  for (const ar of arRows) {
    if (ar.status === 'dibatalkan') continue
    const rem = toNumber(ar.sisaTagihan)
    if (rem > 0) addBucket(ar.tanggalJatuhTempo, rem, 0)
  }
  for (const ap of apRows) {
    if (ap.status === 'dibatalkan') continue
    const rem = toNumber(ap.sisaTagihan)
    if (rem > 0) addBucket(ap.tanggalJatuhTempo, 0, rem)
  }

  const buckets: CashflowBucket[] = Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([bulan, v]) => ({
      bulan,
      kasMasuk: Math.round(v.inAmt),
      kasKeluar: Math.round(v.outAmt),
      netto: Math.round(v.inAmt - v.outAmt),
    }))

  // Summary panel
  const ownerBillings = await tdb
    .select()
    .from(ownerProgressBillings)
    .where(
      and(
        eq(ownerProgressBillings.status, 'disetujui'),
        isNull(ownerProgressBillings.deletedAt),
        projectId ? eq(ownerProgressBillings.projectId, projectId) : undefined,
      ),
    )

  const ownerRetReleases = await tdb
    .select()
    .from(ownerRetentionReleases)
    .where(
      and(
        eq(ownerRetentionReleases.status, 'disetujui'),
        isNull(ownerRetentionReleases.deletedAt),
        projectId ? eq(ownerRetentionReleases.projectId, projectId) : undefined,
      ),
    )

  const subconCerts = await tdb
    .select()
    .from(subconPaymentCertificates)
    .where(
      and(
        eq(subconPaymentCertificates.status, 'disetujui'),
        isNull(subconPaymentCertificates.deletedAt),
        projectId ? eq(subconPaymentCertificates.projectId, projectId) : undefined,
      ),
    )

  const subconRetReleases = await tdb
    .select()
    .from(subconRetentionReleases)
    .where(
      and(
        eq(subconRetentionReleases.status, 'disetujui'),
        isNull(subconRetentionReleases.deletedAt),
        projectId ? eq(subconRetentionReleases.projectId, projectId) : undefined,
      ),
    )

  const vos = await tdb
    .select()
    .from(variationOrders)
    .where(
      and(
        isNull(variationOrders.deletedAt),
        projectId ? eq(variationOrders.projectId, projectId) : undefined,
      ),
    )

  const totalTagihanOwner = sumMoney(ownerBillings.map((b) => b.jumlahHarusDibayar))
  const totalTerbayarOwner = sumMoney(arRows.map((a) => a.paidAmount))
  const totalHutangSubkon = sumMoney(subconCerts.map((c) => c.nilaiDibayar))

  const retMasukCut = sumMoney(ownerBillings.map((b) => b.potonganRetensi))
  const retMasukRel = sumMoney(ownerRetReleases.map((r) => r.nilaiPencairan))
  const retensiMasukSaldo = subMoney(retMasukCut, retMasukRel)

  const retKeluarCut = sumMoney(subconCerts.map((c) => c.potonganRetensi))
  const retKeluarRel = sumMoney(subconRetReleases.map((r) => r.nilaiPencairan))
  const retensiKeluarSaldo = subMoney(retKeluarCut, retKeluarRel)

  let totalVoDisetujui = '0.00'
  for (const v of vos) {
    if (['disetujui_owner', 'addendum_diterbitkan'].includes(v.status)) {
      totalVoDisetujui = addMoney(totalVoDisetujui, v.nilaiDisepakati ?? v.deltaNilaiOwner)
    }
  }

  return {
    buckets,
    summary: {
      totalTagihanOwner,
      totalTerbayarOwner,
      totalHutangSubkon,
      retensiMasukSaldo,
      retensiKeluarSaldo,
      totalVoDisetujui,
    },
  }
}

export async function getContractEarlyWarnings(tdb: TenantDb): Promise<EarlyWarningItem[]> {
  const warnings: EarlyWarningItem[] = []
  const now = new Date()

  // 1. Jaminan segera kedaluwarsa / lewat
  const guarantees = await tdb.select().from(contractGuarantees)
  for (const g of guarantees) {
    const cls = classifyGuaranteeAlert(g.berlakuSampai, g.status, now)
    if (cls.alert === 'expired' || cls.alert === 'expiring_soon') {
      warnings.push({
        severity: cls.alert === 'expired' ? 'danger' : 'warning',
        kategori: 'Jaminan Kontrak',
        judul: `Jaminan ${g.nomor} (${g.penerbit})`,
        detail:
          cls.alert === 'expired'
            ? `Sudah kedaluwarsa ${Math.abs(cls.daysRemaining)} hari lalu`
            : `Akan kedaluwarsa dalam ${cls.daysRemaining} hari`,
        tautan: '/module/subkontraktor-opname',
      })
    }
  }

  // 2. Opname menunggu approval
  const pendingOpnames = await tdb
    .select()
    .from(subconOpnames)
    .where(and(eq(subconOpnames.status, 'menunggu_approval'), isNull(subconOpnames.deletedAt)))
  if (pendingOpnames.length > 0) {
    warnings.push({
      severity: 'warning',
      kategori: 'Opname Subkon',
      judul: `${pendingOpnames.length} Opname Menunggu Approval`,
      detail: pendingOpnames.map((o) => o.nomor).slice(0, 3).join(', '),
      tautan: '/module/subkontraktor-opname/opname-progres',
    })
  }

  // 3. Tagihan termin owner jatuh tempo / belum bayar
  const openAr = await tdb.select().from(customerInvoices)
  for (const inv of openAr) {
    if (['lunas', 'dibatalkan'].includes(inv.status)) continue
    if (inv.tanggalJatuhTempo < now && toNumber(inv.sisaTagihan) > 0) {
      const daysOver = Math.ceil((now.getTime() - inv.tanggalJatuhTempo.getTime()) / 86400000)
      warnings.push({
        severity: daysOver > 30 ? 'danger' : 'warning',
        kategori: 'Piutang Termin Owner',
        judul: `Tagihan ${inv.nomor} Jatuh Tempo`,
        detail: `Terlambat ${daysOver} hari, sisa ${inv.sisaTagihan}`,
        tautan: '/module/termin-penagihan-owner/progress-billing',
      })
    }
  }

  // 4. VO belum disetujui tapi pekerjaan sudah dimulai
  const riskyVos = await tdb
    .select()
    .from(variationOrders)
    .where(and(eq(variationOrders.isWorkStarted, true), isNull(variationOrders.deletedAt)))
  for (const v of riskyVos) {
    if (!['disetujui_owner', 'addendum_diterbitkan'].includes(v.status)) {
      warnings.push({
        severity: 'danger',
        kategori: 'Risiko VO',
        judul: `VO ${v.nomor} Dikerjakan Sebelum ACC`,
        detail: `${v.judul} (status: ${v.status})`,
        tautan: '/module/variation-order-addendum',
      })
    }
  }

  // 5. Kontrak subkon terlambat atau mendekati nilai maksimum (>= 90%)
  const subcons = await tdb
    .select()
    .from(subconContracts)
    .where(isNull(subconContracts.deletedAt))
  const certs = await tdb
    .select()
    .from(subconPaymentCertificates)
    .where(
      and(
        eq(subconPaymentCertificates.status, 'disetujui'),
        isNull(subconPaymentCertificates.deletedAt),
      ),
    )
  const billedBySubcon = new Map<string, string>()
  for (const c of certs) {
    billedBySubcon.set(
      c.contractId,
      addMoney(billedBySubcon.get(c.contractId) ?? '0.00', c.nilaiPekerjaanPeriodeIni),
    )
  }

  for (const sc of subcons) {
    if (sc.status === 'berjalan' && sc.tanggalSelesai < now) {
      const daysLate = Math.ceil((now.getTime() - sc.tanggalSelesai.getTime()) / 86400000)
      warnings.push({
        severity: 'danger',
        kategori: 'Keterlambatan Subkon',
        judul: `Subkon ${sc.nomor} Terlambat ${daysLate} Hari`,
        detail: `${sc.judul} (denda keterlambatan berjalan)`,
        tautan: '/module/subkontraktor-opname/retensi',
      })
    }
    const eff = toNumber(sc.nilaiKontrakEfektif)
    const billed = toNumber(billedBySubcon.get(sc.id) ?? '0.00')
    if (eff > 0 && billed / eff >= 0.9 && ['disetujui', 'berjalan'].includes(sc.status)) {
      warnings.push({
        severity: 'warning',
        kategori: 'Batas Kontrak Subkon',
        judul: `Kontrak ${sc.nomor} Mencapai ${((billed / eff) * 100).toFixed(1)}%`,
        detail: `Mendekati nilai kontrak efektif (${sc.nilaiKontrakEfektif})`,
        tautan: '/module/subkontraktor-opname',
      })
    }
  }

  // 6. Proyek mendekati batas waktu kontrak (<= 14 hari)
  const activeProjects = await tdb
    .select()
    .from(projects)
    .where(isNull(projects.deletedAt))
  for (const p of activeProjects) {
    if (!['berjalan', 'persiapan'].includes(p.status)) continue
    const daysLeft = Math.ceil((p.tanggalSelesai.getTime() - now.getTime()) / 86400000)
    if (daysLeft <= 14) {
      warnings.push({
        severity: daysLeft < 0 ? 'danger' : 'warning',
        kategori: 'Batas Waktu Proyek',
        judul: `Proyek ${p.kode} - ${p.nama}`,
        detail:
          daysLeft < 0
            ? `Melewati batas kontrak ${Math.abs(daysLeft)} hari`
            : `Tersisa ${daysLeft} hari menuju batas kontrak`,
        tautan: '/module/project-management',
      })
    }
  }

  // 7. Kontrak Owner retensi siap cair setelah masa pemeliharaan
  const ownerCs = await tdb.select().from(ownerContracts).where(isNull(ownerContracts.deletedAt))
  for (const oc of ownerCs) {
    const retDate = new Date(oc.tanggalSelesai.getTime() + oc.masaPemeliharaanHari * 86400000)
    if (oc.status === 'berjalan' && retDate <= now) {
      warnings.push({
        severity: 'warning',
        kategori: 'Retensi Owner',
        judul: `Retensi ${oc.nomor} Siap Dicek Pencairannya`,
        detail: `Masa pemeliharaan telah berakhir pada ${retDate.toISOString().slice(0, 10)}`,
        tautan: '/module/termin-penagihan-owner/retensi-owner',
      })
    }
  }

  return warnings
}
