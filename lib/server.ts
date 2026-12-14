// The MCP server: two read-only domain tools over the trusted retail table.
// No run-SQL tool: callers name a figure, the server decides how to find it.
import { McpServer } from '@modelcontextprotocol/server'
import * as z from 'zod/v4'
import { grouped, plain, sub } from './exact.js'
import { MAX_INPUT_LENGTH, MAX_VALUE, parseRetail } from './parse.js'
import { COVERAGE, FigureError, LATEST_MONTH, RELEASE_STATUSES, explainDifference, getRetailFigure, type Adjustment, type Sales } from './retail.js'

export const SERVER_NAME = 'figure-check'

export const INSTRUCTIONS = `This server answers questions about Canadian retail sales from one trusted source: ${COVERAGE}
Rules when answering with it:
1. Quote a figure only with the unit, adjustment and release status the tool returns. Say "provisional" when it is. No month is final.
2. Bare numbers are CAD thousands. Keep any stated units in the value string. 75311406 means $75.3 billion.
3. When someone's number differs from the official one, call explain_difference before guessing why.
4. Cite the source the tool returns (table, vector, and The Daily sentence when there is one).
5. If the data does not cover the question, say so. Do not fill gaps from memory.`

const salesIn = z.enum(['total', 'ecommerce']).describe('total = total retail sales (already includes e-commerce); ecommerce = retail e-commerce sales, Canada only')
const adjustmentIn = z.enum(['seasonally_adjusted', 'unadjusted']).optional().describe('Default seasonally_adjusted, the basis The Daily quotes')
const monthIn = z.string().optional().describe(`Reference month YYYY-MM, 2024-01 to ${LATEST_MONTH}. Default (also when empty) ${LATEST_MONTH}, the latest (provisional) month`)
const geoIn = z.string().min(2).max(40).describe('Canada, a province or a territory: full name, The Daily abbreviation or postal code (e.g. "Quebec", "Que." or "QC")')
/** An empty month means the default, as the description says. */
const monthOr = (m?: string) => m?.trim() || LATEST_MONTH

const SALES: Record<string, Sales> = { total: 'Total retail sales', ecommerce: 'Retail e-commerce sales' }
const ADJ: Record<string, Adjustment> = { seasonally_adjusted: 'Seasonally adjusted', unadjusted: 'Unadjusted' }

const dailyOut = z.object({ release_date: z.string(), kind: z.string(), id: z.string(), label: z.string(), text: z.string(), url: z.string(), printed: z.string(), note: z.string().optional() })
const figureOut = z.object({
  geo: z.string(),
  sales: z.string(),
  adjustment: z.string(),
  month: z.string(),
  value: z.number(),
  unit: z.literal('CAD thousands'),
  display: z.string(),
  definition: z.string().min(1),
  release_status: z.enum(RELEASE_STATUSES),
  release_status_meaning: z.string(),
  quality: z.string(),
  source: z.object({
    table: z.string(), vector: z.string(), coordinate: z.string(), csv_file: z.string(), csv_line: z.number(),
    delta_version: z.number(), retrieved_utc: z.string(), as_released: z.string(),
  }),
  first_published: z.object({ release: z.string(), column: z.string(), millions: z.number(), revised: z.boolean(), revision_millions: z.number().nullable(), note: z.string() }).nullable(),
  first_published_note: z.string(),
  daily: z.array(dailyOut),
  daily_note: z.string().nullable(),
  attribution: z.string(),
})

function figureText(f: z.infer<typeof figureOut>): string {
  const lines = [
    `${f.geo}, ${f.sales.toLowerCase()}, ${f.adjustment.toLowerCase()}, ${f.month}: ${f.value.toLocaleString('en-US')} ${f.unit} (${f.display}).`,
    `Status: ${f.release_status}. Quality code ${f.quality}.`,
    `Source: table ${f.source.table}, vector ${f.source.vector}, coordinate ${f.source.coordinate}, ${f.source.csv_file} line ${f.source.csv_line}.`,
  ]
  lines.push(f.first_published_note)
  const noted = new Set<string>()
  for (const d of f.daily) {
    // The sentence and the headline box can print the same figure: give its note once.
    const note = d.note && !noted.has(d.note) ? ` (${d.note})` : ''
    if (d.note) noted.add(d.note)
    lines.push(`${d.label}: "${d.text}"${note}`)
  }
  if (f.daily_note) lines.push(f.daily_note)
  lines.push(`Definition: ${f.definition}`)
  return lines.join('\n')
}

const fail = (e: unknown) => {
  if (e instanceof FigureError) return { isError: true, content: [{ type: 'text' as const, text: e.message }] }
  throw e
}

