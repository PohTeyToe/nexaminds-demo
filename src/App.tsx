import { useEffect, useState } from 'react'
import { Agents } from './Agents'
import { Extraction, Profile } from './Claude'
import { REPO, headline } from './data'
import { Revision, Tests } from './Evidence'
import { Reconcile, stacked } from './Reconcile'
import { Step, billions, n } from './ui'

const NAV = [
  ['gap', 'The gap'], ['profile', 'Profile'], ['reconcile', 'Reconcile'], ['extraction', 'Extraction'],
  ['revision', 'Revision'], ['tests', 'Tests'], ['agents', 'For agents'],
] as const

const RED = 'Summary!B5'
const g = headline.gap

function Gap({ onStart }: { onStart: () => void }) {
  return (
    <section className="step" id="gap" aria-labelledby="gap-h">
      <p className="kicker">Canadian retail sales, September 2026, seasonally adjusted</p>
      <h1 id="gap-h">A business user's workbook is {billions(g.gap.value)} off Statistics Canada.</h1>

      <div className="gap-grid">
        <div>
          <div className="ledger" aria-label="The gap">
            <button type="button" className="ledger-row is-wrong" onClick={onStart} aria-label={`Trace the workbook cell ${RED}`}>
              <span className="who">Business user's workbook<span className="tag mock">mock</span>
                <small>Cell <code>{RED}</code>. Trace it</small></span>
              <span className="amt"><big>{billions(g.workbook_total.value)}</big><small>{n(g.workbook_total.value)} thousand</small></span>
            </button>
            <div className="ledger-row">
              <span className="who">Statistics Canada<span className="tag">provisional</span>
                <small>The Daily, 2026-11-20</small></span>
              <span className="amt"><big>{billions(g.trusted_total.value)}</big><small>{n(g.trusted_total.value)} thousand</small></span>
            </div>
            <div className="ledger-row total">
              <span className="who">The gap<small>The sheet added online sales on top of a total that already includes them.</small></span>
              <span className="amt"><big className="miss">{billions(g.gap.value)}</big><small>{n(g.gap.value)} thousand</small></span>
            </div>
          </div>
          <button type="button" className="start-here" onClick={onStart}><span className="swatch" aria-hidden />Start here: trace the red row</button>
        </div>

        <div className="prose gap-text">
          <p>
            Your posting asks for data that "reconciles with trusted figures" with differences in definitions or timing found early, so I built the
            check for one real table: Claude profiles the sheet and proposes the mapping, plain code decides what matches, and every number traces back
            to the row and the release it came from. Click the red row first.
          </p>
          <p>Pasted the pre-revision number? <a href="#revision">The tool says it was revised and by how much.</a></p>
          <p>
            The workbook is a mock with errors I planted; the Statistics Canada data and releases are real. Claude ran beforehand and the page shows
            its saved output, including where it was wrong. It runs on Python, DuckDB and the open-source deltalake package on my PC, not Databricks
            or Azure. Nexaminds didn't ask for this.
          </p>
          <p className="muted">
            On a Databricks and Azure stack I would map it like this: the Delta table becomes a catalog table, the contract's column descriptions
            become column comments, and the MCP tools sit behind catalog permissions.
          </p>
        </div>
      </div>

    </section>
  )
}

/** The page renders after the browser's own jump to #hash, so jump again once it exists. */
function useHashOnLoad() {
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1))
    if (!id) return
    requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ behavior: 'instant' as ScrollBehavior }))
  }, [])
}

export default function App() {
  const [selected, setSelected] = useState(RED)
  useHashOnLoad()
  const start = () => {
    setSelected(RED)
    requestAnimationFrame(() => {
      const target = stacked() ? document.querySelector('.trace') : document.getElementById('reconcile')
      target?.scrollIntoView()
      document.querySelector<HTMLButtonElement>('.cell[aria-pressed=true]')?.focus({ preventScroll: true })
    })
  }
  return (
    <>
      <a href="#main" className="sr-only">Skip to content</a>
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="#gap">Figure Check <span>/ retail</span></a>
          <nav className="steps-nav" aria-label="Steps">
            {NAV.map(([id, label], i) => <a key={id} href={`#${id}`}><b>{i + 1}</b>{label}</a>)}
          </nav>
        </div>
      </header>
      <main id="main">
        <Gap onStart={start} />
        <Step id="profile" no={2} title="Profile and mapping"
          lede="Claude's saved profile of a workbook it had never seen, and a verdict on every mapping line it proposed.">
          <Profile />
        </Step>
        <Step id="reconcile" no={3} title="Reconcile every figure"
          lede="Each workbook figure gets one chip. Click a cell to follow it to the SQL, the Delta row, the StatCan CSV line and the sentence in The Daily.">
          <Reconcile selected={selected} onSelect={setSelected} />
        </Step>
        <Step id="extraction" no={4} title="Extraction check"
          lede="Claude pulled the figures out of The Daily's text. Plain code checks each one against the release and the table.">
          <Extraction />
        </Step>
        <Step id="revision" no={5} title="The difference nobody planted"
          lede="August 2026 as first published in October against August in today's table.">
          <Revision />
        </Step>
        <Step id="tests" no={6} title="Tests and contract"
          lede="One contract file generates the data tests and the docs. The tests are judged by what they catch.">
          <Tests />
        </Step>
        <Step id="agents" no={7} title="For agents"
          lede="A live, read-only MCP endpoint with domain tools, and a recorded session of Claude using it.">
          <Agents />
        </Step>

        <footer className="foot">
          <p className="attr">{headline.attribution}</p>
          <p>
            Licence: <a href="https://www.statcan.gc.ca/en/reference/licence" target="_blank" rel="noreferrer">Statistics Canada Open Licence</a>.
            Sources: <a href="https://www150.statcan.gc.ca/t1/tbl1/en/tv.action?pid=2010005601" target="_blank" rel="noreferrer">table 20-10-0056-01</a>,{' '}
            <a href="https://www150.statcan.gc.ca/n1/daily-quotidien/261120/dq261120a-eng.htm" target="_blank" rel="noreferrer">The Daily, 2026-11-20</a>,{' '}
            <a href="https://www150.statcan.gc.ca/n1/daily-quotidien/261023/dq261023a-eng.htm" target="_blank" rel="noreferrer">The Daily, 2026-10-23</a>.
          </p>
          <p>Built by Abdallah Safi for an application to Nexaminds. Not affiliated with Nexaminds or Statistics Canada. <a href={REPO} target="_blank" rel="noreferrer">Source on GitHub</a>.</p>
        </footer>
      </main>
    </>
  )
}
