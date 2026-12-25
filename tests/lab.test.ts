import { singleDollars, scales, invalid, atLimit, tooBig } from './amounts.js'
// The first screen's pipeline and the visitor's-own-number path. The checker is given only the
// report cell and the label it claims; these tests hold it to finding the planted stage from that.
import { describe, expect, it } from 'vitest'
import { CLEAN, SCENARIOS, STAGES, blocked, check, checkArgs, runPipeline, settle, stagesFor, type Knobs } from '../lib/lab.js'
import { parseFigure } from '../lib/parse.js'
import { genericCheck, genericChip, genericSentence, measureFor, parseVector, type Series } from '../lib/statcan.js'
import { checkLiveText, checkRetailText } from '../lib/checker.js'

const SEP = { geo: 'Canada', month: '2026-09' }

describe('pipeline', () => {
  it('a clean run writes the trusted figure and the checker calls it a match', () => {
    const run = runPipeline(SEP, CLEAN)
    expect(run.cell).toBe('75311406')
    expect(run.planted).toEqual([])
    expect(check(SEP, run.cell).chip).toBe('match')
  })

  // Every single planted error, every geography and month the stage can run on: the checker,
  // given only the cell, names the stage that was bent.
  const singles: [keyof Knobs, Knobs[keyof Knobs]][] = [
    ['series', 'plus_ecom'], ['adjustment', 'nsa'], ['lag', 1], ['lag', 2], ['lag', 3],
    ['unit', 'dollars'], ['unit', 'millions'], ['unit', 'billions'],
  ]
  for (const [key, value] of singles)
    it(`finds ${String(key)}=${String(value)} on its own`, () => {
      const stage = STAGES.find(s => s.key === key)!.id
      for (const geo of ['Canada', 'Quebec', 'Ontario', 'Nunavut'])
        for (const month of ['2026-09', '2025-06', '2024-04']) {
          const claim = { geo, month }
          if (blocked(claim, CLEAN, stage, value)) continue
          const run = runPipeline(claim, { ...CLEAN, [key]: value })
          const r = check(claim, run.cell)
          expect(stagesFor(r.explained_by), `${geo} ${month} ${run.cell}`).toEqual([stage])
        }
    })

  it('first print traces to the release stage, for Canada and a province', () => {
    for (const geo of ['Canada', 'Ontario', 'Quebec']) {
      const claim = { geo, month: '2026-08' }
      const r = check(claim, runPipeline(claim, { ...CLEAN, release: 'first' }).cell)
      expect(stagesFor(r.explained_by)).toEqual(['release'])
    }
  })

  it('first print is blocked where no earlier release printed the month', () => {
    expect(blocked(SEP, CLEAN, 'release', 'first')).toMatch(/No earlier release/)
    expect(settle(SEP, { ...CLEAN, release: 'first' }).release).toBe('current')
  })

  it('e-commerce is blocked outside Canada and settles back to total', () => {
    const q = { geo: 'Quebec', month: '2026-09' }
    expect(blocked(q, CLEAN, 'series', 'plus_ecom')).toMatch(/Canada only/)
    expect(settle(q, { ...CLEAN, series: 'plus_ecom' }).series).toBe('total')
  })

  it('two stacked errors come back unexplained, never as a wrong single cause', () => {
    const r = check(SEP, runPipeline(SEP, { ...CLEAN, series: 'plus_ecom', lag: 1 }).cell)
    expect(r.chip).toBe('unexplained')
  })

  it('the workbook scenario writes the mock workbook headline, 80,993,895', () => {
    const s = SCENARIOS.find(x => x.id === 'workbook')!
    expect(runPipeline(s.claim, { ...CLEAN, ...s.knobs }).cell).toBe('80993895')
  })

  it('every scenario runs and its planted stage matches what the checker finds, except stacked errors', () => {
    for (const s of SCENARIOS) {
      const run = runPipeline(s.claim, settle(s.claim, { ...CLEAN, ...s.knobs }))
      const r = check(s.claim, run.cell)
      if (run.planted.length > 1) expect(r.chip).toBe('unexplained')
      else expect(stagesFor(r.explained_by)).toEqual(run.planted)
    }
  })

  it('the checker and the MCP tool get the same two inputs and nothing about the stages', () => {
    const args = checkArgs(SEP, '80993895')
    expect(Object.keys(args).sort()).toEqual(['adjustment', 'geo', 'month', 'sales', 'value'])
  })
})

