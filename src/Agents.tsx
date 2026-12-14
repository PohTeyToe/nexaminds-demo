import { useState, type FormEvent } from 'react'
import { headline, session } from './data'
import { GEOS, LATEST_MONTH, monthName } from '../lib/retail'

import { cellDigits } from '../lib/parse'
import { caseStudy } from './briefing'
import { Source } from './ui'
import { callTool, endpoint, useCalls, type Call } from './mcpClient'

const WORKBOOK = headline.gap.workbook_total.value
type Tool = 'get_retail_figure' | 'explain_difference'

function TryIt() {
  const [tool, setTool] = useState<Tool>('explain_difference')
  const [geo, setGeo] = useState('Canada')
  const [sales, setSales] = useState('total')
  const [adjustment, setAdjustment] = useState('seasonally_adjusted')
  const [month, setMonth] = useState(LATEST_MONTH)
  const [value, setValue] = useState(String(WORKBOOK))
  const [busy, setBusy] = useState(false)
  const [out, setOut] = useState<{ text: string; json: unknown; isError: boolean } | null>(null)
  const [err, setErr] = useState('')

  async function run(e: FormEvent) {
    e.preventDefault()
    setErr('')
    const args: Record<string, unknown> = { geo, sales, adjustment, month }
    if (tool === 'explain_difference') {
      const digits = cellDigits(value)
      if (!digits) {
        setOut(null)
        setErr(`Enter the value as a number in CAD thousands, for example ${WORKBOOK}.`)
        return
      }
      args.value = digits // as typed, so trailing zeros count toward its precision
    }
    setOut(null)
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
      <form
        onSubmit={run}
        noValidate
        onChange={() => {
          setOut(null)
          setErr('')
        }}
      >
        <fieldset className="grid" disabled={busy}>
          <label>
            Tool
            <select value={tool} onChange={(e) => setTool(e.target.value as Tool)}>
              <option value="explain_difference">explain_difference</option>
              <option value="get_retail_figure">get_retail_figure</option>
            </select>
          </label>
          {tool === 'explain_difference' && (
            <label>
              Value (CAD thousands)
              <input
                value={value}
                onChange={(e) => setValue(e.target.value)}
                inputMode="numeric"
                required
                aria-required="true"
                aria-invalid={err.startsWith('Enter') || undefined}
                aria-describedby="value-hint"
              />
            </label>
          )}
          <label>
            Geography
            <select value={geo} onChange={(e) => setGeo(e.target.value)}>
              {GEOS.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </label>
          <label>
            Sales
            <select value={sales} onChange={(e) => setSales(e.target.value)}>
              <option value="total">total</option>
              <option value="ecommerce">ecommerce</option>
            </select>
          </label>
          <label>
            Adjustment
            <select value={adjustment} onChange={(e) => setAdjustment(e.target.value)}>
              <option value="seasonally_adjusted">seasonally adjusted</option>
              <option value="unadjusted">unadjusted</option>
            </select>
          </label>
          <label>
            Month
            <input value={month} onChange={(e) => setMonth(e.target.value)} pattern="\d{4}-\d{2}" />
          </label>
          <button className="btn" disabled={busy}>
            {busy ? 'Calling...' : 'Call the tool'}
          </button>
        </fieldset>
      </form>
      {tool === 'explain_difference' && (
        <p id="value-hint" className="small muted mt-1">
          Mock workbook total · {WORKBOOK} thousand · {monthName(LATEST_MONTH)}
        </p>
      )}
      {err && (
        <p className="err" role="alert">
          {err}
        </p>
      )}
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
  try {
    return JSON.stringify(JSON.parse(s), null, 2)
  } catch {
    return s
  }
}

interface Step {
  kind: string
  text?: string
  tool?: string
  input?: Record<string, unknown>
  result?: string
  is_error?: boolean
}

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
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }
  return (
    <div className="connect">
      <div className="mode" role="group" aria-label="Client">
        {(Object.keys(CLIENTS) as Client[]).map((c) => (
          <button
            key={c}
            aria-pressed={client === c}
            onClick={() => {
              setClient(c)
              setCopied(false)
            }}
          >
            {c}
          </button>
        ))}
      </div>
      <div className="install">
        <pre>
          <code>{text}</code>
        </pre>
        <button type="button" className="copy" onClick={copy} aria-live="polite">
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <p className="fine">
        {client === 'Claude Code'
          ? `Paste it in a terminal, then ask Claude: "Why would a sheet say Canadian retail was ${headline.gap.workbook_total.display} in ${monthName(LATEST_MONTH)}?"`
          : client === 'Cursor'
            ? 'Goes in .cursor/mcp.json (or ~/.cursor/mcp.json for every project).'
            : 'Claude.ai and Claude Desktop: add the URL as a custom connector.'}{' '}
        Read-only, no login.
      </p>
    </div>
  )
}

