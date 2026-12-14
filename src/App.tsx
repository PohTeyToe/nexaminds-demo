import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { Agents } from './Agents'
import { Evidence, initialEvidence } from './Evidence'
import { OwnFigure } from './OwnFigure'
import { Reconcile } from './Reconcile'
import { Tour } from './Tour'
import { Section, Source } from './ui'
import { figures, headline, REPO, tableUrl } from './data'
import { caseStudy } from './briefing'
import { TABLE } from '../lib/retail'

const releases = new Map(
  figures
    .flatMap((f) => f.trace.daily)
    .filter((d) => d.kind === 'sentence')
    .map((d) => [d.release_date, d.url])
)

export default function App() {
  const [menu, setMenu] = useState(false)
  const [plant, showPlant] = useState(false)
  const [evidence, setEvidence] = useState(initialEvidence)
  // Commit both selections before the browser follows the #profile anchor.
  const showProfile = (cellId: string) => flushSync(() => setEvidence({ tab: 'Profile', cellId }))
  useEffect(() => {
    const target = document.getElementById(location.hash.slice(1))
    if (target) target.scrollIntoView()
  }, [])
  return (
    <>
      <a className="skip" href="#pipeline" onClick={() => showPlant(false)}>
        Skip to lab
      </a>
      <div
        className="sky"
        id="tour"
        onKeyDown={(e) => {
          if (e.key === 'Escape') setMenu(false)
        }}
      >
        <header className="wrap mast">
          <a className="brand" href="#tour" onClick={() => setMenu(false)}>
            <img src="/favicon.svg" alt="" />
            Figure Check
          </a>
          <button
            className="menu"
            aria-expanded={menu}
            aria-controls="links"
            aria-label="Section menu"
            onClick={() => setMenu(!menu)}
          >
            <svg width="20" height="20" aria-hidden="true">
              <path
                d={menu ? 'M3 3l14 14M3 17 17 3' : 'M1 5h18M1 10h18M1 15h18'}
                stroke="currentColor"
                strokeWidth="2"
              />
            </svg>
          </button>
          <nav id="links" aria-label="Sections" className={menu ? 'expanded' : ''} onClick={() => setMenu(false)}>
            <a href="#yours">Your number</a>
            <a href="#reconcile">Workbook</a>
            <a href="#profile">Evidence</a>
            <a href="#agents">Agents</a>
          </nav>
          <div className="switch-line" role="group" aria-label="Switch lines">
            <button
              aria-pressed={!plant}
              onClick={() => {
                showPlant(false)
                setMenu(false)
              }}
            >
              Retail
            </button>
            <button
              aria-pressed={plant}
              onClick={() => {
                showPlant(true)
                setMenu(false)
              }}
            >
              EverestLabs
            </button>
          </div>
        </header>
        <p className="independence">Independent demo. Nexaminds and EverestLabs are not involved.</p>
        <Tour plant={plant} showProfile={showProfile} />
      </div>
      <main>
        <Section id="yours" tag="Your turn" title="Check a figure.">
          <OwnFigure />
        </Section>
        <Section id="reconcile" tag="Mock workbook" title={<>Trace {figures.length} figures.</>}>
          <Reconcile />
        </Section>
        <Section id="profile" tag="Recorded evidence" title="Check Claude’s work.">
          <Evidence view={evidence} change={setEvidence} />
        </Section>
        <Section id="agents" tag="MCP" title="Connect Claude.">
          <Agents />
        </Section>
      </main>
      <footer>
        <div className="wrap">
          <div className="foot-row">
            <a href="#tour" className="brand">
              <img src="/favicon.svg" alt="" />
              Figure Check
            </a>
            <Source url={REPO}>GitHub</Source>
          </div>
          <p>By Abdallah Safi. No Databricks, Spark or Azure.</p>
          <details>
            <summary>Sources & stack</summary>
            <p>
              Python, pandas, DuckDB and the open-source deltalake package prepare the data. React runs the check, and
              a read-only MCP endpoint serves agents.
            </p>
            <p>{headline.attribution}</p>
            <div className="links">
              <Source url={caseStudy.url}>Nexaminds case study</Source>
              <Source url={tableUrl}>Table {TABLE} · CSV subset</Source>
              {[...releases].map(([date, url]) => (
                <Source key={date} url={url}>
                  The Daily · {date}
                </Source>
              ))}
              <Source url="https://www.statcan.gc.ca/en/reference/licence">Statistics Canada Open Licence</Source>
            </div>
          </details>
        </div>
      </footer>
    </>
  )
}
