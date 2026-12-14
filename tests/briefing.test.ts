import { afterEach, describe, expect, it, vi } from 'vitest'
import { corroborates, example, verdict } from '../src/briefing.js'
import headline from '../data/headline.json' with { type: 'json' }
import workbook from '../data/reconciliation.json' with { type: 'json' }
import { fetchSeries } from '../lib/statcan.js'
import { cellDigits, parseRetail } from '../lib/parse.js'
import { check } from '../lib/lab.js'

describe('From the line to the workbook', () => {
  it.each([
    ['workbook', 'Summary!B5', 'Traced to stage 2: Series'],
    ['stale', 'Provinces_East!B9', 'Traced to stage 4: Period'],
  ] as const)('reads the %s claim from the same rows as %s', (scenario, id, stage) => {
    const story = example(scenario)
    const cell = workbook.figures.find((f) => f.figure_id === id)!
    expect(Number(story.cell)).toBe(cell.workbook_value)
    expect(story.result.trusted.value).toBe(cell.trusted_value)
    expect(story.gap).toBe(cell.difference)
    expect(verdict(story.result)).toBe(stage)
    expect(story.result.fit).toBe('exact')
    expect(story.result.explained_by).toBe(cell.explained_by)
  })
  it('only the online component fills the exact gap', () => {
    const { gap } = example('workbook')
    expect(gap).toBe(headline.gap.ecommerce_september.value)
    expect(gap).toBe(headline.gap.gap.value)
  })
  it('leaves an arbitrary amount unexplained and requires a positive fit', () => {
    const { claim, result } = example('stale')
    expect(verdict(check(claim, '123456789'))).toBe('No single cause fits')
    expect(verdict({ ...result, chip: 'match', fit: null })).toBe('No single cause fits')
  })
  it('requires the claim, row and conclusion for server agreement', () => {
    const { result } = example('workbook')
    expect(corroborates(structuredClone(result), result)).toBe(true)
    expect(corroborates(null, result)).toBe(false)
    for (const patch of [
      { claimed: undefined },
      { claimed: { ...result.claimed, month: '2026-08' } },
      { trusted: { ...result.trusted, geo: 'Quebec' } },
      { trusted: { ...result.trusted, source: { ...result.trusted.source, csv_line: 1 } } },
      { fit: null },
      { explained_by: null },
      { ties: undefined },
      { also_fit: ['another cause'] },
    ])
      expect(corroborates({ ...result, ...patch }, result)).toBe(false)
  })
})

describe('Customer input', () => {
  it('keeps precision, and never treats a percent or a broken grouping as retail dollars', () => {
    expect(cellDigits('75,311.400')).toBe('75311.400')
    expect(cellDigits('75 311 406')).toBe('75311406')
    for (const input of ['75,3,11406', ',', '7 5 3 1 1 4 0 6', '75311406%']) {
      expect(cellDigits(input)).toBeNull()
      expect(parseRetail(input)).toHaveProperty('error')
    }
    expect(parseRetail('$75.3 billion')).toMatchObject({ value: '75300000' })
  })
})

describe('Live Statistics Canada data', () => {
  afterEach(() => vi.unstubAllGlobals())
  const identity = { vectorId: 1446859483, responseStatusCode: 0, productId: 20100056, coordinate: '1.1.1.2' }
  const info = { ...identity, memberUomCode: 81, SeriesTitleEn: 'Canada;Retail', frequencyCode: 6, scalarFactorCode: 3, decimals: 0 }
  const point = {
    refPer: '2026-09-01',
    value: 75311406,
    releaseTime: '2026-11-20T08:30',
    frequencyCode: 6,
    scalarFactorCode: 3,
    decimals: 0,
  }
  const reports = (patch: Record<string, unknown> = {}) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        Response.json([
          {
            status: 'SUCCESS',
            object: url.endsWith('getSeriesInfoFromVector')
              ? info
              : { ...identity, vectorDataPoint: [point], ...patch },
          },
        ])
      )
    )
    return fetchSeries(identity.vectorId)
  }
  it('accepts a series confirmed independently in both responses', async () => {
    const report = await reports()
    expect(report.measure).toBe('dollars')
    expect(report.points).toEqual([{ period: '2026-09', value: '75311406', release: '2026-11-20 08:30' }])
  })
  it.each([
    { vectorId: 42 },
    { coordinate: 'other' },
    { productId: 1 },
    { responseStatusCode: 1 },
    { vectorDataPoint: [point, point] },
    { vectorDataPoint: [{ ...point, scalarFactorCode: 6 }] },
    { vectorDataPoint: [{ ...point, frequencyCode: 1 }] },
  ])('rejects a wrong identity, duplicated period or mismatched unit/calendar (%#)', async (patch) => {
    await expect(reports(patch)).rejects.toThrow()
  })
})