export function createServer() {
  // The tool set is fixed, so the list never changes.
  const server = new McpServer({ name: SERVER_NAME, version: '1.0.0' }, { instructions: INSTRUCTIONS, capabilities: { tools: { listChanged: false } } })

  server.registerTool(
    'get_retail_figure',
    {
      title: 'Get an official retail figure',
      description:
        'Return one Statistics Canada monthly retail sales figure with its unit, definition, seasonal adjustment, ' +
        'release status (provisional, revised or subject to revision; never final), data quality code, table vector and coordinate, the CSV line it came from, ' +
        'the first-published value when it has been revised (or why it is not on file), and only the sentences or Table 1 cells in The Daily that print this number.',
      inputSchema: z.object({ geo: geoIn, sales: salesIn, adjustment: adjustmentIn, month: monthIn }),
      outputSchema: figureOut,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ geo, sales, adjustment, month }) => {
      try {
        const f = getRetailFigure({ geo, sales: SALES[sales], adjustment: ADJ[adjustment ?? 'seasonally_adjusted'], month: monthOr(month) })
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
        'Given a quoted amount (default CAD thousands) and the figure it claims to be, test every known cause against one rule: ' +
        'the official figure, the other seasonal adjustment, e-commerce added on top of a total that already contains it, an earlier or later month filed under this one, ' +
        'every figure The Daily printed for it (a rounded headline, or the first-published value before a revision), ' +
        'and the number written in dollars, millions or billions where thousands were declared. Each cause carries the precision its value is known to. ' +
        'Returns a chip (match, definition difference, timing difference, unit error or unexplained), the cause, how it fits ' +
        '(exact, within precision or within tolerance) with a caveat, any ties, the official figure and one plain sentence a business user can act on.',
      inputSchema: z.object({
        value: z.union([
          z.number().finite().gte(-MAX_VALUE).lte(MAX_VALUE),
          z.string().max(MAX_INPUT_LENGTH),
        ]).describe('Bare numbers are CAD thousands. Keep any stated dollar sign, CAD or scale word, for example "$75.3 billion". Send a string to keep trailing zeros.'),
        geo: geoIn,
        sales: salesIn,
        adjustment: adjustmentIn,
        month: monthIn,
        tolerance_thousands: z.number().min(0).max(1_000_000).optional()
          .describe('How far off, in CAD thousands, still counts as the same number, on top of each cause\'s own precision. Default 0. An exact fit beats a fit at a cause\'s precision, which beats one that needs the tolerance. A rounded headline typed as printed (74600000 for "$74.6 billion") or written in billions (75.3) is recognised without a tolerance.'),
      }),
      outputSchema: z.object({
        claimed: z.object({ geo: z.string(), sales: z.string(), adjustment: z.string(), month: z.string(), value: z.number(), unit: z.literal('CAD thousands') }),
        trusted: figureOut,
        difference_thousands: z.number(),
        chip: z.enum(['match', 'definition difference', 'timing difference', 'unit error', 'unexplained']),
        explained_by: z.string().nullable(),
        fit: z.enum(['exact', 'within precision', 'within tolerance']).nullable(),
        precision_thousands: z.number().nullable(),
        caveat: z.string().nullable(),
        ties: z.array(z.string()),
        also_fit: z.array(z.string()),
        sentence: z.string(),
        candidates: z.array(z.object({
          hypothesis: z.string(), chip: z.string(), expected: z.number(), precision: z.number(), reads_input_as: z.string(),
          source: z.string(), csv_lines: z.array(z.number()), difference: z.number(), fit: z.string().nullable(),
        })),
        tolerance_thousands: z.number(),
      }),
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ value, geo, sales, adjustment, month, tolerance_thousands }) => {
      try {
        const parsed = parseRetail(typeof value === 'string' ? value : plain(value))
        if ('error' in parsed) throw new FigureError(parsed.error)
        // The machine format for unlabelled values remains a plain decimal string.
        if (typeof value === 'string' && !parsed.unit && /[,\s]/.test(value.trim()))
          throw new FigureError('Send bare CAD thousands as plain digits.')
        const r = explainDifference({
          value: parsed.value,
          explicitUnit: !!parsed.unit,
          geo,
          sales: SALES[sales],
          adjustment: ADJ[adjustment ?? 'seasonally_adjusted'],
          month: monthOr(month),
          tolerance_thousands: tolerance_thousands ?? parsed.tolerance,
        })
        const text = [
          `Chip: ${r.chip}${r.explained_by ? ` (${r.explained_by}; fits ${r.fit === 'exact' ? 'exactly' : r.fit})` : ''}.`,
          r.sentence,
          ...(r.caveat ? [`Caveat: ${r.caveat}`] : []),
          parsed.unit ? `Read as ${grouped(parsed.value)} CAD thousands.` : 'Assumed CAD thousands.',
          `Quoted ${grouped(parsed.value)} vs official ${grouped(r.trusted.value)} CAD thousands (difference ${grouped(sub(parsed.value, r.trusted.value))}).`,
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
