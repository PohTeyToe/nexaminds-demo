import { useEffect, useRef, type Ref } from 'react'
import { causePhrase } from '../lib/causes'
import { chipCounts, delta, figures, workbook, type Chip, type Figure, type Trace } from './data'
import { ChipTag, isMiss, n, pct, signed } from './ui'

/** Sheets and trace stack in one column below this width (matches styles.css). */
export const stacked = () => window.matchMedia('(max-width: 960px)').matches

const byId = new Map(figures.map(f => [f.figure_id, f]))
const wbById = new Map(workbook.figures.map(f => [f.figure_id, f]))
const SHEETS = ['Summary', 'Canada', 'Provinces_East', 'Provinces_West'] as const

const fmt = (f: Figure, v: number | null) => (v === null ? 'n/a' : f.unit === 'ratio' ? pct(v, 2) : n(v))

function Sheet({ name, selected, onSelect }: { name: (typeof SHEETS)[number]; selected: string; onSelect: (id: string) => void }) {
  const cells = workbook.figures.filter(f => f.sheet === name)
  const cols = [...new Set(cells.map(c => c.cell[0]))]
  const rows = [...new Set(cells.map(c => Number(c.cell.slice(1))))]
  const meta = workbook.sheets[name]
  const colLabel = (c: string) => cells.find(x => x.cell[0] === c)!.column_label
  const rowLabel = (r: number) => cells.find(x => Number(x.cell.slice(1)) === r)!.row_label
  return (
    <div className="sheet">
      <div className="sheet-name">
        <b>{name}</b>
        <span className="tag mock">mock</span>
        <span>{meta.title}. {meta.note.replace(' Source: Statistics Canada table 20-10-0056-01.', '')}</span>
      </div>
      <div className="grid-wrap" tabIndex={-1}>
        <table className="grid">
          <thead>
            <tr>
              <th scope="col">{name === 'Canada' ? 'Month' : name === 'Summary' ? 'Figure' : 'Province'}</th>
              {cols.map(c => <th key={c} scope="col" className="r">{c} <span className="muted">{colLabel(c).replace('Total retail sales (incl. e-commerce)', 'Total (incl. e-com)')}</span></th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map(r => (
              <tr key={r}>
                <th scope="row" style={name === 'Summary' ? { whiteSpace: 'normal', minWidth: '11rem' } : undefined}>{rowLabel(r)}</th>
                {cols.map(c => {
                  const id = `${name}!${c}${r}`
                  const f = byId.get(id)
                  if (!f) return <td key={c} />
                  return (
                    <td key={c}>
                      <button type="button" className={`cell${isMiss(f.chip) ? ' is-miss' : ''}`} aria-pressed={selected === id}
                        onClick={() => onSelect(id)} aria-label={`${id}: ${fmt(f, f.workbook_value)}, ${f.chip}. Show trace`}>
                        <span className="ref">{c}{r}</span>
                        {fmt(f, f.workbook_value)}
                        <small>{f.chip}</small>
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

/** One entry per CSV line; a line can be both the trusted figure and part of the explanation. */
function mergeRows(rows: Trace['statcan']['rows']) {
  const m = new Map<number, Trace['statcan']['rows'][number] & { roles: string[] }>()
  for (const r of rows) {
    const e = m.get(r.csv_line)
    if (e) e.roles.push(r.role)
    else m.set(r.csv_line, { ...r, roles: [r.role] })
  }
  return [...m.values()]
}

const FORMULA_REF = /^=(\w+)!([A-Z]+\d+)$/

function Cite({ d }: { d: Trace['daily'][number] }) {
  return <a className="cite" href={d.url} target="_blank" rel="noreferrer">{d.label}</a>
}

const capital = (s: string) => s[0].toUpperCase() + s.slice(1)

/** A cell's claimed coordinate, in the same field order for every cell; fields outside the list follow. */
const CLAIM_ORDER = ['geo', 'measure', 'sales', 'adjustment', 'ref_date', 'unit']
const rank = (k: string) => (CLAIM_ORDER.includes(k) ? CLAIM_ORDER.indexOf(k) : CLAIM_ORDER.length)
const claims = (c: Record<string, string | undefined>) =>
  Object.entries(c).sort(([a], [b]) => rank(a) - rank(b)).map(([, v]) => v).join(' | ')

/** Citations in order, each revision note shown once, after the last citation that carries it
 * (The Daily's sentence and headline box print the same figure). */
function Citations({ list }: { list: Trace['daily'] }) {
  return list.map((d, i) => {
    const last = d.note && !list.slice(i + 1).some(x => x.note === d.note)
    return (
      <div key={i}>
        <blockquote className={`daily${d.note ? ' older' : ''}`}>
          <Cite d={d} />
          {d.text}
        </blockquote>
        {last && <p className="small muted note-line">{d.note}</p>}
      </div>
    )
  })
}

function TraceView({ f, at }: { f: Figure; at: Ref<HTMLElement> }) {
  const t = f.trace
  const wb = wbById.get(f.figure_id)!
  const ref = t.workbook_cell.formula?.match(FORMULA_REF)
  const refCell = ref ? wbById.get(`${ref[1]}!${ref[2]}`) : undefined
  // Lead with a citation that still agrees with the 2026-11-20 table, if there is one.
  const payoff = t.daily.find(d => !d.note) ?? t.daily[0]
  const rest = t.daily.filter(d => d !== payoff)
  const sqlLines = t.transform.sql.split('\n').length
  const hit = f.explained_by
  return (
    <aside className="trace" ref={at} aria-live="polite" aria-label={`Trace for ${f.figure_id}`}>
      <div className="trace-head">
        <div className="id"><span>{f.figure_id}</span><ChipTag chip={f.chip} /></div>
        <p className="say">{f.sentence}</p>
        <div className="trace-nums">
          <div><span className="label">Workbook <span className="tag mock">mock</span></span><span className={`num${isMiss(f.chip) ? ' miss' : ''}`}>{fmt(f, f.workbook_value)}</span></div>
          <div><span className="label">Statistics Canada</span><span className="num">{fmt(f, f.trusted_value)}</span></div>
          <div><span className="label">Difference</span><span className="num">{f.difference === null ? 'n/a' : f.unit === 'ratio' ? `${signed(f.difference * 100, 2)} pts` : signed(f.difference)}</span></div>
        </div>
        <p className="small muted mt-1">{f.unit === 'ratio' ? 'A ratio.' : 'CAD thousands.'} {hit && f.chip !== 'match' ? <>It equals {causePhrase(hit)}, to the thousand.</> : null}</p>
        {payoff && (
          <>
            <blockquote className="daily payoff">
              <Cite d={payoff} />
              {payoff.text}
            </blockquote>
            {payoff.note && <p className="small muted note-line">{payoff.note}</p>}
          </>
        )}
      </div>
      <ol className="hops">
        <li>
          <div className="hop-title">Workbook cell <span>(mock, errors planted)</span></div>
          <dl className="kv">
            <dt>Cell</dt><dd><code>{t.workbook_cell.cell}</code>{t.workbook_cell.formula && <> holds <code>{t.workbook_cell.formula}</code></>}
              {refCell?.formula && <>, and <code>{refCell.figure_id}</code> holds <code>{refCell.formula}</code></>}</dd>
            <dt>Claims</dt><dd>{claims(wb.claimed)}</dd>
          </dl>
        </li>
        <li>
          <div className="hop-title">Transform <span>{t.transform.engine}</span></div>
          <p className="small mt-1">One query lists every known cause and the precision its value is known to. One rule picks: an exact fit first, then a fit within that precision, then the smallest difference.</p>
          <details>
            <summary>What the code tried ({f.candidates.length} candidates)</summary>
            <div className="table-wrap">
              <table className="data stack cards">
                <thead><tr><th>Cause tried</th><th className="num">Expected</th><th className="num">Known to</th><th className="num">Off by</th></tr></thead>
                <tbody>
                  {f.candidates.map(c => (
                    <tr key={c.hypothesis} className={c.hypothesis === hit && f.chip !== 'match' ? 'is-miss' : undefined}>
                      <td>{capital(causePhrase(c.hypothesis))}{c.fit && <b> ({c.hypothesis === hit ? 'fits' : 'also fits'}{c.fit === 'exact' ? '' : `, ${c.fit}`})</b>}</td>
                      <td data-k="Expected" className="num">{fmt(f, c.expected)}</td>
                      <td data-k="Known to" className="num">{c.precision === 0 ? 'exact' : `± ${n(c.precision)}`}</td>
                      <td data-k="Off by" className="num">{f.unit === 'ratio' ? c.difference.toFixed(6) : n(c.difference)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <details>
            <summary>The SQL ({sqlLines} lines)</summary>
            <pre className="code">{t.transform.sql}</pre>
          </details>
        </li>
        <li>
          <div className="hop-title">Delta table <span>(deltalake, version {t.delta.version})</span></div>
          <dl className="kv">
            <dt>Table</dt><dd><code>{t.delta.table}</code></dd>
            <dt>Rows</dt><dd>{[...new Map(t.delta.rows.map(r => [r.csv_line, r])).values()].map(r => <span key={r.csv_line}><code>csv_line {r.csv_line}</code>{' '}</span>)}</dd>
            <dt>Source</dt><dd>zip sha256 <code>{delta.commit.source_sha256.slice(0, 12)}...</code></dd>
          </dl>
        </li>
        <li>
          <div className="hop-title">Statistics Canada <span>(table {t.statcan.table}, {t.statcan.file})</span></div>
          {mergeRows(t.statcan.rows).map((r, i) => (
            <div key={i} className="mt-1">
              <dl className="kv">
                <dt>Role</dt><dd>{r.roles.join('; ')}</dd>
                <dt>Vector</dt><dd><code>{r.vector}</code>, coordinate <code>{r.coordinate}</code></dd>
                <dt>CSV line</dt><dd><code>{r.csv_line}</code></dd>
              </dl>
              <pre className="code wrap">{r.text}</pre>
            </div>
          ))}
        </li>
        <li>
          <div className="hop-title">The Daily <span>(places that print this figure)</span></div>
          {t.daily.length === 0 && <p className="small muted mt-1">Neither release on file prints this figure; it is checked against the table alone.</p>}
          {t.daily.length === 1 && <p className="small muted mt-1">Only the one quoted at the top.</p>}
          <Citations list={rest} />
        </li>
      </ol>
    </aside>
  )
}

export function Reconcile({ selected, onSelect }: { selected: string; onSelect: (id: string) => void }) {
  const f = byId.get(selected)!
  const traceRef = useRef<HTMLElement>(null)
  useEffect(() => {
    // Keep the picked cell in view inside its (scrollable) grid, e.g. Canada!D10 on a phone.
    const cell = document.querySelector<HTMLElement>('.cell[aria-pressed=true]')
    const wrap = cell?.closest<HTMLElement>('.grid-wrap')
    if (cell && wrap) {
      const right = cell.offsetLeft + cell.offsetWidth - wrap.clientWidth
      if (right > wrap.scrollLeft) wrap.scrollLeft = right
      else if (cell.offsetLeft < wrap.scrollLeft) wrap.scrollLeft = cell.offsetLeft
    }
    // On a wide screen the trace scrolls inside itself: start each new cell's trace at its top.
    if (traceRef.current) traceRef.current.scrollTop = 0
  }, [selected])
  // On a phone the trace sits below all four sheets: bring it up after every tap,
  // including a tap on the cell that is already selected (Summary!B5 on load).
  const pick = (id: string) => {
    onSelect(id)
    if (stacked()) requestAnimationFrame(() => traceRef.current?.scrollIntoView({ block: 'start' }))
  }
  return (
    <>
      <ul className="chip-tally" aria-label="Figures per chip">
        {(Object.keys(chipCounts) as Chip[]).map(c => <li key={c}><ChipTag chip={c} count={chipCounts[c]} /></li>)}
      </ul>
      <p className="small muted mt-1 prose">
        {figures.length} figures, one chip each, from the causes this public table can have. A retailer's own books would need two more that
        this build does not have yet: a fiscal 4-4-5 period read as a calendar month, and sales gross of returns set against a net total.
      </p>
      <div className="recon mt-2">
        <div>
          {SHEETS.map(s => <Sheet key={s} name={s} selected={selected} onSelect={pick} />)}
        </div>
        <TraceView f={f} at={traceRef} />
      </div>
    </>
  )
}
