import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// Serves the MCP function at /mcp under `vite` and `vite preview`, so the page's
// "Try the tool" panel and local MCP clients work without Vercel.
function mcp(): Plugin {
  const mount = (app: { use: (path: string, fn: (req: any, res: any) => void) => void }) =>
    app.use('/mcp', (req, res) => {
      import('./lib/http.ts').then(m => m.handleNode(req, res))
    })
  return {
    name: 'figure-check-mcp',
    configureServer(server) { mount(server.middlewares) },
    configurePreviewServer(server) { mount(server.middlewares) },
  }
}

export default defineConfig({
  plugins: [react(), mcp()],
  server: { port: 5000, strictPort: true },
  preview: { port: 5000, strictPort: true },
  // The page bundles the pipeline's JSON (about 170 kB gzipped, the table included so the checker runs in the browser); no network calls at load.
  build: { chunkSizeWarningLimit: 1400 },
})
