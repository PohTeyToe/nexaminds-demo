// Statistics Canada's Web Data Service, called from the browser (it allows any origin).
// Used for the live check: is the pinned table still what Statistics Canada publishes today,
// and for any other vector a visitor pastes.
import type { Measure } from './parse.js'
import { fit, monthName, type Fit } from './causes.js'
import { abs, add as plus, cmp, dec, grouped, isZero, plain, shift, sub, toNumber, type Dec, type Num } from './exact.js'

const WDS = 'https://www150.statcan.gc.ca/t1/wds/rest'

export interface Point { period: string; value: string; release: string }
export interface Series { measure: Measure; vector: string; title: string; table: string; scalar: number; decimals: number; monthly: boolean; points: Point[] }

// Statistics Canada Web Data Service, getCodeSets → uom. The scale alone
// cannot distinguish a count, a dollar figure and a rate.
export function measureFor(code: number): Measure {
  if (code === 81 || code === 47) return 'dollars'
  if (code >= 239 && code <= 246) return 'percent'
  return 'other'
}

const SCALAR: Record<number, string> = { 0: 'units', 1: 'tens', 2: 'hundreds', 3: 'thousands', 6: 'millions', 9: 'billions' }
export const scalarName = (code: number) => SCALAR[code] ?? `10^${code}`
/** The word after an amount: "75,311,406 thousand", "170.4" (units say nothing). */
const amountUnit = (code: number) => (code === 0 ? '' : ` ${scalarName(code).replace(/s$/, '')}`)

/** "v1446859483", "V1446859483" or "1446859483" -> 1446859483; anything else -> null. */
export function parseVector(text: string): number | null {
  // StatCan's ids are 32-bit; a larger one makes the service fail without CORS headers.
  const m = text.trim().match(/^v?(\d{1,10})$/i)
  return m && Number(m[1]) > 0 && Number(m[1]) <= 2 ** 31 - 1 ? Number(m[1]) : null
}

/** "20100056" -> "20-10-0056-01". */
const tableId = (pid: number) => { const s = String(pid).padStart(8, '0'); return `${s.slice(0, 2)}-${s.slice(2, 4)}-${s.slice(4, 8)}-01` }

