import {
  addMoney,
  mulMoneyPercent,
  mulQtyMoney,
  normalizeMoney,
  normalizeQty,
  subMoney,
  sumMoney,
  toNumber,
} from './decimal'

export interface ThreeWayMatchResult {
  matchingStatus: 'cocok' | 'selisih_dalam_toleransi' | 'selisih_butuh_approval'
  needsApproval: boolean
  grnSubtotal: string
  invoiceSubtotal: string
  priceVariance: string
  variancePercent: number
  reason: string | null
}

export function evaluateThreeWayMatch(input: {
  grnAmount: string | number
  invoiceQty: string | number
  grnQty: string | number
  invoiceAmount: string | number
  tolerancePercent: string | number
}): ThreeWayMatchResult {
  const grnAmt = normalizeMoney(input.grnAmount)
  const invAmt = normalizeMoney(input.invoiceAmount)
  const variance = subMoney(invAmt, grnAmt)
  const absVar = Math.abs(toNumber(variance))
  const grnNum = toNumber(grnAmt)
  const tolPct = toNumber(input.tolerancePercent)
  const varPct = grnNum > 0 ? Number(((absVar / grnNum) * 100).toFixed(2)) : absVar > 0 ? 100 : 0

  const qtyDiff = toNumber(input.invoiceQty) - toNumber(input.grnQty)
  if (qtyDiff > 0.0001) {
    return {
      matchingStatus: 'selisih_butuh_approval',
      needsApproval: true,
      grnSubtotal: grnAmt,
      invoiceSubtotal: invAmt,
      priceVariance: variance,
      variancePercent: varPct,
      reason: `Qty tagihan (${input.invoiceQty}) melebihi qty GRN (${input.grnQty}).`,
    }
  }

  if (absVar <= 0.01) {
    return {
      matchingStatus: 'cocok',
      needsApproval: false,
      grnSubtotal: grnAmt,
      invoiceSubtotal: invAmt,
      priceVariance: '0.00',
      variancePercent: 0,
      reason: null,
    }
  }

  if (varPct <= tolPct) {
    return {
      matchingStatus: 'selisih_dalam_toleransi',
      needsApproval: false,
      grnSubtotal: grnAmt,
      invoiceSubtotal: invAmt,
      priceVariance: variance,
      variancePercent: varPct,
      reason: `Selisih ${varPct}% masih dalam batas toleransi (${tolPct}%).`,
    }
  }

  return {
    matchingStatus: 'selisih_butuh_approval',
    needsApproval: true,
    grnSubtotal: grnAmt,
    invoiceSubtotal: invAmt,
    priceVariance: variance,
    variancePercent: varPct,
    reason: `Selisih harga ${varPct}% melebihi toleransi (${tolPct}%). Membutuhkan approval.`,
  }
}

export function calculateVendorInvoiceTotals(input: {
  items: Array<{ qty: string | number; hargaSatuan: string | number }>
  ppnPercent: string | number
  pphPercent: string | number
  uangMukaDipotong: string | number
}): {
  itemSubtotals: string[]
  subtotal: string
  nilaiPpn: string
  nilaiPph: string
  totalTagihan: string
} {
  const itemSubtotals = input.items.map((i) =>
    mulQtyMoney(normalizeQty(i.qty), normalizeMoney(i.hargaSatuan))
  )
  const subtotal = sumMoney(itemSubtotals)
  const nilaiPpn = mulMoneyPercent(subtotal, input.ppnPercent)
  const nilaiPph = mulMoneyPercent(subtotal, input.pphPercent)
  const dp = normalizeMoney(input.uangMukaDipotong)
  const gross = addMoney(subtotal, nilaiPpn)
  const net = subMoney(subMoney(gross, nilaiPph), dp)
  return {
    itemSubtotals,
    subtotal,
    nilaiPpn,
    nilaiPph,
    totalTagihan: toNumber(net) > 0 ? net : '0.00',
  }
}

export function computeAgingBucket(dueDate: Date | string, now = new Date()): 'belum_jatuh_tempo' | '0_30' | '31_60' | '61_90' | 'gt_90' {
  const due = dueDate instanceof Date ? dueDate : new Date(dueDate)
  const overdueDays = Math.floor((now.getTime() - due.getTime()) / 86_400_000)
  if (overdueDays <= 0) return 'belum_jatuh_tempo'
  if (overdueDays <= 30) return '0_30'
  if (overdueDays <= 60) return '31_60'
  if (overdueDays <= 90) return '61_90'
  return 'gt_90'
}
