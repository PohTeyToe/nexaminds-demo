import { useEffect, useState } from 'react'
import { Agents } from './Agents'
import { Evidence } from './Evidence'
import { OwnFigure } from './OwnFigure'
import { Pipeline } from './Pipeline'
import { Reconcile } from './Reconcile'
import { Tour } from './Tour'
import { Arrow, Section, Source } from './ui'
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
  const [choice, pick] = useState({ id: 'workbook', version: 0 })
  useEffect(() => {
    const target = document.getElementById(location.hash.slice(1))
    if (target) target.scrollIntoView()
  }, [])
  return (
    <>
      <a className="skip" href="#pipeline">
        Skip to retail lab
      </a>
      <div
        className="sky"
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
            <a href="#pipeline">Retail</a>
            <a href="#reconcile">Workbook</a>
            <a href="#profile">Evidence</a>
            <a href="#agents">Agents</a>
          </nav>
          <a className="cta" href="#yours" onClick={() => setMenu(false)}>
            Check a figure{' '}
            <i>
              <Arrow />
            </i>
          </a>
        </header>
        <Tour
          onPick={(id) => {
            setMenu(false)
            pick((c) => ({ id, version: c.version + 1 }))
          }}
        />
      </div>
      <main>
        <Section id="pipeline" tag="Retail lab · mock report" title="Where did the total go wrong?">
          <Pipeline key={choice.version} initial={choice.id} />
        </Section>
        <Section id="yours" tag="Your turn" title="Does your number hold up?">
          <OwnFigure />
        </Section>
        <Section
          id="reconcile"
          tag="Reconcile · mock workbook"
          title={<>Trace all {figures.length} figures to the source.</>}
        >
          <Reconcile />
        </Section>
        <Section id="profile" tag="Evidence · recorded runs" title="Check Claude’s work.">
          <Evidence />
        </Section>
        <Section id="agents" tag="For agents · MCP" title="Ask the same tools from Claude.">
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
            <Source url={REPO}>Source on GitHub</Source>
          </div>
          <p>
            Independent demo by Abdallah Safi for Nexaminds. No affiliation. The retail workbook and its errors are
            mock. Claude’s replies were recorded offline.
          </p>
          <details>
            <summary>Sources, licence and stack</summary>
            <p>
              Python, pandas, DuckDB and the open-source deltalake package prepare the data. React runs the check, and
              a read-only MCP endpoint serves agents. No Databricks, Spark or Azure.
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
