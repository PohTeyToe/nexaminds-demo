// The tool logic and the data it loads, checked against what the Python pipeline wrote.
import { describe, expect, it } from 'vitest'
import recon from '../data/reconciliation.json' with { type: 'json' }
import headline from '../data/headline.json' with { type: 'json' }
import wb from '../data/mock_workbook.json' with { type: 'json' }
import parity from './parity_cases.json' with { type: 'json' }
import {
  FigureError, GEOS, LATEST_MONTH, ROWS, candidates, dailyRefs, explainDifference, getRetailFigure, money, resolveGeo, unsettled,
  type Adjustment, type Sales,
} from '../lib/retail.js'
import { decide, moneyDiff, readingPrecision, type Candidate } from '../lib/causes.js'
import { checkRetailText } from '../lib/checker.js'
import { dec } from '../lib/exact.js'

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

const claimed = new Map(wb.figures.map(f => [f.figure_id, f.claimed]))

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

  it('gives August its first-published value and the +$147.5 million revision', () => {
    const f = getRetailFigure({ geo: 'Canada', sales: 'Total retail sales', adjustment: 'Seasonally adjusted', month: '2026-08' })
    expect(f.release_status).toBe('revised')
    expect(f.first_published).toMatchObject({ release: '2026-10-23', millions: 74567, revised: true, revision_millions: 147.475 })
    expect(f.first_published_note).toMatch(/revised since by \+\$147\.5 million \(74,714,475 minus 74,567,000 thousand\), give or take \$0\.5 million/)
    expect(f.daily.map(d => d.id)).toContain('Table 1, Canada, August 2026 p')
    expect(f.daily.map(d => d.id)).toContain('Table 1, Canada, August 2026 r')
  })

  it('accepts The Daily abbreviations and any case', () => {
    expect(resolveGeo('Que.')).toBe('Quebec')
    expect(resolveGeo('b.c.')).toBe('British Columbia')
    expect(resolveGeo('northwest territories')).toBe('Northwest Territories')
  })

  it('accepts two-letter province and territory codes', () => {
    expect([resolveGeo('ON'), resolveGeo('qc'), resolveGeo('BC'), resolveGeo('NT'), resolveGeo('PE')])
      .toEqual(['Ontario', 'Quebec', 'British Columbia', 'Northwest Territories', 'Prince Edward Island'])
    const q = { sales: 'Total retail sales' as Sales, adjustment: 'Seasonally adjusted' as Adjustment, month: '2026-09' }
    expect(getRetailFigure({ ...q, geo: 'ON' }).geo).toBe('Ontario')
    expect(explainDifference({ ...q, geo: 'QC', value: 16_293_287 }).explained_by).toBe('earlier month: 2026-08')
  })

  it('refuses what the source does not publish instead of guessing', () => {
    const q = { sales: 'Total retail sales' as Sales, adjustment: 'Seasonally adjusted' as Adjustment }
    expect(() => getRetailFigure({ ...q, geo: 'Ontario', sales: 'Retail e-commerce sales', month: '2026-09' })).toThrow(/Canada only/)
    expect(() => getRetailFigure({ ...q, geo: 'Atlantis', month: '2026-09' })).toThrow(FigureError)
    expect(() => getRetailFigure({ ...q, geo: 'Canada', month: '2026-10' })).toThrow(/not been published/)
    expect(() => getRetailFigure({ ...q, geo: 'Canada', month: '2026-9' })).toThrow(/YYYY-MM/)
    expect(() => getRetailFigure({ ...q, geo: 'Canada', month: '2026-13' })).toThrow(/2026-13 is not a real month/)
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
    expect(f.first_published_note).toMatch(/only as "\$5\.6 billion".*billions.*revised since by \+\$92\.2 million \(5,692,241 minus 5,600,000 thousand\), give or take \$50\.0 million/)
    expect(f.daily[0].note).toBe('Printed before a revision: $5.6 billion then, $5.7 billion at that precision in the 2026-11-20 table. ' +
      'Revised since by +$92.2 million (5,692,241 minus 5,600,000 thousand), give or take $50.0 million.')
  })

  it('dates its notes to the 2026-11-20 release, not to "today"', () => {
    const sep = getRetailFigure({ geo: 'Canada', sales: 'Total retail sales', adjustment: 'Seasonally adjusted', month: '2026-09' })
    expect(sep.first_published_note).toMatch(/as of the 2026-11-20 release; next release scheduled 2026-12-18, which is expected to revise it\./)
    expect(JSON.stringify(sep)).not.toMatch(/\btoday\b/i)
  })

  it('gives each trace citation the same revision note as the tool', () => {
    for (const f of recon.figures.filter(x => x.unit === 'CAD thousands')) {
      const c = claimed.get(f.figure_id)!
      const tool = dailyRefs(c.geo!, c.sales as Sales, c.adjustment as Adjustment, c.ref_date)
      expect(f.trace.daily.map(d => [d.id, (d as { note?: string }).note ?? null]), f.figure_id)
        .toEqual(tool.map(d => [d.id, d.note ?? null]))
    }
    const b9 = recon.figures.find(x => x.figure_id === 'Canada!B9')!
    expect(b9.trace.daily.filter(d => (d as { note?: string }).note).length).toBe(3)
  })
})

