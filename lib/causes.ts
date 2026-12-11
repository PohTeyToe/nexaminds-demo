// Plain words for the causes the reconciliation and explain_difference try. No data
// imports, so the page and the MCP tools share it without bundling the table.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December']

/** "2026-08" -> "August 2026". */
export const monthName = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`

/** "total plus e-commerce, seasonally adjusted" -> "total plus e-commerce, both seasonally adjusted". */
export function causePhrase(hypothesis: string): string {
  const h = hypothesis
  let m: RegExpMatchArray | null
  if (h === 'same coordinate') return "Statistics Canada's figure"
  if (h === 'e-commerce / total') return 'the real e-commerce share'
  if (h === 'e-commerce / (total plus e-commerce)') return 'e-commerce divided by a total that counts it twice'
  if (h === 'dollars, not thousands') return 'the figure in dollars instead of thousands'
  if ((m = h.match(/^other adjustment: (.+)$/))) return `the ${m[1]} figure`
  if ((m = h.match(/^total plus e-commerce, (.+)$/))) return `total plus e-commerce, both ${m[1]}`
  if ((m = h.match(/^(?:earlier|later) month: (\d{4}-\d{2})$/))) return `the ${monthName(m[1])} figure`
  if ((m = h.match(/^rounded figure printed in The Daily (\S+) \((.+)\)$/))) return `the rounded figure The Daily printed on ${m[1]}, ${m[2]}`
  if ((m = h.match(/^first-published figure in The Daily (\S+) \((.+)\), revised since$/))) return `the figure first published on ${m[1]}, ${m[2]}, since revised`
  if ((m = h.match(/^figure printed in The Daily (\S+) \((.+)\), revised since$/))) return `the figure The Daily printed on ${m[1]}, ${m[2]}, since revised`
  return h
}
