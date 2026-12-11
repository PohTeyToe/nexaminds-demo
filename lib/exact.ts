// Exact decimals for the cause engine. A number is read from its decimal digits into an integer
// count of 10^-scale units, so every comparison and difference is exact and nothing is rounded
// until it is displayed. Mirrors pipeline/figcheck/exact.py (decimal.Decimal).

/** n x 10^-scale, with scale >= 0. The scale is the number of decimals written. */
export interface Dec { readonly n: bigint; readonly scale: number }
export type Num = Dec | number | string

const DECIMAL = /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i
/** A decimal as typed: digits, an optional point and an optional exponent. */
export const DECIMAL_TEXT = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i

const isDec = (x: Num): x is Dec => typeof x === 'object'

/** A number as written. A string keeps every digit, trailing zeros included. A JS number is read
 * in its shortest round-trip form, String(x), the same digits JSON and Python's repr print. */
export function dec(x: Num): Dec {
  if (isDec(x)) return x
  if (typeof x === 'number' && !Number.isFinite(x)) throw new RangeError(`Not a finite number: ${x}`)
  const s = String(x).trim()
  const m = DECIMAL.exec(s)
  if (!m || !DECIMAL_TEXT.test(s)) throw new RangeError(`Not a decimal number: "${s}"`)
  const frac = m[3] ?? ''
  let n = BigInt((m[2] || '0') + frac)
  let scale = frac.length - Number(m[4] ?? 0)
  if (scale < 0) { n *= 10n ** BigInt(-scale); scale = 0 }
  return { n: m[1] === '-' ? -n : n, scale }
}

const at = (a: Dec, scale: number) => a.n * 10n ** BigInt(scale - a.scale)

export function add(x: Num, y: Num): Dec {
  const a = dec(x), b = dec(y), scale = Math.max(a.scale, b.scale)
  return { n: at(a, scale) + at(b, scale), scale }
}
export const neg = (x: Num): Dec => { const a = dec(x); return { n: -a.n, scale: a.scale } }
export const sub = (x: Num, y: Num) => add(x, neg(y))
export const abs = (x: Num): Dec => { const a = dec(x); return a.n < 0n ? neg(a) : a }
/** -1, 0 or 1, exactly. */
export function cmp(x: Num, y: Num): number {
  const d = sub(x, y).n
  return d < 0n ? -1 : d > 0n ? 1 : 0
}
export const isZero = (x: Num) => dec(x).n === 0n

/** x times 10^k, exactly: thousands to dollars is shift(x, 3). */
export function shift(x: Num, k: number): Dec {
  const a = dec(x), scale = a.scale - k
  return scale >= 0 ? { n: a.n, scale } : { n: a.n * 10n ** BigInt(-scale), scale: 0 }
}

/** Rounded half away from zero to exactly `places` decimals. For display only. */
export function round(x: Num, places: number): Dec {
  const a = dec(x)
  if (a.scale <= places) return { n: a.n * 10n ** BigInt(places - a.scale), scale: places }
  const unit = 10n ** BigInt(a.scale - places), m = a.n < 0n ? -a.n : a.n
  const q = (m + unit / 2n) / unit
  return { n: a.n < 0n ? -q : q, scale: places }
}

/** Fixed point, every digit kept: 75311406.0000001 -> "75311406.0000001". */
export function plain(x: Num): string {
  const a = dec(x), digits = (a.n < 0n ? -a.n : a.n).toString().padStart(a.scale + 1, '0')
  const i = digits.length - a.scale
  return (a.n < 0n ? '-' : '') + digits.slice(0, i) + (a.scale ? `.${digits.slice(i)}` : '')
}

/** plain() with the whole part grouped: "75,311,406.0000001". */
export function grouped(x: Num): string {
  const [whole, frac] = plain(x).split('.')
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (frac === undefined ? '' : `.${frac}`)
}

/** The nearest JS number, for JSON output only. */
export const toNumber = (x: Num) => Number(plain(x))
