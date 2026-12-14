import { useEffect, useMemo, useRef, useState } from 'react'
import { grouped, monthName } from '../lib/causes'
import { DECIMAL_TEXT } from '../lib/exact'
import { dailyRefs, findRow, FIRST_MONTH, GEOS, LATEST_MONTH, PINNED_RELEASE, shiftMonth, TABLE, unsettled } from '../lib/retail'
import { Causes } from './Causes'
import { CLEAN, SCENARIOS, STAGES, blocked, check, checkArgs, runPipeline, settle, stagesFor, type Claim, type Knobs, type StageId } from '../lib/lab'
import { callTool, type Call } from './mcpClient'

const MONTHS: string[] = []
for (let m = LATEST_MONTH; m >= FIRST_MONTH; m = shiftMonth(m, 1)) MONTHS.push(m)

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
const TOUR = SCENARIOS.filter(s => s.id !== 'clean')
const TOUR_MS = 6500

/** The cell as a person would read it: 80993895 -> "80,993,895", 75311.4 -> "75,311.4". */
const showCell = (cell: string) => {
  const [i, f] = cell.split('.')
  return grouped(i) + (f !== undefined ? `.${f}` : '')
}

const stageName = (id: StageId) => STAGES.find(s => s.id === id)!.name
const stageNo = (id: StageId) => STAGES.findIndex(s => s.id === id) + 1
const list = (ids: StageId[]) => { const n = ids.map(stageName); return n.length < 3 ? n.join(' and ') : `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` }

// The headline's numbers and its source, from the data.

/** The live server gave the same answer: same chip, cause, fit, official value and sentence. */
function sameAnswer(r: Record<string, unknown> | null, local: ReturnType<typeof check>): boolean {
  if (!r) return false
  const t = r.trusted as { value?: number } | undefined
  return r.chip === local.chip && r.explained_by === local.explained_by && r.fit === local.fit
    && t?.value === local.trusted.value && r.sentence === local.sentence
}

const SEP_TOTAL = findRow('Canada', 'Total retail sales', 'Seasonally adjusted', LATEST_MONTH)!
const SEP_ECOM = findRow('Canada', 'Retail e-commerce sales', 'Seasonally adjusted', LATEST_MONTH)!
const ECOM_SENTENCE = dailyRefs('Canada', 'Retail e-commerce sales', 'Seasonally adjusted', LATEST_MONTH)[0]
const short = (thousands: number) => `$${(thousands / 1e6).toFixed(1)}B`

export function Headline() {
  return (
    <div className="hero-head">
      <p className="kicker">Your posting: "differences in definitions or timing are identified early."</p>
      <h1 id="hero-h">
        Canada's {monthName(LATEST_MONTH).split(' ')[0]} retail, {short(SEP_TOTAL.value)}, already includes e‑commerce. <em>Count it twice: {short(SEP_TOTAL.value + SEP_ECOM.value)}.</em>
      </h1>
      {ECOM_SENTENCE && (
        <p className="source">
          E-commerce is "{ECOM_SENTENCE.text.match(/accounting for [^,]+/)?.[0]}" (<a href={ECOM_SENTENCE.url} target="_blank" rel="noreferrer">The Daily, {ECOM_SENTENCE.release_date}</a>).
        </p>
      )}
    </div>
  )
}

