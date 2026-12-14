import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  CLEAN,
  STAGES,
  blocked,
  checkArgs,
  runPipeline,
  settle,
  tracedStages,
  type Check,
  type Claim,
  type Knobs,
} from '../lib/lab'
import { checkRetailText } from '../lib/checker'
import { FIRST_MONTH, GEOS, LATEST_MONTH, PINNED_RELEASE, TABLE, shiftMonth, unsettled } from '../lib/retail'
import { cmp } from '../lib/exact'
import { grouped, monthName } from '../lib/causes'
import { callTool } from './mcpClient'
import { caseStudy, corroborates, example, openingCase, preset, verdict } from './briefing'
import { figures, mappingVerdicts, tableUrl } from './data'
import { Source, billions, n } from './ui'
import { Causes, shortDiff } from './Causes'
import { Rail } from './Line'

const months: string[] = []
for (let m = LATEST_MONTH; m >= FIRST_MONTH; m = shiftMonth(m, 1)) months.push(m)
const faults = {
  release: ['first', 'First print'],
  series: ['workbook', 'Double count'],
  adjustment: ['unadjusted', 'Skip adjustment'],
  period: ['stale', 'Last month'],
  unit: ['dollars', 'Wrong units'],
}
const opening = example(openingCase)
const review = mappingVerdicts.summary
const evaluations = mappingVerdicts.lines.flatMap((line) => line.cells)
function evidenceFor(r: Check) {
  const rows = figures.filter(
    (f) =>
      f.unit === 'CAD thousands' &&
      f.trace.transform.claimed_coordinate.geo === r.claimed.geo &&
      f.trace.transform.claimed_coordinate.ref_date === r.claimed.month &&
      f.trusted_value === r.trusted.value &&
      f.workbook_value !== null &&
      cmp(f.workbook_value, r.claimed.value) === 0 &&
      f.explained_by === r.explained_by
  )
  // The report cell and its formula input Canada!D10 have the same amount.
  const row = rows.find((f) => f.figure_id === 'Summary!B5') ?? rows[0]
  const cell = row && evaluations.find((c) => c.figure_id === row.figure_id)
  if (cell?.guided && cell.agreement === 'caught')
    return { id: cell.figure_id, label: 'Claude caught this one, with a hint' }
  if (cell?.agreement === 'missed')
    return { id: cell.figure_id, label: `One of ${review.cells_missed} Claude missed` }
  return null
}

const openingEvidence = evidenceFor(opening.result)!

function diagnosis(r: Check, unexplainedGap: string | null) {
  const h = r.explained_by ?? ''
  if (unsettled(r)) return ['Several causes fit', r.sentence]
  const gap = Number(r.difference_thousands)
  const amount = shortDiff(gap) + (gap > 0 ? ' too high' : ' too low')
  if (h === 'total plus e-commerce, seasonally adjusted')
    return [
      amount,
      `The ${billions(r.trusted.value)} total includes online sales. Counting them twice gives ${billions(Number(r.claimed.value))}.`,
    ]
  if (h.startsWith('other adjustment'))
    return [amount, 'This is the unadjusted total. The report calls for seasonally adjusted sales.']
  if (h.startsWith('other row: ')) return ['Wrong label', r.sentence]
  if (h.includes(' month: '))
    return [
      gap < 0 ? shortDiff(gap) + ' short' : amount,
      `${monthName(h.split(': ')[1])} filed under ${monthName(r.trusted.month)}.`,
    ]
  if (r.chip === 'unit error')
    return ['Wrong units', `The figure is in ${h.split(',')[0]}. The report expects CAD thousands.`]
  if (r.chip === 'rounded publication') return ['Rounded publication', r.sentence]
  if (h.endsWith('revised since'))
    return [
      'Earlier release',
      `The original release printed ${grouped(r.claimed.value)} thousand. The table now shows ${n(r.trusted.value)} thousand.`,
    ]
  if (r.chip === 'match')
    return [verdict(r), r.fit === 'exact' ? 'The report and the selected table entry agree.' : r.sentence]
  if (unexplainedGap) return ['Unexplained', unexplainedGap]
  return [verdict(r), r.sentence]
}

