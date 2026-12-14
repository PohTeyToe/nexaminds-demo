import { useEffect, useMemo, useState } from 'react'
import {
  CLEAN,
  SCENARIOS,
  STAGES,
  blocked,
  check,
  checkArgs,
  runPipeline,
  settle,
  stagesFor,
  type Claim,
  type Knobs,
} from '../lib/lab'
import { FIRST_MONTH, GEOS, LATEST_MONTH, PINNED_RELEASE, TABLE, shiftMonth, unsettled } from '../lib/retail'
import { monthName, grouped } from '../lib/causes'
import { cellDigits } from '../lib/parse'
import { callTool } from './mcpClient'
import { corroborates, preset, verdict } from './briefing'
import { tableUrl } from './data'
import { Source, n } from './ui'
import { Causes, shortDiff } from './Causes'

const months: string[] = []
for (let m = LATEST_MONTH; m >= FIRST_MONTH; m = shiftMonth(m, 1)) months.push(m)
const labels: Record<string, string> = {
  workbook: 'Count online sales twice',
  unadjusted: 'Skip seasonal adjustment',
  stale: 'Use last month',
  dollars: 'Write dollars',
  first: 'Use the first release',
  two: 'Mix two errors',
  clean: 'Fix the report',
}

export function Pipeline({ initial }: { initial: string }) {
  const [state, setState] = useState(() => preset(initial))
  const { claim, knobs, id } = state
  const [typed, setTyped] = useState<string | null>(null)
  const [server, setServer] = useState('')
  const run = runPipeline(claim, knobs)
  const cell = typed === null ? run.cell : (cellDigits(typed) ?? '')
  const result = useMemo(() => (cell ? check(claim, cell) : null), [claim, cell])
  useEffect(() => {
    setServer('')
    if (!result) return
    let active = true
    const t = setTimeout(() => {
      callTool('explain_difference', checkArgs(claim, cell), 'Retail lab').then((call) => {
        if (active)
          setServer(
            !call.ok
              ? 'Server unavailable. Showing the browser check.'
              : corroborates(call.result, result)
                ? 'The server returned the same answer.'
                : 'Server answer unverified. See the call log.'
          )
      })
    }, 300)
    return () => {
      active = false
      clearTimeout(t)
    }
  }, [claim, cell, result])
  const traced = result?.fit && !unsettled(result) ? stagesFor(result.explained_by) : []
  const change = (claim: Claim, knobs: Knobs) => {
    setTyped(null)
    setState({ claim, knobs: settle(claim, knobs), id: '' })
  }
  return (
    <>
      <div className="split lab">
        <div>
          <p className="intro">
            At EverestLabs, Claude leaves the math to a tool. Pick a retail mistake to see that approach in action.
          </p>
          <div className="presets" role="group" aria-label="Retail scenarios">
            {SCENARIOS.map((s) => (
              <button
                key={s.id}
                aria-pressed={id === s.id && typed === null}
                onClick={() => {
                  setTyped(null)
                  setState(preset(s.id))
                }}
              >
                {labels[s.id]}
              </button>
            ))}
          </div>
          <details>
            <summary>Change each stage yourself</summary>
            <div className="grid">
              <label>
                Place
                <select value={claim.geo} onChange={(e) => change({ ...claim, geo: e.target.value }, knobs)}>
                  {GEOS.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
              </label>
              <label>
                Month
                <select value={claim.month} onChange={(e) => change({ ...claim, month: e.target.value }, knobs)}>
                  {months.map((m) => (
                    <option value={m} key={m}>
                      {monthName(m)}
                    </option>
                  ))}
                </select>
              </label>
              {STAGES.map((s, i) => (
                <label key={s.id}>
                  {i + 1}. {s.name}
                  <select
                    value={knobs[s.key]}
                    onChange={(e) => change(claim, { ...knobs, [s.key]: s.options[e.target.selectedIndex].value })}
                  >
                    {s.options.map((o) => (
                      <option key={o.value} value={o.value} disabled={!!blocked(claim, knobs, s.id, o.value)}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
              <label>
                Cell in CAD thousands
                <input value={typed ?? run.cell} inputMode="decimal" onChange={(e) => setTyped(e.target.value)} />
              </label>
            </div>
            {typed !== null && <button onClick={() => setTyped(null)}>Undo typing</button>}
            <p className="fine">
              Online sales are available for Canada. To try the first print, pick “Use the first release” above.
            </p>
            <button onClick={() => change(claim, CLEAN)}>Reset stages</button>
          </details>
        </div>
        <div className="receipt ticket" aria-live="polite">
          <p className="tag">
            Mock report · {claim.geo} · {monthName(claim.month)}
          </p>
          <p className="fine">Total retail sales · seasonally adjusted · CAD thousands</p>
          {!result ? (
            <p role="alert">Enter a number in thousands.</p>
          ) : (
            <>
              <div key={cell + claim.geo} className="ticket-values">
                <div>
                  <span>Report</span>
                  <strong>{grouped(cell)}</strong>
                </div>
                <div>
                  <span>Statistics Canada</span>
                  <strong>{n(result.trusted.value)}</strong>
                </div>
              </div>
              <div className="stamp" key={JSON.stringify(result.claimed)}>
                {unsettled(result)
                  ? 'Check the label'
                  : result.chip === 'match' && result.fit === 'exact' && result.difference_thousands === 0
                    ? 'Exact match'
                    : result.chip === 'unit error'
                      ? 'Check units'
                      : result.chip === 'match'
                        ? 'Within rounding'
                        : shortDiff(result.difference_thousands) +
                          (result.difference_thousands > 0 ? ' over' : ' under')}
              </div>
              <ol className="route" aria-label="Where the check leads" key={cell}>
                {STAGES.map((stage, i) => (
                  <li key={stage.id} className={traced.includes(stage.id) ? 'found' : ''}>
                    <span>{i + 1}</span>
                    {stage.name}
                  </li>
                ))}
              </ol>
              <h3 className={unsettled(result) || result.chip !== 'match' ? 'miss' : 'ok'}>{verdict(result)}</h3>
              <p>{result.sentence}</p>
              <p className="fine">
                {server || 'Asking the read-only server…'} <a href="#agents">View tools</a>
              </p>
              <details>
                <summary>How the numbers compare</summary>
                <p className="fine">
                  The tool gets only the cell and its label. It tests each explanation against the source.
                </p>
                {typed === null &&
                  run.reads.map((r) => (
                    <p className="fine" key={r.label}>
                      {r.label} {r.csv_line && <>· CSV line {r.csv_line}</>} · {n(r.value)}
                    </p>
                  ))}
                <Causes
                  rows={result.candidates}
                  winner={unsettled(result) ? null : result.explained_by}
                  runKey={JSON.stringify(result.claimed)}
                />
              </details>
            </>
          )}
          <Source url={tableUrl}>
            Table {TABLE} · CSV · {PINNED_RELEASE}
          </Source>
        </div>
      </div>
    </>
  )
}