describe('parseFigure', () => {
  it('reads plain thousands exactly', () => {
    expect(parseFigure('16,293,287')).toEqual({ value: '16293287', tolerance: '0', unit: null })
  })
  it('reads a unit word into thousands with half the last digit as tolerance', () => {
    expect(parseFigure('$28.5 billion')).toEqual({ value: '28500000', tolerance: '50000', unit: 'billion' })
    expect(parseFigure('75311.4 million')).toEqual({ value: '75311400', tolerance: '50', unit: 'million' })
    expect(parseFigure('5.7B')).toEqual({ value: '5700000', tolerance: '50000', unit: 'billion' })
  })
  it('refuses what is not a number', () => {
    expect(parseFigure('abc')).toHaveProperty('error')
    expect(parseFigure('12 parsecs')).toHaveProperty('error')
    expect(parseFigure(',')).toHaveProperty('error')
  })
  it('takes a trailing percent sign for a rate', () => {
    expect(parseFigure('6.5%', 0, 'percent')).toEqual({ value: '6.5', tolerance: '0', unit: 'percent' })
  })
  it.each(singleDollars)(
    'converts %s from dollars without rounding',
    (text) => {
      expect(parseFigure(text)).toEqual({ value: '75311.406', tolerance: '0', unit: 'dollars' })
    }
  )
  it.each(scales)('preserves the scale and digits of %s', (text, value, tolerance, unit) => {
    expect(parseFigure(text)).toEqual({ value, tolerance, unit })
  })
  it('converts to the scale of the series, independent of its dimension', () => {
    expect(parseFigure('$123', 0, 'dollars')).toMatchObject({ value: '123' })
    expect(parseFigure('$123', 6, 'dollars')).toMatchObject({ value: '0.000123' })
    expect(parseFigure('3 million', 3, 'other')).toMatchObject({ value: '3000' })
    expect(parseFigure('3%', 0, 'other')).toHaveProperty('error')
    expect(parseFigure('3 CAD', 3, 'other')).toHaveProperty('error')
    for (const text of ['$6.5', '6.5 dollars', '6.5 million', '6.5% CAD', '$6.5%'])
      expect(parseFigure(text, 0, 'percent')).toHaveProperty('error')
  })
  it.each(invalid)(
    'rejects incompatible, mixed or invalid input %s', text => expect(parseFigure(text)).toHaveProperty('error')
  )
  it('bounds the exact absolute value after conversion, including sub-cent excess', () => {
    for (const text of atLimit)
      expect(parseFigure(text)).not.toHaveProperty('error')
    for (const text of tooBig)
      expect(parseFigure(text)).toEqual({ error: 'Use an amount up to 1,000,000,000,000 CAD thousands.' })
  })
  it('a rounded headline typed with its unit is recognised', () => {
    const r = checkRetailText('$75.3 billion', {...SEP, sales: 'Total retail sales', adjustment: 'Seasonally adjusted'})
    expect(r).toMatchObject({chip:'match',result:{fit:'within precision',explained_by:'same coordinate'}})
  })
})

