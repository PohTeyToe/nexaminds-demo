// Wraps the Vercel handler for plain Node servers (local runner, tests, Vite dev and preview):
// reads the body the way Vercel does and answers bad JSON with a JSON-RPC parse error.
import type { IncomingMessage, ServerResponse } from 'node:http'
import handler from '../api/mcp.js'

export async function handleNode(req: IncomingMessage, res: ServerResponse) {
  let raw = ''
  for await (const c of req) raw += c
  let parsed: unknown
  let bad = false
  try {
    parsed = raw ? JSON.parse(raw) : undefined
  } catch {
    bad = true
  }
  const withBody = Object.defineProperty(req, 'body', {
    configurable: true,
    get() {
      if (bad) throw new SyntaxError('invalid JSON')
      return parsed
    },
  })
  await handler(withBody, res)
}
