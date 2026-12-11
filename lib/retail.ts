// Domain logic behind the MCP tools. Reads only the bundled JSON the pipeline wrote;
// no database, no SQL from callers, no secrets. Every figure leaves with its unit,
// definition, release status and source coordinate, or not at all.
import subsetJson from '../data/statcan_subset.json' with { type: 'json' }
import contractJson from '../data/contract_docs.json' with { type: 'json' }
import printedJson from '../data/printed_figures.json' with { type: 'json' }
import { causePhrase, decide, grouped, money, moneyDiff, monthName, readingPrecision, type Candidate, type Chip, type Fit, type Scored } from './causes.js'

export { money, monthName }

export type Sales = 'Total retail sales' | 'Retail e-commerce sales'
export type Adjustment = 'Seasonally adjusted' | 'Unadjusted'
export type ReleaseStatus = 'provisional' | 'revised' | 'subject to revision'
export const RELEASE_STATUSES = ['provisional', 'revised', 'subject to revision'] as const

export interface Row {
  csv_line: number
  ref_date: string
  geo: string
  sales: Sales
  adjustment: Adjustment
  vector: string
  coordinate: string
  value: number
  status: string
  release_status: ReleaseStatus
}

/** A figure as The Daily prints it, keyed to its row (written by pipeline/figcheck/daily_refs.py). */
interface Printed {
  geo: string; sales: string; adjustment: string; ref_date: string; today_thousands: number
  release_date: string; url: string; kind: 'sentence' | 'indicator_box' | 'table1_cell'; id: string; label: string; text: string
  printed: number; printed_unit: string; shown: string; printed_thousands: number; half_unit_thousands: number
  flag: 'p' | 'r' | null; first_published: boolean
  /** Set by daily_refs.annotate: revised only when the table differs from the release's value by more than its half unit. */
  agrees_with_today: boolean; revision_thousands: number | null; revision_precision_thousands: number | null; precision_thousands: number
  note: string | null; explain: string; hypothesis: string; chip: 'match' | 'timing difference'
}

export interface DailyRef {
  release_date: string
  kind: 'sentence' | 'indicator_box' | 'table1_cell'
  id: string
  label: string
  text: string
  url: string
  printed: string
  note?: string
}

export const ROWS = subsetJson.rows as Row[]
export const SOURCE = subsetJson.source
export const DELTA_VERSION = subsetJson.delta_version
export const ATTRIBUTION: string = contractJson.source.attribution
export const TABLE = '20-10-0056-01'
export const GEOS: string[] = subsetJson.filter.geo
export const FIRST_MONTH = subsetJson.filter.ref_date[0]
export const LATEST_MONTH = subsetJson.filter.ref_date[1]
const PRINTED = printedJson.figures as Printed[]
export const PINNED_RELEASE: string = printedJson.pinned_release
export const NEXT_RELEASE = '2026-12-18'

const describe = (name: string) => contractJson.columns.find(c => c.name === name)!.description
export const DEFINITIONS = {
  unit: contractJson.units.value.meaning,
  sales: describe('sales'),
  adjustment: describe('adjustment'),
  release_status: describe('release_status'),
  quality: describe('status'),
}

// Other names a geography goes by: The Daily's abbreviation ("Que.", "B.C.") and the
// two-letter postal code ("QC", "BC"), so either works as well as the full name.
const ALIASES: Record<string, string[]> = {
  Canada: ['CA', 'CAN'], 'Newfoundland and Labrador': ['N.L.', 'NL'], 'Prince Edward Island': ['P.E.I.', 'PE'],
  'Nova Scotia': ['N.S.', 'NS'], 'New Brunswick': ['N.B.', 'NB'], Quebec: ['Que.', 'QC'], Ontario: ['Ont.', 'ON'],
  Manitoba: ['Man.', 'MB'], Saskatchewan: ['Sask.', 'SK'], Alberta: ['Alta.', 'AB'], 'British Columbia': ['B.C.', 'BC'],
  Yukon: ['Y.T.', 'YT'], 'Northwest Territories': ['N.W.T.', 'NT'], Nunavut: ['Nvt.', 'NU'],
}

export function shiftMonth(ym: string, back: number): string {
  const k = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 - back
  return `${String(Math.floor(k / 12)).padStart(4, '0')}-${String((k % 12) + 1).padStart(2, '0')}`
}

