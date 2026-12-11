// The cause engine's rule and words, shared by the MCP tools and the page. No data
// imports, so the page can use it without bundling the table. The pipeline's
// reconciler (pipeline/figcheck/reconcile.py) applies the same rule to the same
// candidate table; tests/retail.test.ts checks both agree on every workbook cell.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December']

/** "2026-08" -> "August 2026". */
export const monthName = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`

export type Chip = 'match' | 'definition difference' | 'timing difference' | 'unit error' | 'unexplained'
export type Fit = 'exact' | 'within precision' | 'within tolerance'

/** How the quoted number is read before it is compared: as declared (thousands), or as
 * dollars, millions or billions written where thousands were declared. */
export type Reading = 'thousands' | 'dollars' | 'millions' | 'billions'

/** One possible explanation of a quoted number. */
export interface Candidate {
  hypothesis: string
  chip: Exclude<Chip, 'unexplained'>
  /** The value this cause would produce, in exact CAD thousands. */
  expected: number
  /** How far the quoted number may be from `expected` and still be this cause, in thousands:
   * 0 for exact table values, half a unit of the last printed digit for a rounded figure. */
  precision: number
  reads_input_as: Reading
  /** Where the value comes from: a CSV line or The Daily. */
  source: string
  csv_lines: number[]
}

export type Scored = Candidate & { difference: number; fit: Fit | null }

/** Digits typed after the point: 75.3 -> 1, 75311 -> 0. Mirrors decimals() in reconcile.py. */
export function decimals(v: number): number {
  for (let d = 0; d < 7; d++) {
    const x = v * 10 ** d
    if (Math.abs(Math.round(x) - x) < 1e-9 * Math.max(1, Math.abs(x))) return d
  }
  return 7
}

const PER_UNIT: Record<Reading, number> = { thousands: 1, dollars: 1 / 1000, millions: 1000, billions: 1_000_000 }

/** The quoted number in thousands under a reading. Dollars divide (exact for whole thousands). */
export const read = (v: number, r: Reading) => (r === 'dollars' ? v / 1000 : v * PER_UNIT[r])

/** Half a unit of the last digit typed, in thousands, when the number is read in a coarser
 * unit: 75.3 read as billions is good to 50,000 thousand either way. */
export const readingPrecision = (v: number, r: 'millions' | 'billions') => 0.5 * 10 ** -decimals(v) * PER_UNIT[r]

/** How a candidate fits: exactly (no precision, no tolerance needed), within the precision
 * it is known to, within the caller's tolerance on top, or not at all. */
export function fit(difference: number, precision: number, tolerance: number): Fit | null {
  if (difference === 0 && precision === 0) return 'exact'
  if (difference <= precision) return 'within precision'
  if (difference <= precision + tolerance) return 'within tolerance'
  return null
}

const FITS: Fit[] = ['exact', 'within precision', 'within tolerance']

/** The one rule. A candidate fits when |input - candidate| <= its precision + the tolerance.
 * An exact fit beats a fit at the candidate's precision, which beats a fit that needs the
 * tolerance; among equals the smallest difference wins, and candidates at the same
 * difference are ties, all reported. Candidates come in table order, which breaks a tie.
 * Mirrors decide() in pipeline/figcheck/reconcile.py. */
export function decide(value: number, cands: Candidate[], tolerance: number) {
  const scored: Scored[] = cands.map(c => {
    const difference = Number(Math.abs(read(value, c.reads_input_as) - c.expected).toFixed(6))   // as reconcile.py rounds it
    return { ...c, difference, fit: fit(difference, c.precision, tolerance) }
  })
  const fits = scored.filter(c => c.fit)
  const rank = (c: Scored) => FITS.indexOf(c.fit!)
  const best = fits.reduce<Scored | undefined>((b, c) =>
    !b || rank(c) < rank(b) || (rank(c) === rank(b) && c.difference < b.difference) ? c : b, undefined)
  const ties = best ? fits.filter(c => c.fit === best.fit && c.difference === best.difference) : []
  return { scored, fits, hit: ties[0], ties: ties.slice(1) }
}

/** 75311406 (thousands) -> "$75.3 billion"; 147475 -> "$147.5 million". For levels, not differences. */
export function money(thousands: number): string {
  const k = Math.abs(thousands)
  return k >= 1_000_000 ? `$${(k / 1e6).toFixed(1)} billion` : `$${(k / 1e3).toFixed(1)} million`
}

/** 147475 -> "147,475"; 75311406.1 -> "75,311,406.1". Kept to the dollar. */
export const grouped = (n: number) => (Math.round(n * 1000) / 1000).toLocaleString('en-US', { maximumFractionDigits: 3 })

/** A difference said exactly, never "$0" unless it is zero: 0.1 -> "$100"; 119 -> "$119,000";
 * 147475 -> "$147.5 million (147,475 thousand)". Mirrors money_diff in daily_refs.py. */
export function moneyDiff(thousands: number): string {
  const dollars = Math.round(Math.abs(thousands) * 1000 * 100) / 100
  if (dollars === 0) return '$0'
  if (dollars < 1) return 'less than $1'
  if (dollars < 1_000_000)
    return `$${dollars.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(dollars) ? 0 : 2, maximumFractionDigits: 2 })}`
  return `${money(thousands)} (${grouped(Math.abs(thousands))} thousand)`
}

/** A cause in plain words: "total plus e-commerce, seasonally adjusted" -> "total plus e-commerce, both seasonally adjusted". */
export function causePhrase(hypothesis: string): string {
  const h = hypothesis
  let m: RegExpMatchArray | null
  if (h === 'same coordinate') return "Statistics Canada's figure"
  if (h === 'e-commerce / total') return 'the real e-commerce share'
  if (h === 'e-commerce / (total plus e-commerce)') return 'e-commerce divided by a total that counts it twice'
  if ((m = h.match(/^(dollars|millions|billions), not thousands$/))) return `the figure in ${m[1]} instead of thousands`
  if ((m = h.match(/^other adjustment: (.+)$/))) return `the ${m[1]} figure`
  if ((m = h.match(/^total plus e-commerce, (.+)$/))) return `total plus e-commerce, both ${m[1]}`
  if ((m = h.match(/^(?:earlier|later) month: (\d{4}-\d{2})$/))) return `the ${monthName(m[1])} figure`
  if ((m = h.match(/^rounded figure printed in The Daily (\S+) \((.+)\)$/))) return `the rounded figure The Daily printed on ${m[1]}, ${m[2]}`
  if ((m = h.match(/^first-published figure in The Daily (\S+) \((.+)\), revised since$/))) return `the figure first published on ${m[1]}, ${m[2]}, since revised`
  if ((m = h.match(/^figure printed in The Daily (\S+) \((.+)\), revised since$/))) return `the figure The Daily printed on ${m[1]}, ${m[2]}, since revised`
  return h
}
