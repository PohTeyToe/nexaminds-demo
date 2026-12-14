import { useEffect, useState, type FormEvent } from 'react'
import { grouped, money, monthName, moneyDiff } from '../lib/causes'
import { shift } from '../lib/exact'
import { firstPrint } from '../lib/lab'
import {
  dailyRefs,
  explainDifference,
  findRow,
  FIRST_MONTH,
  GEOS,
  LATEST_MONTH,
  PINNED_RELEASE,
  shiftMonth,
  unsettled,
  type Adjustment,
  type Sales,
} from '../lib/retail'
import { Causes } from './Causes'
import { callTool } from './mcpClient'
import { parseFigure, parseRetail } from '../lib/parse'
import {
  fetchSeries,
  genericCheck,
  genericChip,
  genericPhrase,
  genericSentence,
  parseVector,
  periodLabel,
  scalarName,
  type Series,
} from '../lib/statcan'

const MONTHS: string[] = []
for (let m = LATEST_MONTH; m >= FIRST_MONTH; m = shiftMonth(m, 1)) MONTHS.push(m)

interface Ask {
  text: string
  geo: string
  month: string
  sales: Sales
  adjustment: Adjustment
}
// Examples built from the data: August as first printed, a province in dollars, and the
// e-commerce figure as The Daily rounds it.
const AUG = shiftMonth(LATEST_MONTH, 1)
const FIRST = firstPrint({ geo: 'Canada', month: AUG })!
const MB = findRow('Manitoba', 'Total retail sales', 'Seasonally adjusted', LATEST_MONTH)!
const TOTAL = findRow('Canada', 'Total retail sales', 'Seasonally adjusted', LATEST_MONTH)!
const ECOM = dailyRefs('Canada', 'Retail e-commerce sales', 'Seasonally adjusted', LATEST_MONTH)[0]
const EXAMPLES: (Ask & { label: string })[] = [
  {
    label: 'First print',
    text: FIRST.shown,
    geo: 'Canada',
    month: AUG,
    sales: 'Total retail sales',
    adjustment: 'Seasonally adjusted',
  },
  {
    label: 'Manitoba',
    text: `$${grouped(`${MB.value}000`)}`,
    geo: 'Manitoba',
    month: LATEST_MONTH,
    sales: 'Total retail sales',
    adjustment: 'Seasonally adjusted',
  },
  {
    label: 'Online sales',
    text: ECOM.printed,
    geo: 'Canada',
    month: LATEST_MONTH,
    sales: 'Retail e-commerce sales',
    adjustment: 'Seasonally adjusted',
  },
]

type Live =
  | { state: 'loading' }
  | { state: 'error'; message: string }
  | { state: 'ok'; value: string; release: string; same: boolean }

function useLive(vector: string | null, month: string | null, pinned: number | null) {
  const [live, setLive] = useState<Live | null>(null)
  useEffect(() => {
    if (!vector || !month || pinned === null) return setLive(null)
    const ctl = new AbortController()
    setLive({ state: 'loading' })
    fetchSeries(Number(vector.slice(1)), 40, ctl.signal)
      .then((s) => {
        const p = s.points.find((x) => x.period === month)
        if (s.measure !== 'dollars' || s.scalar !== 3 || !s.monthly)
          return setLive({ state: 'error', message: 'The series no longer uses the same scale or calendar.' })
        if (!p)
          return setLive({
            state: 'error',
            message: `Statistics Canada's latest 40 months of ${vector} do not include ${month}.`,
          })
        setLive({ state: 'ok', value: p.value, release: p.release, same: Number(p.value) === pinned })
      })
      .catch((e: Error) => {
        if (e.name !== 'AbortError') setLive({ state: 'error', message: e.message })
      })
    return () => ctl.abort()
  }, [vector, month, pinned])
  return live
}

