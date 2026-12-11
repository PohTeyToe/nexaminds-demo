// The MCP server: two read-only domain tools over the trusted retail table.
// No run-SQL tool: callers name a figure, the server decides how to find it.
import { McpServer } from '@modelcontextprotocol/server'
import * as z from 'zod/v4'
import { COVERAGE, FigureError, explainDifference, getRetailFigure, type Adjustment, type Sales } from './retail.js'

export const SERVER_NAME = 'figure-check'

export const INSTRUCTIONS = `This server answers questions about Canadian retail sales from one trusted source: ${COVERAGE}
Rules when answering with it:
1. Quote a figure only with the unit, adjustment and release status the tool returns. Say "provisional" when it is.
2. Values are in thousands of dollars. 75311406 means $75.3 billion.
3. When someone's number differs from the official one, call explain_difference before guessing why.
4. Cite the source the tool returns (table, vector, and The Daily sentence when there is one).
5. If the data does not cover the question, say so. Do not fill gaps from memory.`

const salesIn = z.enum(['total', 'ecommerce']).describe('total = total retail sales (already includes e-commerce); ecommerce = retail e-commerce sales, Canada only')
const adjustmentIn = z.enum(['seasonally_adjusted', 'unadjusted']).optional().describe('Default seasonally_adjusted, the basis The Daily quotes')
const monthIn = z.string().optional().describe('Reference month YYYY-MM, 2024-01 to 2026-09. Default 2026-09, the latest (provisional) month')
const geoIn = z.string().min(2).max(40).describe('Canada, a province or a territory: full name or The Daily abbreviation (e.g. "Quebec" or "Que.")')

const SALES: Record<string, Sales> = { total: 'Total retail sales', ecommerce: 'Retail e-commerce sales' }
const ADJ: Record<string, Adjustment> = { seasonally_adjusted: 'Seasonally adjusted', unadjusted: 'Unadjusted' }

const dailyOut = z.object({ release_date: z.string(), kind: z.string(), id: z.string(), text: z.string(), url: z.string(), note: z.string().optional() })
const figureOut = z.object({
  geo: z.string(),
  sales: z.string(),
  adjustment: z.string(),
  month: z.string(),
  value: z.number(),
  unit: z.literal('CAD thousands'),
  display: z.string(),
  definition: z.string().min(1),
  release_status: z.enum(['provisional', 'revised', 'final']),
  release_status_meaning: z.string(),
  quality: z.string(),
  source: z.object({
    table: z.string(), vector: z.string(), coordinate: z.string(), csv_file: z.string(), csv_line: z.number(),
    delta_version: z.number(), retrieved_utc: z.string(), as_released: z.string(),
  }),
  first_published: z.object({ release: z.string(), column: z.string(), millions: z.number(), revision_millions: z.number(), note: z.string() }).nullable(),
  daily: z.array(dailyOut),
  attribution: z.string(),
})

function figureText(f: z.infer<typeof figureOut>): string {
  const lines = [
    `${f.geo}, ${f.sales.toLowerCase()}, ${f.adjustment.toLowerCase()}, ${f.month}: ${f.value.toLocaleString('en-US')} ${f.unit} (${f.display}).`,
    `Status: ${f.release_status}. Quality code ${f.quality}.`,
    `Source: table ${f.source.table}, vector ${f.source.vector}, coordinate ${f.source.coordinate}, ${f.source.csv_file} line ${f.source.csv_line}.`,
  ]
  if (f.first_published) lines.push(`First published ${f.first_published.release} (${f.first_published.column}) as ${f.first_published.millions.toLocaleString('en-US')} million; revised since by ${f.first_published.revision_millions >= 0 ? '+' : ''}${f.first_published.revision_millions.toFixed(1)} million.`)
  for (const d of f.daily) lines.push(`The Daily ${d.release_date} (${d.id}): "${d.text}"`)
  lines.push(`Definition: ${f.definition}`)
  return lines.join('\n')
}

const fail = (e: unknown) => {
  if (e instanceof FigureError) return { isError: true, content: [{ type: 'text' as const, text: e.message }] }
  throw e
}

export function createServer() {
  const server = new McpServer({ name: SERVER_NAME, version: '1.0.0' }, { instructions: INSTRUCTIONS })

  server.registerTool(
    'get_retail_figure',
    {
      title: 'Get an official retail figure',
      description:
        'Return one Statistics Canada monthly retail sales figure with its unit, definition, seasonal adjustment, ' +
        'release status (provisional, revised or final), data quality code, table vector and coordinate, the CSV line it came from, ' +
        'the first-published value when it has been revised, and the sentence or Table 1 cell in The Daily that quotes it.',
      inputSchema: z.object({ geo: geoIn, sales: salesIn, adjustment: adjustmentIn, month: monthIn }),
      outputSchema: figureOut,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ geo, sales, adjustment, month }) => {
      try {
        const f = getRetailFigure({ geo, sales: SALES[sales], adjustment: ADJ[adjustment ?? 'seasonally_adjusted'], month: month ?? '2026-09' })
        return { content: [{ type: 'text', text: figureText(f) }], structuredContent: f }
      } catch (e) {
        return fail(e)
      }
    },
  )

  server.registerTool(
    'explain_difference',
    {
      title: 'Explain why a number differs from the official figure',
      description:
        'Given a value someone quotes (in CAD thousands) and the figure it claims to be, test the known causes in a fixed order: ' +
        'the other seasonal adjustment, e-commerce added on top of a total that already contains it, an earlier month carried forward, ' +
        'and dollars entered where thousands were declared. Returns a chip (match, definition difference, timing difference, unit error ' +
        'or unexplained), the cause, the official figure and one plain sentence a business user can act on.',
      inputSchema: z.object({
        value: z.number().describe('The quoted value in CAD thousands, exactly as written (e.g. 80993895 for a cell that says 80,993,895)'),
        geo: geoIn,
        sales: salesIn,
        adjustment: adjustmentIn,
        month: monthIn,
        tolerance_thousands: z.number().min(0).max(1_000_000).optional()
          .describe('How far off still counts as the same number. Default 0 (exact). Use 50000 for a value rounded to $0.1 billion.'),
      }),
      outputSchema: z.object({
        claimed: z.object({ geo: z.string(), sales: z.string(), adjustment: z.string(), month: z.string(), value: z.number(), unit: z.literal('CAD thousands') }),
        trusted: figureOut,
        difference_thousands: z.number(),
        chip: z.enum(['match', 'definition difference', 'timing difference', 'unit error', 'unexplained']),
        explained_by: z.string().nullable(),
        sentence: z.string(),
        candidates: z.array(z.object({ hypothesis: z.string(), chip: z.string(), expected: z.number(), difference: z.number(), csv_lines: z.array(z.number()) })),
        tolerance_thousands: z.number(),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ value, geo, sales, adjustment, month, tolerance_thousands }) => {
      try {
        const r = explainDifference({ value, geo, sales: SALES[sales], adjustment: ADJ[adjustment ?? 'seasonally_adjusted'], month: month ?? '2026-09', tolerance_thousands })
        const text = [
          `Chip: ${r.chip}${r.explained_by ? ` (${r.explained_by})` : ''}.`,
          r.sentence,
          `Quoted ${value.toLocaleString('en-US')} vs official ${r.trusted.value.toLocaleString('en-US')} CAD thousands (difference ${r.difference_thousands.toLocaleString('en-US')}).`,
          '',
          'Official figure:',
          figureText(r.trusted),
        ].join('\n')
        return { content: [{ type: 'text', text }], structuredContent: r }
      } catch (e) {
        return fail(e)
      }
    },
  )

  return server
}
