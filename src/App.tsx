import { useEffect, useRef, useState } from 'react'
import { Agents } from './Agents'
import { Extraction, Profile } from './Claude'
import { REPO, headline } from './data'
import { Revision, Tests } from './Evidence'
import { OwnFigure } from './OwnFigure'
import { Headline, Pipeline } from './Pipeline'
import { Reconcile } from './Reconcile'
import { Step } from './ui'

const NAV = [
  ['pipeline', 'Pipeline'], ['yours', 'Your number'], ['agents', 'For agents'], ['reconcile', 'Workbook'],
  ['profile', 'Claude'], ['revision', 'Revision'], ['tests', 'Tests'],
] as const

const RED = 'Summary!B5'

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
      {NAV.map(([id, label]) => (
        <a key={id} href={`#${id}`} aria-current={current === id ? 'location' : undefined}>{label}</a>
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
  return (
    <>
      <a href="#main" className="sr-only">Skip to content</a>
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="#pipeline">Figure Check <span>for Nexaminds</span></a>
          <StepsNav current={current} />
        </div>
      </header>
      <section className="hero" id="pipeline" aria-labelledby="hero-h">
        <div className="hero-inner">
          <Headline />
          <Pipeline />
        </div>
      </section>
      <main id="main">
        <Step id="yours" no={1} title="Check a number you have"
          lede="Paste a figure from a deck or a sheet and say what it claims to be. The same checker runs in your browser, and the page asks Statistics Canada for today's value.">
          <OwnFigure />
        </Step>
        <Step id="agents" no={2} title="Plug the checker into Claude Code"
          lede="The checker is also a live, read-only MCP server. Every retail check on this page is sent to it too, and the log shows each call.">
          <Agents />
        </Step>
        <Step id="reconcile" no={3} title="The whole workbook: every figure traced"
          lede={<>A business user's workbook, a mock with errors I planted, says {headline.gap.workbook_total.display} where Statistics Canada says {headline.gap.trusted_total.display}. Click a cell to follow it to the SQL, the Delta row, the CSV line and the sentence in The Daily.</>}>
          <Reconcile selected={selected} onSelect={setSelected} />
        </Step>
        <Step id="profile" no={4} title="Where Claude helped, and where it was wrong"
          lede="Claude's saved profile of the workbook, with a verdict from plain code on every line it proposed.">
          <Profile />
        </Step>
        <Step id="extraction" no={5} title="Figures Claude pulled out of The Daily"
          lede="Plain code checks each one against the release text and the table.">
          <Extraction />
        </Step>
        <Step id="revision" no={6} title="The difference nobody planted"
          lede="August 2026 as first published in October against August in the 2026-11-20 table.">
          <Revision />
        </Step>
        <Step id="tests" no={7} title="Tests and contract"
          lede="One contract file generates the data tests and the docs. The tests are judged by what they catch.">
          <Tests />
        </Step>

        <footer className="foot">
          <p>
            Real: Statistics Canada table 20-10-0056-01 and two releases of The Daily, pinned to {headline.as_of.release}. Mock: the business user's workbook and its errors.
            Claude's outputs on this page were recorded beforehand; the page itself never calls a model.
          </p>
          <p>
            Runs on Python, DuckDB and the open-source deltalake package, a static React page and one serverless MCP function. Not Databricks or Azure.
            On Databricks I would make the Delta table a catalog table with the contract's descriptions as column comments, have the MCP tools read
            through a SQL warehouse with read-only grants, and share to another tenant through Delta Sharing.
          </p>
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
