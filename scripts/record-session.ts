// Records one real Claude session that uses the MCP tools, through the Claude Code CLI.
// Starts the MCP server locally, points `claude -p` at it with a temporary MCP config,
// sends the business-user questions as turns of one session and saves the transcript to
// data/ai/mcp-session.json. Built-in tools are off; only the two figure-check tools are allowed.
// Nothing about the CLI's login is read or saved.
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { handleNode } from '../lib/http.js'

const MODEL = process.env.MODEL ?? 'claude-sonnet-5-5'
const SYSTEM =
  "You are the data assistant for a retail company's analytics team. Business users ask you about Canadian retail sales. " +
  'Answer only from the figure-check tools, in two to four plain sentences. Give units, say whether a figure is seasonally adjusted, ' +
  'and say when a figure is provisional. Cite the source the tool gives.'
const QUESTIONS = [
  "Our dashboard says Canadian retail sales were $81.0 billion in September 2026. The cell behind it holds 80,993,895 (in $ thousands). The news said $75.3 billion. Which one is right, and why don't they match?",
  'Can I put the September number in the board deck as final?',
  "Our sheet has Quebec's September 2026 retail sales at 16,293,287 thousand. Is that right?",
  'Our August 2026 slide says Canadian retail sales were $74,567 million. Is that still right?',
]

const server = createServer((req, res) => void handleNode(req, res))
await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
const endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`

const dir = mkdtempSync(join(tmpdir(), 'figure-check-session-'))
const cfg = join(dir, 'mcp.json')
writeFileSync(cfg, JSON.stringify({ mcpServers: { 'figure-check': { type: 'http', url: endpoint } } }))

const args = ['-p', '--model', MODEL, '--mcp-config', cfg, '--strict-mcp-config', '--tools', '',
  '--allowedTools', 'mcp__figure-check__get_retail_figure,mcp__figure-check__explain_difference',
  '--system-prompt', SYSTEM, '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
  '--no-session-persistence', '--disable-slash-commands']

const started = new Date()
const events: any[] = await new Promise(resolve => {
  const p = spawn('claude', args, { cwd: dir })
  let out = ''
  let asked = 0
  const ask = () => {
    if (asked < QUESTIONS.length) p.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: QUESTIONS[asked++] } }) + '\n')
    else p.stdin.end()
  }
  p.stdout.on('data', d => {
    out += d
    // One question at a time: send the next after each turn's result.
    const done = out.split('\n').filter(l => l.includes('"type":"result"')).length
    if (done === asked) ask()
  })
  p.stderr.on('data', d => process.stderr.write(d))
  p.on('close', () => resolve(out.split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l)] } catch { return [] } })))
  ask()
})
server.close()
rmSync(dir, { recursive: true, force: true })

const init = events.find(e => e.type === 'system' && e.subtype === 'init')
const turns: any[] = []
const byId = new Map<string, any>()
let turn: any
for (const e of events) {
  if (e.type === 'result') { if (turn) { turn.answer = e.result ?? ''; turn.ok = e.subtype === 'success'; turn.seconds = Math.round((e.duration_ms ?? 0) / 100) / 10 } turn = undefined; continue }
  if (!turn && (e.type === 'assistant' || e.type === 'user') && turns.length < QUESTIONS.length) {
    turn = { question: QUESTIONS[turns.length], steps: [] as any[] }
    turns.push(turn)
  }
  for (const c of e.message?.content ?? []) {
    if (c.type === 'text' && e.type === 'assistant' && c.text.trim()) turn.steps.push({ kind: 'text', text: c.text })
    if (c.type === 'tool_use') {
      const step = { kind: 'tool_call', tool: c.name.replace('mcp__figure-check__', ''), input: c.input, result: '', is_error: false }
      byId.set(c.id, step)
      turn.steps.push(step)
    }
    if (c.type === 'tool_result') {
      const step = byId.get(c.tool_use_id)
      if (step) {
        step.result = Array.isArray(c.content) ? c.content.map((x: any) => x.text ?? '').join('') : String(c.content)
        step.is_error = !!c.is_error
      }
    }
  }
}

const session = {
  label: 'Recorded session: real output of the Claude Code CLI calling this MCP server, saved verbatim. The page does not call a model.',
  recorded_utc: started.toISOString().replace(/\.\d+Z$/, 'Z'),
  model_requested: MODEL,
  model_reported_by_cli: init?.model ?? null,
  cli: `Claude Code CLI (claude -p, stream-json, one session, ${QUESTIONS.length} turns)`,
  cli_command: `claude ${args.map(a => (a === cfg ? '<temp mcp.json>' : /\s/.test(a) || a === '' ? JSON.stringify(a) : a)).join(' ')}`,
  mcp_server: 'this repo\'s /mcp handler, run locally (scripts/record-session.ts)',
  tools_available: (init?.tools ?? []).filter((t: string) => t.startsWith('mcp__')),
  system_prompt: SYSTEM,
  turns,
}
writeFileSync('data/ai/mcp-session.json', JSON.stringify(session, null, 2) + '\n')
console.log(`saved data/ai/mcp-session.json: ${turns.length} turns, ${turns.flatMap(t => t.steps).filter(s => s.kind === 'tool_call').length} tool calls, model ${session.model_reported_by_cli}`)
