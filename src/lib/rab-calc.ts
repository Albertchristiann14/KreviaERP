import {
  addMoney,
  mulMoneyPercent,
  mulQtyMoney,
  normalizeMoney,
  normalizeQty,
  roundMoney,
  subMoney,
  sumMoney,
  toNumber,
} from './decimal'

export interface AhspComponentInput {
  kategori: string
  uraian: string
  satuan: string
  koefisien: string | number
  hargaDasar: string | number
  basicPriceId?: string | null
}

export interface AhspComponentCalculated extends AhspComponentInput {
  koefisien: string
  hargaDasar: string
  subtotal: string
}

export function calculateAhsp(components: AhspComponentInput[]): {
  components: AhspComponentCalculated[]
  totalHarga: string
} {
  const calculated = components.map((c) => {
    const koefisien = normalizeQty(c.koefisien)
    const hargaDasar = normalizeMoney(c.hargaDasar)
    const subtotal = mulQtyMoney(koefisien, hargaDasar)
    return {
      ...c,
      koefisien,
      hargaDasar,
      subtotal,
    }
  })

  const totalHarga = sumMoney(calculated.map((c) => c.subtotal))
  return { components: calculated, totalHarga }
}

export interface RabItemInput {
  id?: string
  wbsItemId?: string | null
  sectionTitle?: string | null
  kode: string
  uraian: string
  satuan: string
  kategoriBiaya: string
  ahspId?: string | null
  volume: string | number
  hargaSatuan: string | number
  isSectionHeader?: boolean
  urutan?: number
}

export interface RabItemCalculated extends RabItemInput {
  volume: string
  hargaSatuan: string
  jumlah: string
  bobotPercent: string
  isSectionHeader: boolean
}

export interface RabSummaryOptions {
  overheadPercent: string | number
  profitPercent: string | number
  ppnPercent: string | number
  roundingMode: 'none' | 'hundred' | 'thousand'
}

export function calculateRabTotals(
  items: RabItemInput[],
  options: RabSummaryOptions,
): {
  items: RabItemCalculated[]
  subtotalLangsung: string
  nilaiOverheadProfit: string
  nilaiPpn: string
  grandTotal: string
  byCategory: Record<string, string>
} {
  const withAmounts = items.map((item) => {
    const isHeader = Boolean(item.isSectionHeader)
    const volume = isHeader ? '0.0000' : normalizeQty(item.volume)
    const hargaSatuan = isHeader ? '0.00' : normalizeMoney(item.hargaSatuan)
    const jumlah = isHeader ? '0.00' : mulQtyMoney(volume, hargaSatuan)
    return {
      ...item,
      volume,
      hargaSatuan,
      jumlah,
      isSectionHeader: isHeader,
    }
  })

  const subtotalLangsung = sumMoney(withAmounts.map((i) => i.jumlah))
  const subtotalNum = toNumber(subtotalLangsung)

  const calculatedItems: RabItemCalculated[] = withAmounts.map((i) => {
    const pct = subtotalNum > 0 && !i.isSectionHeader ? (toNumber(i.jumlah) / subtotalNum) * 100 : 0
    return {
      ...i,
      bobotPercent: pct.toFixed(4),
    }
  })

  const ohPct = addMoney(
    normalizeMoney(options.overheadPercent),
    normalizeMoney(options.profitPercent),
  )
  const nilaiOverheadProfit = mulMoneyPercent(subtotalLangsung, ohPct)
  const beforeTax = addMoney(subtotalLangsung, nilaiOverheadProfit)
  const nilaiPpn = mulMoneyPercent(beforeTax, options.ppnPercent)
  const rawGrandTotal = addMoney(beforeTax, nilaiPpn)
  const grandTotal = roundMoney(rawGrandTotal, options.roundingMode)

  const categoryTotals: Record<string, string[]> = {}
  for (const item of calculatedItems) {
    if (item.isSectionHeader) continue
    const cat = item.kategoriBiaya || 'material'
    categoryTotals[cat] = categoryTotals[cat] ?? []
    categoryTotals[cat].push(item.jumlah)
  }

  const byCategory: Record<string, string> = {}
  for (const [cat, vals] of Object.entries(categoryTotals)) {
    byCategory[cat] = sumMoney(vals)
  }

  return {
    items: calculatedItems,
    subtotalLangsung,
    nilaiOverheadProfit,
    nilaiPpn,
    grandTotal,
    byCategory,
  }
}

export interface RabVersionDiff {
  kode: string
  uraian: string
  jumlahA: string
  jumlahB: string
  selisih: string
}

export function compareRabVersions(
  itemsA: Array<{ kode: string; uraian: string; jumlah: string; isSectionHeader: boolean }>,
  itemsB: Array<{ kode: string; uraian: string; jumlah: string; isSectionHeader: boolean }>,
): RabVersionDiff[] {
  const mapA = new Map(
    itemsA.filter((i) => !i.isSectionHeader).map((i) => [i.kode, i]),
  )
  const mapB = new Map(
    itemsB.filter((i) => !i.isSectionHeader).map((i) => [i.kode, i]),
  )
  const allKeys = Array.from(new Set([...mapA.keys(), ...mapB.keys()]))

  return allKeys.map((kode) => {
    const a = mapA.get(kode)
    const b = mapB.get(kode)
    const jumlahA = a?.jumlah ?? '0.00'
    const jumlahB = b?.jumlah ?? '0.00'
    return {
      kode,
      uraian: b?.uraian ?? a?.uraian ?? '',
      jumlahA,
      jumlahB,
      selisih: subMoney(jumlahB, jumlahA),
    }
  })
}

const ROMAN_REGEX = /^(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII)\.?$/i

export function isLikelySectionHeader(
  kode: string,
  volume: unknown,
  hargaSatuan: unknown,
): boolean {
  const hasNoNumbers =
    (volume === undefined || volume === null || String(volume).trim() === '') &&
    (hargaSatuan === undefined || hargaSatuan === null || String(hargaSatuan).trim() === '')
  if (ROMAN_REGEX.test(kode.trim())) return true
  return hasNoNumbers
}
