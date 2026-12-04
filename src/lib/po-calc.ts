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

export interface PoItemInput {
  qtyOrdered: string | number
  hargaSatuan: string | number
}

export function calculatePoTotals(input: {
  items: PoItemInput[]
  diskon: string | number
  ongkosKirim: string | number
  ppnPercent: string | number
  pphPercent: string | number
}): {
  itemSubtotals: string[]
  subtotal: string
  dpp: string
  nilaiPpn: string
  nilaiPph: string
  grandTotal: string
} {
  const itemSubtotals = input.items.map((it) =>
    mulQtyMoney(normalizeQty(it.qtyOrdered), normalizeMoney(it.hargaSatuan))
  )
  const subtotal = sumMoney(itemSubtotals)
  const diskon = normalizeMoney(input.diskon)
  const ongkosKirim = normalizeMoney(input.ongkosKirim)

  const afterDiscount = toNumber(subtotal) > toNumber(diskon) ? subMoney(subtotal, diskon) : '0.00'
  const dpp = addMoney(afterDiscount, ongkosKirim)
  const nilaiPpn = mulMoneyPercent(dpp, input.ppnPercent)
  const nilaiPph = mulMoneyPercent(dpp, input.pphPercent)
  const grandTotal = subMoney(addMoney(dpp, nilaiPpn), nilaiPph)

  return {
    itemSubtotals,
    subtotal,
    dpp,
    nilaiPpn,
    nilaiPph,
    grandTotal,
  }
}

export function validateVendorForPo(input: {
  vendorStatus: string
  hasExpiredLegalDoc: boolean
  vendorBlockPolicy: 'block' | 'warn'
}): { allowed: boolean; warning: string | null; error: string | null } {
  if (input.vendorStatus === 'blacklist') {
    if (input.vendorBlockPolicy === 'block') {
      return {
        allowed: false,
        warning: null,
        error: 'Vendor berstatus BLACKLIST tidak dapat dipilih untuk Purchase Order.',
      }
    }
    return {
      allowed: true,
      warning: 'Peringatan: Vendor ini berstatus BLACKLIST.',
      error: null,
    }
  }

  if (input.hasExpiredLegalDoc) {
    if (input.vendorBlockPolicy === 'block') {
      return {
        allowed: false,
        warning: null,
        error: 'Dokumen legal vendor sudah kedaluwarsa. Perbarui dokumen legal sebelum membuat PO.',
      }
    }
    return {
      allowed: true,
      warning: 'Peringatan: Vendor memiliki dokumen legal yang kedaluwarsa.',
      error: null,
    }
  }

  return { allowed: true, warning: null, error: null }
}