const argText = (a: Record<string, unknown>) =>
  Object.entries(a)
    .map(([k, v]) => `${k}: ${JSON.stringify(v)}`)
    .join(', ')

function Log() {
  const calls = useCalls()
  return (
    <div className="log">
      <div className="log-head">
        <span className="node-k">Live call log</span>
        <span className="fine">
          {calls.length
            ? `${calls.length} call${calls.length > 1 ? 's' : ''} from this page to ${window.location.host}/mcp`
            : ''}
        </span>
      </div>
      {calls.length === 0 && <p className="fine">Nothing yet. Run a retail check to see the call.</p>}
      <ol>
        {calls.map((c) => (
          <LogRow key={c.id} c={c} />
        ))}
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
          <span className="res">
            {c.ms === null
              ? '...'
              : !c.ok
                ? 'error'
                : r?.chip
                  ? `${r.chip}${r.explained_by ? `: ${r.explained_by}` : ''}`
                  : (r?.display ?? 'ok')}
          </span>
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
  const [at, set] = useState(0)
  const names = ['Online orders', 'Can I publish?', 'Quebec', 'Revision']
  return (
    <>
      <div className="split">
        <div>
          <p className="intro">
            The live, read-only MCP endpoint offers two domain tools and no SQL tool. Claude can ask for a figure or
            explain a difference.
          </p>
          <Source url={caseStudy.url}>Nexaminds’ EverestLabs design</Source>
          <Connect />
        </div>
        <article className="receipt recording">
          <p className="tag">Claude Code · recorded · mock report</p>
          <div className="keys">
            {session.turns.map((t, i) => (
              <button key={t.question} aria-pressed={i === at} onClick={() => set(i)}>
                {names[i]}
              </button>
            ))}
          </div>
          <Turn key={at} t={session.turns[at]} />
          <details>
            <summary>Recording details</summary>
            <p>
              {session.model_reported_by_cli} · {session.recorded_utc}
            </p>
            <pre>{session.cli_command}</pre>
          </details>
        </article>
      </div>
      <details>
        <summary>Call either tool yourself</summary>
        <TryIt />
      </details>
      <details>
        <summary>Live call log</summary>
        <Log />
      </details>
    </>
  )
}

function Turn({ t }: { t: (typeof session.turns)[number] }) {
  const calls = (t.steps as Step[]).filter((s) => s.kind === 'tool_call')
  return (
    <div className="turn">
      <p className="q">{t.question}</p>
      <p className="response">
        {t.answer
          .split(/(?<=\.)\s+/)
          .slice(0, 2)
          .join(' ')}
      </p>
      <details>
        <summary>Full answer and tool calls</summary>
        <pre>{t.answer}</pre>
        {!calls.length && <p className="fine">Claude used the previous answer.</p>}
        {calls.map((step, i) => (
          <details key={i}>
            <summary>
              <code>{step.tool}</code>
            </summary>
            <pre>{JSON.stringify(step.input, null, 2)}</pre>
            <pre>{pretty(step.result)}</pre>
          </details>
        ))}
      </details>
    </div>
  )
}
