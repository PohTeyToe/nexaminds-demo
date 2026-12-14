// The retail lab. Five stages read real rows from the bundled Statistics
// Canada table and write one report cell. The checker (explainDifference, the same code the
// MCP tool runs) receives only that cell and the label it claims, never the stage settings.
import { explainDifference, findRow, getRetailFigure, shiftMonth, ROWS, FIRST_MONTH, LATEST_MONTH, type Adjustment } from './retail.js'

export type StageId = 'release' | 'series' | 'adjustment' | 'period' | 'unit'
export interface Knobs { release: 'current' | 'first'; series: 'total' | 'plus_ecom'; adjustment: 'sa' | 'nsa'; lag: 0 | 1 | 2 | 3; unit: 'thousands' | 'dollars' | 'millions' | 'billions' }
export interface Claim { geo: string; month: string }

export const CLEAN: Knobs = { release: 'current', series: 'total', adjustment: 'sa', lag: 0, unit: 'thousands' }

export interface Option<V> { value: V; label: string }
export interface Stage<K extends keyof Knobs = keyof Knobs> { id: StageId; key: K; name: string; does: string; options: Option<Knobs[K]>[] }

export const STAGES: Stage[] = [
  { id: 'release', key: 'release', name: 'Release', does: 'Which release the figure is read from',
    options: [{ value: 'current', label: 'Current table' }, { value: 'first', label: 'First print' }] },
  { id: 'series', key: 'series', name: 'Series', does: 'Which sales series',
    options: [{ value: 'total', label: 'Total' }, { value: 'plus_ecom', label: '+ e-commerce' }] },
  { id: 'adjustment', key: 'adjustment', name: 'Adjustment', does: 'Seasonal adjustment',
    options: [{ value: 'sa', label: 'Adjusted' }, { value: 'nsa', label: 'Unadjusted' }] },
  { id: 'period', key: 'lag', name: 'Period', does: 'Which month is read',
    options: [{ value: 0, label: 'Same month' }, { value: 1, label: '1 back' }, { value: 2, label: '2 back' }, { value: 3, label: '3 back' }] },
  { id: 'unit', key: 'unit', name: 'Units', does: 'The unit the cell is written in',
    options: [{ value: 'thousands', label: 'Thousands' }, { value: 'dollars', label: 'Dollars' }, { value: 'millions', label: 'Millions' }, { value: 'billions', label: 'Billions' }] },
] as Stage[]

const SA: Adjustment = 'Seasonally adjusted'

/** The first-published value for a claim, in thousands, when a release on file printed one. */
export function firstPrint(claim: Claim): { thousands: number; release: string; shown: string } | null {
  const f = getRetailFigure({ geo: claim.geo, sales: 'Total retail sales', adjustment: SA, month: claim.month }).first_published
  return f ? { thousands: f.millions * 1000, release: f.release, shown: `${f.millions.toLocaleString('en-US')} million` } : null
}

/** Why an option can't run for this claim, or null when it can. */
export function blocked(claim: Claim, knobs: Knobs, stage: StageId, value: unknown): string | null {
  if (stage === 'release' && value === 'first') {
    if (!firstPrint(claim)) return `No earlier release on file prints ${claim.geo} for this month. August 2026 has one.`
    if (knobs.series !== 'total' || knobs.adjustment !== 'sa' || knobs.lag !== 0) return 'A release prints one adjusted total per month, so first print runs with the other stages clean.'
  }
  if (stage === 'series' && value === 'plus_ecom' && claim.geo !== 'Canada') return 'Statistics Canada publishes e-commerce for Canada only.'
  if (stage === 'period' && typeof value === 'number' && shiftMonth(claim.month, value) < FIRST_MONTH) return `The table on file starts at ${FIRST_MONTH}.`
  return null
}

/** A setting that can no longer run after another stage changed falls back to its clean value. */
export function settle(claim: Claim, knobs: Knobs): Knobs {
  const k = { ...knobs }
  if (k.release === 'first' && blocked(claim, { ...k, release: 'current' }, 'release', 'first')) k.release = 'current'
  if (k.series === 'plus_ecom' && blocked(claim, k, 'series', 'plus_ecom')) k.series = 'total'
  if (blocked(claim, k, 'period', k.lag)) k.lag = 0
  return k
}

export interface Read { label: string; csv_line?: number; value: number }
export interface Run { cell: string; reads: Read[]; planted: StageId[] }

