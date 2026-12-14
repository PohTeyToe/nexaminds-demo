import { useState } from 'react'
import { CLI, MODEL, extraction, mapping, mappingVerdicts } from './data'
import { Tally, n } from './ui'

const RUN_DATE = mapping.run_utc.slice(0, 10)
export const claudeRunLine = `Claude (${MODEL}) through the ${CLI}, run ${RUN_DATE} with no tools and no project files.`

type Cell = (typeof mappingVerdicts.lines)[number]['cells'][number]

/** ["Canada!D5", "Canada!D6", "Canada!D7"] -> "Canada!D5 to D7" */
function cellRanges(ids: string[]): string {
  const groups = new Map<string, number[]>()
  for (const id of ids) {
    const [, sheet, col, row] = id.match(/^(\w+)!([A-Z]+)(\d+)$/)!
    const k = `${sheet}!${col}`
    groups.set(k, [...(groups.get(k) ?? []), Number(row)])
  }
  const out: string[] = []
  for (const [k, rows] of groups) {
    rows.sort((a, b) => a - b)
    const col = k.split('!')[1]
    const runs: string[] = []
    for (let i = 0; i < rows.length; i++) {
      let j = i
      while (j + 1 < rows.length && rows[j + 1] === rows[j] + 1) j++
      runs.push(j - i >= 2 ? `${col}${rows[i]} to ${col}${rows[j]}` : rows.slice(i, j + 1).map(r => `${col}${r}`).join(', '))
      i = j
    }
    out.push(`${k.split('!')[0]}!${runs.join(', ')}`)
  }
  return out.join('; ')
}

const ISSUE: Record<string, string> = { unit: 'dollars, not thousands', adjustment: 'unadjusted under an adjusted label', timing: 'stale month', definition: 'e-commerce counted twice' }

