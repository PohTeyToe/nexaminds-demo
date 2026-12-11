import { useState, type FormEvent } from 'react'
import { session } from './data'

const GEOS = ['Canada', 'Newfoundland and Labrador', 'Prince Edward Island', 'Nova Scotia', 'New Brunswick', 'Quebec', 'Ontario',
  'Manitoba', 'Saskatchewan', 'Alberta', 'British Columbia', 'Yukon', 'Northwest Territories', 'Nunavut']

const DEPLOYED = 'https://nexaminds-demo.vercel.app/mcp'
const isLocal = () => ['localhost', '127.0.0.1'].includes(window.location.hostname)
/** The endpoint this page is served next to; a local copy shows the deployed URL to connect to. */
const endpoint = () => (isLocal() ? DEPLOYED : `${window.location.origin}/mcp`)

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
    setErr('')
    const args: Record<string, unknown> = { geo, sales, adjustment, month }
    if (tool === 'explain_difference') {
      // Strip separators first, then check: "," or ", ," must not pass as zero.
      const digits = value.replace(/[,\s]/g, '')
      const v = Number(digits)
      if (!/^-?\d+(\.\d+)?$/.test(digits) || !Number.isFinite(v)) {
        setOut(null)
        setErr('Enter the value as a number in CAD thousands, for example 80993895.')
        return
      }
      args.value = digits   // as typed, so trailing zeros count toward its precision
    }
    setBusy(true)
    try {
      const r = await fetch('/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }),
      })
      const j = r.ok ? await r.json().catch(() => null) : null
      if (!j?.result) throw new Error(r.ok ? 'no result' : String(r.status))
      setOut({ text: j.result.content.map((c: { text: string }) => c.text).join('\n'), json: j.result.structuredContent ?? null, isError: !!j.result.isError })
    } catch (e2) {
      setOut(null)
      const status = /^\d+$/.test((e2 as Error).message) ? `status ${(e2 as Error).message}` : 'no answer'
      setErr(`The tool didn't answer (${status}). Try again.`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="try">
      <form onSubmit={run} noValidate>
        <label>Tool
          <select value={tool} onChange={e => setTool(e.target.value as Tool)}>
            <option value="explain_difference">explain_difference</option>
            <option value="get_retail_figure">get_retail_figure</option>
          </select>
        </label>
        {tool === 'explain_difference' && (
          <label>Value (CAD thousands)
            <input value={value} onChange={e => setValue(e.target.value)} inputMode="numeric" required aria-required="true"
              aria-invalid={err.startsWith('Enter') || undefined} aria-describedby="value-hint" />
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
      {tool === 'explain_difference' && <p id="value-hint" className="small muted mt-1">80993895 is the workbook's September headline. Try 16293287 with Quebec, 2483055000 with Manitoba, 75.3 (billions), or 74600000 with month 2026-08.</p>}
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
        <span className="small muted">read-only, Streamable HTTP, no login{isLocal() && <>; this local copy also answers at <code>{window.location.origin}/mcp</code></>}</span>
      </div>
      <div className="two mt-2">
        <div className="prose">
          <h3 className="sub">Two domain tools, no SQL</h3>
          <p><code>get_retail_figure</code> returns the value with its unit, definition, release status (never "final"), CSV line, first-published
            value and the sentences in The Daily that print it. The output schema requires every one of those.</p>
          <p><code>explain_difference</code> builds the reconciliation's candidate table (a rounded headline, a pre-revision value and a number
            written in millions or billions included), each cause with the precision its value is known to, and applies one rule. It returns a chip,
            how the number fits, a precision caveat and one plain sentence.</p>
          <p className="small muted">No run-SQL tool: callers name a figure, the server finds it.</p>
        </div>
        <div className="prose">
          <h3 className="sub">Connect it</h3>
          <p className="small">Claude Code:</p>
          <pre className="code">claude mcp add --transport http figure-check {endpoint()}</pre>
          <p className="small mt-1">Other MCP clients: <code>{JSON.stringify({ type: 'http', url: endpoint() })}</code>. Claude.ai and Claude Desktop: add the URL as a custom connector.</p>
        </div>
      </div>

      <h3 className="sub">Try it</h3>
      <TryIt />

      <h3 className="sub">A recorded Claude session</h3>
      <p className="prose small">
        <span className="tag">recorded</span> Real output of the Claude Code CLI calling this endpoint, saved verbatim: <code>{session.model_reported_by_cli}</code>,{' '}
        {session.recorded_utc.replace('T', ' ').replace('Z', ' UTC')}, {session.turns.length} questions, {calls} tool calls, built-in tools off.
      </p>
      <details>
        <summary>Command and system prompt</summary>
        <pre className="code">{session.cli_command}</pre>
      </details>
      <div className="mt-1">
        {session.turns.slice(0, 1).map((t, i) => <Turn t={t} key={i} />)}
        <details className="mt-1">
          <summary>The other {session.turns.length - 1} questions, including a pasted pre-revision August figure</summary>
          {session.turns.slice(1).map((t, i) => <Turn t={t} key={i} />)}
        </details>
      </div>
    </>
  )
}

function Turn({ t }: { t: (typeof session.turns)[number] }) {
  return (
          <div className="turn">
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
  )
}
