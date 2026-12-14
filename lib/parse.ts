import { abs, cmp, dec, grouped, plain, shift } from './exact.js'

export const MAX_VALUE = 1_000_000_000_000
export const MAX_INPUT_LENGTH = 96
export type Measure = 'dollars' | 'percent' | 'other'
export interface Parsed {
  /** Exact decimal in the series' published scale, including any trailing zeros. */
  value: string
  /** Half the last digit when a coarser scale was given, in published units. */
  tolerance: string
  /** Null only for a bare number. Never infer a second scale after conversion. */
  unit: string | null
}

const SCALES: [RegExp, number, string][] = [
  [/^(b|bn|bil|billions?)$/i, 9, 'billion'],
  [/^(m|mn|mil|millions?)$/i, 6, 'million'],
  [/^(k|thousands?)$/i, 3, 'thousand'],
]
const BAD_UNIT = { error: 'Use one scale, such as thousands, millions or billions.' }
const BAD_NUMBER = { error: 'Enter a number with a decimal point or groups of three digits.' }
// A single sign, optionally before the currency. Grouping must be consistent.
const AMOUNT =
  /^([+-]?)\s*(C?\$|CAD\s*\$?)?\s*([+-]?)((?:\d{1,3}(?:,\d{3})+|\d{1,3}(?:\s\d{3})+|\d+)(?:\.\d+)?|\.\d+)\s*([a-z%\s]*)$/i

/** A dollar sign or CAD alone means single dollars. A bare number is already
 * in the published scale. Only convert a dimension the series can have. */
export function parseFigure(text: string, declared = 3, measure: Measure = 'dollars'): Parsed | { error: string } {
  if (text.length > MAX_INPUT_LENGTH) return { error: 'Enter a shorter amount.' }
  if (measure === 'dollars' && /US\s*\$|USD|€|£/i.test(text)) return { error: 'Enter a number in Canadian dollars.' }
  const parts = text.trim().match(AMOUNT)
  if (!parts || (parts[1] && parts[3])) return BAD_NUMBER
  const [, sign, prefix, innerSign, amount, suffix] = parts
  const digits = (sign || innerSign) + amount.replace(/[,\s]/g, '')
  if (digits.length > 24) return { error: 'Use at most 24 characters for the number.' }

  const words = suffix.trim().split(/\s+/).filter(Boolean)
  let unit: string | null = null
  let scale = declared
  if (words.some((w) => /^(%|percent|percentage)$/i.test(w))) {
    if (measure === 'dollars') return { error: 'Enter a dollar amount, not a percentage.' }
    if (measure !== 'percent') return { error: 'This series does not use percentages.' }
    if (prefix || words.length !== 1) return { error: 'Enter just a percentage.' }
    unit = 'percent'
    scale = 0
  } else {
    const currency = /^(cad|dollars?)$/i.test(words.at(-1) ?? '') ? words.pop() : undefined
    if (prefix || currency) {
      if (measure !== 'dollars') return { error: 'This series does not use dollars.' }
      if (prefix?.toLowerCase().startsWith('cad') && currency?.toLowerCase() === 'cad') return BAD_UNIT
      scale = 0
      unit = 'dollars'
    }
    if (words.length) {
      if (measure === 'percent') return { error: 'Enter a percentage.' }
      const size = SCALES.find(([pattern]) => pattern.test(words[0]))
      if (!size || words.length !== 1) return BAD_UNIT
      scale = size[1]
      unit = size[2]
    }
  }

  const by = scale - declared
  const number = dec(digits)
  const value = shift(number, by)
  if (cmp(abs(value), MAX_VALUE) > 0) {
    const label = measure === 'dollars' && declared === 3 ? 'CAD thousands' : 'in the published units'
    return { error: `Use an amount up to ${grouped(MAX_VALUE)} ${label}.` }
  }
  const tolerance = by > 0 ? plain(shift({ n: 5n, scale: number.scale + 1 }, by)) : '0'
  return { value: plain(value), tolerance, unit }
}

export const parseRetail = (text: string) => parseFigure(text, 3, 'dollars')

// A pipeline cell is already labelled in thousands and only accepts digits.
export function cellDigits(text: string): string | null {
  const parsed = parseRetail(text)
  return 'error' in parsed || parsed.unit ? null : parsed.value
}