describe('any StatCan vector', () => {
  const series: Series = {
    measure: 'dollars', vector: 'v1446859483', title: 'Canada, Retail trade, Total retail sales, Seasonally adjusted', table: '20-10-0056-01', scalar: 3, decimals: 0, monthly: true,
    points: [
      { period: '2026-06', value: '74049139', release: '2026-11-20 08:30' },
      { period: '2026-07', value: '73690595', release: '2026-11-20 08:30' },
      { period: '2026-08', value: '74714475', release: '2026-11-20 08:30' },
      { period: '2026-09', value: '75311406', release: '2026-11-20 08:30' },
    ],
  }
  it('distinguishes dollar, rate and other series by Statistics Canada unit code', () => {
    expect([47, 81, 239, 242, 246, 396, 0].map(measureFor)).toEqual([
      'dollars', 'dollars', 'percent', 'percent', 'percent', 'other', 'other',
    ])
  })
  it('never tries another unit for explicitly labelled amounts', () => {
    const r = genericCheck(series, '2026-09', '75311.406', '0', true)
    expect(genericChip(r)).toBe('unexplained')
    expect(r.candidates[0].exactDifference).toBe('75236094.594')
    expect(genericChip(genericCheck(series, '2026-09', '75311.406', '0'))).toBe('unit error')
  })
  it('keeps every digit for the chart, even when the plot position uses a JS number', () => {
    const r = genericCheck(series, '2026-09', '999999999999.9999999', '0')
    expect(r.candidates[0].exactDifference).toBe('999924688593.9999999')
  })
  it('parses vector ids', () => {
    expect(parseVector('v41690973')).toBe(41690973)
    expect(parseVector(' 1446859483 ')).toBe(1446859483)
    expect(parseVector('table')).toBeNull()
    expect(parseVector('v99999999999')).toBeNull()
  })
  it('matches, finds a month shift and a unit error with the same rule', () => {
    expect(genericCheck(series, '2026-09', '75311406', '0').hit?.hypothesis).toBe('same coordinate')
    expect(genericCheck(series, '2026-09', '74714475', '0').hit?.hypothesis).toBe('earlier period: 2026-08')
    expect(genericCheck(series, '2026-09', '75311406000', '0').hit?.hypothesis).toBe('units, not thousands')
    expect(genericCheck(series, '2026-09', '75311.4', '0').hit?.hypothesis).toBe('millions, not thousands')
    expect(genericCheck(series, '2026-09', '75311416', '0').hit).toBeNull()
  })
  it('a zero is never a unit error, and matches a zero without a tie', () => {
    const small: Series = { ...series, points: [
      { period: '2026-08', value: '0', release: '' }, { period: '2026-09', value: '112121', release: '' },
      { period: '2026-10', value: '112121', release: '' },
    ] }
    const at = (period: string, points = small.points) => genericChip(genericCheck({ ...small, points }, period, '0', '0'))
    expect(at('2026-09', small.points.slice(1))).toBe('unexplained')
    expect(at('2026-08')).toBe('match')
    expect(at('2026-09')).toBe('timing difference')
    expect(genericCheck(small, '2026-09', '0.1', '0').hit?.hypothesis).toBe('billions, not thousands')
  })
  it('two periods with the same value are a tie, so the cause is not settled', () => {
    const cpi: Series = { ...series, scalar: 0, decimals: 1, points: [
      { period: '2023-10', value: '157.2', release: '' }, { period: '2023-11', value: '157.6', release: '' },
      { period: '2023-12', value: '158.3', release: '' }, { period: '2024-01', value: '158.3', release: '' },
    ] }
    const r = genericCheck(cpi, '2023-10', '158.3', '0')
    expect(r.ties.length).toBe(1)
    expect(genericChip(r)).toBe('unexplained')
  })
  it('a month match a one-decimal rate cannot separate from its neighbours is not settled', () => {
    const rate: Series = { ...series, measure: 'percent', scalar: 0, decimals: 1, points: [
      { period: '2026-07', value: '6.6', release: '' }, { period: '2026-08', value: '6.6', release: '' },
      { period: '2026-09', value: '6.5', release: '' }, { period: '2026-10', value: '6.6', release: '' },
    ] }
    const r = genericCheck(rate, '2026-10', '6.5', '0')
    expect(r.hit?.hypothesis).toBe('earlier period: 2026-09')
    expect(r.near.length).toBeGreaterThan(0)
    expect(genericChip(r)).toBe('unexplained')
  })
  it('rounded input that fits two periods within the digits written is not settled', () => {
    const rate: Series = { ...series, measure: 'percent', scalar: 0, decimals: 2, points: [
      { period: '2026-08', value: '6.01', release: '' }, { period: '2026-09', value: '6.03', release: '' },
    ] }
    const r = genericCheck(rate, '2026-09', '6.0', '0.05')
    expect(r.hit?.fit).toBe('within tolerance')
    expect(r.near).toContain('same coordinate')
    expect(genericChip(r)).toBe('unexplained')
    expect(genericSentence(rate, '2026-09', '6.0', r)).toMatch(/^At the digits you wrote it fits .* so the cause is not settled\./)
    expect(genericSentence(rate, '2026-09', '6.0', r)).not.toMatch(/equals/)
  })
  it('the not-settled sentence names tied periods too', () => {
    const rate: Series = { ...series, measure: 'percent', scalar: 0, decimals: 2, points: [
      { period: '2026-07', value: '6.01', release: '' }, { period: '2026-08', value: '6.01', release: '' }, { period: '2026-09', value: '6.03', release: '' },
    ] }
    const r = genericCheck(rate, '2026-09', '6.0', '0.05')
    const words = genericSentence(rate, '2026-09', '6.0', r)
    for (const m of ['July', 'August', "Statistics Canada's value"]) expect(words).toContain(m)
  })
  it('a rounded number that lands exactly on another month is still not settled when its own month fits', () => {
    const cpi: Series = { ...series, scalar: 0, decimals: 1, points: [
      { period: '2026-08', value: '170.1', release: '' }, { period: '2026-09', value: '170.0', release: '' }, { period: '2026-10', value: '170.4', release: '' },
    ] }
    const r = genericCheck(cpi, '2026-10', '170', '0.5')
    expect(r.near).toContain('same coordinate')
    expect(genericChip(r)).toBe('unexplained')
    expect(genericSentence(cpi, '2026-10', '170', r)).toBe("At the digits you wrote it fits Statistics Canada's value, the September 2026 value and the August 2026 value, so the cause is not settled. The October 2026 value is 170.4.")
  })
  it('an exact match on the claimed period stays settled when a neighbour fits only within the digits written', () => {
    const rate: Series = { ...series, measure: 'percent', scalar: 0, decimals: 1, points: [
      { period: '2026-08', value: '6.6', release: '' }, { period: '2026-09', value: '6.5', release: '' },
    ] }
    const r = genericCheck(rate, '2026-09', '6.5', '0')
    expect(genericChip(r)).toBe('match')
  })
  it('a daily series keeps each day apart', () => {
    const daily: Series = { ...series, monthly: false, scalar: 0, decimals: 2, points: [
      { period: '2026-12-10', value: '2.78', release: '' }, { period: '2026-12-11', value: '2.79', release: '' },
    ] }
    expect(genericCheck(daily, '2026-12-11', '2.79', '0').hit?.hypothesis).toBe('same coordinate')
    expect(genericCheck(daily, '2026-12-11', '2.78', '0').hit?.hypothesis).toBe('earlier period: 2026-12-10')
  })
  it.each([
    ['percent', '2.27', '2.3', '2.3%', '0.05'],
    ['percent', '2.27', '2.27', '2.27%', '0'],
    ['dollars', '12.34', '12.3', '$12.3', '0.05'],
  ] as const)('a %s value of %s reads %s and %s the same way', (measure, value, bare, labelled, tol) => {
    const s: Series = { ...series, measure, scalar: 0, decimals: 2, points: [{ period: '2026-09', value, release: '' }] }
    for (const text of [bare, labelled]) expect(checkLiveText(text, s, '2026-09'), text).toMatchObject({ chip: 'match', tol })
  })
  it('a coarser unit keeps its own rounding, and a wrong rate stays unexplained', () => {
    const s: Series = { ...series, scalar: 6, decimals: 1, points: [{ period: '2026-09', value: '1234.5', release: '' }] }
    expect(checkLiveText('$1.2 billion', s, '2026-09')).toMatchObject({ chip: 'match', tol: '50' })
    const rate: Series = { ...series, measure: 'percent', scalar: 0, decimals: 2, points: [{ period: '2026-09', value: '2.27', release: '' }] }
    expect(checkLiveText('2.4%', rate, '2026-09')).toMatchObject({ chip: 'unexplained' })
  })
  it('refuses a period the series does not have', () => {
    expect(() => genericCheck(series, '2020-01', '1', '0')).toThrow(/No 2020-01/)
  })
})