export function Pipeline() {
  const [claim, setClaim] = useState<Claim>(TOUR[0].claim)
  const [knobs, setKnobs] = useState<Knobs>({ ...CLEAN, ...TOUR[0].knobs })
  const [scenario, setScenario] = useState<string | null>(TOUR[0].id)
  const [typed, setTyped] = useState<string | null>(null)
  const [touring, setTouring] = useState(() => !reduced())
  const [paused, setPaused] = useState(false)
  const [mcp, setMcp] = useState<{ call: Call; same: boolean } | null>(null)

  const run = useMemo(() => runPipeline(claim, knobs), [claim, knobs])
  const raw = typed === null ? run.cell : typed.replace(/[,\s]/g, '')
  const valid = DECIMAL_TEXT.test(raw) && !/e/i.test(raw) && raw.length <= 24
  const result = useMemo(() => (valid ? check(claim, raw) : null), [claim, raw, valid])
  const found = result ? stagesFor(result.explained_by) : []
  const runKey = `${claim.geo}|${claim.month}|${raw}`

  // Tour: one planted error after another until the visitor touches anything.
  const step = useRef(0)
  useEffect(() => {
    if (!touring || paused) return
    const t = setInterval(() => {
      step.current = (step.current + 1) % TOUR.length
      const s = TOUR[step.current]
      setClaim(s.claim); setKnobs({ ...CLEAN, ...s.knobs }); setScenario(s.id); setTyped(null)
    }, TOUR_MS)
    return () => clearInterval(t)
  }, [touring, paused])

  // Ask the live MCP server the same question, with the same two inputs.
  useEffect(() => {
    setMcp(null)
    if (!result) return
    let live = true
    const t = setTimeout(() => {
      callTool('explain_difference', checkArgs(claim, raw), 'Pipeline').then(call => {
        if (!live) return
        setMcp({ call, same: sameAnswer(call.result, result) })
      })
    }, 450)
    return () => { live = false; clearTimeout(t) }
  }, [claim, raw, result])

  const touch = () => setTouring(false)
  const playing = touring && !paused
  const togglePlay = () => { if (playing) setPaused(true); else { setPaused(false); setTouring(true) } }
  const setKnob = (key: keyof Knobs, value: Knobs[keyof Knobs]) => {
    touch(); setTyped(null); setScenario(null)
    setKnobs(k => settle(claim, { ...k, [key]: value }))
  }
  const pick = (id: string) => {
    const s = SCENARIOS.find(x => x.id === id)!
    touch(); setTyped(null); setScenario(id); setClaim(s.claim); setKnobs({ ...CLEAN, ...s.knobs })
  }
  const setClaimPart = (part: Partial<Claim>) => {
    touch(); setTyped(null); setScenario(null)
    const c = { ...claim, ...part }
    setClaim(c); setKnobs(k => settle(c, k))
  }

  const off = result && result.chip !== 'match'
  const planted = typed !== null ? null : run.planted
  const same = planted && found.length > 0 && planted.length === found.length && planted.every(p => found.includes(p))
  const mock = SCENARIOS.find(s => s.id === scenario)?.mock

  return (
    <div className={`lab${playing ? ' touring' : ''}${paused ? ' paused' : ''}`}>
      <div className="lab-bar">
        <p className="try-line">Break any stage. The checker sees only the final number.</p>
        <div className="scenarios" role="group" aria-label="Scenarios">
          {SCENARIOS.map(s => (
            <button key={s.id} type="button" aria-pressed={scenario === s.id} onClick={() => pick(s.id)}>
              {s.label}{s.mock && <span className="tag-mock">mock</span>}
            </button>
          ))}
        </div>
        <button type="button" className="pause" onClick={togglePlay} aria-label={playing ? 'Pause the tour' : 'Play the tour'}>
          {playing ? 'Pause' : 'Play'}
        </button>
      </div>

      <ol className="flow" aria-label="Pipeline">
        <li className="node source">
          <span className="node-k">Source</span>
          <span className="node-t">Statistics Canada</span>
          <span className="src-meta"><span className="ln">{TABLE}</span>{run.reads.map(r => <span className="ln" key={r.label}>{r.csv_line ? `CSV line ${r.csv_line}` : r.label}</span>)}</span>
          <span className="src-val num">{grouped(run.reads[0].value)}</span>
          <span className="fine">Pinned to the {PINNED_RELEASE} release</span>
          <span className="wire" aria-hidden><i /><i /><i /></span>
        </li>
        {STAGES.map((s, i) => {
          const hit = found.includes(s.id)
          return (
            <li key={s.id} className={`node stage${hit ? ' hit' : ''}${knobs[s.key] !== CLEAN[s.key] ? ' bent' : ''}`}>
              <span className="node-k">{i + 1}. {s.name}</span>
              <div className="opts" role="radiogroup" aria-label={`${s.name}: ${s.does}`}>
                {s.options.map(o => {
                  const why = blocked(claim, knobs, s.id, o.value)
                  const on = knobs[s.key] === o.value
                  return (
                    <button key={String(o.value)} type="button" role="radio" aria-checked={on} disabled={!!why && !on}
                      title={why ?? undefined} onClick={() => setKnob(s.key, o.value)}>
                      {o.label}
                    </button>
                  )
                })}
              </div>
              {hit && <span className="flag" role="status">Traced here</span>}
              <span className="wire" aria-hidden><i /><i /><i /></span>
            </li>
          )
        })}
        <li className={`node report${off ? ' off' : ''}`}>
          <span className="node-k">Report cell{mock && <span className="tag-mock">mock</span>}</span>
          <label className="claim">
            <span className="sr-only">Claims geography</span>
            <select value={claim.geo} onChange={e => setClaimPart({ geo: e.target.value })}>{GEOS.map(g => <option key={g}>{g}</option>)}</select>
          </label>
          <label className="claim">
            <span className="sr-only">Claims month</span>
            <select value={claim.month} onChange={e => setClaimPart({ month: e.target.value })}>{MONTHS.map(m => <option key={m} value={m}>{monthName(m)}</option>)}</select>
          </label>
          <span className="fine">Total, adjusted, CAD thousands</span>
          <input className="cell num" aria-label="Report cell value. Type over it to plant your own error." value={typed ?? showCell(run.cell)}
            onChange={e => { touch(); setScenario(null); setTyped(e.target.value) }} inputMode="decimal" spellCheck={false} />
          <span className="fine">{typed !== null ? <button type="button" className="linkish" onClick={() => setTyped(null)}>Undo typing</button> : 'Type over it'}</span>
        </li>
      </ol>

      <section className="checker" aria-live="polite" aria-label="Checker">
        <div className="given">
          <span className="node-k">Checker</span>
          <p>Given only <b className="num">{valid ? showCell(raw) : `"${typed}"`}</b> and its label, <b>{claim.geo}, {monthName(claim.month)}</b>.</p>
        </div>
        {!result && <p className="verdict"><strong>Type a number.</strong> Digits, commas and one decimal point.</p>}
        {result && (
          <>
            <div className="verdict">
              <strong className={off ? (result.chip === 'unexplained' ? 'unx' : 'miss') : 'ok'}>
                {unsettled(result) ? 'Not settled: more than one cause fits'
                  : result.chip === 'match' ? 'Matches Statistics Canada'
                  : result.chip === 'unexplained' ? 'Unexplained: no single cause fits'
                  : found.length ? `Traced to stage${found.length > 1 ? 's' : ''} ${found.map(stageNo).join(' and ')}: ${list(found)}` : result.chip}
              </strong>
              <p>{result.sentence}</p>
              <p className="vs">
                {planted === null ? <>You typed over the cell.</>
                  : planted.length === 0 ? <>Planted: nothing.</>
                  : <>Planted: {list(planted)}. {result.chip === 'unexplained'
                      ? (planted.length > 1 ? 'Stacked errors fit no single cause, so it does not guess.' : 'No known cause fits.')
                      : found.length ? <>Found: {list(found)}{same ? ', untold.' : '.'}</>
                      : 'At the precision written it still matches.'}</>}
              </p>
            </div>
            <Causes rows={result.candidates} winner={result.explained_by} runKey={runKey} />
            <p className="mcp-line fine">
              {!mcp ? 'Asking the live MCP server the same question...' : !mcp.call.ok
                ? <>The live MCP server did not answer this time ({mcp.call.text}). The check above ran in your browser.</>
                : <>The live <a href="#agents">MCP server</a> answered in {mcp.call.ms} ms: {mcp.same ? 'same cause, figure and sentence.' : 'a different answer, see the call log.'}</>}
            </p>
          </>
        )}
      </section>
    </div>
  )
}
