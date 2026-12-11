import { useState } from 'react'
import { CLI, MODEL, extraction, mapping, mappingVerdicts } from './data'
import { Tally, n } from './ui'

const RUN_DATE = mapping.run_utc.slice(0, 10)
export const claudeRunLine = `Claude (${MODEL}) through the ${CLI}, run ${RUN_DATE} with no tools and no project files.`

export function Profile() {
  const p = mapping.parsed.profile
  const s = mappingVerdicts.summary
  const missed = mappingVerdicts.lines.flatMap(l => l.missed_cells.map(c => ({ cell: `${l.sheet}!${c}`, why: l.cells.find(x => x.cell === c)?.check_explained_by ?? '' })))
  const obs = mappingVerdicts.observation_checks[0]
  return (
    <>
      <p className="prose">
        {claudeRunLine} It got a cell dump of the workbook with the MOCK banner and Mock column removed, so it was not told errors were planted,
        and the contract without its checks. Plain code then judged each line against the trusted table.
      </p>

      <h3 className="sub">What it inferred</h3>
      <div className="table-wrap">
        <table className="data stack">
          <thead><tr><th>Item</th><th>Claude said</th><th>Check</th></tr></thead>
          <tbody>
            <tr><td data-k="Item">Grain</td><td data-k="Claude said"><code>{p.grain_columns.join(' x ')}</code> (industry fixed)</td><td data-k="Check">same as the contract grain</td></tr>
            <tr><td data-k="Item">Keys</td><td data-k="Claude said"><code>{p.keys.join(', ')}</code></td><td data-k="Check">same as the contract primary key</td></tr>
            {Object.entries(p.unit_by_sheet).map(([sheet, unit]) => {
              const chk = mappingVerdicts.profile_checks.find(c => c.item === `unit_by_sheet.${sheet}`)
              return (
                <tr key={sheet}>
                  <td data-k="Item">Unit, <code>{sheet}</code></td>
                  <td data-k="Claude said">{unit}</td>
                  <td data-k="Check">{chk?.pass === true ? 'right: the values reconcile in this unit' : 'not checked: the sheet holds only formulas'}</td>
                </tr>
              )
            })}
            <tr><td data-k="Item">Time</td><td data-k="Claude said" colSpan={2}>{p.time_convention}</td></tr>
          </tbody>
        </table>
      </div>
      <p className="small muted mt-1">Grain, keys and units: {s.profile_checks_passed} of {s.profile_checks_total} checkable items right.</p>

      <h3 className="sub">Proposed mapping and the verdict on each line</h3>
      <div className="table-wrap">
        <table className="data stack">
          <thead><tr><th>Line</th><th>Column</th><th>Claude proposed</th><th>Verdict</th><th>Why (plain code)</th></tr></thead>
          <tbody>
            {mappingVerdicts.lines.map(l => (
              <tr key={l.id} className={l.missed_cells.length ? 'is-miss' : undefined}>
                <td data-k="Line"><code>{l.id}</code></td>
                <td data-k="Column"><code>{l.sheet}!{l.column}</code> {l.header}</td>
                <td data-k="Claude proposed">
                  {l.claude_load
                    ? <>load as {l.claude_target.sales}, {l.claude_target.adjustment.toLowerCase()}{l.claude_target.multiplier_to_thousands !== 1 && <>, multiply by <code>{l.claude_target.multiplier_to_thousands}</code></>}</>
                    : <>do not load (derived)</>}
                </td>
                <td data-k="Verdict">{l.verdict}</td>
                <td data-k="Why" className="why">{l.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 className="sub">Cells it flagged</h3>
      <Tally items={[
        { k: 'wrong cells flagged, right reason', v: s.cells_caught },
        { k: 'wrong cells missed', v: s.cells_missed, miss: true },
        { k: 'false alarms', v: s.cells_false_alarm },
      ]} />
      <ul className="prose">
        {missed.map(m => <li key={m.cell}><code className="miss">{m.cell}</code> <span className="muted">missed: {m.why}</span></li>)}
      </ul>
      <p className="small muted mt-1 prose">It flagged May's total (<code>Canada!B6</code>) as possibly unadjusted, with low confidence, and missed July and both e-commerce cells.</p>

      <div className="note mt-2">
        <span className="label">Where it was wrong</span>
        <p>Claude wrote: <q>{obs.claude_observation}</q></p>
        <p className="mt-1">
          The subtraction is right: <span className="num">{n(obs.recomputed)}</span>. The conclusion is not. The territories' real total is{' '}
          <span className="num">{n(obs.trusted_territories_total)}</span>. The extra <span className="num">{n(obs.gap)}</span> is Quebec's stale value
          (<code>Provinces_East!B9</code>, off by <span className="num">{n(Math.abs(obs.gap_explained_by[0].difference_thousands))}</span>) plus{' '}
          <span className="num">{Math.abs(obs.unexplained_remainder_thousands)}</span> of rounding. The number that would have exposed the stale cell was on its screen.
        </p>
      </div>

      <details className="mt-2">
        <summary>Claude's prompt and verbatim output</summary>
        <pre className="code wrap">{mapping.prompt}</pre>
        <pre className="code wrap">{mapping.raw_output}</pre>
      </details>
    </>
  )
}

type Status = 'all' | 'pass' | 'revised' | 'differs, likely revised' | 'not in table' | 'fail'

export function Extraction() {
  const s = extraction.summary
  const [filter, setFilter] = useState<Status>('all')
  const [all, setAll] = useState(false)
  const matching = extraction.figures.filter(f => filter === 'all' || f.status === filter)
  const rows = all ? matching : matching.slice(0, 12)
  const fx = (v: number | null, unit: string) => (v === null ? 'n/a' : unit === 'percent' || unit.endsWith('billions') ? v.toFixed(1) : String(v))
  const opts: [Status, number][] = [['all', s.extracted], ['pass', s.pass], ['revised', s.revised], ['differs, likely revised', s.differs_likely_revised], ['not in table', s.not_in_table], ['fail', s.fail]]
  return (
    <>
      <p className="prose">
        {claudeRunLine} It read both releases of The Daily as plain text (September data, released 2026-11-20, and August data, released 2026-10-23)
        and returned each figure as JSON with the sentence it came from. Code then checks: is the sentence in the release, is the number in the sentence,
        and does it equal the table at The Daily's precision.
      </p>
      <Tally items={[
        { k: 'figures extracted', v: s.extracted },
        { k: 'sentence found verbatim', v: `${s.faithful_to_text} of ${s.extracted}` },
        { k: 'checked against the table', v: s.checked_against_table },
        { k: "equal today's table", v: s.pass },
        { k: 'revised since (October text)', v: s.revised + s.differs_likely_revised },
        { k: 'failed', v: s.fail },
      ]} />
      <p className="prose small muted">
        The {s.revised} "revised" figures match the October release's own Table 1 and differ today only because August was revised.
        The {s.differs_likely_revised} "differs, likely revised" are August e-commerce figures with no first-published table to confirm them.
        {' '}{s.not_in_table} are outside this table (core retail, volume, the advance estimate, Toronto and Vancouver).
      </p>
      <div className="seg mt-2" role="group" aria-label="Filter by result">
        {opts.map(([k, c]) => <button key={k} type="button" aria-pressed={filter === k} onClick={() => { setFilter(k); setAll(false) }}>{k}<span className="n">{c}</span></button>)}
      </div>
      <div className="table-wrap">
        <table className="data stack">
          <thead><tr><th>Release</th><th>Figure</th><th className="num">Extracted</th><th className="num">Table</th><th>Result</th><th>Source sentence</th></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={6} className="muted">None. Every checkable figure either equals the table or is explained by the August revision.</td></tr>}
            {rows.map((f, i) => (
              <tr key={i} className={f.status === 'fail' ? 'is-miss' : undefined}>
                <td data-k="Release" className="num">{f.release_date}</td>
                <td data-k="Figure">{f.geo}, {f.series.replaceAll('_', ' ')}, {f.measure.replaceAll('_', ' ')}, {f.ref_month}</td>
                <td data-k="Extracted" className="num">{fx(f.value, f.unit)}{f.unit === 'percent' ? '%' : ` ${f.unit.replace('CAD ', '')}`}</td>
                <td data-k="Table" className="num">{fx(f.table_value_today, f.unit)}</td>
                <td data-k="Result"><b>{f.status}</b><div className="why small">{f.why}</div></td>
                <td data-k="Sentence" className="why">{f.source_sentence}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {matching.length > rows.length && (
        <button type="button" className="btn ghost more" onClick={() => setAll(true)}>Show all {matching.length}</button>
      )}
    </>
  )
}
