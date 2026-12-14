// Reads a figure the way people write it: "$75.3 billion", "75.3B", "75,311,406", "75311.4 million".
import { dec, plain, shift } from './exact.js'

const UNITS: [RegExp, number, string][] = [
  [/^(b|bn|bil|billions?)$/i, 9, 'billion'],
  [/^(m|mn|mil|millions?)$/i, 6, 'million'],
  [/^(k|thousands?)$/i, 3, 'thousand'],
]

export interface Parsed {
  /** The number in the declared unit, exact. */
  value: string
  /** Half a unit of the last digit written, in the declared unit, when a coarser unit word was used; else 0. */
  tolerance: string
  /** The unit word read, if any. */
  unit: string | null
}

/** `declared` is the series' scalar factor (3 for thousands). */
export function parseFigure(text: string, declared = 3): Parsed | { error: string } {
  const t = text.trim().replace(/^\$\s*/, '').replace(/\s*(CAD|dollars?|%)$/i, '')
  const m = t.match(/^([+-]?[\d,\s]*\.?\d+)\s*([a-z]*)$/i)
  if (!m) return { error: 'Write a number, with an optional unit: 75.3 billion, 75311.4 million or 75,311,406.' }
  if (/[,\s]/.test(m[1]) && !cellDigits(m[1])) return {error:'Use a decimal point and groups of three digits.'}
  const digits = m[1].replace(/[,\s]/g, '')
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(digits) || digits.replace(/\D/g, '').length > 18) return { error: 'That number is too long or not a number.' }
  if (!m[2]) return { value: plain(dec(digits)), tolerance: '0', unit: null }
  const u = UNITS.find(([re]) => re.test(m[2]))
  if (!u) return { error: `"${m[2]}" is not a unit I read. Use thousand, million or billion.` }
  const by = u[1] - declared
  const value = plain(shift(digits, by))
  const half = by > 0 ? plain(shift({ n: 5n, scale: dec(digits).scale + 1 }, by)) : '0'
  return { value, tolerance: half, unit: u[2] }
}

// A bare report cell has no unit suffix. Discard only valid thousands separators.
// In particular a decimal comma or an extra separator cannot create a match.
export function cellDigits(text: string): string | null {
  const value = text.trim()
  if (!/^[+-]?(?:\d+|\d{1,3}(?:[,\s]\d{3})+)(?:\.\d+)?$/.test(value)) return null
  const digits = value.replace(/[,\s]/g, '')
  return digits.length <= 24 && Math.abs(Number(digits)) <= 1e12 ? digits : null
}

export function parseRetail(text: string): Parsed | { error: string } {
  if (text.includes('%')) return { error: 'Retail sales need a dollar amount.' }
  return parseFigure(text)
}
