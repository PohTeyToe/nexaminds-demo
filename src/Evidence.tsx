import { ACTIONS, contract, headline, pipelineTests, revision, testResults, testsVerdicts } from './data'
import { Tally, n, signed } from './ui'

export function Revision() {
  const h = revision.headline
  const aug = revision.by_geography.filter(g => g.ref_date === '2026-08')
  return (
    <>
      <div className="ledger" style={{ maxWidth: '40rem', marginTop: 0 }}>
        <div className="ledger-row">
          <div className="who">August, as first published<small>The Daily, {h.first_published.release}, Table 1, "{aug[0].first_published_column}". Text: "{h.first_published.text}"</small></div>
          <div className="amt"><big>{n(h.first_published.millions)}</big><small>CAD millions</small></div>
        </div>
        <div className="ledger-row">
          <div className="who">August, in today's table<small>Delta v{h.today.delta_version}, csv line {h.today.csv_line}, vector {h.today.vector}. The 2026-11-20 Table 1 shows it as "{h.today.nov_table1_column}".</small></div>
          <div className="amt"><big>{(h.today.thousands / 1000).toLocaleString('en-US', { minimumFractionDigits: 3 })}</big><small>CAD millions</small></div>
        </div>
        <div className="ledger-row total">
          <div className="who">Revision<small>{h.precision_note}</small></div>
          <div className="amt"><big className="miss">{signed(Math.round(h.revision_millions))}</big><small>CAD millions, {signed(h.revision_pct, 1)}%</small></div>
        </div>
      </div>
      <div className="prose mt-2">
        <p>
          Read at The Daily's precision, the headline moved from $74.6 billion to $74.7 billion. E-commerce for August went from "$5.6 billion" in the October text to{' '}
          {n(revision.ecommerce_august.today_thousands)} thousand ($5.7 billion) today. {revision.ecommerce_august.note}
        </p>
        <p>
          September 2026 is the latest month and the tool marks it <b>provisional</b> everywhere it appears ({revision.latest_month.evidence}).
          The next release will revise it: "{revision.latest_month.next_release_sentence}"
        </p>
      </div>

      <details className="mt-2">
        <summary>August revision by province and territory</summary>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Geography</th><th className="num">First published</th><th className="num">Today</th><th className="num">Revision</th><th className="num">%</th></tr></thead>
            <tbody>
              {aug.map(g => (
                <tr key={g.geo}>
                  <td>{g.geo}</td>
                  <td className="num">{n(g.first_published_millions)}</td>
                  <td className="num">{g.today_millions.toLocaleString('en-US', { minimumFractionDigits: 3 })}</td>
                  <td className="num">{Math.abs(g.revision_millions) < 0.5 ? 'within rounding' : signed(g.revision_millions, 1)}</td>
                  <td className="num">{Math.abs(g.revision_millions) < 0.5 ? '' : signed(g.revision_pct, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="small muted mt-1">CAD millions, seasonally adjusted. First published in the 2026-10-23 release; today from the table as released 2026-11-20.</p>
      </details>
    </>
  )
}

const checkDesc = new Map([...contract.checks, ...contract.claude_tests_kept].map(c => [c.test, c.description]))

export function Tests() {
  const s = testResults.summary
  const mutants = Object.entries(testResults.mutants) as [string, string][]
  const caughtBy = s.mutant_caught_by as Record<string, string[]>
  const failing = s.workbook_failing_cells as Record<string, string[]>
  return (
    <>
      <p className="prose">
        One file, <code>{contract.contract_file}</code>, holds the grain, keys, units, time convention, allowed values and column descriptions.
        Code turns it into <code>{contract.generated_tests_file}</code> (one pytest test per rule) and into the column table below. The same
        tests run on the trusted Delta table, on the workbook read the way its labels claim, and on {s.mutants_total} copies of the trusted table with one seeded fault each.
      </p>
      <Tally items={[
        { k: 'generated tests', v: s.tests },
        { k: 'trusted table passes', v: `${s.trusted.passed} of ${s.tests}` },
        { k: 'tests the workbook fails', v: s.workbook_failed_tests.length, miss: true },
        { k: 'seeded faults caught', v: `${s.mutants_caught} of ${s.mutants_total}` },
        { k: 'pipeline tests', v: `${pipelineTests.counts.passed} passed` },
      ]} />

      <h3 className="sub">The {s.workbook_failed_tests.length} tests the workbook fails</h3>
      <div className="table-wrap">
        <table className="data stack">
          <thead><tr><th>Test</th><th>What it checks</th><th>Workbook cells it flags</th></tr></thead>
          <tbody>
            {s.workbook_failed_tests.map(t => (
              <tr key={t}>
                <td data-k="Test"><code>{t}</code>{t.startsWith('test_claude_') && <span className="tag">from Claude</span>}</td>
                <td data-k="Checks" className="why">{checkDesc.get(t)}</td>
                <td data-k="Flags" className="miss small"><code>{failing[t].join(', ')}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted mt-1 prose">{s.workbook_as_declared.skipped} tests skip on the workbook: 12 need source columns a spreadsheet does not have (vector, coordinate, status, release status, CSV line), and the parts-sum test needs all 13 provinces and territories in one month.</p>

      <h3 className="sub">Seeded faults: which tests catch each one</h3>
      <div className="table-wrap">
        <table className="data stack">
          <thead><tr><th>Fault seeded into the trusted table</th><th>Caught by</th></tr></thead>
          <tbody>
            {mutants.map(([id, desc]) => {
              const by = caughtBy[id] ?? []
              return (
                <tr key={id} className={by.length ? undefined : 'is-miss'}>
                  <td data-k="Fault">{desc} <span className="muted small">(<code>{id.replace('mutant_', '')}</code>)</span></td>
                  <td data-k="Caught by">{by.length
                    ? <code className="small">{by.join(', ')}</code>
                    : <span><b>No test catches it.</b> A two-digit typo of 9 thousand dollars passes every rule; the reconciliation, which is exact, still marks such a cell unexplained.</span>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <h3 className="sub">Claude's proposed tests: {testsVerdicts.summary.kept} kept, {testsVerdicts.summary.dropped} dropped</h3>
      <p className="prose small muted">{testsVerdicts.note}</p>
      <div className="table-wrap mt-1">
        <table className="data stack">
          <thead><tr><th>Proposed test</th><th>Verdict</th><th>Reason</th></tr></thead>
          <tbody>
            {testsVerdicts.tests.map(t => (
              <tr key={t.name}>
                <td data-k="Test"><code>{t.name}</code><div className="why small">{t.description}</div></td>
                <td data-k="Verdict"><b>{t.verdict}</b></td>
                <td data-k="Reason" className="why">{t.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="prose small muted mt-1">
        The kept test's 1% tolerance still lets through <code>Canada!C6</code> and <code>Provinces_East!B9</code> (both under 1% off); the exact reconciliation catches them.
      </p>

      <h3 className="sub">The contract</h3>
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
      <details className="mt-1">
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
