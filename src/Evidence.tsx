import { useState } from 'react'
import { PINNED_RELEASE, monthName } from '../lib/retail'
import {
  MODEL,
  extraction,
  figures,
  headline,
  mapping,
  mappingVerdicts,
  revision,
  testResults,
  tableUrl,
} from './data'
import { Arrow, Source, n } from './ui'

const tabs = ['Profile', 'Extraction', 'Revision', 'Tests'] as const
type Tab = (typeof tabs)[number]
const s = mappingVerdicts.summary
const observation = mappingVerdicts.observation_checks[0]
const reviewed = mappingVerdicts.lines
  .flatMap((l) => l.cells)
  .filter((c) => c.check_found)
  .map((c) => ({ ...c, figure: figures.find((f) => f.figure_id === c.figure_id)! }))
const flagged = reviewed.filter((c) => !c.guided)
  .sort((a, b) => Number(a.agreement !== 'missed') - Number(b.agreement !== 'missed'))

export type EvidenceView = { tab: Tab; cellId: string }
export const initialEvidence: EvidenceView = {
  tab: 'Profile',
  cellId: flagged.find((c) => c.check_found === 'timing')!.figure_id,
}

function Profile({ cellId, select }: { cellId: string; select: (id: string) => void }) {
  const sample = reviewed.find((c) => c.figure_id === cellId)!
  const [index, setIndex] = useState(0)
  const line = mappingVerdicts.lines[index]
  const mistakes = figures.filter((f) => f.chip !== 'match').length
  return (
    <div className="split">
      <div>
        <p>
          Claude found{' '}
          <b>
            {s.cells_caught} of {s.cells_wrong_scored}
          </b>{' '}
          errors without hints, with <b>{s.cells_false_alarm} false alarms</b>.
        </p>
        <div className="switches" role="group" aria-label="Unguided cells">
          {flagged.map((c) => (
            <button
              key={c.figure_id}
              aria-pressed={sample === c}
              aria-label={c.figure_id + ' ' + c.agreement}
              title={c.figure_id}
              onClick={() => select(c.figure_id)}
              className={c.agreement === 'missed' ? 'miss' : 'ok'}
            >
              {c.agreement === 'missed' ? '×' : '✓'}
              <small>{c.cell}</small>
            </button>
          ))}
        </div>

        <p className="fine">
          Code flagged all {mistakes} wrong cells, including {s.cells_missed} Claude missed. The prompt disclosed{' '}
          {s.cells_guided} double counts.
        </p>
        <details>
          <summary>Territories mistake</summary>
          <p>
            <q>{observation.claude_observation}</q>
          </p>
          <p>
            In thousands, the territories total {n(observation.trusted_territories_total)}. Quebec’s stale figure
            explains {n(Math.abs(observation.gap_explained_by[0].difference_thousands))} of the {n(observation.gap)}{' '}
            gap, with {n(Math.abs(observation.unexplained_remainder_thousands))} of rounding.
          </p>
        </details>
        <details>
          <summary>Profile &amp; mapping</summary>
          <p>Claude profiled the mock workbook and proposed this mapping. The score excludes the double counts.</p>
          <label>
            Column
            <select value={index} onChange={(e) => setIndex(+e.target.value)}>
              {mappingVerdicts.lines.map((l, i) => (
                <option value={i} key={l.id}>
                  {l.sheet}!{l.column} · {l.header}
                </option>
              ))}
            </select>
          </label>
          <p>
            {line.claude_load
              ? line.claude_target.sales + ' · ' + line.claude_target.adjustment
              : 'Skip this derived column'}
          </p>
          <p>
            {line.verdict} · {line.reason}
          </p>
          <p className="fine">
            The original prompt called earlier months final. Claude repeated that mistake. Statistics Canada can
            revise them.
          </p>
          <details>
            <summary>{MODEL} · prompt and reply</summary>
            <pre>{mapping.prompt}</pre>
            <pre>{mapping.raw_output}</pre>
          </details>
        </details>
      </div>
      <div className="receipt proof" aria-live="polite" key={sample.figure_id}>
        <p className="tag">Mock · {sample.figure_id}</p>
        <h3>
          {sample.figure.trace.workbook_cell.row_label} · {sample.agreement}{sample.guided && ' with a hint'}
        </h3>
        {sample.claude_note && <p>{sample.claude_note}</p>}
        <aside>
          <b>Code check</b>
          <p>{sample.figure.sentence}</p>
        </aside>
      </div>
    </div>
  )
}