const moneyLong = (thousands: number) => `${money(thousands)} (${grouped(thousands)} thousand)`

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '')
export function resolveGeo(input: string): string | undefined {
  const n = norm(input)
  return GEOS.find(g => norm(g) === n || (ALIASES[g] ?? []).some(a => norm(a) === n))
}

const key = (r: { ref_date: string; geo: string; sales: string; adjustment: string }) =>
  `${r.ref_date}|${r.geo}|${r.sales}|${r.adjustment}`
const BY_KEY = new Map(ROWS.map(r => [key(r), r]))

export function findRow(geo: string, sales: Sales, adjustment: Adjustment, ref_date: string): Row | undefined {
  return BY_KEY.get(key({ ref_date, geo, sales, adjustment }))
}

const printedFor = (geo: string, sales: Sales, adjustment: Adjustment, ref_date: string) =>
  PRINTED.filter(p => p.geo === geo && p.sales === sales && p.adjustment === adjustment && p.ref_date === ref_date)

/** Where The Daily prints this figure: only places that print the number itself
 * (a sentence, an indicator box or a Table 1 cell), each with the value it prints. */
export function dailyRefs(geo: string, sales: Sales, adjustment: Adjustment, ref_date: string): DailyRef[] {
  return printedFor(geo, sales, adjustment, ref_date).map(p => ({
    release_date: p.release_date, kind: p.kind, id: p.id, label: p.label, text: p.text, url: p.url, printed: p.shown,
    ...(p.note ? { note: p.note } : {}),
  }))
}

/** A table value at the precision a printed figure uses. */
function roundedLike(p: Printed, thousands: number): string {
  return p.printed_unit === 'CAD billions' ? `$${(thousands / 1e6).toFixed(1)} billion` : `${Math.round(thousands / 1e3).toLocaleString('en-US')} million`
}

function dailyNote(r: Row, refs: DailyRef[]): string | null {
  if (refs.length) return null
  if (r.adjustment !== 'Seasonally adjusted')
    return 'No sentence quotes this figure: The Daily prints seasonally adjusted figures only ("All data in this release are seasonally adjusted ... unless otherwise noted").'
  return 'Neither release on file (2026-10-23, 2026-11-20) prints this figure; it is checked against the table alone.'
}

/** The first-published value, from the release that flagged the month p, known to the million.
 * A revision is claimed only when it is more than that half million; otherwise the two are
 * the same within rounding (daily_refs.annotate decides, once, for the page and the tools). */
function firstPublished(r: Row) {
  const all = printedFor(r.geo, r.sales, r.adjustment, r.ref_date)
  const cell = all.find(p => p.kind === 'table1_cell' && p.first_published && p.release_date !== PINNED_RELEASE)
  if (cell) {
    const rev = cell.revision_thousands
    const known = 'First-published values are known to the million, so they are good to $0.5 million either way.'
    return {
      first_published: { release: cell.release_date, column: cell.id.split(', ').slice(2).join(', '), millions: cell.printed,
        revised: rev !== null, revision_millions: rev === null ? null : rev / 1000, note: known },
      first_published_note: `First published ${cell.release_date} as ${cell.shown} (Table 1, flagged p); ` + (rev === null
        ? `the same within rounding in the ${PINNED_RELEASE} table (${grouped(r.value)} thousand): a revision under $0.5 million either way would not show.`
        : `revised since by ${rev >= 0 ? '+' : '-'}${money(rev)} (${grouped(r.value)} minus ${grouped(cell.printed_thousands)} thousand), give or take $0.5 million.`),
    }
  }
  let note: string
  const earlier = all.find(p => p.first_published && p.release_date !== PINNED_RELEASE)
  const revisedCol = all.find(p => p.kind === 'table1_cell' && p.flag === 'r' && p.release_date !== PINNED_RELEASE)
  if (r.adjustment !== 'Seasonally adjusted') note = 'The Daily prints seasonally adjusted figures only, so no first-published unadjusted value is on file.'
  else if (r.ref_date === LATEST_MONTH) note = `This is the first-published value: ${monthName(r.ref_date)} is the latest month, first published ${PINNED_RELEASE} and flagged p (preliminary). Status as of the ${PINNED_RELEASE} release; next release scheduled ${NEXT_RELEASE}, which is expected to revise it.`
  else if (earlier) note = `First published ${earlier.release_date} only as "${earlier.shown}" (The Daily prints this series in billions), so the exact first value is unknown. ` +
    (earlier.revision_thousands === null
      ? `The ${PINNED_RELEASE} table agrees at that precision (${roundedLike(earlier, r.value)}).`
      : `The ${PINNED_RELEASE} table has ${roundedLike(earlier, r.value)} at that precision, so it was revised since by ${earlier.revision_thousands >= 0 ? '+' : '-'}${money(earlier.revision_thousands)} (${grouped(r.value)} minus ${grouped(earlier.printed_thousands)} thousand), give or take ${money(earlier.half_unit_thousands)}.`)
  else if (revisedCol) note = `The ${revisedCol.release_date} release already flags ${monthName(r.ref_date)} r (revised), so its value there is not the first-published one, and the release that first published it is not on file.`
  else note = 'No first-published value on file: this demo keeps only the 2026-10-23 and 2026-11-20 releases.'
  return { first_published: null, first_published_note: note }
}

