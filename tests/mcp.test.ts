// Calls the real Vercel handler over HTTP, the way an MCP client does.
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { handleNode } from '../lib/http.js'

let server: Server
let url = ''
beforeAll(async () => {
  server = createServer((req, res) => void handleNode(req, res))
  await new Promise<void>(r => server.listen(0, r))
  url = `http://localhost:${(server.address() as AddressInfo).port}/mcp`
})
afterAll(() => server.close())

async function rpc(method: string, params: unknown = {}) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })
  return (await r.json()) as any
}
const call = (name: string, args: unknown) => rpc('tools/call', { name, arguments: args })

describe('MCP endpoint', () => {
  it('initializes with instructions that require unit, status and source', async () => {
    const r = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
    expect(r.result.serverInfo.name).toBe('figure-check')
    expect(r.result.instructions).toMatch(/unit, adjustment and release status/)
    expect(r.result.capabilities.tools.listChanged).toBe(false)
  })

  it('lists two read-only domain tools and no SQL tool', async () => {
    const r = await rpc('tools/list')
    const names = r.result.tools.map((t: any) => t.name).sort()
    expect(names).toEqual(['explain_difference', 'get_retail_figure'])
    for (const t of r.result.tools) expect(t.annotations.readOnlyHint).toBe(true)
    expect(JSON.stringify(r.result.tools)).not.toMatch(/\bsql\b/i)
  })

  it('cannot return a number without its unit, definition and status', async () => {
    const r = await rpc('tools/list')
    const tool = r.result.tools.find((t: any) => t.name === 'get_retail_figure')
    expect(tool.outputSchema.required).toEqual(expect.arrayContaining(['value', 'unit', 'definition', 'release_status', 'source']))
  })

  it('returns September Canada with status provisional and The Daily sentence', async () => {
    const r = await call('get_retail_figure', { geo: 'Canada', sales: 'total' })
    const s = r.result.structuredContent
    expect(s.value).toBe(75311406)
    expect(s.release_status).toBe('provisional')
    expect(r.result.content[0].text).toMatch(/Retail sales increased 0\.8% to \$75\.3 billion in September/)
  })

  it('explains the workbook headline', async () => {
    const r = await call('explain_difference', { value: 80993895, geo: 'Canada', sales: 'total' })
    expect(r.result.structuredContent.chip).toBe('definition difference')
    expect(r.result.structuredContent.explained_by).toBe('total plus e-commerce, seasonally adjusted')
  })

  it('carries the fit and the precision caveat in both the structured answer and the text', async () => {
    const r = await call('explain_difference', { value: 75.3, geo: 'Canada', sales: 'total' })
    const s = r.result.structuredContent
    expect([s.chip, s.explained_by, s.fit, s.precision_thousands]).toEqual(['unit error', 'billions, not thousands', 'within precision', 50000])
    expect(r.result.content[0].text).toMatch(/fits within precision[\s\S]*good to \$50\.0 million either way[\s\S]*Caveat: Read in billions/)
    const aug = await call('explain_difference', { value: 74600000, geo: 'Canada', sales: 'total', month: '2026-08' })
    expect(aug.result.content[0].text).toMatch(/Revised since by \+\$147\.5 million \(74,714,475 minus 74,567,000 thousand\)/)
  })

  it('reads the value as written: a string keeps its trailing zeros, and the text never rounds the difference away', async () => {
    const typed = await call('explain_difference', { value: '75311.000', geo: 'Canada', sales: 'total' })
    const m = typed.result.structuredContent.candidates.find((c: any) => c.hypothesis === 'millions, not thousands')
    expect([typed.result.structuredContent.chip, m.precision, m.difference]).toEqual(['unexplained', 0.5, 406])
    const tiny = await call('explain_difference', { value: 75311406.0000001, geo: 'Canada', sales: 'total' })
    expect(tiny.result.structuredContent.chip).toBe('unexplained')
    expect(tiny.result.content[0].text).toMatch(/Quoted 75,311,406\.0000001 vs official 75,311,406 CAD thousands \(difference 0\.0000001\)/)
    const bad = await call('explain_difference', { value: '75,311', geo: 'Canada', sales: 'total' })
    expect(bad.result.isError ?? !!bad.error).toBe(true)
  })

  it.each(['75,311,406 dollars', '$75,311,406', '75311406 CAD'])(
    'keeps %s in dollars and never guesses millions after converting it',
    async value => {
      const { result } = await call('explain_difference', { value, geo: 'Canada', sales: 'total', month: '2026-09' })
      expect(result.structuredContent).toMatchObject({
        chip: 'unexplained', claimed: { value: 75311.406, unit: 'CAD thousands' },
      })
      expect(result.content[0].text).toContain('Read as 75,311.406 CAD thousands.')
    }
  )
  it.each(['$75,311,406,000', '75311406 thousand', 'CAD 75311.406 million', '$75.311406 billion'])(
    'returns the same official value for %s', async value => {
      const { result } = await call('explain_difference', { value, geo: 'Canada', sales: 'total' })
      expect(result.structuredContent).toMatchObject({ chip: 'match', fit: 'exact', claimed: { value: 75311406 } })
    }
  )
  it('explains the assumed scale and enforces the same bound on strings and numbers', async () => {
    const explain = (value: string | number) => call('explain_difference', { value, geo: 'Canada', sales: 'total' })
    const { result } = await explain(75311406)
    expect(result.content[0].text).toContain('Assumed CAD thousands.')
    for (const value of ['75311406%', '75m billion', '$75 bananas', '999999999999999999', 1000000000001, '$1000000000000000.01']) {
      const bad = await explain(value)
      expect(bad.result.isError).toBe(true)
      expect(bad.result.structuredContent).toBeUndefined()
    }
  })

  it('treats an empty month as the documented default and says when a month is not real', async () => {
    const r = await call('get_retail_figure', { geo: 'ON', sales: 'total', month: '' })
    expect([r.result.structuredContent.geo, r.result.structuredContent.month]).toEqual(['Ontario', '2026-09'])
    const bad = await call('get_retail_figure', { geo: 'Canada', sales: 'total', month: '2026-13' })
    expect(bad.result.isError).toBe(true)
    expect(bad.result.content[0].text).toMatch(/not a real month/)
  })

  it('gives a repeated revision note once in the text', async () => {
    const r = await call('get_retail_figure', { geo: 'Canada', sales: 'total', month: '2026-08' })
    const text: string = r.result.content[0].text
    expect(text.split('$74.6 billion then').length - 1).toBe(1)
  })

  it('answers a request the data does not cover with a tool error, not a crash', async () => {
    const r = await call('get_retail_figure', { geo: 'Ontario', sales: 'ecommerce' })
    expect(r.result.isError).toBe(true)
    expect(r.result.content[0].text).toMatch(/Canada only/)
  })

  it('answers bad JSON with a JSON-RPC parse error', async () => {
    const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: '{nope' })
    expect(r.status).toBe(400)
    expect(((await r.json()) as any).error.code).toBe(-32700)
  })

  it('answers a browser GET with a short readable note', async () => {
    const r = await fetch(url)
    expect(r.status).toBe(405)
    expect(r.headers.get('content-type')).toMatch(/text\/plain/)
    expect(r.headers.get('access-control-allow-methods')).toBe('POST, OPTIONS')
    expect(await r.text()).toMatch(/MCP endpoint/)
  })

  it('refuses values no person types (Codex round 5: 1e308 and a 330-digit decimal)', async () => {
    for (const value of [1e308, '75311406.' + '0'.repeat(324) + '1', '7.5e7']) {
      const r = await call('explain_difference', { value, geo: 'Canada', sales: 'total' })
      expect(r.result.isError).toBe(true)
    }
    const ok = await call('explain_difference', { value: '75311406.1', geo: 'Canada', sales: 'total' })
    expect(ok.result.isError ?? false).toBe(false)
  })
})
