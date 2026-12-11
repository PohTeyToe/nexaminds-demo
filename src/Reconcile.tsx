import { chipCounts, delta, figures, workbook, type Chip, type Figure, type Trace } from './data'
import { ChipTag, isMiss, n, pct, signed } from './ui'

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
      <div className="grid-wrap">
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

function TraceView({ f }: { f: Figure }) {
  const t = f.trace
  const wb = wbById.get(f.figure_id)!
  const sqlLines = t.transform.sql.split('\n').length
  const hit = f.explained_by
  return (
    <aside className="trace" aria-live="polite" aria-label={`Trace for ${f.figure_id}`}>
      <div className="trace-head">
        <div className="id"><span>{f.figure_id}</span><ChipTag chip={f.chip} /></div>
        <p className="say">{f.sentence}</p>
        <div className="trace-nums">
          <div><span className="label">Workbook <span className="tag mock">mock</span></span><span className={`num${isMiss(f.chip) ? ' miss' : ''}`}>{fmt(f, f.workbook_value)}</span></div>
          <div><span className="label">Statistics Canada</span><span className="num">{fmt(f, f.trusted_value)}</span></div>
          <div><span className="label">Difference</span><span className="num">{f.difference === null ? 'n/a' : f.unit === 'ratio' ? `${signed(f.difference * 100, 2)} pts` : signed(f.difference)}</span></div>
        </div>
        <p className="small muted mt-1">{f.unit === 'ratio' ? 'A ratio.' : 'CAD thousands.'} {hit && f.chip !== 'match' ? <>Explained by: <code>{hit}</code>.</> : null}</p>
      </div>
      <ol className="hops">
        <li>
          <div className="hop-title">Workbook cell <span>(mock, errors planted)</span></div>
          <dl className="kv">
            <dt>Cell</dt><dd><code>{t.workbook_cell.cell}</code>{t.workbook_cell.formula && <> holds <code>{t.workbook_cell.formula}</code></>}</dd>
            <dt>Labels</dt><dd>{t.workbook_cell.row_label} / {t.workbook_cell.column_label}</dd>
            <dt>Claims</dt><dd>{Object.values(wb.claimed).join(' | ')}</dd>
          </dl>
          <p className="small muted mt-1">{t.transform.how_claimed}</p>
        </li>
        <li>
          <div className="hop-title">Transform <span>({t.transform.engine})</span></div>
          <p className="small mt-1">One query lists every known way this value could arise; plain code takes the first exact match in a fixed order.</p>
          <details>
            <summary>What the code tried ({f.candidates.length} candidates)</summary>
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>Hypothesis</th><th className="num">Expected</th><th className="num">Off by</th></tr></thead>
                <tbody>
                  {f.candidates.map(c => (
                    <tr key={c.hypothesis} className={c.hypothesis === hit && f.chip !== 'match' ? 'is-miss' : undefined}>
                      <td>{c.hypothesis}{c.hypothesis === hit && <b> (fits)</b>}</td>
                      <td className="num">{fmt(f, c.expected)}</td>
                      <td className="num">{f.unit === 'ratio' ? c.difference.toFixed(6) : n(c.difference)}</td>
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
            <dt>Written</dt><dd>{delta.commit.timestamp_utc}, from the zip with sha256 <code>{delta.commit.source_sha256.slice(0, 12)}...</code></dd>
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
          <div className="hop-title">The Daily <span>(the release text)</span></div>
          {t.daily.length === 0 && <p className="small muted mt-1">Neither release on file quotes this month; it is checked against the table alone.</p>}
          {t.daily.map((d, i) => (
            <blockquote className="daily" key={i}>
              <cite>{d.release_date}, {d.kind === 'table1_cell' ? '' : d.kind === 'indicator_box' ? 'indicator box ' : 'sentence '}<a href={d.url} target="_blank" rel="noreferrer">{d.id}</a></cite>
              {d.text}
              {d.note && <span className="muted"> ({d.note})</span>}
            </blockquote>
          ))}
        </li>
      </ol>
    </aside>
  )
}

export function Reconcile({ selected, onSelect }: { selected: string; onSelect: (id: string) => void }) {
  const f = byId.get(selected)!
  return (
    <>
      <div className="chip-row" aria-label="Chip counts">
        {(Object.keys(chipCounts) as Chip[]).map(c => <ChipTag key={c} chip={c} count={chipCounts[c]} />)}
      </div>
      <p className="small muted mt-1">{figures.length} figures in the workbook. Every one gets exactly one chip; click any cell to trace it.</p>
      <div className="recon mt-2">
        <div>
          {SHEETS.map(s => <Sheet key={s} name={s} selected={selected} onSelect={onSelect} />)}
        </div>
        <TraceView f={f} />
      </div>
    </>
  )
}
