// The tool logic and the data it loads, checked against what the Python pipeline wrote.
import { describe, expect, it } from 'vitest'
import recon from '../data/reconciliation.json' with { type: 'json' }
import headline from '../data/headline.json' with { type: 'json' }
import wb from '../data/mock_workbook.json' with { type: 'json' }
import {
  FigureError, GEOS, LATEST_MONTH, ROWS, dailyRefs, explainDifference, getRetailFigure, money, resolveGeo,
  type Adjustment, type Sales,
} from '../lib/retail.js'

describe('data loading', () => {
  it('loads the 990-row subset with one row per month, geography, sales type and adjustment', () => {
    expect(ROWS).toHaveLength(990)
    const keys = new Set(ROWS.map(r => `${r.ref_date}|${r.geo}|${r.sales}|${r.adjustment}`))
    expect(keys.size).toBe(990)
    expect(GEOS).toHaveLength(14)
  })

  it('marks only the latest month provisional and the month before it revised', () => {
    const status = (m: string) => new Set(ROWS.filter(r => r.ref_date === m).map(r => r.release_status))
    expect(LATEST_MONTH).toBe('2026-09')
    expect(status('2026-09')).toEqual(new Set(['provisional']))
    expect(status('2026-08')).toEqual(new Set(['revised']))
    expect(status('2026-07')).toEqual(new Set(['final']))
  })
})

describe('get_retail_figure', () => {
  it('returns September with its unit, definition, status, coordinate and the sentence in The Daily', () => {
    const f = getRetailFigure({ geo: 'Canada', sales: 'Total retail sales', adjustment: 'Seasonally adjusted', month: '2026-09' })
    expect(f.value).toBe(headline.gap.trusted_total.value)
    expect(f.unit).toBe('CAD thousands')
    expect(f.display).toBe('$75.3 billion')
    expect(f.release_status).toBe('provisional')
    expect(f.definition).toMatch(/already includes e-commerce/)
    expect(f.source).toMatchObject({ vector: 'v1446859483', coordinate: '1.1.1.2', csv_line: 80913, delta_version: 0 })
    expect(f.daily.map(d => d.text)).toContain('Retail sales increased 0.8% to $75.3 billion in September.')
    expect(f.attribution).toMatch(/does not constitute an endorsement by Statistics Canada/)
  })

  it('gives August its first-published value and the +$147 million revision', () => {
    const f = getRetailFigure({ geo: 'Canada', sales: 'Total retail sales', adjustment: 'Seasonally adjusted', month: '2026-08' })
    expect(f.release_status).toBe('revised')
    expect(f.first_published).toMatchObject({ release: '2026-10-23', millions: 74567, revision_millions: 147.475 })
    expect(f.daily.map(d => d.id)).toContain('Table 1, Canada, August 2026 p')
    expect(f.daily.map(d => d.id)).toContain('Table 1, Canada, August 2026 r')
  })

  it('accepts The Daily abbreviations and any case', () => {
    expect(resolveGeo('Que.')).toBe('Quebec')
    expect(resolveGeo('b.c.')).toBe('British Columbia')
    expect(resolveGeo('northwest territories')).toBe('Northwest Territories')
  })

  it('refuses what the source does not publish instead of guessing', () => {
    const q = { sales: 'Total retail sales' as Sales, adjustment: 'Seasonally adjusted' as Adjustment }
    expect(() => getRetailFigure({ ...q, geo: 'Ontario', sales: 'Retail e-commerce sales', month: '2026-09' })).toThrow(/Canada only/)
    expect(() => getRetailFigure({ ...q, geo: 'Atlantis', month: '2026-09' })).toThrow(FigureError)
    expect(() => getRetailFigure({ ...q, geo: 'Canada', month: '2026-10' })).toThrow(/not been published/)
    expect(() => getRetailFigure({ ...q, geo: 'Canada', month: '2026-9' })).toThrow(/YYYY-MM/)
  })

  it('points unadjusted figures at the note that The Daily quotes adjusted figures only', () => {
    const refs = dailyRefs('Canada', 'Total retail sales', 'Unadjusted', '2026-09')
    expect(refs.every(r => r.note === 'The Daily quotes seasonally adjusted figures only.')).toBe(true)
  })
})

describe('explain_difference', () => {
  const levels = recon.figures.filter(f => f.unit === 'CAD thousands')
  const claimed = new Map(wb.figures.map(f => [f.figure_id, f.claimed]))

  it.each(levels.map(f => [f.figure_id, f] as const))('reaches the same chip as the DuckDB reconciliation for %s', (_id, f) => {
    const c = claimed.get(f.figure_id)!
    const r = explainDifference({ value: f.workbook_value, geo: c.geo!, sales: c.sales as Sales, adjustment: c.adjustment as Adjustment, month: c.ref_date })
    expect(r.chip).toBe(f.chip)
    expect(r.explained_by).toBe(f.explained_by)
    expect(r.trusted.value).toBe(f.trusted_value)
  })

  it('explains the $5.7B headline gap as e-commerce added on top', () => {
    const r = explainDifference({ value: 80993895, geo: 'Canada', sales: 'Total retail sales', adjustment: 'Seasonally adjusted', month: '2026-09' })
    expect(r.chip).toBe('definition difference')
    expect(r.difference_thousands).toBe(5682489)
    expect(r.sentence).toMatch(/adds it a second time/)
  })

  it('calls a typo unexplained rather than forcing a cause', () => {
    const r = explainDifference({ value: 5682498, geo: 'Canada', sales: 'Retail e-commerce sales', adjustment: 'Seasonally adjusted', month: '2026-09' })
    expect(r.chip).toBe('unexplained')
    expect(r.explained_by).toBeNull()
    expect(r.sentence).toMatch(/no known cause fits/)
  })

  it('matches a rounded figure only when a tolerance is given', () => {
    const q = { value: 81_000_000, geo: 'Canada', sales: 'Total retail sales' as Sales, adjustment: 'Seasonally adjusted' as Adjustment, month: '2026-09' }
    expect(explainDifference(q).chip).toBe('unexplained')
    expect(explainDifference({ ...q, tolerance_thousands: 50_000 }).explained_by).toBe('total plus e-commerce, seasonally adjusted')
  })
})

it('formats money the way The Daily does', () => {
  expect(money(75311406)).toBe('$75.3 billion')
  expect(money(340284)).toBe('$340.3 million')
})