export function Pipeline({ pause, showProfile }: { pause: ReactNode; showProfile: (id: string) => void }) {
  const [state, setState] = useState(() => preset(openingCase))
  const { claim, knobs, id } = state
  const [typed, setTyped] = useState<string | null>(null)
  const [server, setServer] = useState('')
  const [replay, setReplay] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const run = runPipeline(claim, knobs)
  const cell = typed ?? grouped(run.cell)
  const check = useMemo(
    () => checkRetailText(cell, { ...claim, sales: 'Total retail sales', adjustment: 'Seasonally adjusted' }),
    [claim, cell]
  )
  const result = 'error' in check ? null : check.result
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
                ? 'Server agrees.'
                : 'Server answer unverified. See the call log.'
          )
      })
    }, 300)
    return () => {
      active = false
      clearTimeout(t)
    }
  }, [claim, cell, result])

  const traced = result?.fit && !unsettled(result) ? tracedStages(result) : []
  const broken =
    id === 'two' && typed === null && result?.chip === 'unexplained'
      ? STAGES.filter((stage) => run.planted.includes(stage.id)).map((stage) => stage.name)
      : []
  const stop = STAGES.findIndex((s) => traced.includes(s.id))
  const status = stop >= 0 ? 'fault' : result?.chip === 'match' && !unsettled(result) ? 'clear' : 'unknown'
  const evidence = result && result.fit === 'exact' ? evidenceFor(result) : null
  const [title, reason] = 'error' in check ? ['Check the number', check.error] : diagnosis(check.result, check.gap)
  const change = (claim: Claim, knobs: Knobs, keepValue = false) => {
    if (!keepValue) setTyped(null)
    setState({ claim, knobs: settle(claim, knobs), id: '' })
    setReplay((i) => i + 1)
  }
  const pick = (key: string) => {
    setTyped(null)
    setState(preset(key))
    setReplay((i) => i + 1)
  }
  const edit = (text: string) => {
    setTyped(text)
    setReplay((i) => i + 1)
  }
  const value = 'error' in check ? '?' : grouped(check.parsed.value)
  return (
    <section className="lab" id="pipeline" aria-label="Retail checker">
      <div className="wrap lab-head">
        <div>
          <div className="context">
            <a className="finding" href="#profile" onClick={() => showProfile(openingEvidence.id)}>
              Recorded review · mock sheet <span>↘</span>
            </a>
          </div>
          <h1>
            Claude missed {opening.claim.geo}’s <em>{shortDiff(opening.gap)} error.</em> Code caught it.
          </h1>
          <p className="review-counts">
            Two read-only tools follow <Source url={caseStudy.url}>Nexaminds’ EverestLabs design.</Source>
          </p>
        </div>
        <div className={'diagnosis ' + status} aria-live="polite" aria-atomic="true">
          <div>
            <span className="signal" />
            <b>{stop >= 0 ? `${stop + 1} · ${STAGES[stop].name}` : 'Result'}</b>
            {evidence && <a href="#profile" onClick={() => showProfile(evidence.id)}>{evidence.label}</a>}
          </div>
          <h2>{title}</h2>
          <p>{reason}</p>
          {broken.length > 0 && (
            <p>You broke {broken.join(' and ')}. The checker tests them separately.</p>
          )}
        </div>
      </div>
      <div className="wrap console">
        <label>
          Geography
          <select value={claim.geo} onChange={(e) => change({ ...claim, geo: e.target.value }, knobs, true)}>
            {GEOS.map((g) => (
              <option key={g} label={g} value={g} />
            ))}
          </select>
        </label>
        <label>
          Month
          <select value={claim.month} onChange={(e) => change({ ...claim, month: e.target.value }, knobs, true)}>
            {months.map((m) => (
              <option key={m} label={monthName(m)} value={m} />
            ))}
          </select>
        </label>
        <label className="entry">
          Report · CAD thousands
          <input
            aria-label="Report figure"
            ref={input}
            spellCheck={false}
            autoComplete="off"
            value={cell}
            onFocus={(e) => e.target.select()}
            onChange={(e) => edit(e.target.value)}
          />
          <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
            <path d="m3 13 10-10 4 4L7 17l-5 1Zm8-8 4 4" fill="none" stroke="currentColor" strokeWidth="1.8" />
          </svg>
        </label>
        <div className="reference">
          <abbr title="Statistics Canada">StatCan</abbr>{' '}
          <strong>{n(result?.trusted.value ?? runPipeline(claim, CLEAN).reads[0].value)}</strong>
        </div>
        {typed !== null && !('error' in check) && (
          <small>{check.parsed.unit ? `Read as ${value} CAD thousands.` : 'Assumed CAD thousands.'}</small>
        )}
      </div>
      <div className="wrap rail-tools">
        <b>Break a stage</b>
        <button aria-pressed={id === 'two' && typed === null} onClick={() => pick('two')}>
          Two errors
        </button>
        <button aria-label="Fix it" onClick={() => change(claim, CLEAN)}>Fix</button>
        {typed !== null && <button onClick={() => setTyped(null)}>Undo</button>}
        {pause}
      </div>
      <Rail
        stop={stop < 0 ? (status === 'clear' ? 4 : 2) : stop}
        figure={value}
        replay={replay}
        state={status}
        onStage={(i) => pick(faults[STAGES[i].id][0])}
        onEdit={() => {
          input.current?.focus()
          input.current?.select()
        }}
      />
      <div className="stations" role="group" aria-label="Break a stage">
        {STAGES.map((s, i) => {
          const [scenario, action] = faults[s.id]
          const detected = traced.includes(s.id)
          return (
            <button
              key={s.id}
              onClick={() => pick(scenario)}
              title={action}
              aria-pressed={detected}
              aria-label={`${i + 1}. ${s.name}: ${action}`}
            >
              <span>{i + 1}</span>
              <b>{s.name}</b>
            </button>
          )
        })}
      </div>
      <div className="wrap below-line">
        <div className="modes">
          <details>
            <summary>Edit stages</summary>
            <div className="grid">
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
            </div>
            <p className="fine">
              Online sales are available for Canada. First print uses an earlier release of the adjusted total.
            </p>
            <button onClick={() => change(claim, CLEAN)}>Reset stages</button>
          </details>
          <details>
            <summary>Show calculations</summary>
            {result && (
              <>
                <h3>{verdict(result)}</h3>
                <p>{result.sentence}</p>
                <p className="fine">
                  Only the value and label reach the checker. The target is seasonally adjusted retail sales in CAD
                  thousands.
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
                <Source url={tableUrl}>
                  Table {TABLE} · CSV · {PINNED_RELEASE}
                </Source>
              </>
            )}
            {!result && <p>{reason}</p>}
          </details>
        </div>
        <a className="server" href="#agents">
          {server || (result ? 'Checking…' : 'View tools')}
        </a>
      </div>
    </section>
  )
}