const QUALITY: Record<string, string> = { A: 'excellent', B: 'very good', C: 'good', D: 'acceptable', E: 'use with caution' }

export class FigureError extends Error {}

export interface FigureQuery { geo: string; sales: Sales; adjustment: Adjustment; month: string }

function lookup(q: FigureQuery): Row {
  const geo = resolveGeo(q.geo)
  if (!geo) throw new FigureError(`Unknown geography "${q.geo}". Use one of: ${GEOS.join(', ')}.`)
  if (q.sales === 'Retail e-commerce sales' && geo !== 'Canada')
    throw new FigureError(`Statistics Canada publishes retail e-commerce sales for Canada only, not ${geo}.`)
  if (!/^\d{4}-\d{2}$/.test(q.month)) throw new FigureError(`Month must be YYYY-MM, got "${q.month}".`)
  if (!/-(0[1-9]|1[0-2])$/.test(q.month)) throw new FigureError(`${q.month} is not a real month: the month part runs from 01 to 12.`)
  if (q.month < FIRST_MONTH || q.month > LATEST_MONTH)
    throw new FigureError(`This subset covers ${FIRST_MONTH} to ${LATEST_MONTH}. ${q.month} is outside it` +
      (q.month > LATEST_MONTH ? `; it has not been published in the release this demo is pinned to (${PINNED_RELEASE}).` : '.'))
  const row = findRow(geo, q.sales, q.adjustment, q.month)
  if (!row) throw new FigureError(`No row for ${geo}, ${q.sales}, ${q.adjustment}, ${q.month}.`)
  return row
}

export function getRetailFigure(q: FigureQuery) {
  const r = lookup(q)
  const daily = dailyRefs(r.geo, r.sales, r.adjustment, r.ref_date)
  return {
    geo: r.geo,
    sales: r.sales,
    adjustment: r.adjustment,
    month: r.ref_date,
    value: r.value,
    unit: 'CAD thousands' as const,
    display: money(r.value),
    definition: `${DEFINITIONS.unit} ${DEFINITIONS.sales} ${DEFINITIONS.adjustment}`,
    release_status: r.release_status,
    release_status_meaning: DEFINITIONS.release_status,
    quality: `${r.status} (${QUALITY[r.status] ?? 'see StatCan symbol legend'})`,
    source: {
      table: TABLE,
      vector: r.vector,
      coordinate: r.coordinate,
      csv_file: '20100056.csv',
      csv_line: r.csv_line,
      delta_version: DELTA_VERSION,
      retrieved_utc: SOURCE.retrieved_utc,
      as_released: PINNED_RELEASE,
    },
    ...firstPublished(r),
    daily,
    daily_note: dailyNote(r, daily),
    attribution: ATTRIBUTION,
  }
}

export type { Chip, Fit }

const OTHER_ADJ: Record<Adjustment, Adjustment> = { 'Seasonally adjusted': 'Unadjusted', Unadjusted: 'Seasonally adjusted' }
const line = (r: Row) => `CSV line ${r.csv_line}`

/** The candidate table for a value that claims a coordinate: every known cause with the value
 * it would produce in exact thousands and the precision it is known to, in table order. The
 * same rows as pipeline/figcheck/reconcile.py level_sql (a test checks it for every workbook cell):
 * the trusted figure, the other adjustment, total plus e-commerce, months up to 3 either way,
 * every figure The Daily printed for it, and the number read as dollars, millions or billions. */
