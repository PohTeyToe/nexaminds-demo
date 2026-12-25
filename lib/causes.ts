// The cause engine's rule and words, shared by the MCP tools and the page. No data
// imports, so the page can use it without bundling the table. The pipeline's
// reconciler (pipeline/figcheck/reconcile.py) applies the same rule to the same
// candidate table; tests/retail.test.ts checks both agree on every workbook cell.

import { abs, add, cmp, dec, grouped, isZero, plain, round, shift, sub, type Dec, type Num } from './exact.js'

export { grouped }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December']

/** "2026-08" -> "August 2026". */
export const monthName = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`

export type Chip = 'match' | 'definition difference' | 'timing difference' | 'unit error' | 'rounded publication' | 'unexplained'
export type Fit = 'exact' | 'within precision' | 'within tolerance' | 'published only'

/** How the quoted number is read before it is compared: as declared (thousands), or as
 * dollars, millions or billions written where thousands were declared. */
export type Reading = 'thousands' | 'dollars' | 'millions' | 'billions'

/** One possible explanation of a quoted number. */
export interface Candidate {
  publicationHalfUnit?: number
  hypothesis: string
  chip: Exclude<Chip, 'unexplained'>
  /** The value this cause would produce, in exact CAD thousands. */
  expected: Dec
  /** How far the quoted number may be from `expected` and still be this cause, in thousands:
   * 0 for exact table values, half a unit of the last printed digit for a rounded figure. */
  precision: Dec
  reads_input_as: Reading
  /** Where the value comes from: a CSV line or The Daily. */
  source: string
  csv_lines: number[]
}

export type Scored = Candidate & { difference: Dec; fit: Fit | null }

/** Decimals written: "75.3" -> 1, 75311.00001 -> 5, "75311.000" -> 3. Mirrors decimals() in exact.py. */
export const decimals = (v: Num) => dec(v).scale

const SHIFT: Record<Reading, number> = { thousands: 0, dollars: -3, millions: 3, billions: 6 }

/** The quoted number in thousands under a reading, exactly. */
export const read = (v: Num, r: Reading) => shift(v, SHIFT[r])

/** Half a unit of the last digit written, in thousands, when the number is read in a coarser
 * unit: 75.3 read as billions is good to 50,000 thousand either way, 75311.00001 read as
 * millions to 0.005 thousand. Mirrors reading_precision() in reconcile.py. */
export const readingPrecision = (v: Num, r: 'millions' | 'billions') => shift({ n: 5n, scale: decimals(v) + 1 }, SHIFT[r])

/** How a candidate fits: exactly (no precision, no tolerance needed), within the precision
 * it is known to, within the caller's tolerance on top, or not at all. Exact comparisons. */
export function fit(difference: Num, precision: Num, tolerance: Num): Fit | null {
  if (isZero(difference) && isZero(precision)) return 'exact'
  if (cmp(difference, precision) <= 0) return 'within precision'
  if (cmp(difference, add(precision, tolerance)) <= 0) return 'within tolerance'
  return null
}

const FITS: Fit[] = ['exact', 'within precision', 'published only', 'within tolerance']

/** Compare exact decimals. The writer's last digit controls rounding. A release can
 * explain a printed amount but cannot supply extra tolerance. A zero reads the same
 * in every unit, so it is never evidence of a unit error: those readings are left out.
 * Among equally good fits, prefer the smallest difference and keep all ties in table order. */
export function decide(value: Num, cands: Candidate[], tolerance: Num, rounding: Num = 0) {
  const official = cands.find(c => c.hypothesis === 'same coordinate')
  const gap = official && abs(sub(value, official.expected))
  // The release explains an otherwise unmatched copy. Only the precision
  // of the amount entered can establish agreement with the table.
  const copied = gap && cmp(gap, rounding) > 0 && cands.some(c =>
    c.chip === 'match' && c.publicationHalfUnit !== undefined && cmp(value, c.expected) === 0)
  const readings = isZero(value) ? cands.filter(c => c.reads_input_as === 'thousands') : cands
  const scored: Scored[] = readings.map(c => {
    const difference = abs(sub(read(value, c.reads_input_as), c.expected))
    if (c.publicationHalfUnit !== undefined) {
      const current = c.chip === 'match'
      if (isZero(difference) && (!current || copied))
        return { ...c, chip: current ? 'rounded publication' : c.chip, difference, fit: 'published only' }
      return { ...c, difference, fit: null }
    }
    if (c === official && !isZero(difference)) {
      if (copied) return { ...c, difference, fit: null }
      if (cmp(difference, rounding) <= 0)
        return { ...c, difference, precision: dec(rounding), fit: 'within precision' }
    }
    return { ...c, difference, fit: fit(difference, c.precision, tolerance) }
  })
  const fits = scored.filter(c => c.fit)
  const rank = (c: Scored) => FITS.indexOf(c.fit!)
  const best = fits.reduce<Scored | undefined>((b, c) =>
    !b || rank(c) < rank(b) || (rank(c) === rank(b) && cmp(c.difference, b.difference) < 0) ? c : b, undefined)
  const ties = best ? fits.filter(c => c.fit === best.fit && cmp(c.difference, best.difference) === 0) : []
  return { scored, fits, hit: ties[0], ties: ties.slice(1) }
}

/** 75311406 (thousands) -> "$75.3 billion"; 147475 -> "$147.5 million". For levels, not differences. */
export function money(thousands: Num): string {
  const k = abs(thousands)
  return cmp(k, 1_000_000) >= 0 ? `$${plain(round(shift(k, -6), 1))} billion` : `$${plain(round(shift(k, -3), 1))} million`
}

/** A difference said exactly, never "$0" unless it is zero: 0.1 -> "$100"; 0.0078125 -> "$7.8125";
 * 0.000004 -> "less than $0.01"; 147475 -> "$147.5 million (147,475 thousand)". Mirrors money_diff in daily_refs.py. */
export function moneyDiff(thousands: Num): string {
  const k = abs(thousands), dollars = shift(k, 3)
  if (isZero(dollars)) return '$0'
  if (cmp(dollars, '0.01') < 0) return 'less than $0.01'
  if (cmp(dollars, 1_000_000) < 0) return `$${grouped(dollars)}`
  return `${money(k)} (${grouped(k)} thousand)`
}

/** Show an unexplained dollar gap relative to the official figure. Round only
 * the percentage, to the nearest hundredth. A zero baseline has no percentage. */
export function gapSummary(value: Num, official: Num, scale = 3): string {
  const delta = sub(value, official)
  const amount = grouped(shift(abs(delta), scale)).replace(/\.0+$/, '')
  const direction = delta.n < 0n ? 'too low' : 'too high'
  const base = abs(official)
  if (isZero(base)) return `$${amount} ${direction}. The official figure is zero.`
  const numerator = abs(delta).n * 10n ** BigInt(base.scale + 4)
  const denominator = base.n * 10n ** BigInt(delta.scale)
  const hundredths = (numerator + denominator / 2n) / denominator
  const percent = hundredths ? grouped({ n: hundredths, scale: 2 }) + '%' : 'under 0.01%'
  return `$${amount} (${percent}) ${direction}.`
}

/** How far either way a value is good to. The level format when it says the amount exactly
 * (500 -> "$0.5 million", 50000 -> "$50.0 million"), else the dollars (0.5 -> "$500",
 * 50 -> "$50,000", 0.005 -> "$5"). Mirrors money_precision in daily_refs.py. */
export function moneyPrecision(thousands: Num): string {
  const k = abs(thousands), unit = cmp(k, 1_000_000) >= 0 ? -6 : -3
  const exactAtOneDecimal = cmp(k, 100) >= 0 && cmp(round(shift(k, unit), 1), shift(k, unit)) === 0
  return exactAtOneDecimal ? money(k) : `$${grouped(shift(k, 3))}`
}

/** A cause in plain words: "total plus e-commerce, seasonally adjusted" -> "total plus e-commerce, both seasonally adjusted". */
export function causePhrase(hypothesis: string): string {
  const h = hypothesis
  let m: RegExpMatchArray | null
  if (h.startsWith('other row: ')) return h.slice('other row: '.length)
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

/** The coordinate a quoted number claims. */
export interface Claim { geo: string; adjustment: string; ref_date: string }

const moneyLong = (thousands: Num) => `${money(thousands)} (${grouped(thousands)} thousand)`

/** One sentence a business user can act on, from the claim, the fit and the cause alone.
 * `explain` is what daily_refs.annotate wrote for a printed figure. `others` counts the
 * other causes that fit, ties aside. Mirrors sentence() in pipeline/figcheck/reconcile.py,
 * and tests/parity_cases.json holds both to the same words. */
export function sentence(c: Claim, value: Num, trusted: Num, hit: Scored | undefined, ties: Scored[], others: number,
  tolerance: Num, explain?: string): string {
  if (!hit) return `Differs from Statistics Canada by ${moneyDiff(sub(value, trusted))}: ${grouped(value)} against ` +
    `${grouped(trusted)} thousand. No known cause fits; ask the sheet's owner where it came from.`
  // The same figure printed twice is not a second cause; a tie with another chip is.
  const tie = ties.filter(x => x.chip !== hit.chip).map(x => ` It fits ${causePhrase(x.hypothesis)} equally well, so the cause is not settled.`).join('')
  const h = hit.hypothesis
  if (hit.chip === 'rounded publication') {
    const dollars = grouped(shift(abs(sub(value, trusted)), 3)).replace(/\.0+$/, '')
    return `This equals the rounded published figure. It differs from the official amount of ${grouped(trusted)} CAD thousands by $${dollars}.`
  }
  if (h.startsWith('other row: ')) {
    const rows = [hit, ...ties].map(t => causePhrase(t.hypothesis))
    return `This is ${rows.join(' or ')}. The selected figure is ${grouped(trusted)} CAD thousands.`
  }
  if (hit.fit === 'within tolerance') {
    const same = h === 'same coordinate'
    return `Not an exact match: it is ${moneyDiff(hit.difference)} from ${causePhrase(h)}` +
      `${same ? `, ${moneyLong(trusted)}` : ` (${grouped(hit.expected)} thousand)`}, inside your tolerance of ${moneyDiff(tolerance)}.` +
      (others > 0 ? ` ${others} other cause${others > 1 ? 's are' : ' is'} also inside that tolerance, so it does not settle the cause.` : '') +
      tie + (same ? '' : ` Statistics Canada's figure is ${moneyLong(trusted)}.`)
  }
  if (explain) return `${explain} ${hit.chip === 'match' ? 'The exact value is' : 'Use'} ${moneyLong(trusted)}.${tie}`
  if (h === 'same coordinate' && hit.fit === 'within precision')
    return `The official figure, ${grouped(trusted)} CAD thousands, agrees at the precision you wrote.`
  if (h === 'same coordinate') return `Matches Statistics Canada exactly.${tie}`
  if (h.startsWith('other adjustment')) {
    const [is, claims] = c.adjustment === 'Seasonally adjusted' ? ['unadjusted', 'seasonally adjusted'] : ['seasonally adjusted', 'unadjusted']
    return `This is the ${is} figure, but it claims to be ${claims}. Use the ${claims} value, ${moneyLong(trusted)}.${tie}`
  }
  if (h.startsWith('total plus e-commerce')) {
    const extra = h.endsWith('unadjusted') && c.adjustment !== 'Unadjusted' ? ' It also mixes in unadjusted figures.' : ''
    return `E-commerce is already inside total retail sales; this number adds it a second time.${extra} Use ${moneyLong(trusted)}.${tie}`
  }
  if (h.startsWith('earlier month') || h.startsWith('later month'))
    return `This is ${c.geo}'s ${monthName(h.split(': ')[1])} figure under the ${monthName(c.ref_date)} label. Update it to ${moneyLong(trusted)}.${tie}`
  if (h === 'dollars, not thousands') return `This number is in dollars, not thousands. Divide by 1,000 to get ${moneyLong(trusted)}.${tie}`
  return `This is Statistics Canada's figure written in ${hit.reads_input_as} (${plain(value)}), not thousands. At the digits written it agrees, ` +
    `good to ${moneyPrecision(hit.precision)} either way. In thousands it is ${grouped(trusted)}.${tie}`
}