const SA = 'Seasonally adjusted' as Adjustment
const TOTAL = 'Total retail sales' as Sales
const ask = (value: number | string, geo: string, month: string, sales: Sales = TOTAL, tolerance_thousands?: number) =>
  explainDifference({ value, geo, sales, adjustment: SA, month, tolerance_thousands })

describe('explain_difference: one candidate table, one rule', () => {
  const levels = recon.figures.filter(f => f.unit === 'CAD thousands')

  it.each(levels.map(f => [f.figure_id, f] as const))('builds the same candidate table, answer and sentence as the DuckDB reconciliation for %s', (_id, f) => {
    const c = claimed.get(f.figure_id)!
    const r = explainDifference({ value: f.workbook_value, geo: c.geo!, sales: c.sales as Sales, adjustment: c.adjustment as Adjustment, month: c.ref_date })
    const pick = (x: { hypothesis: string; chip: string; expected: number; precision: number; reads_input_as: string; source: string; difference: number | string; fit: string | null }) =>
      [x.hypothesis, x.chip, x.expected, x.precision, x.reads_input_as, x.source, Number(x.difference), x.fit]
    expect(r.candidates.map(pick)).toEqual(f.candidates.map(pick))
    expect([r.chip, r.explained_by, r.fit, r.ties, r.sentence]).toEqual([f.chip, f.explained_by, f.fit, f.ties, f.sentence])
    expect(r.trusted.value).toBe(f.trusted_value)
  })

  // One row per cause the engine knows: value, geo, month, sales, chip, cause, fit.
  const CAUSES: [number, string, string, Sales, string, string | null, string | null][] = [
    [75311406, 'Canada', '2026-09', TOTAL, 'match', 'same coordinate', 'exact'],
    [75340101, 'Canada', '2026-09', TOTAL, 'definition difference', 'other adjustment: unadjusted', 'exact'],
    [80993895, 'Canada', '2026-09', TOTAL, 'definition difference', 'total plus e-commerce, seasonally adjusted', 'exact'],
    [80827694, 'Canada', '2026-09', TOTAL, 'definition difference', 'total plus e-commerce, unadjusted', 'exact'],
    [16293287, 'Quebec', '2026-09', TOTAL, 'timing difference', 'earlier month: 2026-08', 'exact'],
    [16431182, 'Quebec', '2026-08', TOTAL, 'timing difference', 'later month: 2026-09', 'exact'],
    [75300000, 'Canada', '2026-09', TOTAL, 'rounded publication', 'rounded figure printed in The Daily 2026-11-20 ($75.3 billion)', 'published only'],
    [75311000, 'Canada', '2026-09', TOTAL, 'rounded publication', 'rounded figure printed in The Daily 2026-11-20 (75,311 million)', 'published only'],
    [74567000, 'Canada', '2026-08', TOTAL, 'timing difference', 'first-published figure in The Daily 2026-10-23 (74,567 million), revised since', 'published only'],
    [74600000, 'Canada', '2026-08', TOTAL, 'timing difference', 'first-published figure in The Daily 2026-10-23 ($74.6 billion), revised since', 'published only'],
    [5600000, 'Canada', '2026-08', 'Retail e-commerce sales', 'timing difference', 'first-published figure in The Daily 2026-10-23 ($5.6 billion), revised since', 'published only'],
    [75311406000, 'Canada', '2026-09', TOTAL, 'unit error', 'dollars, not thousands', 'exact'],
    [75311, 'Canada', '2026-09', TOTAL, 'unit error', 'millions, not thousands', 'within precision'],
    [75.3, 'Canada', '2026-09', TOTAL, 'unit error', 'billions, not thousands', 'within precision'],
    [28717773, 'Ontario', '2026-09', TOTAL, 'unexplained', null, null],
    [5682498, 'Canada', '2026-09', 'Retail e-commerce sales', 'unexplained', null, null],
  ]

  it.each(CAUSES)('%s for %s %s names its cause', (value, geo, month, sales, chip, cause, fit) => {
    const r = ask(value, geo, month, sales)
    expect([r.chip, r.explained_by, r.fit]).toEqual([chip, cause, fit])
  })

  it('every exact table value matches itself exactly (all 990 rows)', () => {
    for (const row of ROWS) {
      const r = explainDifference({ value: row.value, geo: row.geo, sales: row.sales, adjustment: row.adjustment, month: row.ref_date })
      expect([r.explained_by, r.fit], `${row.ref_date} ${row.geo} ${row.sales} ${row.adjustment}`).toEqual(['same coordinate', 'exact'])
    }
  })

  it('every candidate fits if and only if its raw difference is within its precision plus the tolerance', () => {
    // Raw differences worked out here in BigInt units of 10^-20 thousand, from the strings as
    // written: no arithmetic from lib/exact.ts and nothing rounded.
    const SCALE = 20
    const units = (s: string) => {
      const [, sign, whole, frac = ''] = /^(-?)(\d+)(?:\.(\d+))?$/.exec(s)!
      return (sign ? -1n : 1n) * BigInt(whole + frac.padEnd(SCALE, '0'))
    }
    const text = (u: bigint) => {
      const s = (u < 0n ? -u : u).toString().padStart(SCALE + 1, '0'), frac = s.slice(-SCALE).replace(/0+$/, '')
      return `${u < 0n ? '-' : ''}${s.slice(0, -SCALE)}${frac ? `.${frac}` : ''}`
    }
    const exactText = (d: { n: bigint; scale: number }) => text(d.n * 10n ** BigInt(SCALE - d.scale))
    const toThousands = (u: bigint, r: string) => {
      if (r === 'dollars') { expect(u % 1000n).toBe(0n); return u / 1000n }
      return u * ({ thousands: 1n, millions: 1000n, billions: 1_000_000n } as Record<string, bigint>)[r]
    }
    let seed = 7
    const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647)
    for (let i = 0; i < 400; i++) {
      const row = ROWS[Math.floor(rand() * ROWS.length)]
      const cands = candidates(row.geo, row.sales, row.adjustment, row.ref_date, row.value)
      const target = cands[Math.floor(rand() * cands.length)]
      const tol = ['0', '0.0078125', '0.000001', String(Math.round(rand() * 2000))][Math.floor(rand() * 4)]
      let values: string[]
      if (target.reads_input_as === 'millions' || target.reads_input_as === 'billions') {
        // The trusted figure written in that unit, cut to 0 to 5 decimals.
        const k = target.reads_input_as === 'millions' ? 1000n : 1_000_000n, v = units(String(row.value)) / k
        values = [0, 1, 2, 3, 5].map(d => text(v - (v % 10n ** BigInt(SCALE - d))))
      } else {
        // Around the candidate's value: exact, tiny offsets, at its precision, just past it.
        const base = units(exactText(target.expected)), p = units(exactText(target.precision))
        values = [0n, units('0.0000001'), -units('0.0000004'), units('0.0078125'), p, p + units('0.0000001'), units('1')]
          .map(o => text((base + o) * (target.reads_input_as === 'dollars' ? 1000n : 1n)))   // dollars are written x1000
      }
      for (const value of values) {
        const { scored } = decide(value, candidates(row.geo, row.sales, row.adjustment, row.ref_date, value), tol)
        for (const c of scored) {
          const off = toThousands(units(value), c.reads_input_as) - units(exactText(c.expected))
          const raw = off < 0n ? -off : off
          if (c.publicationHalfUnit !== undefined) {
            const currentFits = c.chip === 'match' && units(value) === units(String(row.value))
            expect(c.fit).toBe(raw === 0n && !currentFits ? 'published only' : null)
            continue
          }
          expect(c.fit !== null, `${value} ${tol} ${c.hypothesis}`).toBe(raw <= units(exactText(c.precision)) + units(tol))
          expect(c.fit === 'exact', `${value} ${c.hypothesis}`).toBe(raw === 0n && c.precision.n === 0n)
        }
      }
    }
  })

  it('never shows $0 for a non-zero difference', () => {
    for (const k of [0.0004, 0.1, 0.5, 1, 119, 999.999, 1000, 147475, 50000, 5682489, 1_000_000]) {
      expect(['$0', '$0.0 million', '$0.0 billion']).not.toContain(moneyDiff(k))
      expect(moneyDiff(-k)).toBe(moneyDiff(k))
    }
    let seed = 11
    const rand = () => ((seed = (seed * 48271) % 2147483647) / 2147483647)
    for (let i = 0; i < 300; i++) {
      const row = ROWS[Math.floor(rand() * ROWS.length)]
      const value = row.value + Math.round((rand() - 0.5) * 10 ** Math.floor(rand() * 7) * 1000) / 1000
      if (value === row.value) continue
      const r = explainDifference({ value, geo: row.geo, sales: row.sales, adjustment: row.adjustment, month: row.ref_date, tolerance_thousands: rand() < 0.3 ? 1000 : 0 })
      expect(r.sentence, `${value}`).not.toMatch(/\$0(\.0)?( million| billion| thousand)?\b(?![.,]\d)/)
    }
  })

  it('reports ties and does not call the same figure printed twice unsettled', () => {
    const r = ask(86000, 'Northwest Territories', '2026-08')
    expect([r.chip, r.fit, r.ties]).toEqual(['rounded publication', 'published only', ['rounded figure printed in The Daily 2026-11-20 (86 million)']])
    expect(r.sentence).not.toMatch(/not settled/)
    expect(unsettled(r)).toBe(false)
  })

  it('unsettled follows the sentence: a tolerance fit with others fitting is not settled', () => {
    const r = ask(75_000_000, 'Canada', '2026-09', TOTAL, 1_000_000)
    expect(unsettled(r)).toBe(true)
    expect(unsettled(ask(80_993_895, 'Canada', '2026-09', TOTAL))).toBe(false)
  })
})

