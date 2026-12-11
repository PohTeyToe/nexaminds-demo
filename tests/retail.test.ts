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

  it('takes release status from the source flags and never calls a month final', () => {
    const status = (m: string) => new Set(ROWS.filter(r => r.ref_date === m).map(r => r.release_status))
    expect(LATEST_MONTH).toBe('2026-09')
    expect(status('2026-09')).toEqual(new Set(['provisional']))
    expect(status('2026-08')).toEqual(new Set(['revised']))
    expect(status('2026-07')).toEqual(new Set(['subject to revision']))
    expect(ROWS.some(r => (r.release_status as string) === 'final')).toBe(false)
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

  it('cites only sentences that print the number, and says so when none does', () => {
    expect(dailyRefs('Canada', 'Total retail sales', 'Unadjusted', '2026-09')).toEqual([])
    const f = getRetailFigure({ geo: 'Canada', sales: 'Total retail sales', adjustment: 'Unadjusted', month: '2026-09' })
    expect(f.daily_note).toMatch(/seasonally adjusted figures only/)
    expect(f.first_published).toBeNull()
  })

  it('reads Table 1 level columns only, never a % change column that starts with the month', () => {
    const refs = dailyRefs('Canada', 'Total retail sales', 'Seasonally adjusted', '2025-09')
    expect(refs.map(r => [r.id, r.printed])).toEqual([['Table 1, Canada, September 2025', '70,059 million']])
    expect(JSON.stringify(refs)).not.toMatch(/7\.5 millions/)
  })

  it('does not call a value flagged r first-published', () => {
    const f = getRetailFigure({ geo: 'Canada', sales: 'Total retail sales', adjustment: 'Seasonally adjusted', month: '2026-07' })
    expect(f.first_published).toBeNull()
    expect(f.first_published_note).toMatch(/flags July 2026 r \(revised\)/)
  })

  it('explains why August e-commerce has no exact first-published value', () => {
    const f = getRetailFigure({ geo: 'Canada', sales: 'Retail e-commerce sales', adjustment: 'Seasonally adjusted', month: '2026-08' })
    expect(f.first_published).toBeNull()
    expect(f.first_published_note).toMatch(/only as "\$5\.6 billion".*billions/)
    expect(f.daily[0].note).toMatch(/before a revision.*\$5\.7 billion/)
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

  const aug = { geo: 'Canada', sales: 'Total retail sales' as Sales, adjustment: 'Seasonally adjusted' as Adjustment, month: '2026-08' }

  it('recognises August as first published and says by how much it was revised', () => {
    const r = explainDifference({ ...aug, value: 74_567_000 })
    expect(r.chip).toBe('timing difference')
    expect(r.explained_by).toBe('first-published figure in The Daily 2026-10-23 (74,567 million), revised since')
    expect(r.sentence).toMatch(/first published on 2026-10-23.*revised since by \+\$147\.5 million/)
  })

  it("recognises The Daily's rounded headline at its stated precision", () => {
    expect(explainDifference({ ...aug, value: 74_600_000 }).explained_by).toBe('first-published figure in The Daily 2026-10-23 ($74.6 billion), revised since')
    const sep = explainDifference({ ...aug, month: '2026-09', value: 75_300_000 })
    expect([sep.chip, sep.explained_by]).toEqual(['match', 'rounded figure printed in The Daily 2026-11-20 ($75.3 billion)'])
    expect(sep.sentence).toMatch(/good to \$50\.0 million either way/)
  })

  it('finds a later month filed under an earlier label', () => {
    const r = explainDifference({ value: 16_431_182, geo: 'Quebec', sales: 'Total retail sales', adjustment: 'Seasonally adjusted', month: '2026-08' })
    expect([r.chip, r.explained_by]).toEqual(['timing difference', 'later month: 2026-09'])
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
