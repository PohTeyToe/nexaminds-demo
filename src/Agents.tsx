import { useState, type FormEvent } from 'react'
import { headline, session } from './data'
import { findRow, LATEST_MONTH } from '../lib/retail'

// The form's default and its hint, from the data: the workbook's headline cell and three rows.
const WORKBOOK = headline.gap.workbook_total.value
const QC = findRow('Quebec', 'Total retail sales', 'Seasonally adjusted', '2026-08')!
const MB = findRow('Manitoba', 'Total retail sales', 'Seasonally adjusted', LATEST_MONTH)!
const HINT = `${WORKBOOK} is the workbook's ${LATEST_MONTH} headline. Try ${QC.value} with Quebec (it is August's figure), ${MB.value}000 with Manitoba, or the same value with a month of your own.`
import { callTool, endpoint, useCalls, type Call } from './mcpClient'

const GEOS = ['Canada', 'Newfoundland and Labrador', 'Prince Edward Island', 'Nova Scotia', 'New Brunswick', 'Quebec', 'Ontario',
  'Manitoba', 'Saskatchewan', 'Alberta', 'British Columbia', 'Yukon', 'Northwest Territories', 'Nunavut']

const EVERESTLABS = 'https://nexaminds.ai/blog/building-a-claude-integrated-mcp-server-for-industrial-operations'

type Tool = 'get_retail_figure' | 'explain_difference'

function TryIt() {
  const [tool, setTool] = useState<Tool>('explain_difference')
  const [geo, setGeo] = useState('Canada')
  const [sales, setSales] = useState('total')
  const [adjustment, setAdjustment] = useState('seasonally_adjusted')
  const [month, setMonth] = useState('2026-09')
  const [value, setValue] = useState(String(WORKBOOK))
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
        setErr(`Enter the value as a number in CAD thousands, for example ${WORKBOOK}.`)
        return
      }
      args.value = digits   // as typed, so trailing zeros count toward its precision
    }
    setBusy(true)
    try {
      const call = await callTool(tool, args, 'Ask it yourself')
      if (!call.result && !call.text) throw new Error('no result')
      if (call.text.startsWith('No answer')) throw new Error(call.text.replace(/^No answer \((.*)\)\.$/, '$1'))
      setOut({ text: call.text, json: call.result, isError: !call.ok })
    } catch (e2) {
      setOut(null)
      setErr(`The tool didn't answer (${(e2 as Error).message}). Try again.`)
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
      {tool === 'explain_difference' && <p id="value-hint" className="small muted mt-1">{HINT}</p>}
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

const CLIENTS = {
  'Claude Code': () => `claude mcp add --transport http figure-check ${endpoint()}`,
  Cursor: () => JSON.stringify({ mcpServers: { 'figure-check': { url: endpoint() } } }, null, 2),
  'Any client': () => JSON.stringify({ mcpServers: { 'figure-check': { type: 'http', url: endpoint() } } }, null, 2),
} as const
type Client = keyof typeof CLIENTS

function Connect() {
  const [client, setClient] = useState<Client>('Claude Code')
  const [copied, setCopied] = useState(false)
  const text = CLIENTS[client]()
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1600) } catch { setCopied(false) }
  }
  return (
    <div className="connect">
      <div className="mode" role="tablist" aria-label="Client">
        {(Object.keys(CLIENTS) as Client[]).map(c => (
          <button key={c} role="tab" aria-selected={client === c} onClick={() => { setClient(c); setCopied(false) }}>{c}</button>
        ))}
      </div>
      <div className="install">
        <pre><code>{text}</code></pre>
        <button type="button" className="copy" onClick={copy} aria-live="polite">{copied ? 'Copied' : 'Copy'}</button>
      </div>
      <p className="fine">{client === 'Claude Code' ? `Paste it in a terminal, then ask Claude: "Why would a sheet say Canadian retail was ${headline.gap.workbook_total.display} in September 2026?"`
        : client === 'Cursor' ? 'Goes in .cursor/mcp.json (or ~/.cursor/mcp.json for every project).'
        : 'Claude.ai and Claude Desktop: add the URL as a custom connector.'} Read-only, no login.</p>
    </div>
  )
}

const argText = (a: Record<string, unknown>) => Object.entries(a).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(', ')

function Log() {
  const calls = useCalls()
  return (
    <div className="log">
      <div className="log-head"><span className="node-k">Live call log</span><span className="fine">{calls.length ? `${calls.length} call${calls.length > 1 ? 's' : ''} from this page to ${window.location.host}/mcp` : ''}</span></div>
      {calls.length === 0 && <p className="fine">Nothing yet. Every retail check on this page is also sent here, the way Claude would send it.</p>}
      <ol>
        {calls.map(c => <LogRow key={c.id} c={c} />)}
      </ol>
    </div>
  )
}

function LogRow({ c }: { c: Call }) {
  const r = c.result as { chip?: string; explained_by?: string | null; display?: string } | null
  return (
    <li className={c.ms === null ? 'pending' : c.ok ? 'ok' : 'bad'}>
      <details>
        <summary>
          <span className="t">{c.at.toLocaleTimeString('en-CA', { hour12: false })}</span>
          <code className="tool">{c.tool}</code>
          <span className="res">{c.ms === null ? '...' : !c.ok ? 'error' : r?.chip ? `${r.chip}${r.explained_by ? `: ${r.explained_by}` : ''}` : r?.display ?? 'ok'}</span>
          <span className="ms">{c.ms === null ? '' : `${c.ms} ms`}</span>
          <span className="args">{argText(c.args)}</span>
        </summary>
        <p className="fine">From: {c.from}</p>
        <pre className="code">{c.text}</pre>
      </details>
    </li>
  )
}

export function Agents() {
  const calls = session.turns.flatMap(t => t.steps as Step[]).filter(s => s.kind === 'tool_call').length
  return (
    <>
      <div className="agents-grid">
        <div>
          <Connect />
          <div className="tools">
            <p><code>get_retail_figure</code> returns a figure with its unit, definition, release status (never "final"), CSV line, first print and the sentence in The Daily that prints it. The output schema requires each one.</p>
            <p><code>explain_difference</code> is the checker above: one candidate table, one rule, a chip and a sentence a business user can act on.</p>
            <p className="fine">Built the way your <a href={EVERESTLABS} target="_blank" rel="noreferrer">EverestLabs write-up</a> describes: domain tools instead of a run-SQL tool, the definitions kept on the server rather than in the prompt, read-only.</p>
          </div>
        </div>
        <Log />
      </div>

      <h3 className="sub">Ask it yourself</h3>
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
