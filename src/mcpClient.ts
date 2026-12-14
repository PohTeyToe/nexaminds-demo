// Calls the page's own MCP endpoint over HTTP, the way Claude Code would, and keeps a log
// of every call for the "For agents" section. Same arguments, same answer: cached per page.
import { useSyncExternalStore } from 'react'

export const DEPLOYED = 'https://nexaminds-demo.vercel.app/mcp'
const isLocal = () => ['localhost', '127.0.0.1'].includes(window.location.hostname)
/** The URL to give an MCP client. A local copy shows the deployed one. */
export const endpoint = () => (isLocal() ? DEPLOYED : `${window.location.origin}/mcp`)

export interface Call {
  id: number
  at: Date
  tool: string
  args: Record<string, unknown>
  ms: number | null
  ok: boolean
  /** structuredContent, when the tool returned one. */
  result: Record<string, unknown> | null
  text: string
  /** Where on the page the call came from. */
  from: string
}

let calls: Call[] = []
const listeners = new Set<() => void>()
const emit = () => { calls = [...calls]; listeners.forEach(l => l()) }
const cache = new Map<string, Promise<Call>>()
let next = 1

export function useCalls() {
  return useSyncExternalStore(l => { listeners.add(l); return () => listeners.delete(l) }, () => calls)
}

/** Call a tool once per distinct argument set. Returns the logged call. */
export function callTool(tool: string, args: Record<string, unknown>, from: string): Promise<Call> {
  const key = JSON.stringify([tool, args])
  const hit = cache.get(key)
  if (hit) return hit
  const call: Call = { id: next++, at: new Date(), tool, args, ms: null, ok: false, result: null, text: '', from }
  calls = [call, ...calls].slice(0, 30)
  emit()
  const t0 = performance.now()
  const p = fetch('/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: call.id, method: 'tools/call', params: { name: tool, arguments: args } }),
  })
    .then(async r => {
      const j = r.ok ? await r.json().catch(() => null) : null
      call.ms = Math.round(performance.now() - t0)
      if (!j?.result) throw new Error(r.ok ? 'no result' : `status ${r.status}`)
      call.ok = !j.result.isError
      call.result = j.result.structuredContent ?? null
      call.text = (j.result.content ?? []).map((c: { text?: string }) => c.text ?? '').join('\n')
      return call
    })
    .catch((e: Error) => {
      call.ms ??= Math.round(performance.now() - t0)
      call.ok = false
      call.text = `No answer (${e.message}).`
      cache.delete(key)
      return call
    })
    .finally(emit)
  cache.set(key, p)
  return p
}