async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const r = await fetch(`${WDS}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal })
  if (!r.ok) throw new Error(`Statistics Canada answered ${r.status}`)
  return r.json() as Promise<T>
}

interface Wrapped<T> { status: string; object: T }
interface Identity { responseStatusCode: number; productId: number; vectorId: number; coordinate: string }
interface Info extends Identity { memberUomCode: number; SeriesTitleEn: string; scalarFactorCode: number; decimals: number; frequencyCode: number }
interface Data extends Identity { vectorDataPoint: { refPer: string; scalarFactorCode: number; value: number | null; decimals: number; releaseTime: string; frequencyCode: number }[] }

/** A series and its latest `n` points, live. Monthly series are keyed by YYYY-MM; any other
 * frequency keeps StatCan's full reference date, so two days never share a key. */
export async function fetchSeries(vector: number, n = 40, signal?: AbortSignal): Promise<Series> {
  const [[info], [data]] = await Promise.all([
    post<Wrapped<Info>[]>('getSeriesInfoFromVector', [{ vectorId: vector }], signal),
    post<Wrapped<Data>[]>('getDataFromVectorsAndLatestNPeriods', [{ vectorId: vector, latestN: n }], signal),
  ])
  if (info?.status !== 'SUCCESS' || data?.status !== 'SUCCESS') throw new Error(`Statistics Canada has no vector v${vector}.`)
  const i = info.object, d = data.object
  if (i.responseStatusCode !== 0 || d.responseStatusCode !== 0 || !i.SeriesTitleEn ||
      i.vectorId !== vector || d.vectorId !== vector || !i.productId || d.productId !== i.productId ||
      !i.coordinate || d.coordinate !== i.coordinate)
    throw new Error(`Statistics Canada did not confirm the requested vector v${vector}.`)
  const monthly = i.frequencyCode === MONTHLY
  const points = d.vectorDataPoint.filter(p => p.value !== null).map(p => ({
    period: monthly ? p.refPer.slice(0, 7) : p.refPer, value: (p.value as number).toFixed(p.decimals), release: p.releaseTime.replace('T', ' '),
  }))
  if (d.vectorDataPoint.some(p=>p.value !== null && (!Number.isFinite(p.value) || p.scalarFactorCode !== i.scalarFactorCode || p.frequencyCode !== i.frequencyCode || !p.releaseTime)) ||
      new Set(points.map(p=>p.period)).size !== points.length)
    throw new Error(`Unverified units or periods in v${vector}.`)
  if (!points.length) throw new Error(`v${vector} has no published values in its latest ${n} periods`)
  return { measure: measureFor(i.memberUomCode), vector: `v${vector}`, title: i.SeriesTitleEn.replace(/;/g, ', '), table: tableId(i.productId), scalar: i.scalarFactorCode, decimals: i.decimals, monthly, points }
}

const MONTHLY = 6
/** "2026-09" -> "September 2026" for a monthly series; other frequencies show StatCan's date. */
export const periodLabel = (s: Pick<Series, 'monthly'>, period: string) => (s.monthly ? monthName(period) : period)

const SHIFTS = [0, 3, 6, 9]
const ORDER: Fit[] = ['exact', 'within precision', 'within tolerance']

/** Candidates for a number that claims a period of any series: the value, the periods up to 3
 * either side, and, for a series in thousands or more, the number written in another unit.
 * Each is scored with the retail checker's rule (fit in lib/causes.ts): it fits when the number,
 * read the way the cause says, is within the cause's precision plus the tolerance. The best fit
 * wins; candidates that fit exactly as well are ties, and a tie leaves the cause unsettled. */
export function genericCheck(s: Series, period: string, value: Num, tolerance: Num, explicitUnit = false) {
  const at = s.points.findIndex(p => p.period === period)
  if (at < 0) throw new Error(`No ${period} value in the latest ${s.points.length} periods of ${s.vector}.`)
  const cands: { hypothesis: string; expected: string; precision: Dec; by: number }[] = []
  const add = (hypothesis: string, p: Point) => cands.push({ hypothesis, expected: p.value, precision: dec(0), by: 0 })
  add('same coordinate', s.points[at])
  for (let b = 3; b >= 1; b--) if (s.points[at - b]) add(`earlier period: ${s.points[at - b].period}`, s.points[at - b])
  for (let b = 1; b <= 3; b++) if (s.points[at + b]) add(`later period: ${s.points[at + b].period}`, s.points[at + b])
  // A zero reads the same in every unit, so it is never evidence of a unit error.
  if (!explicitUnit && s.scalar >= 3 && !isZero(value))
    for (const k of SHIFTS.filter(k => k !== s.scalar)) {
      const by = k - s.scalar
      // Written in a coarser unit, the number is good to half its last digit, scaled up.
      const precision = by > 0 ? shift({ n: 5n, scale: dec(value).scale + 1 }, by) : dec(0)
      cands.push({ hypothesis: `${scalarName(k)}, not ${scalarName(s.scalar)}`, expected: s.points[at].value, precision, by })
    }
  const scored = cands.map(c => {
    const difference = abs(sub(shift(value, c.by), c.expected))
    return { ...c, difference, fit: fit(difference, c.precision, tolerance) }
  })
  const fits = scored.filter(c => c.fit)
    .sort((a, b) => ORDER.indexOf(a.fit!) - ORDER.indexOf(b.fit!) || cmp(a.difference, b.difference))
  const hit = fits[0] ?? null
  const ties = hit ? fits.slice(1).filter(c => c.fit === hit.fit && cmp(c.difference, hit.difference) === 0) : []
  // Not settled when the number was written with fewer digits than the series and another cause
  // fits at those digits too: an exact hit on a rounded number is luck. And a period cause on a
  // coarse series (a rate to one decimal) is weak when another candidate is within one unit of the
  // series' last digit: the months can't be told apart at that precision.
  const unit = shift(1, -s.decimals)
  const rounded = cmp(dec(tolerance), dec(0)) > 0
  const near = !hit ? []
    : rounded || hit.fit === 'within tolerance' ? fits.filter(c => c !== hit && !ties.includes(c)).map(c => c.hypothesis)
    : hit.hypothesis !== 'same coordinate' && /period/.test(hit.hypothesis)
      ? scored.filter(c => c !== hit && !ties.includes(c) && cmp(c.difference, plus(hit.difference, unit)) <= 0).map(c => c.hypothesis)
      : []
  return {
    point: s.points[at],
    hit,
    ties: ties.map(t => t.hypothesis),
    near,
    rounded,
    candidates: scored.map(c => ({ hypothesis: c.hypothesis, difference: toNumber(c.difference), exactDifference: plain(c.difference), precision: toNumber(c.precision), fit: c.fit })),
  }
}

/** A cause in words, for the generic check. */
export function genericPhrase(s: Pick<Series, 'monthly'>, h: string): string {
  if (h === 'same coordinate') return "Statistics Canada's value"
  const m = h.match(/^(?:earlier|later) period: (.+)$/)
  if (m) return `the ${periodLabel(s, m[1])} value`
  return h.replace(/^(\w+), not (\w+)$/, 'written in $1, not $2')
}

/** The chip for the generic check: a tie between different causes leaves it unexplained. */
export function genericChip(r: ReturnType<typeof genericCheck>): 'match' | 'timing difference' | 'unit error' | 'unexplained' {
  const h = r.hit?.hypothesis
  if (!h || r.ties.length || r.near.length) return 'unexplained'
  return h === 'same coordinate' ? 'match' : h.includes('period') ? 'timing difference' : 'unit error'
}

/** A plain sentence for the generic check. */
export function genericSentence(s: Series, period: string, value: Num, r: ReturnType<typeof genericCheck>): string {
  const official = `${grouped(r.point.value)}${amountUnit(s.scalar)}`
  const when = periodLabel(s, period)
  const h = r.hit?.hypothesis
  if (!h) return `Differs from Statistics Canada's ${when} value (${official}) by ${grouped(plain(abs(sub(value, r.point.value))))}. No known cause fits.`
  if (r.near.length && (r.rounded || r.hit!.fit === 'within tolerance')) {
    const all = [h, ...r.ties, ...r.near].sort((a, b) => Number(b === 'same coordinate') - Number(a === 'same coordinate')).map(x => genericPhrase(s, x))
    return `At the digits you wrote it fits ${all.length < 3 ? all.join(' and ') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`}, so the cause is not settled. The ${when} value is ${official}.`
  }
  if (r.near.length)
    return `It equals ${[h, ...r.ties].map(x => genericPhrase(s, x)).join(' and ')}, but ${r.near.map(x => genericPhrase(s, x)).join(' and ')} ${r.near.length > 1 ? 'are' : 'is'} within one last digit, so at this precision the cause is not settled. The ${when} value is ${official}.`
  if (r.ties.length)
    return `It fits ${[h, ...r.ties].map(x => genericPhrase(s, x)).join(' and ')} equally well, so the cause is not settled. The ${when} value is ${official}.`
  if (h === 'same coordinate') return r.hit!.fit === 'exact' ? `Matches Statistics Canada's ${when} value exactly: ${official}.` : `Agrees with Statistics Canada's ${when} value (${official}) at the digits you wrote.`
  const m = h.match(/^(?:earlier|later) period: (.+)$/)
  if (m) return `This is the ${periodLabel(s, m[1])} value filed under ${when}. The ${when} value is ${official}.`
  return `This is Statistics Canada's ${when} value written in ${h.split(',')[0]} where ${scalarName(s.scalar)} were meant. In ${scalarName(s.scalar)} it is ${official}.`
}

/** Once Statistics Canada has revised a saved figure, which of the two the typed amount fits at the
 * digits written: today's, the saved one, or null when it fits both or neither. */
export function fitsRevision(value: Num, tolerance: Num, saved: Num, live: Num): 'today' | 'saved' | null {
  const fits = (x: Num) => cmp(abs(sub(value, x)), tolerance) <= 0
  if (fits(saved) === fits(live)) return null
  return fits(live) ? 'today' : 'saved'
}
