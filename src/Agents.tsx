import { useState, type FormEvent } from 'react'
import { session } from './data'

const GEOS = ['Canada', 'Newfoundland and Labrador', 'Prince Edward Island', 'Nova Scotia', 'New Brunswick', 'Quebec', 'Ontario',
  'Manitoba', 'Saskatchewan', 'Alberta', 'British Columbia', 'Yukon', 'Northwest Territories', 'Nunavut']

const endpoint = () => `${window.location.origin}/mcp`

type Tool = 'get_retail_figure' | 'explain_difference'

function TryIt() {
  const [tool, setTool] = useState<Tool>('explain_difference')
  const [geo, setGeo] = useState('Canada')
  const [sales, setSales] = useState('total')
  const [adjustment, setAdjustment] = useState('seasonally_adjusted')
  const [month, setMonth] = useState('2026-09')
  const [value, setValue] = useState('80993895')
  const [busy, setBusy] = useState(false)
  const [out, setOut] = useState<{ text: string; json: unknown; isError: boolean } | null>(null)
  const [err, setErr] = useState('')

  async function run(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setErr('')
    const args: Record<string, unknown> = { geo, sales, adjustment, month }
    if (tool === 'explain_difference') args.value = Number(value.replace(/[,\s]/g, ''))
    try {
      const r = await fetch('/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }),
      })
      if (!r.ok) throw new Error(`The endpoint answered ${r.status}.`)
      const j = await r.json()
      if (j.error) throw new Error(j.error.message)
      setOut({ text: j.result.content.map((c: { text: string }) => c.text).join('\n'), json: j.result.structuredContent ?? null, isError: !!j.result.isError })
    } catch (e2) {
      setOut(null)
      setErr(`${(e2 as Error).message} The static preview has no /mcp; run \`npm run dev\` or \`npm run preview\` locally, or use the deployed site.`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="try">
      <form onSubmit={run}>
        <label>Tool
          <select value={tool} onChange={e => setTool(e.target.value as Tool)}>
            <option value="explain_difference">explain_difference</option>
            <option value="get_retail_figure">get_retail_figure</option>
          </select>
        </label>
        {tool === 'explain_difference' && (
          <label>Value (CAD thousands)
            <input value={value} onChange={e => setValue(e.target.value)} inputMode="numeric" aria-describedby="value-hint" />
          </label>
        )}
        <label>Geography
          <select value={geo} onChange={e => setGeo(e.target.value)}>{GEOS.map(g => <option key={g}>{g}</option>)}</select>
        </label>
        <label>Sales
          <select value={sales} onChange={e => setSales(e.target.value)}>
            <option value="total">total</option>
            <option value="ecommerce">ecommerce</option>
          </select>
        </label>
        <label>Adjustment
          <select value={adjustment} onChange={e => setAdjustment(e.target.value)}>
            <option value="seasonally_adjusted">seasonally adjusted</option>
            <option value="unadjusted">unadjusted</option>
          </select>
        </label>
        <label>Month
          <input value={month} onChange={e => setMonth(e.target.value)} pattern="\d{4}-\d{2}" />
        </label>
        <button className="btn" disabled={busy}>{busy ? 'Calling...' : 'Call the tool'}</button>
      </form>
      {tool === 'explain_difference' && <p id="value-hint" className="small muted mt-1">80993895 is the workbook's September headline. Try 16293287 with Quebec, or 2483055000 with Manitoba.</p>}
      {err && <p className="err" role="alert">{err}</p>}
      {out && (
        <div className="mt-1" aria-live="polite">
          <pre className={`code wrap${out.isError ? ' miss' : ''}`}>{out.text}</pre>
          {out.json != null && (
            <details>
              <summary>structuredContent (JSON)</summary>
              <pre className="code">{JSON.stringify(out.json, null, 2)}</pre>
            </details>
          )}
        </div>
      )}
    </div>
  )
}

const pretty = (s = '') => {
  try { return JSON.stringify(JSON.parse(s), null, 2) } catch { return s }
}

interface Step { kind: string; text?: string; tool?: string; input?: Record<string, unknown>; result?: string; is_error?: boolean }

export function Agents() {
  const calls = session.turns.flatMap(t => t.steps as Step[]).filter(s => s.kind === 'tool_call').length
  return (
    <>
      <div className="endpoint">
        <span className="label">Endpoint</span>
        <code>{endpoint()}</code>
        <span className="small muted">read-only, Streamable HTTP, no login</span>
      </div>
      <div className="two mt-2">
        <div className="prose">
          <h3 className="sub">Two domain tools, no SQL</h3>
          <p><code>get_retail_figure(geo, sales, adjustment, month)</code> returns the value with its unit, definition, release status (provisional, revised or final),
            quality code, vector, coordinate, CSV line, the first-published value when it has been revised, and the sentence in The Daily. Its output schema makes
            those fields required, so it cannot hand back a bare number.</p>
          <p><code>explain_difference(value, geo, sales, adjustment, month)</code> runs the same known causes as the reconciliation and returns a chip and one plain sentence.</p>
          <p className="small muted">There is no run-SQL tool. Callers name a figure; the server decides how to find it. The tools read bundled JSON and need no secrets.</p>
        </div>
        <div className="prose">
          <h3 className="sub">Connect it</h3>
          <p className="small">Claude Code:</p>
          <pre className="code wrap">claude mcp add --transport http figure-check {endpoint()}</pre>
          <p className="small mt-1">Any MCP client that takes a JSON config:</p>
          <pre className="code">{JSON.stringify({ mcpServers: { 'figure-check': { type: 'http', url: endpoint() } } }, null, 2)}</pre>
          <p className="small mt-1">Claude.ai and Claude Desktop: add it as a custom connector with this URL.</p>
        </div>
      </div>

      <h3 className="sub">Try it</h3>
      <TryIt />

      <h3 className="sub">A recorded Claude session</h3>
      <p className="prose small">
        <span className="tag">recorded</span> {session.label.replace('Recorded session: real', 'Real')} Model <code>{session.model_reported_by_cli}</code>,{' '}
        {session.recorded_utc.replace('T', ' ').replace('Z', ' UTC')}, {session.turns.length} questions in one session, {calls} tool calls. Built-in tools were off; only these two were allowed.
      </p>
      <details>
        <summary>Command and system prompt</summary>
        <pre className="code wrap">{session.cli_command}</pre>
      </details>
      <div className="mt-1">
        {session.turns.map((t, i) => (
          <div className="turn" key={i}>
            <p className="q">{t.question}</p>
            {(t.steps as Step[]).filter(s => s.kind === 'tool_call').map((s, j) => (
              <details className="call" key={j}>
                <summary>called <code>{s.tool}({Object.entries(s.input ?? {}).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(', ')})</code></summary>
                <pre className="code">{pretty(s.result)}</pre>
              </details>
            ))}
            {(t.steps as Step[]).every(s => s.kind !== 'tool_call') && <p className="small muted mt-1">No tool call: it answered from the figure it fetched in the turn before.</p>}
            <p className="answer">{t.answer}</p>
          </div>
        ))}
      </div>
    </>
  )
}
