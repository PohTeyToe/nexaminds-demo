import { useState } from 'react'
import { chipCounts, figures, headline, type Chip, type Figure } from './data'
import { Source, n, pct } from './ui'

const start = figures.find((f) => f.figure_id === 'Summary!B5')!
const sheets = ['Summary', 'Canada', 'Provinces_East', 'Provinces_West']
const chips = Object.keys(chipCounts) as Chip[]
const display = (f: Figure, value: number | null) =>
  value === null ? 'Unknown' : f.unit === 'ratio' ? pct(value) : n(value)
const names: Record<Chip, string> = {
  match: 'Match',
  'definition difference': 'Definition',
  'timing difference': 'Timing',
  'unit error': 'Unit',
  unexplained: 'Unknown',
}

function Trace({ figure: f }: { figure: Figure }) {
  const {
    trace: { workbook_cell: c, statcan, delta, daily, transform },
  } = f
  return (
    <article className="receipt" aria-live="polite">
      <p className="tag">
        {f.figure_id} · {f.chip}
      </p>
      <h3>{c.row_label}</h3>
      <p className="fine">
        {c.column_label} · {f.unit} {c.formula}
      </p>
      <div className="ticket-values">
        <div>
          <span>Mock sheet</span>
          <strong>{display(f, f.workbook_value)}</strong>
        </div>
        <div>
          <span>Source</span>
          <strong>{display(f, f.trusted_value)}</strong>
        </div>
      </div>
      <p>{f.sentence}</p>
      <details>
        <summary>CSV lines and release text</summary>
        {statcan.rows.map((r, i) => (
          <div className="record" key={i}>
            <b>
              {r.role} · CSV line {r.csv_line}
            </b>
            <pre>{r.text}</pre>
          </div>
        ))}
        {daily.length ? (
          daily.map((d) => (
            <div key={d.release_date + d.id} className="record">
              <Source url={d.url}>{d.label}</Source>
              <p>{d.text}</p>
              {d.note && <p className="fine">{d.note}</p>}
            </div>
          ))
        ) : (
          <p className="fine">Neither saved release prints this figure.</p>
        )}
      </details>
      <details>
        <summary>Delta rows and DuckDB query</summary>
        <p>
          {delta.table} · version {delta.version}
        </p>
        {delta.rows.map((r, i) => (
          <p key={i}>
            {r.role} · CSV line {r.csv_line}
          </p>
        ))}
        <pre>{transform.sql}</pre>
      </details>
    </article>
  )
}

export function Reconcile() {
  const [selected, select] = useState(start)
  const [filter, setFilter] = useState<Chip | null>(null)
  const gap = headline.gap
  return (
    <div className="split">
      <div>
        <p className="intro">
          The mock workbook shows {gap.workbook_total.display} for Canada in September 2026. The {gap.gap.display} gap
          is online sales added to a {gap.trusted_total.display} total that already includes them.
        </p>
        <div className="keys" role="group" aria-label="Show workbook cells">
          <button
            aria-pressed={!filter}
            onClick={() => {
              setFilter(null)
              select(start)
            }}
          >
            Start here
          </button>
          {chips.map((chip) => (
            <button
              key={chip}
              className="key"
              data-kind={chip}
              disabled={!chipCounts[chip]}
              aria-pressed={filter === chip}
              onClick={() => {
                setFilter(chip)
                select(figures.find((f) => f.chip === chip)!)
              }}
            >
              {chipCounts[chip]} {names[chip]}
            </button>
          ))}
        </div>
        <div className="tiles">
          {sheets.map((sheet) => {
            const cells = figures.filter((f) => f.figure_id.startsWith(sheet + '!') && (!filter || filter === f.chip))
            if (!cells.length) return null
            return (
              <div key={sheet}>
                <span>{sheet.replace('_', ' ')}</span>
                <div>
                  {cells.map((f) => (
                    <button
                      key={f.figure_id}
                      data-kind={f.chip}
                      aria-label={f.figure_id + ' ' + f.chip}
                      aria-pressed={f === selected}
                      onClick={() => select(f)}
                    >
                      {f.trace.workbook_cell.cell.split('!').at(-1)}
                    </button>
                  ))}
                </div>
              </div>
            )
          })}
        </div>
      </div>
      <Trace key={selected.figure_id} figure={selected} />
    </div>
  )
}