/** Write the report cell from the stage settings, reading the real rows they point at. */
export function runPipeline(claim: Claim, knobs: Knobs): Run {
  const month = shiftMonth(claim.month, knobs.lag)
  const adj: Adjustment = knobs.adjustment === 'sa' ? SA : 'Unadjusted'
  const reads: Read[] = []
  let thousands: number
  const fp = knobs.release === 'first' ? firstPrint(claim) : null
  if (fp) {
    thousands = fp.thousands
    reads.push({ label: `The Daily ${fp.release}, Table 1: ${fp.shown}`, value: fp.thousands })
  } else {
    const t = findRow(claim.geo, 'Total retail sales', adj, month)!
    thousands = t.value
    reads.push({ label: `Total retail sales, ${adj.toLowerCase()}, ${month}`, csv_line: t.csv_line, value: t.value })
    if (knobs.series === 'plus_ecom') {
      const e = findRow(claim.geo, 'Retail e-commerce sales', adj, month)!
      thousands += e.value
      reads.push({ label: `Retail e-commerce sales, ${adj.toLowerCase()}, ${month}`, csv_line: e.csv_line, value: e.value })
    }
  }
  const cell = knobs.unit === 'thousands' ? String(thousands)
    : knobs.unit === 'dollars' ? `${thousands}000`
    : knobs.unit === 'millions' ? (thousands / 1e3).toFixed(1)
    : (thousands / 1e6).toFixed(1)
  const planted = STAGES.filter(s => knobs[s.key] !== CLEAN[s.key]).map(s => s.id)
  return { cell, reads, planted }
}

/** The stage a cause points at. A cause that is a match points at none. */
export function stagesFor(hypothesis: string | null): StageId[] {
  const h = hypothesis ?? ''
  if (h.startsWith('other adjustment')) return ['adjustment']
  if (h === 'total plus e-commerce, unadjusted') return ['series', 'adjustment']
  if (h.startsWith('total plus e-commerce')) return ['series']
  if (/^(earlier|later) month/.test(h)) return ['period']
  if (h.endsWith('revised since')) return ['release']
  if (h.endsWith('not thousands')) return ['unit']
  return []
}

export type Check = ReturnType<typeof explainDifference>

/** What the checker is given: the cell as written and the label it claims. Nothing else. */
export function checkArgs(claim: Claim, cell: string) {
  return { value: cell, geo: claim.geo, sales: 'total' as const, adjustment: 'seasonally_adjusted' as const, month: claim.month }
}

export function check(claim: Claim, cell: string): Check {
  return explainDifference({ value: cell, geo: claim.geo, sales: 'Total retail sales', adjustment: SA, month: claim.month })
}

/** The workbook's double count in billions, from the rows: total plus e-commerce, September. */
function headlineB() {
  const t = findRow('Canada', 'Total retail sales', SA, LATEST_MONTH)!, e = findRow('Canada', 'Retail e-commerce sales', SA, LATEST_MONTH)!
  return `$${((t.value + e.value) / 1e6).toFixed(1)}B`
}

export interface Scenario { id: string; label: string; claim: Claim; knobs: Partial<Knobs>; mock?: boolean }

export const SCENARIOS: Scenario[] = [
  { id: 'workbook', label: `The workbook's ${headlineB()}`, claim: { geo: 'Canada', month: LATEST_MONTH }, knobs: { series: 'plus_ecom' }, mock: true },
  { id: 'unadjusted', label: 'Unadjusted by mistake', claim: { geo: 'Canada', month: LATEST_MONTH }, knobs: { adjustment: 'nsa' } },
  { id: 'stale', label: "Quebec, last month's file", claim: { geo: 'Quebec', month: LATEST_MONTH }, knobs: { lag: 1 } },
  { id: 'dollars', label: 'Sheet in dollars', claim: { geo: 'Canada', month: LATEST_MONTH }, knobs: { unit: 'dollars' } },
  { id: 'first', label: 'August, first print', claim: { geo: 'Canada', month: shiftMonth(LATEST_MONTH, 1) }, knobs: { release: 'first' } },
  { id: 'two', label: 'Two errors at once', claim: { geo: 'Canada', month: LATEST_MONTH }, knobs: { series: 'plus_ecom', lag: 1 } },
  { id: 'clean', label: 'Clean run', claim: { geo: 'Canada', month: LATEST_MONTH }, knobs: {} },
]

/** A wrong place is a label issue outside the five pipeline transformations. */
export function tracedStages(r: Check): StageId[] {
  if (!r.explained_by?.startsWith('other row: ')) return stagesFor(r.explained_by)
  const hit = r.candidates.find(c => c.hypothesis === r.explained_by)
  const other = ROWS.find(row => row.csv_line === hit?.csv_lines[0])
  if (!other) return []
  const ids: StageId[] = []
  if (other.adjustment !== r.claimed.adjustment) ids.push('adjustment')
  if (other.ref_date !== r.claimed.month) ids.push('period')
  return ids
}