function Extraction() {
  const [index, set] = useState(0)
  const [filter, select] = useState('')
  const rows = extraction.figures.filter((f) => !filter || filter === f.status)
  const row = rows[index]
  const summary = extraction.summary
  const printed = row.checks.sentence_in_release && row.checks.unit_fits_measure && row.checks.number_in_sentence
  const dates = [...new Set(extraction.figures.map((f) => f.release_date))]
  return (
    <div className="split">
      <div>
        <h3>Read the original line</h3>
        <p>
          Claude pulled {summary.extracted} figures from {dates.length} releases.{' '}
          <b>
            {summary.faithful_to_text} of {summary.extracted}
          </b>{' '}
          matched the saved release text, with {summary.fail} failures.
        </p>
        <label>
          Compare with the {PINNED_RELEASE} table
          <select
            value={filter}
            onChange={(e) => {
              select(e.target.value)
              set(0)
            }}
          >
            <option value="">All figures</option>
            {[...new Set(extraction.figures.map((f) => f.status))].map((status) => (
              <option key={status}>{status}</option>
            ))}
          </select>
        </label>
        <input
          aria-label="Release figure"
          type="range"
          min="0"
          max={rows.length - 1}
          value={index}
          onChange={(e) => set(+e.target.value)}
        />
        <div className="pager">
          <button aria-label="Previous figure" onClick={() => set((index + rows.length - 1) % rows.length)}>
            <Arrow />
          </button>
          <b>
            {index + 1} of {rows.length}
          </b>
          <button aria-label="Next figure" onClick={() => set((index + 1) % rows.length)}>
            <Arrow />
          </button>
        </div>
      </div>
      <article className="receipt" key={row.release_date + index + filter}>
        <p className="tag">The Daily · {row.release_date}</p>
        <h3>
          {row.geo} · {row.value} {row.unit}
        </h3>
        <p>
          <q>{row.source_sentence}</q>
        </p>
        <aside>
          <b>{printed ? 'Source text and number checked' : 'Unverified'}</b>
          <p>
            {row.status} · {row.why}
          </p>
        </aside>
      </article>
    </div>
  )
}

function Revision() {
  const [at, set] = useState(0)
  const [first, toggle] = useState(true)
  const row = revision.by_geography[at]
  const initial = revision.headline.first_published
  return (
    <div className="split">
      <div>
        <h3>{monthName(row.ref_date)} sales</h3>
        <label>
          Place
          <select value={at} onChange={(e) => set(+e.target.value)}>
            {revision.by_geography.map((r, i) => (
              <option key={r.geo} value={i}>
                {r.geo}
              </option>
            ))}
          </select>
        </label>
        <div className="mode">
          <button aria-pressed={first} onClick={() => toggle(true)}>
            First print
          </button>
          <button aria-pressed={!first} onClick={() => toggle(false)}>
            Revised
          </button>
        </div>
      </div>
      <div className="receipt flip" key={row.geo + first}>
        <Source url={first ? initial.source : tableUrl}>
          {row.geo} · {first ? initial.release : PINNED_RELEASE}
          {!first && ' · CSV'}
        </Source>
        <strong className="amount">${n(first ? row.first_published_millions : row.today_millions)} million</strong>
        <p>
          {row.revised ? (
            <>
              {row.revision_millions > 0 ? 'Up' : 'Down'} about $
              {Math.abs(row.revision_millions).toLocaleString('en-US', { maximumFractionDigits: 1 })} million.
            </>
          ) : (
            'The difference fits within rounding.'
          )}
        </p>
        <p className="fine">
          First print rounded to the nearest million. Revised CSV line {row.trace_today.csv_line}.
        </p>
      </div>
    </div>
  )
}

const faults = Object.entries(testResults.mutants)
function Tests() {
  const [fault, pick] = useState(headline.tests.seeded_faults_uncaught.value[0])
  const caught: Record<string, string[]> = testResults.summary.mutant_caught_by
  const tests = caught[fault]
  return (
    <div className="split">
      <div>
        <h3>Can a typo get through?</h3>
        <p>
          The {headline.tests.generated_tests.display} generated data tests caught{' '}
          <b>{headline.tests.seeded_faults_caught.display}</b> seeded faults.
        </p>
        <div className="switches" role="group" aria-label="Seeded faults">
          {faults.map(([id, label]) => (
            <button
              key={id}
              title={label}
              aria-label={label}
              aria-pressed={fault === id}
              onClick={() => pick(id)}
              className={caught[id]?.length ? 'ok' : 'miss'}
            >
              {caught[id]?.length ? '✓' : '×'}
            </button>
          ))}
        </div>
        <p className="fine">× Missed · ✓ Caught</p>
        <p className="fine">Recorded test run · trusted data · {headline.tests.trusted.display}</p>
      </div>
      <article key={fault} className="receipt">
        <p className="tag">Seeded fault · mock</p>
        <h3>{faults.find(([id]) => id === fault)![1]}</h3>
        <aside>
          <b className={tests?.length ? 'ok' : 'miss'}>{tests?.length ? 'Caught' : 'No test caught it'}</b>
          {tests?.length ? (
            tests.map((t) => <p key={t}>{t.replace(/^test_/, '').replaceAll('_', ' ')}</p>)
          ) : (
            <p>
              The small digit swap stays inside the test tolerance. The exact workbook check would still flag a
              difference.
            </p>
          )}
        </aside>
      </article>
    </div>
  )
}

export function Evidence({ view, change }: { view: EvidenceView; change: (view: EvidenceView) => void }) {
  const { tab, cellId } = view
  return (
    <>
      <div className="mode" role="group" aria-label="Evidence">
        {tabs.map((t) => (
          <button key={t} aria-pressed={tab === t} onClick={() => change({ tab: t, cellId })}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'Profile' ? (
        <Profile cellId={cellId} select={(id) => change({ tab, cellId: id })} />
      ) : tab === 'Extraction' ? (
        <Extraction />
      ) : tab === 'Revision' ? (
        <Revision />
      ) : (
        <Tests />
      )}
    </>
  )
}