function Retail() {
  const [ask, setAsk] = useState<Ask>({ ...EXAMPLES[0], text: grouped(String(TOTAL.value)), month: LATEST_MONTH })
  const [done, setDone] = useState<Ask | null>(null)
  const preview = parseRetail(ask.text)
  const parsed = done ? preview : null
  const row = done ? findRow(done.geo, done.sales, done.adjustment, done.month) : undefined
  const result =
    done && parsed && !('error' in parsed) && row
      ? explainDifference({
          value: parsed.value,
          explicitUnit: !!parsed.unit,
          geo: done.geo,
          sales: done.sales,
          adjustment: done.adjustment,
          month: done.month,
          tolerance_thousands: parsed.tolerance,
        })
      : null
  const live = useLive(result ? row!.vector : null, done?.month ?? null, row?.value ?? null)

  useEffect(() => {
    if (!result || !done || !parsed || 'error' in parsed) return
    void callTool(
      'explain_difference',
      {
        value: parsed.unit ? done.text : parsed.value,
        geo: done.geo,
        sales: done.sales === 'Total retail sales' ? 'total' : 'ecommerce',
        adjustment: done.adjustment === 'Seasonally adjusted' ? 'seasonally_adjusted' : 'unadjusted',
        month: done.month,
      },
      'Your number'
    )
  }, [done]) // eslint-disable-line react-hooks/exhaustive-deps

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setDone({ ...ask })
  }
  const ecomOnly = ask.sales === 'Retail e-commerce sales'

  return (
    <div className="own">
      <form className="own-form" onChange={() => setDone(null)} onSubmit={submit} noValidate>
        <label className="wide">
          Your number
          <input
            value={ask.text}
            onChange={(e) => setAsk({ ...ask, text: e.target.value })}
            placeholder={`e.g. ${ECOM.printed} or ${grouped(String(TOTAL.value))}`}
            spellCheck={false}
            autoComplete="off"
          />
        </label>
        <details className="wide">
          <summary>
            {ask.geo} · {monthName(ask.month)} · {ask.sales === 'Total retail sales' ? 'All retail' : 'Online'} ·{' '}
            {ask.adjustment === 'Seasonally adjusted' ? 'Adjusted' : 'Unadjusted'}
          </summary>
          <div className="grid">
            <label>
              Province or territory
              <select value={ask.geo} onChange={(e) => setAsk({ ...ask, geo: e.target.value })}>
                {GEOS.map((g) => (
                  <option key={g} disabled={ecomOnly && g !== 'Canada'}>
                    {g}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Month
              <select value={ask.month} onChange={(e) => setAsk({ ...ask, month: e.target.value })}>
                {MONTHS.map((m) => (
                  <option key={m} value={m}>
                    {monthName(m)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Series
              <select
                value={ask.sales}
                onChange={(e) =>
                  setAsk({
                    ...ask,
                    sales: e.target.value as Sales,
                    geo: e.target.value === 'Retail e-commerce sales' ? 'Canada' : ask.geo,
                  })
                }
              >
                <option value="Total retail sales">All retail</option>
                <option value="Retail e-commerce sales">Online (Canada)</option>
              </select>
            </label>
            <label>
              Seasonal changes
              <select
                value={ask.adjustment}
                onChange={(e) => setAsk({ ...ask, adjustment: e.target.value as Adjustment })}
              >
                <option value="Seasonally adjusted">Adjusted</option>
                <option>Unadjusted</option>
              </select>
            </label>
          </div>
        </details>
        <button className="go wide" type="submit">
          Check
        </button>
        <p className="examples wide">
          Try:{' '}
          {EXAMPLES.map((x) => (
            <button
              key={x.label}
              type="button"
              className="linkish"
              onClick={() => {
                setAsk({ ...x })
                setDone({ ...x })
              }}
            >
              {x.label}
            </button>
          ))}
        </p>
      </form>

      <div className="own-out" aria-live="polite">
        {!done && (
          <>
            <h3>
              <em>{'error' in preview ? 'Check the amount' : `${grouped(shift(preview.value, 3))} CAD`}</em>
            </h3>
            <p className="fine">
              Bare numbers mean CAD thousands. Checking sends your figure to this demo’s server and looks up the
              series at Statistics Canada.
            </p>
          </>
        )}
        {parsed && 'error' in parsed && (
          <p className="err" role="alert">
            {parsed.error}
          </p>
        )}
        {result && parsed && !('error' in parsed) && (
          <>
            <p className="read fine">
              {parsed.unit ? 'Read as' : 'Assumed CAD thousands ·'} {grouped(parsed.value)}
              {parsed.unit ? ' CAD thousands' : ''}
              {parsed.unit && Number(parsed.tolerance) > 0 && (
                <>, good to {moneyDiff(parsed.tolerance)} either way at the digits you wrote</>
              )}
              .
            </p>
            <p
              className={`verdict-line v-${unsettled(result) ? 'unx' : result.chip === 'match' ? 'ok' : result.chip === 'unexplained' ? 'unx' : 'miss'}`}
            >
              <strong>{unsettled(result) ? 'not settled' : result.chip}</strong> {result.sentence}
            </p>
            <details>
              <summary>Compare possible causes</summary>
              <Causes
                rows={result.candidates}
                winner={unsettled(result) ? null : result.explained_by}
                runKey={JSON.stringify(done)}
                limit={4}
                tolerance={Number(parsed.tolerance) > 0 ? moneyDiff(parsed.tolerance) : undefined}
              />
            </details>
            <div className="live">
              <span className="node-k">Latest release check</span>
              {live?.state === 'loading' && (
                <p>
                  Asking the Web Data Service for {row!.vector}, {monthName(done!.month)}...
                </p>
              )}
              {live?.state === 'error' && (
                <p className="err">
                  Could not reach Statistics Canada: {live.message}. The check above used the table pinned to{' '}
                  {PINNED_RELEASE}.
                </p>
              )}
              {live?.state === 'ok' &&
                (live.same ? (
                  <p>
                    <b className="num">{grouped(live.value)}</b> thousand, released {live.release}. Statistics
                    Canada's value for this figure today is the one the check used.
                  </p>
                ) : (
                  <p className="miss">
                    <b className="num">{grouped(live.value)}</b> thousand, released {live.release}. The pinned table
                    has {grouped(row!.value)}: Statistics Canada has revised it by{' '}
                    {money(Number(live.value) - row!.value)} since {PINNED_RELEASE}.
                  </p>
                ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function AnyVector() {
  const [vector, setVector] = useState(TOTAL.vector)
  const [series, setSeries] = useState<Series | null>(null)
  const [loadErr, setLoadErr] = useState('')
  const [period, setPeriod] = useState('')
  const [text, setText] = useState('')
  const [out, setOut] = useState<
    | {
        reading: string
        sentence: string
        chip: string
        rows: ReturnType<typeof genericCheck>['candidates']
        winner: string | null
        key: string
        tol: string
      }
    | { error: string }
    | null
  >(null)

  useEffect(() => {
    const id = parseVector(vector)
    setSeries(null)
    setOut(null)
    if (id === null) return setLoadErr(`Enter a series ID such as ${TOTAL.vector}.`)
    setLoadErr('')
    const ctl = new AbortController()
    const t = setTimeout(() => {
      fetchSeries(id, 40, ctl.signal)
        .then((s) => {
          setSeries(s)
          setPeriod(s.points.at(-1)?.period ?? '')
        })
        .catch((e: Error) => {
          if (e.name !== 'AbortError')
            setLoadErr(
              e.message === 'Failed to fetch'
                ? `Statistics Canada did not answer for v${id}. Check the vector id, or try again.`
                : e.message
            )
        })
    }, 350)
    return () => {
      clearTimeout(t)
      ctl.abort()
    }
  }, [vector])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!series) return
    const p = parseFigure(text, series.scalar, series.measure)
    if ('error' in p) return setOut({ error: p.error })
    // Fewer decimals than the series prints: good to half the last digit written.
    const written = text.match(/\.(\d+)/)?.[1].length ?? 0
    const tol = !p.unit && written < series.decimals ? (0.5 * 10 ** -written).toString() : p.tolerance
    try {
      const r = genericCheck(series, period, p.value, tol, !!p.unit)
      const chip = r.ties.length || r.near.length ? 'not settled' : genericChip(r)
      setOut({
        reading: p.unit ? `Read as ${grouped(p.value)} ${unit}.` : `Assumed ${unit} · ${grouped(p.value)}.`,
        sentence: genericSentence(series, period, p.value, r),
        chip,
        rows: r.candidates,
        winner: r.ties.length || r.near.length ? null : (r.hit?.hypothesis ?? null),
        key: `${vector}|${period}|${text}`,
        tol,
      })
    } catch (err) {
      setOut({ error: (err as Error).message })
    }
  }

  const unit = series
    ? series.measure === 'percent'
      ? 'percent'
      : series.measure === 'dollars'
        ? series.scalar === 0
          ? 'CAD'
          : 'CAD ' + scalarName(series.scalar)
        : scalarName(series.scalar)
    : ''
  return (
    <div className="own">
      <form className="own-form" onChange={() => setOut(null)} onSubmit={submit} noValidate>
        <label>
          Series ID
          <input value={vector} onChange={(e) => setVector(e.target.value)} spellCheck={false} autoComplete="off" />
        </label>
        <label>
          Period
          <select value={period} onChange={(e) => setPeriod(e.target.value)} disabled={!series}>
            {series ? (
              [...series.points].reverse().map((p) => (
                <option key={p.period} value={p.period}>
                  {periodLabel(series, p.period)}
                </option>
              ))
            ) : (
              <option>...</option>
            )}
          </select>
        </label>
        <label className="wide">
          Your number{unit && unit !== 'units' ? ` (in ${unit} unless you write a unit)` : ''}
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            placeholder={
              series?.points.length
                ? `Statistics Canada's ${periodLabel(series, series.points.at(-1)!.period)} value is ${grouped(series.points.at(-1)!.value)}`
                : ''
            }
          />
        </label>
        <button className="go wide" type="submit" disabled={!series || !text.trim()}>
          Check
        </button>
        <p className="fine wide">
          {loadErr ? (
            <span className="err">{loadErr}</span>
          ) : series ? (
            <>
              {series.title}. Table {series.table}, {unit}, live.
            </>
          ) : (
            'Loading the series from Statistics Canada...'
          )}{' '}
          Use an ID from a Statistics Canada table.
        </p>
      </form>
      <div className="own-out" aria-live="polite">
        {!out && series && (
          <>
            <p className="tag">Latest publication · {series.vector}</p>
            <h3>
              {periodLabel(series, series.points.at(-1)!.period)} · {grouped(series.points.at(-1)!.value)}{' '}
              {unit.replace(/s$/, '')}
            </h3>
            <button
              onClick={() => {
                setText(series.points.at(-1)!.value)
                setPeriod(series.points.at(-1)!.period)
              }}
            >
              Use latest figure
            </button>
          </>
        )}
        {out && 'error' in out && (
          <p className="err" role="alert">
            {out.error}
          </p>
        )}
        {out && !('error' in out) && (
          <>
            <p className="read fine">{out.reading}</p>
            <p
              className={`verdict-line v-${out.chip === 'match' ? 'ok' : out.chip === 'unexplained' || out.chip === 'not settled' ? 'unx' : 'miss'}`}
            >
              <strong>{out.chip}</strong> {out.sentence}
            </p>
            <details>
              <summary>Compare possible causes</summary>
              <Causes
                rows={out.rows}
                winner={out.winner}
                runKey={out.key}
                limit={4}
                phrase={(h) => genericPhrase(series ?? { monthly: true }, h)}
                tolerance={Number(out.tol) > 0 ? out.tol : undefined}
                toBase={10 ** (series?.scalar ?? 0)}
                labels={series && series.scalar >= 3 ? ['0', '1K', '1M', '1B'] : ['0']}
              />
            </details>
          </>
        )}
      </div>
    </div>
  )
}

export function OwnFigure() {
  const [mode, setMode] = useState<'retail' | 'any'>('retail')
  return (
    <>
      <div className="mode" role="group" aria-label="What to check against">
        <button aria-pressed={mode === 'retail'} onClick={() => setMode('retail')}>
          Retail
        </button>
        <button aria-pressed={mode === 'any'} onClick={() => setMode('any')}>
          Other live series
        </button>
      </div>
      {mode === 'retail' ? <Retail /> : <AnyVector />}
    </>
  )
}