describe('explain_difference: round 2 and round 3 repros', () => {
  it('75,340,101 with a 50,000 tolerance: the exact unadjusted figure wins', () => {
    const r = ask(75_340_101, 'Canada', '2026-09', TOTAL, 50_000)
    expect([r.chip, r.explained_by, r.fit]).toEqual(['definition difference', 'other adjustment: unadjusted', 'exact'])
    expect(r.sentence).toMatch(/^This is the unadjusted figure/)
  })

  it('74,567,000 for 2026-08 with a 200,000 tolerance: first published, revised +$147.5 million', () => {
    const r = ask(74_567_000, 'Canada', '2026-08', TOTAL, 200_000)
    expect([r.chip, r.explained_by, r.fit]).toEqual(['timing difference', 'first-published figure in The Daily 2026-10-23 (74,567 million), revised since', 'published only'])
    expect(r.sentence).toMatch(/^This is August 2026 as first published on 2026-10-23 \(74,567 million\)\. Revised since by \+\$147\.5 million \(74,714,475 minus 74,567,000 thousand\), give or take \$0\.5 million\. Use \$74\.7 billion/)
    expect(r.caveat).toBe('The first value is known to $0.5 million either way, so the revision is good to that.')
  })

  it('75,000,000 with a 1,000,000 tolerance: not exact, the nearest cause named, and not settled', () => {
    const r = ask(75_000_000, 'Canada', '2026-09', TOTAL, 1_000_000)
    expect([r.chip, r.explained_by, r.fit]).toEqual(['timing difference', 'earlier month: 2026-08', 'within tolerance'])
    expect(r.sentence).toMatch(/^Not an exact match: it is \$285\.5 million \(285,525 thousand\) from the August 2026 figure \(74,714,475 thousand\), inside your tolerance of \$1\.0 billion \(1,000,000 thousand\)\. \d+ other causes are also inside that tolerance, so it does not settle the cause\./)
    expect(r.also_fit).toContain('same coordinate')
    expect(r.sentence).not.toMatch(/agrees at that precision/)
  })

  it('cannot borrow a publication’s rounding or use tolerance around its printed value', () => {
    const r = ask(75_300_004, 'Canada', '2026-09', TOTAL, 10)
    expect([r.chip, r.explained_by, r.fit]).toEqual(['unexplained', null, null])
    expect(r.sentence).toContain('11,402 thousand')
  })

  it('NWT August: 86 million first published against 86,119 thousand is the same within rounding, not a revision', () => {
    const f = getRetailFigure({ geo: 'Northwest Territories', sales: TOTAL, adjustment: SA, month: '2026-08' })
    expect(f.first_published).toMatchObject({ millions: 86, revised: false, revision_millions: null })
    expect(f.first_published_note).toMatch(/the same within rounding in the 2026-11-20 table \(86,119 thousand\)/)
    expect(f.first_published_note).not.toMatch(/\+0\.1 million|revised since by/)
  })

  it('75,311,406.1 is $100 off, said exactly', () => {
    const r = ask(75_311_406.1, 'Canada', '2026-09')
    expect(r.chip).toBe('unexplained')
    expect(r.sentence).toMatch(/^Differs from Statistics Canada by \$100: 75,311,406\.1 against 75,311,406 thousand\./)
  })

  it('74,600,000 for 2026-08 is the rounding of the first-published 74,567 million: +$147.5 million, as everywhere else', () => {
    const r = ask(74_600_000, 'Canada', '2026-08')
    expect(r.sentence).toMatch(/^This is August 2026 as first published on 2026-10-23 \(\$74\.6 billion\), The Daily's rounding of 74,567 million in the same release\. Revised since by \+\$147\.5 million \(74,714,475 minus 74,567,000 thousand\)/)
    expect(r.caveat).toBe('The first value is known to $0.5 million either way, so the revision is good to that.')
  })

  it('75.3 and 75311 are the trusted figure written in billions and millions, with the precision caveat', () => {
    const b = ask(75.3, 'Canada', '2026-09')
    expect([b.precision_thousands, b.caveat]).toEqual([50_000, 'Read in billions, the number is good to $50.0 million either way at the digits written.'])
    expect(b.sentence).toMatch(/written in billions \(75\.3\), not thousands\. At the digits written it agrees, good to \$50\.0 million either way\. In thousands it is 75,311,406\./)
    const m = ask(75311, 'Canada', '2026-09')
    expect([m.precision_thousands, m.caveat]).toEqual([500, 'Read in millions, the number is good to $0.5 million either way at the digits written.'])
    expect(ask(75.4, 'Canada', '2026-09').chip).toBe('unexplained')
  })

  it('explains the $5.7B headline gap as e-commerce added on top', () => {
    const r = ask(80993895, 'Canada', '2026-09')
    expect(r.difference_thousands).toBe('5682489')
    expect(r.sentence).toMatch(/adds it a second time/)
  })
})

describe('explain_difference and the reconciler say the same thing (tests/parity_cases.json)', () => {
  it.each(parity.cases.map(c => [`${c.value} ${c.geo} ${c.month} ${c.adjustment} tol ${c.tolerance_thousands}`, c] as const))('%s', (_n, c) => {
    const r = explainDifference({ value: c.value, geo: c.geo, sales: c.sales as Sales, adjustment: c.adjustment as Adjustment, month: c.month,
      tolerance_thousands: c.tolerance_thousands })
    expect({ chip: r.chip, explained_by: r.explained_by, fit: r.fit, ties: r.ties, sentence: r.sentence })
      .toEqual({ chip: c.chip, explained_by: c.explained_by, fit: c.fit, ties: c.ties, sentence: c.sentence })
  })
})

describe('explain_difference: round 4 repros (exact decimals)', () => {
  const cand = (r: ReturnType<typeof explainDifference>, h: string) => r.candidates.find(c => c.hypothesis === h)!

  it('1. 75311.00001 is typed to 0.005 thousand when read as millions, so it misses by 405.99 thousand', () => {
    const r = ask(75311.00001, 'Canada', '2026-09')
    expect(cand(r, 'millions, not thousands')).toMatchObject({ precision: 0.005, difference: '405.99', fit: null })
    expect([r.chip, r.explained_by, r.fit]).toEqual(['unexplained', null, null])
    // Trailing zeros count when the number arrives as written.
    expect(cand(ask('75311.000', 'Canada', '2026-09'), 'millions, not thousands')).toMatchObject({ precision: 0.5, difference: '406', fit: null })
  })

  it('2. 75311406.0000001 is not an exact match, and a 0.0078125 difference is compared unrounded', () => {
    const r = ask(75311406.0000001, 'Canada', '2026-09')
    expect([r.chip, r.fit]).toEqual(['unexplained', null])
    expect(r.difference_thousands).toBe('0.0000001')
    expect(r.sentence).toMatch(/^Differs from Statistics Canada by less than \$0\.01: 75,311,406\.0000001 against 75,311,406 thousand\./)
    const at = (tol: number) => ask(75311406.0078125, 'Canada', '2026-09', TOTAL, tol)
    expect(at(0.0078125).fit).toBe('within tolerance')
    expect(at(0.007812).fit).toBeNull()
  })

  it('3. never says $0 for a nonzero difference', () => {
    const r = ask(75311406.000004, 'Canada', '2026-09')
    expect(r.sentence).toMatch(/^Differs from Statistics Canada by less than \$0\.01: /)
    expect(moneyDiff(0.000004)).toBe('less than $0.01')
    expect(moneyDiff(0.0078125)).toBe('$7.8125')
  })

  it('4. states a reading\'s precision with a precision formatter', () => {
    const m = ask(75311.406, 'Canada', '2026-09')
    expect([m.explained_by, m.fit, m.precision_thousands]).toEqual(['millions, not thousands', 'within precision', 0.5])
    expect(m.caveat).toBe('Read in millions, the number is good to $500 either way at the digits written.')
    expect(m.sentence).toMatch(/written in millions \(75311\.406\), not thousands\. At the digits written it agrees, good to \$500 either way\./)
    const b = ask(75.3114, 'Canada', '2026-09')
    expect([b.explained_by, b.precision_thousands]).toEqual(['billions, not thousands', 50])
    expect(b.sentence).toMatch(/good to \$50,000 either way/)
  })

  it('5. says which adjustment it is from the claim, not from an assumption', () => {
    const r = explainDifference({ value: 75311406, geo: 'Canada', sales: TOTAL, adjustment: 'Unadjusted', month: '2026-09' })
    expect(r.sentence).toBe('This is the seasonally adjusted figure, but it claims to be unadjusted. Use the unadjusted value, $75.3 billion (75,340,101 thousand).')
  })
})

it('formats money the way The Daily does', () => {
  expect(money(75311406)).toBe('$75.3 billion')
  expect(money(340284)).toBe('$340.3 million')
})

describe('a zero carries no unit', () => {
  it('is never explained as a unit error, for any of the 990 rows', () => {
    for (const row of ROWS)
      for (const value of [0, '-0', '0.000']) {
        const r = explainDifference({ value, geo: row.geo, sales: row.sales, adjustment: row.adjustment, month: row.ref_date })
        expect([r.chip, r.explained_by, r.also_fit], `${value} ${row.geo} ${row.ref_date}`).toEqual(['unexplained', null, []])
        expect(r.candidates.some(c => c.reads_input_as !== 'thousands')).toBe(false)
      }
  })
  it('shows the whole gap instead of agreement', () => {
    const r = checkRetailText('0', { geo: 'Yukon', sales: TOTAL, adjustment: SA, month: '2026-09' })
    expect(r).toMatchObject({ chip: 'unexplained', gap: '$112,121,000 (100.00%) too low.' })
  })
  // Synthetic references: no row on file is zero.
  const unitRows = (value: string, expected: number) => [
    { hypothesis: 'same coordinate', chip: 'match', reads_input_as: 'thousands', precision: dec(0) },
    { hypothesis: 'dollars, not thousands', chip: 'unit error', reads_input_as: 'dollars', precision: dec(0) },
    { hypothesis: 'millions, not thousands', chip: 'unit error', reads_input_as: 'millions', precision: readingPrecision(value, 'millions') },
    { hypothesis: 'billions, not thousands', chip: 'unit error', reads_input_as: 'billions', precision: readingPrecision(value, 'billions') },
  ].map(c => ({ ...c, expected: dec(expected), source: '', csv_lines: [] }) as Candidate)
  it.each([
    ['0', 0, '0', 'same coordinate', 'exact'],
    ['0', 7, '10', 'same coordinate', 'within tolerance'],
    ['0', 112121, '0', undefined, undefined],
    ['0.1', 112121, '0', 'billions, not thousands', 'within precision'],
    ['112', 112121, '0', 'millions, not thousands', 'within precision'],
    ['112121000', 112121, '0', 'dollars, not thousands', 'exact'],
    ['-0.1', 112121, '0', undefined, undefined],
    ['-0.1', -112121, '0', 'billions, not thousands', 'within precision'],
  ] as const)('%s against %s with tolerance %s', (value, expected, tolerance, cause, fit) => {
    const r = decide(value, unitRows(value, expected), tolerance)
    expect([r.hit?.hypothesis, r.hit?.fit, r.ties, r.fits.length]).toEqual([cause, fit, [], cause ? 1 : 0])
  })
})

describe('mislabelled retail rows', () => {
  it.each([
    ['16293287', "Quebec's August 2026 seasonally adjusted figure"],
    ['16431182', "Quebec's September 2026 seasonally adjusted figure"],
    ['16824977', "Quebec's August 2026 unadjusted figure"],
  ])('locates %s if Canada was left selected', (value, words) => {
    const r = ask(value, 'Canada', '2026-09')
    expect(r.sentence).toContain(words)
    expect(r.chip).not.toBe('match')
    expect(r.chip).not.toBe('unexplained')
    expect(r.trusted.geo).toBe('Canada')
  })
  it('does not infer a place from a rounded nearby value', () => {
    expect(ask('16293287.00000000001', 'Canada', '2026-09').chip).toBe('unexplained')
  })
})