export function candidates(geo: string, sales: Sales, adjustment: Adjustment, month: string, value: number, lookback = 3): Candidate[] {
  const out: Candidate[] = []
  const at = (s: Sales, a: Adjustment, m: string) => findRow(geo, s, a, m)
  const table = (hypothesis: string, chip: Candidate['chip'], r: Row) =>
    out.push({ hypothesis, chip, expected: r.value, precision: 0, reads_input_as: 'thousands', source: line(r), csv_lines: [r.csv_line] })
  const same = at(sales, adjustment, month)
  if (same) table('same coordinate', 'match', same)
  const other = at(sales, OTHER_ADJ[adjustment], month)
  if (other) table(`other adjustment: ${other.adjustment.toLowerCase()}`, 'definition difference', other)
  if (sales === 'Total retail sales')
    for (const adj of ['Seasonally adjusted', 'Unadjusted'] as Adjustment[]) {
      const t = at('Total retail sales', adj, month)
      const e = at('Retail e-commerce sales', adj, month)
      if (t && e) out.push({ hypothesis: `total plus e-commerce, ${adj.toLowerCase()}`, chip: 'definition difference', expected: t.value + e.value,
        precision: 0, reads_input_as: 'thousands', source: `CSV lines ${t.csv_line} + ${e.csv_line}`, csv_lines: [t.csv_line, e.csv_line] })
    }
  for (let b = lookback; b >= 1; b--) { const r = at(sales, adjustment, shiftMonth(month, b)); if (r) table(`earlier month: ${r.ref_date}`, 'timing difference', r) }
  for (let b = 1; b <= lookback; b++) { const r = at(sales, adjustment, shiftMonth(month, -b)); if (r) table(`later month: ${r.ref_date}`, 'timing difference', r) }
  const printed = new Map<string, { p: Printed; labels: string[] }>()
  for (const p of printedFor(geo, sales, adjustment, month)) {
    const seen = printed.get(p.hypothesis)
    if (seen) seen.labels.push(p.label)
    else printed.set(p.hypothesis, { p, labels: [p.label] })
  }
  for (const [hypothesis, { p, labels }] of [...printed].sort(([a], [b]) => (a < b ? -1 : 1)))
    out.push({ hypothesis, chip: p.chip, expected: p.printed_thousands, precision: p.precision_thousands, reads_input_as: 'thousands',
      source: labels.sort().join('; '), csv_lines: [] })
  if (same) {
    out.push({ hypothesis: 'dollars, not thousands', chip: 'unit error', expected: same.value, precision: 0, reads_input_as: 'dollars', source: line(same), csv_lines: [same.csv_line] })
    for (const unit of ['millions', 'billions'] as const)
      out.push({ hypothesis: `${unit}, not thousands`, chip: 'unit error', expected: same.value, precision: readingPrecision(value, unit),
        reads_input_as: unit, source: line(same), csv_lines: [same.csv_line] })
  }
  return out
}

export interface DifferenceQuery extends FigureQuery { value: number; tolerance_thousands?: number }

/** Why does a number someone quotes differ from the trusted figure? One candidate table, one
 * rule (decide in causes.ts): a cause fits when the number is within its precision plus the
 * tolerance; exact beats within precision beats within tolerance; then the smallest difference. */
export function explainDifference(q: DifferenceQuery) {
  const trusted = lookup(q)
  const tol = q.tolerance_thousands ?? 0
  const cands = candidates(trusted.geo, trusted.sales, trusted.adjustment, trusted.ref_date, q.value)
  const { scored, fits, hit, ties } = decide(q.value, cands, tol)
  const printed = new Map(printedFor(trusted.geo, trusted.sales, trusted.adjustment, trusted.ref_date).map(p => [p.hypothesis, p]))
  const p = hit && printed.get(hit.hypothesis)
  return {
    claimed: { geo: trusted.geo, sales: trusted.sales, adjustment: trusted.adjustment, month: trusted.ref_date, value: q.value, unit: 'CAD thousands' as const },
    trusted: getRetailFigure(q),
    difference_thousands: q.value - trusted.value,
    chip: (hit?.chip ?? 'unexplained') as Chip,
    explained_by: hit?.hypothesis ?? null,
    fit: hit?.fit ?? null,
    precision_thousands: hit?.precision ?? null,
    caveat: hit ? caveat(hit, p, tol) : null,
    ties: ties.map(t => t.hypothesis),
    also_fit: fits.filter(c => c !== hit && !ties.includes(c)).map(c => c.hypothesis),
    sentence: hit ? sentence(trusted, q.value, hit, p, ties, fits.length - 1 - ties.length, tol) : unexplained(trusted, q.value),
    candidates: scored.map(c => ({ ...c, fit: c.fit })),
    tolerance_thousands: tol,
  }
}

