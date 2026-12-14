import type { ReactNode } from 'react'
export const n = (v: number) => Math.round(v).toLocaleString('en-US')
export const pct = (v: number, d = 1) => `${(v * 100).toFixed(d)}%`
export const billions = (thousands: number) => `$${(thousands / 1e6).toFixed(1)}B`

export function Arrow({ out = false }: { out?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 18 18"
      style={{ transform: out ? 'rotate(-45deg)' : undefined }}
    >
      <path
        d="M2 9h13M9 3l6 6-6 6"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  )
}
export function Source({ url, children }: { url: string; children: ReactNode }) {
  return (
    <a className="source" href={url} target="_blank" rel="noreferrer">
      {children}
      <Arrow out />
    </a>
  )
}
export function Section({
  id,
  tag,
  title,
  children,
}: {
  id: string
  tag: string
  title: ReactNode
  children: ReactNode
}) {
  return (
    <section id={id} className="section" aria-labelledby={id + '-h'}>
      <div className="wrap">
        <p className="tag">{tag}</p>
        <h2 id={id + '-h'}>{title}</h2>
        {children}
      </div>
    </section>
  )
}
