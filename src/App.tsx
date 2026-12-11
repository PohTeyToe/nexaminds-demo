import { useEffect, useRef, useState } from 'react'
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
              <span className="who">Statistics Canada<span className="tag as-is">PRELIMINARY (p)</span>
                <small>As of the <span className="nowrap">2026-11-20</span> release; next release scheduled <span className="nowrap">2026-12-18</span></small></span>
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
            to the table row it came from, plus the release sentence where a release prints it. Click the red row first.
          </p>
          <p>
            The workbook is a mock with errors I planted; the Statistics Canada data and releases are real. Claude ran beforehand and the page shows
            its saved output, including where it was wrong. It runs on Python, DuckDB and the open-source deltalake package on my PC, not Databricks
            or Azure.
          </p>
          <p className="muted">
            On Databricks and Azure I would map it like this: the Delta table becomes a catalog table, the contract's descriptions become column
            comments, the MCP tools would read through a SQL warehouse with read-only grants, and sharing to another tenant would go through Delta Sharing.
          </p>
        </div>
      </div>

    </section>
  )
}

/** The section in view, for the nav. A section counts once its top passes a third of the way down the screen. */
function useCurrentSection(ids: readonly string[]) {
  const [current, setCurrent] = useState(ids[0])
  useEffect(() => {
    const update = () => {
      const line = window.innerHeight / 3
      let at = ids[0]
      for (const id of ids) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= line) at = id
      }
      setCurrent(at)
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => { window.removeEventListener('scroll', update); window.removeEventListener('resize', update) }
  }, [ids])
  return current
}

/** The nav scrolls sideways on a phone: fade the right edge while there is more, and keep the current step in view. */
function StepsNav({ current }: { current: string }) {
  const ref = useRef<HTMLElement>(null)
  const [edges, setEdges] = useState('')
  const measure = () => {
    const el = ref.current
    if (!el) return
    const left = el.scrollLeft > 2
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2
    setEdges(left && right ? ' more-both' : left ? ' more-left' : right ? ' more' : '')
  }
  useEffect(() => {
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [])
  useEffect(() => {
    const nav = ref.current
    const link = nav?.querySelector<HTMLElement>('[aria-current]')
    if (!nav || !link) return
    const left = link.offsetLeft - nav.offsetLeft
    if (left < nav.scrollLeft || left + link.offsetWidth > nav.scrollLeft + nav.clientWidth)
      nav.scrollTo({ left: Math.max(0, left - 16), behavior: 'smooth' })
  }, [current])
  return (
    <nav className={`steps-nav${edges}`} aria-label="Steps" ref={ref} onScroll={measure}>
      {NAV.map(([id, label], i) => (
        <a key={id} href={`#${id}`} aria-current={current === id ? 'location' : undefined}><b>{i + 1}</b>{label}</a>
      ))}
    </nav>
  )
}

const NAV_IDS = NAV.map(([id]) => id)

/** Land on the #hash section's top. On load the page renders after the browser's own jump, so jump again once it exists;
 * on Back and Forward the browser restores wherever the reader had scrolled to, so go to the section's top instead. */
function useHashScroll() {
  useEffect(() => {
    const go = (behavior?: ScrollBehavior) => {
      const id = decodeURIComponent(window.location.hash.slice(1))
      if (id) document.getElementById(id)?.scrollIntoView({ behavior })
    }
    requestAnimationFrame(() => go('instant' as ScrollBehavior))
    const onChange = () => go()
    window.addEventListener('hashchange', onChange)
    return () => window.removeEventListener('hashchange', onChange)
  }, [])
}

export default function App() {
  const [selected, setSelected] = useState(RED)
  const current = useCurrentSection(NAV_IDS)
  useHashScroll()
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
          <StepsNav current={current} />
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
          lede="August 2026 as first published in October against August in the 2026-11-20 table.">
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
          <p>Built by Abdallah Safi for an application to Nexaminds. Nexaminds did not ask for it and is not involved. <a href={REPO} target="_blank" rel="noreferrer">Source on GitHub</a>.</p>
        </footer>
      </main>
    </>
  )
}
