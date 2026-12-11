// Domain logic behind the MCP tools. Reads only the bundled JSON the pipeline wrote;
// no database, no SQL from callers, no secrets. Every figure leaves with its unit,
// definition, release status and source coordinate, or not at all.
import subsetJson from '../data/statcan_subset.json' with { type: 'json' }
import contractJson from '../data/contract_docs.json' with { type: 'json' }
import printedJson from '../data/printed_figures.json' with { type: 'json' }
import { causePhrase, monthName } from './causes.js'

export { monthName }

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
  flag: 'p' | 'r' | null; first_published: boolean; agrees_with_today: boolean; note: string | null
  hypothesis: string; chip: 'match' | 'timing difference'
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

/** 75311406 (thousands) -> "$75.3 billion". */
export function money(thousands: number): string {
  const k = Math.round(thousands)
  return Math.abs(k) >= 1_000_000 ? `$${(k / 1e6).toFixed(1)} billion` : `$${(k / 1e3).toFixed(1)} million`
}
const grouped = (n: number) => Math.round(n).toLocaleString('en-US')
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

/** August as first published, from the release that flagged it p (its new month), known to the million. */
function firstPublished(r: Row) {
  const all = printedFor(r.geo, r.sales, r.adjustment, r.ref_date)
  const cell = all.find(p => p.kind === 'table1_cell' && p.first_published && p.release_date !== PINNED_RELEASE)
  if (cell) {
    const rev = Math.round((r.value - cell.printed_thousands)) / 1000
    return {
      first_published: { release: cell.release_date, column: cell.id.split(', ').slice(2).join(', '), millions: cell.printed, revision_millions: rev,
        note: 'First-published values are known to the million, so the revision is accurate to about half a million.' },
      first_published_note: `First published ${cell.release_date} as ${cell.shown} (Table 1, flagged p); revised since by ${rev >= 0 ? '+' : ''}${rev.toFixed(1)} million.`,
    }
  }
  let note: string
  const earlier = all.find(p => p.first_published && p.release_date !== PINNED_RELEASE)
  const revisedCol = all.find(p => p.kind === 'table1_cell' && p.flag === 'r' && p.release_date !== PINNED_RELEASE)
  if (r.adjustment !== 'Seasonally adjusted') note = 'The Daily prints seasonally adjusted figures only, so no first-published unadjusted value is on file.'
  else if (r.ref_date === LATEST_MONTH) note = `This is the first-published value: ${monthName(r.ref_date)} is the latest month, first published ${PINNED_RELEASE} and flagged p (preliminary). Status as of the ${PINNED_RELEASE} release; next release scheduled ${NEXT_RELEASE}.`
  else if (earlier) note = `First published ${earlier.release_date} only as "${earlier.shown}" (The Daily prints this series in billions), so the exact first value is unknown. The ${PINNED_RELEASE} table has it as ${roundedLike(earlier, r.value)} at that precision.`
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

export type Chip = 'match' | 'definition difference' | 'timing difference' | 'unit error' | 'unexplained'

interface Candidate { hypothesis: string; chip: Exclude<Chip, 'unexplained'>; expected: number; csv_lines: number[]; printed?: Printed }

/** Candidate explanations for a value that claims a coordinate. Same list and order as
 * pipeline/figcheck/reconcile.py level_sql: same coordinate, the other adjustment,
 * total plus e-commerce, an earlier or later month (up to 3 either way), the figure as
 * The Daily printed it (rounded, or first published before a revision), dollars entered as thousands. */
export function candidates(geo: string, sales: Sales, adjustment: Adjustment, month: string, lookback = 3): Candidate[] {
  const out: Candidate[] = []
  const same = findRow(geo, sales, adjustment, month)
  if (same) out.push({ hypothesis: 'same coordinate', chip: 'match', expected: same.value, csv_lines: [same.csv_line] })
  const otherAdj: Adjustment = adjustment === 'Seasonally adjusted' ? 'Unadjusted' : 'Seasonally adjusted'
  const other = findRow(geo, sales, otherAdj, month)
  if (other) out.push({ hypothesis: `other adjustment: ${otherAdj.toLowerCase()}`, chip: 'definition difference', expected: other.value, csv_lines: [other.csv_line] })
  if (sales === 'Total retail sales') {
    for (const adj of ['Seasonally adjusted', 'Unadjusted'] as Adjustment[]) {
      const t = findRow(geo, 'Total retail sales', adj, month)
      const e = findRow(geo, 'Retail e-commerce sales', adj, month)
      if (t && e) out.push({ hypothesis: `total plus e-commerce, ${adj.toLowerCase()}`, chip: 'definition difference', expected: t.value + e.value, csv_lines: [t.csv_line, e.csv_line] })
    }
  }
  for (let b = -lookback; b <= lookback; b++) {
    const r = b === 0 ? undefined : findRow(geo, sales, adjustment, shiftMonth(month, b))
    if (r) out.push({ hypothesis: `${b > 0 ? 'earlier' : 'later'} month: ${r.ref_date}`, chip: 'timing difference', expected: r.value, csv_lines: [r.csv_line] })
  }
  const seen = new Set<string>()
  for (const p of printedFor(geo, sales, adjustment, month)) {
    if (seen.has(p.hypothesis)) continue
    seen.add(p.hypothesis)
    out.push({ hypothesis: p.hypothesis, chip: p.chip, expected: p.printed_thousands, csv_lines: [], printed: p })
  }
  if (same) out.push({ hypothesis: 'dollars, not thousands', chip: 'unit error', expected: same.value * 1000, csv_lines: [same.csv_line] })
  return out
}

const PRIORITY: Record<string, number> = { match: 0, 'definition difference': 1, 'timing difference': 2, 'unit error': 3 }

export interface DifferenceQuery extends FigureQuery { value: number; tolerance_thousands?: number }

type Scored = Candidate & { difference: number }

/** Why does a number someone quotes differ from the trusted figure? Plain code tries each
 * known cause in a fixed order. A cause that fits exactly always wins. Only when none does
 * is the stated tolerance used, and then the answer says it is not exact. A figure The Daily
 * printed stands for anything within half its last digit, so within a tolerance it only
 * counts when the value is inside that half unit. */
export function explainDifference(q: DifferenceQuery) {
  const trusted = lookup(q)
  const tol = q.tolerance_thousands ?? 0
  const cands: Scored[] = candidates(trusted.geo, trusted.sales, trusted.adjustment, trusted.ref_date)
    .map(c => ({ ...c, difference: Math.abs(q.value - c.expected) }))
  const rank = (a: Scored, b: Scored) => PRIORITY[a.chip] - PRIORITY[b.chip] || a.difference - b.difference
  const exact = cands.filter(c => c.difference === 0).sort(rank)
  const near = exact.length ? [] : cands
    .filter(c => c.difference <= tol && (!c.printed || c.difference <= c.printed.half_unit_thousands))
    .sort(rank)
  const hit: Scored | undefined = exact[0] ?? near[0]
  const chip: Chip = hit ? hit.chip : 'unexplained'
  return {
    claimed: { geo: trusted.geo, sales: trusted.sales, adjustment: trusted.adjustment, month: trusted.ref_date, value: q.value, unit: 'CAD thousands' as const },
    trusted: getRetailFigure(q),
    difference_thousands: q.value - trusted.value,
    chip,
    explained_by: hit?.hypothesis ?? null,
    exact: exact.length > 0,
    sentence: exact.length || !hit ? plainSentence(trusted, q.value, hit) : toleranceSentence(trusted, hit, tol, near.length - 1),
    candidates: cands.sort((a, b) => a.difference - b.difference).map(({ printed: _, ...c }) => c),
    tolerance_thousands: tol,
  }
}

function toleranceSentence(t: Row, hit: Scored, tol: number, others: number): string {
  const same = hit.hypothesis === 'same coordinate'
  return `Not an exact match: it is ${moneyShort(hit.difference)} from ${causePhrase(hit.hypothesis)}` +
    `${same ? `, ${moneyLong(t.value)}` : ` (${grouped(hit.expected)} thousand)`}, inside your tolerance of ${moneyShort(tol)}.` +
    (others > 0 ? ` ${others} other cause${others > 1 ? 's are' : ' is'} also inside that tolerance, so it does not settle the cause.` : '') +
    (same ? '' : ` Statistics Canada's figure is ${moneyLong(t.value)}.`)
}

function plainSentence(t: Row, value: number, hit: Candidate | undefined): string {
  if (!hit) return `Differs from Statistics Canada by ${moneyLong(Math.abs(value - t.value))} and no known cause fits. Ask the sheet's owner where it came from.`
  const h = hit.hypothesis
  const p = hit.printed
  if (p && p.agrees_with_today && Math.abs(value - p.printed_thousands) <= p.half_unit_thousands)
    return `This is the rounded figure The Daily printed on ${p.release_date} (${p.shown}), good to ${moneyHalf(p)} either way. It agrees at that precision; the exact value is ${moneyLong(t.value)}.`
  if (p) {
    const rev = t.value - p.printed_thousands
    return `This is ${monthName(t.ref_date)} as ${p.first_published ? 'first published' : 'printed'} on ${p.release_date} (${p.shown}). ` +
      `It was revised since by ${rev >= 0 ? '+' : '-'}${moneyShort(Math.abs(rev))} (give or take ${moneyHalf(p)}): use ${moneyLong(t.value)}.`
  }
  if (hit.chip === 'match') return 'Matches Statistics Canada exactly.'
  if (h.startsWith('other adjustment'))
    return t.adjustment === 'Seasonally adjusted'
      ? `This is the unadjusted figure, but it claims to be seasonally adjusted. Use the seasonally adjusted value, ${moneyLong(t.value)}.`
      : `This is the seasonally adjusted figure, but it claims to be unadjusted. Use the unadjusted value, ${moneyLong(t.value)}.`
  if (h.startsWith('total plus e-commerce')) {
    const extra = h.endsWith('unadjusted') && t.adjustment !== 'Unadjusted' ? ' It also mixes in unadjusted figures.' : ''
    return `E-commerce is already inside total retail sales; this number adds it a second time.${extra} Use ${moneyLong(t.value)}.`
  }
  if (h.startsWith('earlier month') || h.startsWith('later month'))
    return `This is ${t.geo}'s ${monthName(h.split(': ')[1])} figure under a ${monthName(t.ref_date)} label. Update it to ${moneyLong(t.value)}.`
  return `This number is in dollars, not thousands. Divide by 1,000 to get ${moneyLong(t.value)}.`
}

/** 4 -> "$4 thousand"; 147475 -> "$147.5 million"; 1234567 -> "$1.2 billion". */
const moneyShort = (thousands: number) => (Math.abs(thousands) < 1000 ? `$${grouped(thousands)} thousand` : money(thousands))
const moneyHalf = (p: Printed) => money(p.half_unit_thousands)

/** What the data covers, for the server instructions and error messages. */
export const COVERAGE = `Statistics Canada table ${TABLE} (monthly retail trade sales), retail trade [44-45], ` +
  `${FIRST_MONTH} to ${LATEST_MONTH}, as released ${PINNED_RELEASE} and retrieved ${SOURCE.retrieved_utc.slice(0, 10)}. ` +
  `Geographies: ${GEOS.join(', ')}. Sales: total retail sales (every geography) and retail e-commerce sales (Canada only). ` +
  `Both seasonally adjusted and unadjusted. ${LATEST_MONTH} is provisional (flagged p) as of the ${PINNED_RELEASE} release; ` +
  `next release scheduled ${NEXT_RELEASE}. No month is final.`
