import { CLEAN, SCENARIOS, STAGES, check, runPipeline, tracedStages, type Check } from '../lib/lab.js'
import { unsettled } from '../lib/retail.js'

// Public examples, transcribed from the linked sections. Neither percentage is a
// measurement of the demo. The product example is not a reading from a real plant.
export const caseStudy = {
  url: 'https://nexaminds.ai/blog/building-a-claude-integrated-mcp-server-for-industrial-operations',
  section: 'Measurable Operational Impact',
  reduction: 0.6,
}
export const navigatorExample = {
  url: 'https://everestlabs.ai/products/navigator',
  section: 'Ask Navigator',
  question: 'Where am I losing material?',
  weeklyIncrease: 0.3,
}

export function preset(id: string) {
  const scenario = SCENARIOS.find((s) => s.id === id)!
  const knobs = { ...CLEAN, ...scenario.knobs }
  return { claim: scenario.claim, knobs, id }
}

export const openingCase = 'stale'

export function example(id: 'workbook' | 'stale') {
  const { claim, knobs } = preset(id)
  const { cell } = runPipeline(claim, knobs)
  const result = check(claim, cell)
  return { claim, cell, result, gap: Number(cell) - result.trusted.value }
}

export function verdict(result: Check) {
  if (unsettled(result)) return 'Several causes fit'
  if (!result.fit || result.chip === 'unexplained') return 'No single cause fits'
  if (result.chip === 'rounded publication') return 'Rounded publication'
  if (result.chip === 'match') return result.fit === 'exact' ? 'Matches Statistics Canada' : 'Within your rounding'
  const stages = tracedStages(result).map((id) => STAGES.findIndex((s) => s.id === id))
  return stages.length
    ? `Traced to stage${stages.length > 1 ? 's' : ''} ${stages.map((i) => i + 1).join(' and ')}: ${stages.map((i) => STAGES[i].name).join(' and ')}`
    : result.chip
}

/** No green confirmation for a different claim, a partial response or a different cause. */
export function corroborates(reply: Record<string, unknown> | null, local: Check) {
  if (!reply) return false
  const row = reply.trusted as Partial<Check['trusted']> | undefined
  const claim = reply.claimed as Partial<Check['claimed']> | undefined
  return (
    !!claim &&
    !!row &&
    Object.entries(local.claimed).every(([k, v]) => claim[k as keyof typeof claim] === v) &&
    row.geo === local.trusted.geo &&
    row.month === local.trusted.month &&
    row.sales === local.trusted.sales &&
    row.adjustment === local.trusted.adjustment &&
    row.unit === local.trusted.unit &&
    row.value === local.trusted.value &&
    row.source?.csv_line === local.trusted.source.csv_line &&
    row.source?.vector === local.trusted.source.vector &&
    reply.difference_thousands === local.difference_thousands &&
    reply.chip === (unsettled(local) ? 'not settled' : local.chip) &&
    reply.fit === local.fit &&
    reply.explained_by === local.explained_by &&
    reply.sentence === local.sentence &&
    JSON.stringify(reply.ties) === JSON.stringify(local.ties) &&
    JSON.stringify(reply.also_fit) === JSON.stringify(local.also_fit)
  )
}
