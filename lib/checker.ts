import { gapSummary } from './causes.js'
import { cmp, dec, isZero, plain, shift } from './exact.js'
import { parseFigure, parseRetail } from './parse.js'
import { explainDifference, ROWS, TABLE, unsettled, type FigureQuery } from './retail.js'
import { genericCheck, genericChip, genericSentence, type Series } from './statcan.js'

/** One boundary for typed amounts in the lab, both forms and the MCP endpoint. */
export function checkRetailText(text: string, query: FigureQuery, tolerance?: number) {
  const parsed = parseRetail(text)
  if ('error' in parsed) return parsed
  const result = explainDifference({
    ...query,
    value: parsed.value,
    explicitUnit: !!parsed.unit,
    rounding: parsed.tolerance,
    tolerance_thousands: tolerance ?? parsed.tolerance,
  })
  const chip = unsettled(result) ? ('not settled' as const) : result.chip
  const gap = chip === 'unexplained' ? gapSummary(parsed.value, result.trusted.value) : null
  return { parsed, result, chip, gap }
}

export function checkLiveText(text: string, series: Series, period: string) {
  // Use retail evidence only when the live vector, units, date and exact value
  // independently confirm the saved coordinate. A revision takes the live path.
  const point = series.points.find((p) => p.period === period)
  if (point && series.table === TABLE && series.monthly && series.measure === 'dollars' && series.scalar === 3) {
    const row = ROWS.find((r) => r.vector === series.vector && r.ref_date === period)
    if (row && cmp(row.value, point.value) === 0) {
      const check = checkRetailText(text, { ...row, month: period })
      if ('error' in check) return check
      const { parsed, result, chip, gap } = check
      return {
        parsed,
        chip,
        gap,
        sentence: result.sentence,
        fit: result.fit,
        rows: result.candidates,
        retail: true,
        winner: chip === 'not settled' ? null : result.explained_by,
        tol: parsed.tolerance,
      }
    }
  }

  const parsed = parseFigure(text, series.scalar, series.measure)
  if ('error' in parsed) return parsed
  // Fewer decimals than the series publishes: good to half the last digit, with or without
  // the series' own unit. A coarser unit already carries its precision.
  const digits = dec(parsed.value).scale
  const tol = isZero(parsed.tolerance) && digits < series.decimals ? plain(shift(5, -digits - 1)) : parsed.tolerance
  const result = genericCheck(series, period, parsed.value, tol, !!parsed.unit)
  const chip = result.ties.length || result.near.length ? 'not settled' : genericChip(result)
  return {
    parsed,
    chip,
    gap: chip === 'unexplained' && series.measure === 'dollars'
      ? gapSummary(parsed.value, result.point.value, series.scalar) : null,
    sentence: genericSentence(series, period, parsed.value, result),
    fit: result.hit?.fit ?? null,
    rows: result.candidates,
    retail: false,
    winner: chip === 'not settled' ? null : (result.hit?.hypothesis ?? null),
    tol,
  }
}
