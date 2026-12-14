import { useState } from 'react'
import { caseStudy, navigatorExample } from './briefing'
import { Arrow, Source, pct } from './ui'
import { Line } from './Line'
import { Pipeline } from './Pipeline'

function Plant() {
  const [why, explain] = useState(false)
  return (
    <>
      <div className="lead">
        <Source url={caseStudy.url}>Nexaminds case study</Source>
        <h1>
          Nexaminds reports <em>about {pct(caseStudy.reduction, 0)} less time</em> on common analysis at EverestLabs.
        </h1>
        <p className="illustration">Reported time ratio, illustrated</p>
        <div className="timing" aria-label="Relative analysis time">
          <span>Dashboards</span>
          <i />
          <span>With Claude</span>
          <i style={{ width: pct(1 - caseStudy.reduction) }} />
        </div>
      </div>
      <div className="chat">
        <div className="question">{navigatorExample.question}</div>
        <div className="answer plant-answer">
          <Source url={navigatorExample.url}>EverestLabs website example, paraphrased</Source>
          <p hidden={why}>
            Bottle and can volume on the waste line rose <b>{pct(navigatorExample.weeklyIncrease, 0)}</b> this week.
          </p>
          <button className="why" aria-expanded={why} onClick={() => explain(!why)}>
            {why ? 'Show the change' : 'What caused it?'} <Arrow />
          </button>
          {why && <p className="explain">Navigator traced the stray containers to a sorting screen upstream.</p>}
        </div>
      </div>
    </>
  )
}

export function Tour({ plant, showProfile }: { plant: boolean; showProfile: (id: string) => void }) {
  const [paused, pause] = useState(false)
  const toggle = (
    <button
      type="button"
      className="halt"
      onClick={() => pause(!paused)}
      aria-label={paused ? 'Play animation' : 'Pause animation'}
    >
      <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
        <path fill="currentColor" d={paused ? 'M5 3v14l12-7Z' : 'M4 4h4v12H4Zm8 0h4v12h-4Z'} />
      </svg>
    </button>
  )
  return (
    <div className={paused ? 'paused' : ''}>
      <div hidden={plant}>
        <Pipeline pause={toggle} showProfile={showProfile} />
      </div>
      {plant && (
        <section className="tour" aria-label="EverestLabs case study">
          <div className="wrap story">
            <Plant />
          </div>
          <Line />
          <div className="plant-foot">
            <span>Claude asks for figures. Code does the math.</span>
            <button
              type="submit"
              form="retail-tool"
              onClick={(e) => {
                const panel = e.currentTarget.form?.closest('details')
                if (panel) {
                  panel.open = true
                  panel.scrollIntoView()
                }
              }}
            >
              Run the live retail tool
            </button>
            {toggle}
          </div>
        </section>
      )}
    </div>
  )
}