export function Profile() {
  const s = mappingVerdicts.summary
  const cells: Cell[] = mappingVerdicts.lines.flatMap(l => l.cells)
  const group = (pick: (c: Cell) => boolean) => {
    const by = new Map<string, string[]>()
    for (const c of cells.filter(pick)) by.set(c.check_found!, [...(by.get(c.check_found!) ?? []), c.figure_id])
    return [...by].map(([issue, ids]) => ({ issue, ids }))
  }
  const caught = group(c => !c.guided && c.agreement === 'caught')
  const missed = group(c => c.agreement === 'missed')
  const guided = group(c => c.guided)
  const obs = mappingVerdicts.observation_checks[0]
  const rest = obs.unexplained_remainder_thousands
  return (
    <>
      <p className="prose">
        {claudeRunLine} It got the workbook without its MOCK banner and the contract without its checks. <b>That contract says e-commerce sits
        inside the total and must never be added to it, so Claude's catch of the double count was guided</b>, and is not scored. Neither are grain,
        keys and the time convention, which the contract also gave. Its time convention calls earlier months final: wrong, but copied from an error in my contract at the time.
      </p>

      <Tally items={[
        { k: `wrong cells it found on its own, of ${s.cells_wrong_scored}`, v: s.cells_caught },
        { k: 'missed', v: s.cells_missed, miss: true },
        { k: 'false alarms', v: s.cells_false_alarm },
        { k: 'checkable sheets, unit right', v: `${s.profile_checks_passed} of ${s.profile_checks_total}` },
      ]} />

      <div className="two">
        <div>
          <h3 className="sub">The cells</h3>
          <ul className="cell-list">
            {caught.map(g => <li key={`c${g.issue}`}><b>Found:</b> <code>{cellRanges(g.ids)}</code> <span className="muted">({ISSUE[g.issue]})</span></li>)}
            {missed.map(g => <li key={`m${g.issue}`} className="miss"><b>Missed:</b> <code>{cellRanges(g.ids)}</code> <span>({ISSUE[g.issue]})</span></li>)}
            {guided.map(g => <li key={`g${g.issue}`}><b>Guided:</b> <code>{cellRanges(g.ids)}</code> <span className="muted">({ISSUE[g.issue]}; flagged)</span></li>)}
          </ul>
        </div>
        <div className="note">
          <span className="label">Where it was wrong</span>
          <p>Claude wrote: <q>{obs.claude_observation}</q></p>
          <p className="mt-1">
            The subtraction is right: <span className="num">{n(obs.recomputed)}</span>. The conclusion is not. The territories' real total is{' '}
            <span className="num">{n(obs.trusted_territories_total)}</span>. The extra <span className="num">{n(obs.gap)}</span> is Quebec's stale value
            (<code>Provinces_East!B9</code>, off by <span className="num">{n(Math.abs(obs.gap_explained_by[0].difference_thousands))}</span>)
            {rest ? <> {rest < 0 ? 'less' : 'plus'} <span className="num">{n(Math.abs(rest))}</span> of rounding</> : null}. The number that would have
            exposed the stale cell was on its screen.
          </p>
        </div>
      </div>

      <details className="mt-2">
        <summary>What it inferred, and the verdict on each of its {mappingVerdicts.lines.length} mapping lines</summary>
        <div className="table-wrap mt-1">
          <table className="data stack">
            <thead><tr><th>Item</th><th>Claude said</th><th>Check</th></tr></thead>
            <tbody>
              {mappingVerdicts.profile_checks.map(c => (
                <tr key={c.item}>
                  <td data-k="Item">{c.item.replace('unit_by_sheet.', 'Unit, ').replace('grain_columns', 'Grain').replace('keys', 'Keys').replace('time_convention', 'Time')}</td>
                  <td data-k="Claude said">{c.item === 'time_convention' ? <q>{String(c.claude)}</q> : <code>{Array.isArray(c.claude) ? c.claude.join(', ') : String(c.claude)}</code>}</td>
                  <td data-k="Check" className={(c as { graded?: string }).graded === 'wrong' ? 'miss' : undefined}>{c.pass === true ? 'right: the values reconcile in this unit' : c.rule}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="table-wrap mt-2">
          <table className="data stack">
            <thead><tr><th>Line</th><th>Column</th><th>Claude proposed</th><th>Verdict</th><th>Why (plain code)</th></tr></thead>
            <tbody>
              {mappingVerdicts.lines.map(l => (
                <tr key={l.id}>
                  <td data-k="Line"><code>{l.id}</code></td>
                  <td data-k="Column"><code>{l.sheet}!{l.column}</code> {l.header}</td>
                  <td data-k="Claude proposed">
                    {l.claude_load
                      ? <>load as {l.claude_target.sales}, {l.claude_target.adjustment.toLowerCase()}{l.claude_target.multiplier_to_thousands !== 1 && <>, multiply by <code>{l.claude_target.multiplier_to_thousands}</code></>}</>
                      : <>do not load (derived)</>}
                  </td>
                  <td data-k="Verdict">{l.verdict}{l.guided && <span className="tag">guided</span>}</td>
                  <td data-k="Why" className="why">
                    {l.reason.split('; ').map((part, i) => <span key={i} className={part.startsWith('Claude missed') ? 'miss' : undefined}>{i ? '; ' : ''}{part}</span>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <details>
        <summary>Claude's prompt and verbatim output</summary>
        <pre className="code">{mapping.prompt}</pre>
        <pre className="code">{mapping.raw_output}</pre>
      </details>
    </>
  )
}

type Status = 'all' | 'pass' | 'revised' | 'revised, shown by rounding' | 'not in table' | 'fail'

/** 75.3 in "CAD billions" -> "$75.3 billion"; 0.8 "percent" -> "0.8%". */
function shown(v: number | null, unit: string): string {
  if (v === null) return 'n/a'
  if (unit === 'percent') return `${v.toFixed(1)}%`
  const u = unit.replace('CAD ', '').replace(/s$/, '')
  return `$${u === 'billion' ? v.toFixed(1) : n(v)} ${u}`
}

export function Extraction() {
  const s = extraction.summary
  const [filter, setFilter] = useState<Status>('all')
  const rows = extraction.figures.filter(f => filter === 'all' || f.status === filter)
  const opts: [Status, number][] = [['all', s.extracted], ['pass', s.pass], ['revised', s.revised], ['revised, shown by rounding', s.revised_by_rounding], ['not in table', s.not_in_table], ['fail', s.fail]]
  return (
    <>
      <p className="prose">
        {claudeRunLine} It returned each figure with its sentence. Code checks the sentence is in the release, the unit fits the measure, the number
        is in the sentence in that unit, and it equals the table at The Daily's precision.
      </p>
      <Tally items={[
        { k: 'figures extracted', v: s.extracted },
        { k: 'sentence found verbatim', v: `${s.faithful_to_text} of ${s.extracted}` },
        { k: `equal the 2026-11-20 table, of ${s.checked_against_table}`, v: s.pass },
        { k: 'revised since', v: s.revised },
        { k: 'revised, shown by rounding', v: s.revised_by_rounding },
        { k: 'failed', v: s.fail },
      ]} />
      <p className="prose small muted">
        The {s.revised} revised figures are August as the October release printed it, confirmed by that release's own Table 1. The other{' '}
        {s.revised_by_rounding} are August e-commerce, which The Daily prints only in its text, so no table gives the first value. Rounding alone
        shows the revision: "$5.6 billion" stands for $5.55 to $5.65 billion and the 2026-11-20 table has $5.69 billion (5,692,241 thousand); "1.1%"
        stands for 1.05% to 1.15% and the table gives 1.29%. {s.not_in_table} more are outside this table (core retail, volume, the advance
        estimate, two cities).
      </p>
      <details className="mt-1">
        <summary>All {s.extracted} figures with their source sentences</summary>
        <div className="seg mt-1" role="group" aria-label="Filter by result">
          {opts.map(([k, c]) => <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>{k}<span className="n">{c}</span></button>)}
        </div>
        <div className="table-wrap">
          <table className="data stack">
            <thead><tr><th>Release</th><th>Figure</th><th className="num">Extracted</th><th className="num">2026-11-20 table</th><th>Result</th><th>Source sentence</th></tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={6} className="muted">None. Every checkable figure either equals the table or is explained by the August revision.</td></tr>}
              {rows.map((f, i) => (
                <tr key={i} className={f.status === 'fail' ? 'is-miss' : undefined}>
                  <td data-k="Release" className="num">{f.release_date}</td>
                  <td data-k="Figure">{f.geo}, {f.series.replaceAll('_', ' ')}, {f.measure.replaceAll('_', ' ')}, {f.ref_month}</td>
                  <td data-k="Extracted" className="num">{shown(f.value, f.unit)}</td>
                  <td data-k="2026-11-20 table" className="num">{shown(f.table_value_today, f.unit)}</td>
                  <td data-k="Result"><b>{f.status}</b><div className="why small">{f.why}</div></td>
                  <td data-k="Sentence" className="why">{f.source_sentence}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  )
}
