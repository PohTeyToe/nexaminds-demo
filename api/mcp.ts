// Vercel function: the read-only MCP endpoint (Streamable HTTP, stateless, JSON responses).
// Served at /mcp through the rewrite in vercel.json. Reads bundled JSON only; no secrets.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { NodeStreamableHTTPServerTransport } from '@modelcontextprotocol/node'
import { createServer } from '../lib/server.js'

export const GET_NOTE = `Figure Check MCP endpoint (read-only).

This URL is for MCP clients, not browsers. It speaks Streamable HTTP over POST.
Tools: get_retail_figure, explain_difference. Data: Statistics Canada table 20-10-0056-01, as released 2026-11-20.

Connect Claude Code:
  claude mcp add --transport http figure-check <this URL>
`

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID')
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS')
  if (req.method === 'OPTIONS') return void res.writeHead(204).end()

  if (req.method !== 'POST') {
    // Stateless: no server-to-client stream. A browser GET gets a short note instead of an error page.
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'POST, OPTIONS' })
    return void res.end(GET_NOTE)
  }

  // Vercel parses the JSON body lazily and throws on bad JSON. Answer with a JSON-RPC parse error instead.
  let body: unknown
  try {
    body = req.body
  } catch {
    res.writeHead(400, { 'Content-Type': 'application/json' })
    return void res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error: the body is not valid JSON' } }))
  }

  const server = createServer()
  const transport = new NodeStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  res.on('close', () => { void transport.close(); void server.close() })
  await server.connect(transport)
  await transport.handleRequest(req, res, body)
}
