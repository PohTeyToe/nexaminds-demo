import { ACTIONS, contract, figures, headline, pipelineTests, revision, session, testResults, testsVerdicts } from './data'
import { ChipTag, Tally, n, signed } from './ui'
import type { Chip } from './data'

// The tool's own answer to a pasted first-published number, as returned in the recorded Claude session.
const PASTED = 74_567_000
const pastedCall = session.turns.flatMap(t => t.steps as { kind: string; tool?: string; input?: { value?: number }; result?: string }[])
  .find(s => s.tool === 'explain_difference' && s.input?.value === PASTED)
const pastedAnswer = pastedCall?.result ? (JSON.parse(pastedCall.result) as { chip: Chip; sentence: string }) : null

export function Revision() {
  const h = revision.headline
  const aug = revision.by_geography
  const notFirst = revision.not_first_published[0]
  return (
    <>
      <div className="ledger wide-amt">
        <div className="ledger-row">
          <span className="who">August, as first published<small>The Daily, {h.first_published.release}, Table 1, "{h.first_published.column}"; the text said ${h.first_published.text_value_billions} billion</small></span>
          <span className="amt"><big>{n(h.first_published.millions)}</big><small>million</small></span>
        </div>
        <div className="ledger-row">
          <span className="who">August, in the 2026-11-20 table<small>Delta v{h.today.delta_version}, csv line {h.today.csv_line}, vector {h.today.vector}. The 2026-11-20 Table 1 shows it as "{h.today.nov_table1_column}".</small></span>
          <span className="amt"><big>{n(h.today.thousands / 1000)}</big><small>million (exact: {n(h.today.thousands)} thousand)</small></span>
        </div>
        <div className="ledger-row total">
          <span className="who">Revision<small>Good to about half a million: the first value is printed to the million.</small></span>
          <span className="amt"><big className="miss">{signed(h.revision_millions, 1)}</big><small>million, {signed(h.revision_pct, 1)}%</small></span>
        </div>
      </div>

      {pastedAnswer && (
        <div className="note plain mt-2">
          <span className="label">Pasted the pre-revision number? The tool answers (recorded)</span>
          <p><code>explain_difference({PASTED}, Canada, total, 2026-08)</code> <ChipTag chip={pastedAnswer.chip} /></p>
          <p className="mt-1">{pastedAnswer.sentence}</p>
        </div>
      )}

      <div className="prose mt-2">
        <p>
          The headline moved from $74.6 billion to $74.7 billion. August e-commerce went from "$5.6 billion" to $5.7 billion. The Daily prints it
          only in billions, but rounding alone shows the revision: $5.6 billion stands for $5.55 to $5.65 billion, and the 2026-11-20 table has
          5,692,241 thousand.
        </p>
        <p>
          Status comes from the source's own flags: September is <b>preliminary</b> (p; the tools call it provisional), August <b>revised</b> (r), earlier months unflagged and
          <b> subject to revision</b>. Nothing is called final: The Daily says seasonally adjusted data remain subject to revision.
          {notFirst && <> July in the October release is flagged r, so it is not treated as first published.</>}
        </p>
      </div>

      <details className="mt-2">
        <summary>August revision by province and territory</summary>
        <div className="table-wrap">
          <table className="data stack cards">
            <thead><tr><th>Geography</th><th className="num">First published</th><th className="num">2026-11-20 table</th><th className="num">Revision</th><th className="num">%</th></tr></thead>
            <tbody>
              {aug.map(g => (
                <tr key={g.geo}>
                  <td>{g.geo}</td>
                  <td data-k="First published" className="num">{n(g.first_published_millions)}</td>
                  <td data-k="2026-11-20 table" className="num">{g.today_millions.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</td>
                  <td data-k="Revision" className="num">{g.revised ? signed(g.revision_millions, 1) : 'same within rounding'}</td>
                  <td data-k="%" className="num">{g.revised ? signed(g.revision_pct, 2) : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small muted mt-1">CAD millions, seasonally adjusted. First published in the 2026-10-23 release, to the million; the other column is the table as released 2026-11-20. A revision is claimed only when the two differ by more than the half million the first value is rounded to.</p>
      </details>
    </>
  )
}

const checkDesc = new Map([...contract.checks, ...contract.claude_tests_kept].map(c => [c.test, c.description]))
const chipOf = new Map(figures.map(f => [f.figure_id, f.chip]))

export function Tests() {
  const s = testResults.summary
  const mutants = Object.entries(testResults.mutants) as [string, string][]
  const caughtBy = s.mutant_caught_by as Record<string, string[]>
  const failing = s.workbook_failing_cells as Record<string, string[]>
  const uncaught = s.mutants_uncaught.map(id => testResults.mutants[id as keyof typeof testResults.mutants])
  const kept = testsVerdicts.tests.filter(t => t.verdict === 'kept')
  const dropped = testsVerdicts.tests.filter(t => t.verdict !== 'kept')
  return (
    <>
      <Tally items={[
        { k: 'generated tests', v: s.tests },
        { k: 'trusted table passes', v: `${s.trusted.passed} of ${s.tests}` },
        { k: 'tests the workbook fails', v: s.workbook_failed_tests.length, miss: true },
        { k: 'seeded faults caught', v: `${s.mutants_caught} of ${s.mutants_total}` },
        { k: 'pipeline tests', v: `${pipelineTests.counts.passed} passed` },
      ]} />
      {uncaught.length > 0 && (
        <p className="prose"><b>The one miss:</b> {uncaught.join('; ')}. A 9-thousand-dollar typo passes every rule; the exact reconciliation still flags it.</p>
      )}
      <p className="prose mt-1">
        One file, <code>{contract.contract_file}</code>, holds grain, keys, units, allowed values and column descriptions. Code turns it into one pytest
        test per rule and the docs table, then runs them on the trusted table, the workbook and {s.mutants_total} seeded faults.
      </p>

      <details>
      <summary>The {s.workbook_failed_tests.length} named tests the workbook fails, and the cells each flags</summary>
      <div className="table-wrap">
        <table className="data stack">
          <thead><tr><th>Test</th><th>What it checks</th><th>Workbook cells it flags</th></tr></thead>
          <tbody>
            {s.workbook_failed_tests.map(t => {
              const right = failing[t].filter(c => chipOf.get(c) === 'match')
              return (
                <tr key={t}>
                  <td data-k="Test"><code>{t}</code>{t.startsWith('test_claude_') && <span className="tag">from Claude</span>}</td>
                  <td data-k="Checks" className="why">{checkDesc.get(t)}</td>
                  <td data-k="Flags" className="small">
                    <code className="miss">{failing[t].join(', ')}</code>
                    {right.length > 0 && t === 'test_one_row_per_grain' && (
                      <div className="why mt-half">{right.join(', ')} are right: column D also claims total retail sales for the same months, so each pair collides.</div>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="small muted mt-1 prose">{s.workbook_as_declared.skipped} tests skip on the workbook: 12 need source columns a spreadsheet does not have, and the parts-sum test needs all 13 provinces and territories in one month.</p>
      </details>

      <h3 className="sub">Claude's proposed tests: {testsVerdicts.summary.kept} kept, {testsVerdicts.summary.dropped} dropped</h3>
      {kept.map(t => (
        <p className="prose" key={t.name}><code>{t.name}</code>. {t.reason}</p>
      ))}
      <details>
        <summary>The {dropped.length} dropped, with reasons</summary>
        <p className="prose small muted">{testsVerdicts.note}</p>
        <div className="table-wrap mt-1">
          <table className="data stack">
            <thead><tr><th>Proposed test</th><th>Reason</th></tr></thead>
            <tbody>
              {dropped.map(t => (
                <tr key={t.name}>
                  <td data-k="Test"><code>{t.name}</code><div className="why small">{t.description}</div></td>
                  <td data-k="Reason" className="why">{t.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <details>
        <summary>The {mutants.length} seeded faults and which tests catch each</summary>
        <div className="table-wrap">
          <table className="data stack">
            <thead><tr><th>Fault seeded into the trusted table</th><th>Caught by</th></tr></thead>
            <tbody>
              {mutants.map(([id, desc]) => {
                const by = caughtBy[id] ?? []
                return (
                  <tr key={id} className={by.length ? undefined : 'is-miss'}>
                    <td data-k="Fault">{desc}</td>
                    <td data-k="Caught by">{by.length ? <code className="small">{by.join(', ')}</code> : <b>No test catches it.</b>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </details>
      <details>
        <summary>The docs page generated from the contract ({contract.columns.length} columns)</summary>
        <p className="prose small muted">{contract.grain.description} Units: {contract.units.value.meaning} {contract.time.release}</p>
        <div className="table-wrap mt-1">
          <table className="data stack">
            <thead><tr><th>Column</th><th>Type</th><th>Allowed</th><th>Description</th></tr></thead>
            <tbody>
              {contract.columns.map(c => {
                const col = c as typeof c & { allowed?: string[]; pattern?: string; min?: number }
                return (
                  <tr key={c.name}>
                    <td data-k="Column"><code>{c.name}</code></td>
                    <td data-k="Type">{c.type}</td>
                    <td data-k="Allowed" className="small">{col.allowed ? col.allowed.join(', ') : col.pattern ? <code>{col.pattern}</code> : col.min !== undefined ? `min ${col.min}` : 'any'}</td>
                    <td data-k="Description" className="why">{c.description}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </details>
      <details>
        <summary>The contract file (YAML)</summary>
        <pre className="code">{contract.contract_yaml}</pre>
      </details>
      <details>
        <summary>The pipeline's own {pipelineTests.counts.passed} tests</summary>
        <ul className="small">{pipelineTests.tests.map(t => <li key={t.test}><code>{t.test}</code> {t.outcome}</li>)}</ul>
      </details>
      <p className="mt-2 small">
        CI: <a href={ACTIONS} target="_blank" rel="noreferrer">GitHub Actions</a> runs the generated data tests (and checks their outcomes equal the committed
        results), the pipeline tests, the site's tests and the build on every push. {headline.tests.pipeline_tests.display} when the data was built.
      </p>
    </>
  )
}
