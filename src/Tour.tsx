import { useState } from 'react'
import { monthName, shiftMonth } from '../lib/retail'
import { caseStudy, example, navigatorExample } from './briefing'
import { Arrow, Source, billions, pct } from './ui'
import { shortDiff } from './Causes'
import { Line, type Cargo } from './Line'

const choices = [
  { id: 'plant', label: 'EverestLabs', path: 'M5 11l4-7 3 5m0-4v4H8m6 2 4 7h-6m3-3-3 3 3 3m-7-3H2l3-6m-4 2 4-2 1 4' },
  { id: 'workbook', label: 'Online orders', path: 'M2 6l8-4 8 4v9l-8 4-8-4Zm0 0 8 4 8-4m-8 4v9M6 4l8 4v4' },
  { id: 'stale', label: 'Last month', path: 'M2 5h16v13H2ZM2 9h16M6 2v5m8-5v5M6 13h2m4 0h2' },
] as const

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

function RetailStory({ cargo, onPick }: { cargo: Exclude<Cargo, 'plant'>; onPick: (id: string) => void }) {
  const { cell, claim, gap, result } = example(cargo)
  const online = cargo === 'workbook'
  const month = monthName(claim.month)
  return (
    <>
      <div className="lead">
        <Source url={caseStudy.url}>Nexaminds’ approach to data tools</Source>
        <h1>
          {online ? (
            <>
              The mock report counts <em>{shortDiff(gap)}</em> in online sales twice.
            </>
          ) : (
            <>
              The mock report understates Quebec sales by <em>{shortDiff(gap)}</em>.
            </>
          )}
        </h1>
        <Source url={result.trusted.daily[0].url}>Statistics Canada · {month}</Source>
      </div>
      <div className="chat">
        <div className="question">
          {online
            ? `Why does the sheet say ${billions(Number(cell))}?`
            : `Is ${billions(Number(cell))} really ${month.split(' ')[0]}’s total?`}
        </div>
        <div className="answer">
          <span className="tag">Figure Check · {claim.geo}</span>
          <p>
            {online ? (
              <>
                The <b>{billions(result.trusted.value)}</b> total already includes online orders.
              </>
            ) : (
              <>
                That’s {monthName(shiftMonth(claim.month, 1)).split(' ')[0]}’s figure. {month.split(' ')[0]} came to{' '}
                <b>{billions(result.trusted.value)}</b>.
              </>
            )}
          </p>
          <a href="#pipeline" onClick={() => onPick(cargo)}>
            See the check <Arrow />
          </a>
        </div>
      </div>
    </>
  )
}

export function Tour({ onPick }: { onPick: (id: string) => void }) {
  const [cargo, setCargo] = useState<Cargo>('workbook')
  const [paused, setPaused] = useState(false)
  return (
    <section id="tour" className={'tour' + (paused ? ' paused' : '')} aria-label="Ask the line">
      <p className="independence">Independent demo. Nexaminds and EverestLabs are not involved.</p>
      <div className="wrap story" key={cargo} aria-live="polite">
        {cargo === 'plant' ? <Plant /> : <RetailStory cargo={cargo} onPick={onPick} />}
      </div>
      <Line cargo={cargo} />
      <div className="deck">
        <span>Switch lines</span>
        <div role="group" aria-label="Switch lines">
          {choices.map(({ id, label, path }) => (
            <button
              key={id}
              aria-pressed={cargo === id}
              onClick={() => {
                setCargo(id)
                if (id !== 'plant') onPick(id)
              }}
            >
              <svg width="22" height="22" viewBox="0 0 20 22" aria-hidden="true">
                <path
                  d={path}
                  stroke="currentColor"
                  fill="none"
                  strokeWidth="1.65"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </svg>
              {label}
            </button>
          ))}
        </div>
        <button
          className="pause"
          aria-label={paused ? 'Play animation' : 'Pause animation'}
          title={paused ? 'Play' : 'Pause'}
          onClick={() => setPaused(!paused)}
        >
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
            <path fill="currentColor" d={paused ? 'M5 3v14l12-7Z' : 'M4 4h4v12H4Zm8 0h4v12h-4Z'} />
          </svg>
        </button>
      </div>
    </section>
  )
}
