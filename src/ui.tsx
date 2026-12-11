import type { ReactNode } from 'react'
import type { Chip } from './data'

export const n = (v: number) => Math.round(v).toLocaleString('en-US')
export const pct = (v: number, d = 1) => `${(v * 100).toFixed(d)}%`
/** 75311406 thousand -> "$75.3B" */
export const billions = (thousands: number) => `$${(thousands / 1e6).toFixed(1)}B`
export const signed = (v: number, d = 0) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`

export const isMiss = (c: Chip) => c !== 'match'

export function ChipTag({ chip, count }: { chip: Chip; count?: number }) {
  return (
    <span className={`chip${isMiss(chip) && count !== 0 ? ' is-miss' : ''}${count !== undefined ? ' count-chip' : ''}`}>
      {count !== undefined && <span className="n">{count}</span>}
      {chip}
    </span>
  )
}

export function Step({ id, no, title, lede, children }: { id: string; no: number; title: string; lede?: ReactNode; children: ReactNode }) {
  return (
    <section className="step" id={id} aria-labelledby={`${id}-h`}>
      <header className="step-head">
        <span className="step-no" aria-hidden>{no}</span>
        <h2 id={`${id}-h`}>{title}</h2>
        {lede && <p className="lede">{lede}</p>}
      </header>
      <div className="step-body">{children}</div>
    </section>
  )
}

export function Tally({ items }: { items: { k: string; v: ReactNode; miss?: boolean }[] }) {
  return (
    <dl className="tally">
      {items.map(i => (
        <div key={i.k}>
          <dt>{i.k}</dt>
          <dd className={i.miss ? 'miss' : undefined}>{i.v}</dd>
        </div>
      ))}
    </dl>
  )
}

export const cellRef = (id: string) => id.replace('!', '!​')
