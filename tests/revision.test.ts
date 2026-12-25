// "Your number" is checked against the saved table, then against a live reply. When that reply
// shows a revision, the verdict has to say which of the two figures the typed amount fits.
import { describe, expect, it } from 'vitest'
import { checkRetailText } from '../lib/checker.js'
import { findRow } from '../lib/retail.js'
import { fitsRevision } from '../lib/statcan.js'

const SEP = { geo: 'Canada', sales: 'Total retail sales', adjustment: 'Seasonally adjusted', month: '2026-09' } as const
const saved = findRow(SEP.geo, SEP.sales, SEP.adjustment, SEP.month)!.value
const LIVE = '75498120' // made up: a later release of the same month

const fit = (text: string, live = LIVE) => {
  const check = checkRetailText(text, SEP)
  if ('error' in check) throw new Error(check.error)
  return { chip: check.chip, fits: fitsRevision(check.parsed.value, check.parsed.tolerance, saved, live) }
}

describe('a saved figure that Statistics Canada has since revised', () => {
  it("knows today's figure, which the saved table alone calls unexplained", () => {
    expect(fit('75,498,120')).toEqual({ chip: 'unexplained', fits: 'today' })
    expect(fit('$75,498,120,000').fits).toBe('today')
    expect(fit('$75.5 billion').fits).toBe('today')
  })
  it('knows the saved figure is out of date, which the saved table alone calls a match', () => {
    expect(fit('75,311,406')).toEqual({ chip: 'match', fits: 'saved' })
    expect(fit('$75.3 billion').fits).toBe('saved')
  })
  it('says nothing when the digits written fit both figures or neither', () => {
    expect(fit('$75.3 billion', '75320000').fits).toBeNull()
    expect(fit('$75 billion').fits).toBeNull()
    expect(fit('80,993,895').fits).toBeNull()
  })
})
