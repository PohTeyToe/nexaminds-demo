import { useState } from 'react'
import { Agents } from './Agents'
import { Extraction, Profile } from './Claude'
import { CLI, MODEL, REPO, figures, headline, workbook } from './data'
import { Revision, Tests } from './Evidence'
import { Reconcile } from './Reconcile'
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
      <div className="gap-head">
        <p className="kicker">Canadian retail sales, September 2026, seasonally adjusted</p>
        <h1 id="gap-h">The workbook says {billions(g.workbook_total.value)}. Statistics Canada says {billions(g.trusted_total.value)}.</h1>
      </div>

      <div className="gap-grid">
      <div className="ledger" role="table" aria-label="The gap">
        <div className="ledger-row is-wrong" role="row">
          <div className="who" role="cell">Business user's workbook, <code>{RED}</code><span className="tag mock">mock</span>
            <small>Holds <code>=Canada!D10</code>, and <code>Canada!D10</code> is <code>=B10+C10</code>.</small></div>
          <div className="amt" role="cell"><big>{billions(g.workbook_total.value)}</big><small>{n(g.workbook_total.value)} thousand</small></div>
        </div>
        <div className="ledger-row" role="row">
          <div className="who" role="cell">Statistics Canada, September 2026<span className="tag">provisional</span>
            <small>Table 20-10-0056-01, seasonally adjusted, vector v1446859483. The Daily, 2026-11-20: "Retail sales increased 0.8% to $75.3 billion in September."</small></div>
          <div className="amt" role="cell"><big>{billions(g.trusted_total.value)}</big><small>{n(g.trusted_total.value)} thousand</small></div>
        </div>
        <div className="ledger-row total" role="row">
          <div className="who" role="cell">The gap
            <small>Equals September e-commerce, {n(g.ecommerce_september.value)} thousand, to the thousand dollars: e-commerce added on top of a total that already contains it.</small></div>
          <div className="amt" role="cell"><big className="miss">{billions(g.gap.value)}</big><small>{n(g.gap.value)} thousand</small></div>
        </div>
      </div>

      <div className="gap-side">
      <div className="prose gap-text">
        <p>
          A business user's workbook says Canadian retail sales were {billions(g.workbook_total.value).replace('B', ' billion')} in September 2026.
          Statistics Canada says {billions(g.trusted_total.value).replace('B', ' billion')}. Your posting asks for data that "reconciles with trusted figures"
          with differences in definitions or timing found early, so I built the check for one real table: Claude profiles the sheet and proposes the mapping,
          plain code decides what matches, and every number traces back to the row and the release it came from. Click the red row first.
        </p>
        <p>
          The workbook is a mock with errors I planted; the Statistics Canada data and releases are real. Claude ran beforehand and the page shows its saved
          output, including where it was wrong. It runs on Python, DuckDB and the open-source deltalake package on my PC, not Databricks or Azure.
          Nexaminds didn't ask for this.
        </p>
      </div>
      <button type="button" className="start-here" onClick={onStart}><span className="swatch" aria-hidden />Start here: trace the red row, <code>{RED}</code></button>
      </div>
      </div>

      <dl className="facts">
        <div><dt>Real</dt><dd>Statistics Canada table 20-10-0056-01 (990 rows: Canada, provinces and territories, 2024-01 to 2026-09) and two releases of The Daily, retrieved 2026-12-11.</dd></div>
        <div><dt>Mock</dt><dd>The workbook: {Object.keys(workbook.sheets).length} sheets, {figures.length} figures, {workbook.planted_errors.length} kinds of error planted on purpose. Labelled mock wherever it appears.</dd></div>
        <div><dt>Claude</dt><dd><code>{MODEL}</code> through the {CLI}, run beforehand. The page shows its saved output and the checks on it; it never calls a model.</dd></div>
        <div><dt>Runs on</dt><dd>Python (pandas, DuckDB) and the open-source <code>deltalake</code> package on a PC; this static TypeScript/React site and one read-only MCP endpoint on Vercel.</dd></div>
        <div><dt>Does not use</dt><dd>Databricks, Spark, Unity Catalog, Delta Sharing or Azure.</dd></div>
        <div><dt>Who asked</dt><dd>Nobody. Built for an application to Nexaminds (AI-Native Data Engineer). Nexaminds is not involved.</dd></div>
      </dl>
    </section>
  )
}

export default function App() {
  const [selected, setSelected] = useState(RED)
  const start = () => {
    setSelected(RED)
    document.getElementById('reconcile')?.scrollIntoView()
    requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('.cell[aria-pressed=true]')?.focus({ preventScroll: true }))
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
          lede="Claude's saved profile of the workbook it had never seen, and a verdict on every mapping line it proposed.">
          <Profile />
        </Step>
        <Step id="reconcile" no={3} title="Reconcile every figure"
          lede="Each workbook figure gets one chip. Click a cell to follow it from the workbook to the SQL, the Delta row, the StatCan CSV line and the sentence in The Daily.">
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
