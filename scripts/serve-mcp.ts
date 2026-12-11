// Runs the same handler as the Vercel function on http://localhost:5001/mcp (PORT to change it).
import { createServer } from 'node:http'
import { handleNode } from '../lib/http.js'

const port = Number(process.env.PORT ?? 5001)
createServer((req, res) => {
  if (!req.url?.startsWith('/mcp')) return void res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found. The MCP endpoint is /mcp.\n')
  void handleNode(req, res)
}).listen(port, () => console.log(`Figure Check MCP server on http://localhost:${port}/mcp`))
