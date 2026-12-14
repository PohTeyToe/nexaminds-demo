import { grouped } from '../lib/exact'
import { causePhrase } from '../lib/causes'

export interface Row {
  hypothesis: string
  difference: number | string
  exactDifference?: string
  precision: number
  publicationHalfUnit?: number
  fit: string | null
}

/** A difference in thousands, short: 166201 -> "$166.2M", 10 -> "$10K", 0.05 -> "$50". Display only. */
export function shortDiff(thousands: number): string {
  const d = Math.abs(thousands) * 1000
  if (d === 0) return 'exact'
  if (d < 0.01) return '< $0.01'
  const [v, u] = d >= 1e9 ? [d / 1e9, 'B'] : d >= 1e6 ? [d / 1e6, 'M'] : d >= 1e4 ? [d / 1e3, 'K'] : [d, '']
  return `$${v.toLocaleString('en-US', { maximumFractionDigits: u ? 1 : 2 })}${u}`
}

/** Position on a log track from 0 (exact) to 1 (a trillion base units or more off). */
const place = (v: number, toBase: number) => Math.min(1, Math.log10(Math.abs(v) * toBase + 1) / 12)

/** Always include the official amount alongside the leading cause and nearest alternatives. */
export function Causes({
  rows,
  exactUnits,
  winner,
  limit = 5,
  phrase = causePhrase,
  runKey,
  toBase = 1000,
  labels = ['0', '$1K', '$1M', '$1B'],
  tolerance,
}: {
  rows: Row[]
  exactUnits?: string
  winner: string | null
  limit?: number
  phrase?: (h: string) => string
  runKey: string
  /** Multiplier from the row unit to the track's unit (thousands to dollars by default). */
  toBase?: number
  labels?: string[]
  /** The tolerance the visitor's digits allow, as text, when there is one. */
  tolerance?: string
}) {
  const pos = (v: number) => place(v, toBase)
  const rank = (r: Row) => (r.hypothesis === 'same coordinate' ? -2 : r.hypothesis === winner ? -1 : r.fit ? 0 : 1)
  const sorted = [...rows].sort(
    (a, b) => rank(a) - rank(b) || Math.abs(Number(a.difference)) - Math.abs(Number(b.difference))
  )
  const shown = sorted.slice(0, limit)
  return (
    <div className="causes" key={runKey}>
      <div className="causes-head" aria-hidden>
        <span>Cause tested</span>
        <span className="scale">
          {labels.map((l) => (
            <i key={l}>{l}</i>
          ))}
        </span>
        <span>Off by{exactUnits && ` · ${exactUnits}`}</span>
      </div>
      <ol>
        {shown.map((r, i) => {
          const publication = r.publicationHalfUnit !== undefined || r.fit === 'published only'
          const won = r.hypothesis === winner
          const precise = exactUnits ? r.difference : r.exactDifference
          const off =
            publication && Number(r.difference) === 0
              ? 'as printed'
              : precise === undefined
                ? shortDiff(Number(r.difference))
                : Number(precise) === 0
                  ? 'exact'
                  : grouped(precise)
          return (
            <li
              key={r.hypothesis}
              className={publication ? 'published' : won ? 'won' : r.fit ? 'fits' : undefined}
              style={{ ['--i' as string]: i }}
            >
              <span className="what">{phrase(r.hypothesis)}</span>
              <span className="track" aria-hidden>
                {!publication && r.precision > 0 && (
                  <span className="band" style={{ ['--w' as string]: pos(r.precision) }} />
                )}
                <span className="dot" style={{ ['--x' as string]: pos(Number(r.difference)) }} />
              </span>
              <span className="off">{off}</span>
            </li>
          )
        })}
      </ol>
      <p className="fine">
        {shown.length} of {rows.length} comparisons shown.{' '}
        {tolerance ? `Your digits allow ${tolerance} either way.` : 'A shorter track means a smaller difference.'}
      </p>
    </div>
  )
}
