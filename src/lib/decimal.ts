/**
 * Utilitas aritmatika desimal presisi tetap berbasis BigInt
 * untuk tipe finansial NUMERIC(20,2) dan kuantitas NUMERIC(20,4).
 * Menghindari float drift dan tanpa tipe `any`.
 */

export type DecimalInput = string | number

function toScaledBigInt(value: DecimalInput, scale: number): bigint {
  const str = typeof value === 'number' ? value.toFixed(scale) : value.trim()
  if (!str) return 0n

  const negative = str.startsWith('-')
  const unsigned = negative ? str.slice(1) : str
  const [intPartRaw, fracPartRaw = ''] = unsigned.split('.')
  const intPart = intPartRaw.replace(/[^\d]/g, '') || '0'
  const fracPadded = fracPartRaw.replace(/[^\d]/g, '').padEnd(scale + 1, '0')
  const mainFrac = fracPadded.slice(0, scale)
  const roundDigit = Number(fracPadded[scale] ?? '0')

  let scaled = BigInt(intPart + mainFrac)
  if (roundDigit >= 5) {
    scaled += 1n
  }
  return negative ? -scaled : scaled
}

function fromScaledBigInt(value: bigint, scale: number): string {
  const negative = value < 0n
  const abs = negative ? -value : value
  const str = abs.toString().padStart(scale + 1, '0')
  const intPart = str.slice(0, str.length - scale)
  const fracPart = str.slice(str.length - scale)
  const formatted = scale > 0 ? `${intPart}.${fracPart}` : intPart
  return negative && abs > 0n ? `-${formatted}` : formatted
}

export function normalizeMoney(value: DecimalInput): string {
  return fromScaledBigInt(toScaledBigInt(value, 2), 2)
}

export function normalizeQty(value: DecimalInput): string {
  return fromScaledBigInt(toScaledBigInt(value, 4), 4)
}

export function addMoney(a: DecimalInput, b: DecimalInput): string {
  return fromScaledBigInt(toScaledBigInt(a, 2) + toScaledBigInt(b, 2), 2)
}

export function subMoney(a: DecimalInput, b: DecimalInput): string {
  return fromScaledBigInt(toScaledBigInt(a, 2) - toScaledBigInt(b, 2), 2)
}

export function sumMoney(values: DecimalInput[]): string {
  const total = values.reduce<bigint>((acc, val) => acc + toScaledBigInt(val, 2), 0n)
  return fromScaledBigInt(total, 2)
}

/** Mengalikan kuantitas/koefisien (scale 4) dengan harga satuan (scale 2) -> uang (scale 2) */
export function mulQtyMoney(qty: DecimalInput, unitPrice: DecimalInput): string {
  const q = toScaledBigInt(qty, 4)
  const p = toScaledBigInt(unitPrice, 2)
  const raw = q * p // scale 6
  const divisor = 10_000n
  const half = divisor / 2n
  const rounded = raw >= 0n ? (raw + half) / divisor : (raw - half) / divisor
  return fromScaledBigInt(rounded, 2)
}

/** Mengalikan nominal uang dengan persentase (mis. 11 untuk 11%) -> uang (scale 2) */
export function mulMoneyPercent(amount: DecimalInput, percent: DecimalInput): string {
  const a = toScaledBigInt(amount, 2)
  const pct = toScaledBigInt(percent, 2) // percent * 100
  const raw = a * pct // scale 4, masih perlu dibagi 100 lagi => dibagi 10000
  const divisor = 10_000n
  const half = divisor / 2n
  const rounded = raw >= 0n ? (raw + half) / divisor : (raw - half) / divisor
  return fromScaledBigInt(rounded, 2)
}

export function roundMoney(
  amount: DecimalInput,
  mode: 'none' | 'hundred' | 'thousand',
): string {
  if (mode === 'none') return normalizeMoney(amount)
  const num = Number(normalizeMoney(amount))
  const step = mode === 'thousand' ? 1000 : 100
  return normalizeMoney(Math.round(num / step) * step)
}

export function toNumber(value: DecimalInput): number {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) ? n : 0
}

export function addQty(a: DecimalInput, b: DecimalInput): string {
  return fromScaledBigInt(toScaledBigInt(a, 4) + toScaledBigInt(b, 4), 4)
}

export function subQty(a: DecimalInput, b: DecimalInput): string {
  return fromScaledBigInt(toScaledBigInt(a, 4) - toScaledBigInt(b, 4), 4)
}

export function mulQty(a: DecimalInput, factor: DecimalInput): string {
  const qa = toScaledBigInt(a, 4)
  const fb = toScaledBigInt(factor, 4)
  const raw = qa * fb
  const divisor = 10_000n
  const half = divisor / 2n
  const rounded = raw >= 0n ? (raw + half) / divisor : (raw - half) / divisor
  return fromScaledBigInt(rounded, 4)
}

export function divMoneyByQty(totalMoney: DecimalInput, qty: DecimalInput): string {
  const m = toScaledBigInt(totalMoney, 2)
  const q = toScaledBigInt(qty, 4)
  if (q === 0n) return '0.00'
  // (m * 10000) / q -> scale 2
  const numerator = m * 10_000n
  const absNum = numerator >= 0n ? numerator : -numerator
  const absQ = q >= 0n ? q : -q
  const rounded = (absNum + absQ / 2n) / absQ
  const signed = (numerator < 0n) !== (q < 0n) ? -rounded : rounded
  return fromScaledBigInt(signed, 2)
}

export function divMoneyByFactor(unitMoney: DecimalInput, factor: DecimalInput): string {
  return divMoneyByQty(unitMoney, factor)
}

const SATUAN = [
  '',
  'Satu',
  'Dua',
  'Tiga',
  'Empat',
  'Lima',
  'Enam',
  'Tujuh',
  'Delapan',
  'Sembilan',
  'Sepuluh',
  'Sebelas',
]

function terbilangInt(n: number): string {
  if (n < 12) return SATUAN[n]
  if (n < 20) return `${terbilangInt(n - 10)} Belas`
  if (n < 100) return `${terbilangInt(Math.floor(n / 10))} Puluh ${terbilangInt(n % 10)}`.trim()
  if (n < 200) return `Seratus ${terbilangInt(n - 100)}`.trim()
  if (n < 1000) return `${terbilangInt(Math.floor(n / 100))} Ratus ${terbilangInt(n % 100)}`.trim()
  if (n < 2000) return `Seribu ${terbilangInt(n - 1000)}`.trim()
  if (n < 1_000_000) {
    return `${terbilangInt(Math.floor(n / 1000))} Ribu ${terbilangInt(n % 1000)}`.trim()
  }
  if (n < 1_000_000_000) {
    return `${terbilangInt(Math.floor(n / 1_000_000))} Juta ${terbilangInt(n % 1_000_000)}`.trim()
  }
  if (n < 1_000_000_000_000) {
    return `${terbilangInt(Math.floor(n / 1_000_000_000))} Miliar ${terbilangInt(n % 1_000_000_000)}`.trim()
  }
  return `${terbilangInt(Math.floor(n / 1_000_000_000_000))} Triliun ${terbilangInt(n % 1_000_000_000_000)}`.trim()
}

export function terbilangRupiah(amount: DecimalInput): string {
  const whole = Math.floor(Math.abs(toNumber(amount)))
  if (whole === 0) return 'Nol Rupiah'
  return `${terbilangInt(whole).replace(/\s+/g, ' ').trim()} Rupiah`
}