/** What the answer rests on, when it is not an exact copy of an exact table value. */
function caveat(hit: Scored, p: Printed | undefined, tol: number): string | null {
  if (hit.fit === 'within tolerance')
    return `Fits only inside your tolerance of ${moneyDiff(tol)}: it is ${moneyDiff(hit.difference)} from the value this cause gives.`
  if (p) return p.revision_thousands === null
    ? `The Daily rounds this figure to ${p.shown}, good to ${money(p.half_unit_thousands)} either way.`
    : `The first value is known to ${money(p.revision_precision_thousands!)} either way, so the revision is good to that.`
  if (hit.fit === 'within precision')
    return `Read in ${hit.reads_input_as}, the number is good to ${money(hit.precision)} either way at the digits written.`
  return null
}

function unexplained(t: Row, value: number): string {
  return `Differs from Statistics Canada by ${moneyDiff(value - t.value)} (${grouped(value)} against ${grouped(t.value)} thousand) and no known cause fits. Ask the sheet's owner where it came from.`
}

function sentence(t: Row, value: number, hit: Scored, p: Printed | undefined, ties: Scored[], others: number, tol: number): string {
  // The same figure printed twice is not a second cause; a tie with another chip is.
  const tie = ties.filter(x => x.chip !== hit.chip).map(x => ` It fits ${causePhrase(x.hypothesis)} equally well, so the cause is not settled.`).join('')
  if (hit.fit === 'within tolerance') {
    const same = hit.hypothesis === 'same coordinate'
    return `Not an exact match: it is ${moneyDiff(hit.difference)} from ${causePhrase(hit.hypothesis)}` +
      `${same ? `, ${moneyLong(t.value)}` : ` (${grouped(hit.expected)} thousand)`}, inside your tolerance of ${moneyDiff(tol)}.` +
      (others > 0 ? ` ${others} other cause${others > 1 ? 's are' : ' is'} also inside that tolerance, so it does not settle the cause.` : '') +
      tie + (same ? '' : ` Statistics Canada's figure is ${moneyLong(t.value)}.`)
  }
  const h = hit.hypothesis
  if (p) return `${p.explain} ${p.revision_thousands === null ? 'The exact value is' : 'Use'} ${moneyLong(t.value)}.${tie}`
  if (h === 'same coordinate') return `Matches Statistics Canada exactly.${tie}`
  if (h.startsWith('other adjustment'))
    return (t.adjustment === 'Seasonally adjusted'
      ? `This is the unadjusted figure, but it claims to be seasonally adjusted. Use the seasonally adjusted value, ${moneyLong(t.value)}.`
      : `This is the seasonally adjusted figure, but it claims to be unadjusted. Use the unadjusted value, ${moneyLong(t.value)}.`) + tie
  if (h.startsWith('total plus e-commerce')) {
    const extra = h.endsWith('unadjusted') && t.adjustment !== 'Unadjusted' ? ' It also mixes in unadjusted figures.' : ''
    return `E-commerce is already inside total retail sales; this number adds it a second time.${extra} Use ${moneyLong(t.value)}.${tie}`
  }
  if (h.startsWith('earlier month') || h.startsWith('later month'))
    return `This is ${t.geo}'s ${monthName(h.split(': ')[1])} figure under the ${monthName(t.ref_date)} label. Update it to ${moneyLong(t.value)}.${tie}`
  if (h === 'dollars, not thousands') return `This number is in dollars, not thousands. Divide by 1,000 to get ${moneyLong(t.value)}.${tie}`
  return `This is Statistics Canada's figure written in ${hit.reads_input_as} (${value}), not thousands. At the digits written it agrees, ` +
    `good to ${money(hit.precision)} either way. In thousands it is ${grouped(t.value)}.${tie}`
}

/** What the data covers, for the server instructions and error messages. */
export const COVERAGE = `Statistics Canada table ${TABLE} (monthly retail trade sales), retail trade [44-45], ` +
  `${FIRST_MONTH} to ${LATEST_MONTH}, as released ${PINNED_RELEASE} and retrieved ${SOURCE.retrieved_utc.slice(0, 10)}. ` +
  `Geographies: ${GEOS.join(', ')}. Sales: total retail sales (every geography) and retail e-commerce sales (Canada only). ` +
  `Both seasonally adjusted and unadjusted. ${LATEST_MONTH} is provisional (flagged p) as of the ${PINNED_RELEASE} release; ` +
  `next release scheduled ${NEXT_RELEASE}, which is expected to revise it. No month is final.`
