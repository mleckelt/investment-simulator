import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import type { SimResult } from '../engine/types.ts'
import { money, percent, short, ticks } from '../format.ts'

const HEIGHT = 320
const M = { top: 12, right: 64, bottom: 28, left: 52 }

function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(720)
  useLayoutEffect(() => {
    const el = ref.current!
    const measure = () => setWidth(Math.max(280, el.clientWidth))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return { ref, width }
}

interface FrameProps {
  label: string
  height?: number
  /** Number of selectable positions and how to map a pointer x to one. */
  count: number
  toIndex: (x: number) => number
  indexX: (i: number) => number
  tooltip: (i: number) => ReactNode
  width: number
  crosshair?: boolean
  onActive?: (i: number | null) => void
  children: ReactNode
}

/** Shared pointer, keyboard and tooltip behaviour. */
function Frame({ label, height = HEIGHT, count, toIndex, indexX, tooltip, width, crosshair = true, onActive, children }: FrameProps) {
  const [active, setActive] = useState<number | null>(null)
  const set = (i: number | null) => {
    const next = i === null ? null : Math.max(0, Math.min(count - 1, i))
    setActive(next)
    onActive?.(next)
  }
  const onMove = (e: PointerEvent<SVGSVGElement>) => set(toIndex(e.clientX - e.currentTarget.getBoundingClientRect().left))
  const onKey = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
    if (step) {
      e.preventDefault()
      set((active ?? 0) + step)
    } else if (e.key === 'Escape') set(null)
  }
  const at = active === null ? null : Math.min(active, count - 1)
  const x = at === null ? 0 : indexX(at)
  const flip = x > width / 2
  return (
    <>
      <svg
        width={width} height={height} role="img" aria-label={label} tabIndex={0}
        onPointerMove={onMove} onPointerLeave={() => set(null)} onKeyDown={onKey}
        onFocus={(e) => e.currentTarget.matches(':focus-visible') && set(count - 1)} onBlur={() => set(null)}
      >
        {children}
        {at !== null && crosshair && <line className="crosshair" x1={x} x2={x} y1={M.top} y2={height - M.bottom} />}
      </svg>
      {at !== null && (
        <div className="tooltip" role="status" style={flip ? { right: width - x + 12 } : { left: x + 12 }}>{tooltip(at)}</div>
      )}
    </>
  )
}

function Key({ kind }: { kind: string }) {
  return <span className={`key ${kind}`} aria-hidden="true" />
}

function TipRow({ value, label, kind }: { value: string; label: string; kind?: string }) {
  return (
    <tr>
      <td>{kind && <Key kind={kind} />}</td>
      <td className="num"><b>{value}</b></td>
      <td>{label}</td>
    </tr>
  )
}

/** About one label per 60px, on round years. */
function yearTicks(years: number, plot: number): number[] {
  const step = [1, 2, 5, 10, 20].find((s) => (years / s) * 60 <= plot) ?? 20
  const out: number[] = []
  for (let y = 0; y <= years; y += step) out.push(y)
  return out
}

function YearAxis({ years, x, plot, bottom }: { years: number; x: (y: number) => number; plot: number; bottom: number }) {
  return (
    <>
      <line className="axis" x1={M.left} x2={M.left + plot} y1={bottom} y2={bottom} />
      {yearTicks(years, plot).map((y) => (
        <text key={y} className="tick" x={x(y)} y={bottom + 18} textAnchor="middle">{y === 0 ? 'Start' : `Year ${y}`}</text>
      ))}
    </>
  )
}

export function FanChart({ result, real, showPaths }: { result: SimResult; real: boolean; showPaths: boolean }) {
  const { ref, width } = useWidth()
  const rows = real ? result.real : result.nominal
  const paid = real ? result.paidReal : result.paid
  const { years } = result.input
  const plot = width - M.left - M.right
  const bottom = HEIGHT - M.bottom
  const scale = ticks(Math.max(...rows.map((r) => r.p95), ...paid))
  const max = scale[scale.length - 1]
  const x = (y: number) => M.left + (y / years) * plot
  const y = (v: number) => bottom - (Math.min(v, max) / max) * (bottom - M.top)
  const line = (vs: number[]) => vs.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')
  const band = (lo: number[], hi: number[]) =>
    `${line(hi)}${lo.map((v, i) => [i, v] as const).reverse().map(([i, v]) => `L${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')}Z`

  const end = rows[years]
  // Labels sit exactly at their line; the ones that would overlap are left to the legend.
  const labels = [
    { text: 'Median', v: end.p50 }, { text: 'Paid in', v: paid[years] }, { text: 'Top 5%', v: end.p95 }, { text: 'Low 5%', v: end.p5 },
  ].reduce<{ text: string; v: number }[]>((kept, l) => (kept.some((k) => Math.abs(y(k.v) - y(l.v)) < 14) ? kept : [...kept, l]), [])

  return (
    <figure>
      <figcaption>
        <h2>Portfolio value{real ? ', in today’s money' : ''}</h2>
        <ul className="legend">
          <li><Key kind="line s1" />Median</li>
          <li><Key kind="box half" />Middle 50% of outcomes</li>
          <li><Key kind="box ninety" />Middle 90%</li>
          <li><Key kind="line ref" />Paid in</li>
          {showPaths && <li><Key kind="line path" />Single paths</li>}
        </ul>
      </figcaption>
      <div className="plot" ref={ref}>
        <Frame
          width={width} count={years + 1} indexX={x} toIndex={(px) => Math.round(((px - M.left) / plot) * years)}
          label={`Range of simulated portfolio values over ${years} years. Median at the end: ${money(end.p50)}. Use the arrow keys to read each year.`}
          tooltip={(i) => (
            <>
              <p>{i === 0 ? 'Start' : `After ${i} ${i === 1 ? 'year' : 'years'}`}</p>
              <table><tbody>
                <TipRow value={money(rows[i].p95)} label="top 5% above" />
                <TipRow value={money(rows[i].p75)} label="top 25% above" />
                <TipRow value={money(rows[i].p50)} label="median" kind="line s1" />
                <TipRow value={money(rows[i].p25)} label="lowest 25% below" />
                <TipRow value={money(rows[i].p5)} label="lowest 5% below" />
                <TipRow value={money(paid[i])} label="paid in" kind="line ref" />
              </tbody></table>
            </>
          )}
        >
          {scale.map((t) => (
            <g key={t}>
              {t > 0 && <line className="grid" x1={M.left} x2={M.left + plot} y1={y(t)} y2={y(t)} />}
              <text className="tick" x={M.left - 8} y={y(t) + 4} textAnchor="end">{short(t)}</text>
            </g>
          ))}
          <path className="band ninety" d={band(rows.map((r) => r.p5), rows.map((r) => r.p95))} />
          <path className="band half" d={band(rows.map((r) => r.p25), rows.map((r) => r.p75))} />
          <clipPath id="fan"><rect x={M.left} y={M.top} width={plot} height={bottom - M.top} /></clipPath>
          {showPaths && (
            <g clipPath="url(#fan)">
              {(real ? result.sampleReal : result.sample).map((p, i) => (
                <path key={i} className="path" d={p.map((v, k) => `${k ? 'L' : 'M'}${x(k).toFixed(1)},${(bottom - (v / max) * (bottom - M.top)).toFixed(1)}`).join('')} />
              ))}
            </g>
          )}
          <path className="reference" d={line(paid)} />
          <path className="series s1" d={line(rows.map((r) => r.p50))} />
          <YearAxis years={years} x={x} plot={plot} bottom={bottom} />
          {labels.map((l) => <text key={l.text} className="end-label" x={M.left + plot + 8} y={y(l.v) + 4}>{l.text}</text>)}
        </Frame>
      </div>
    </figure>
  )
}

export function ChanceChart({ result }: { result: SimResult }) {
  const { ref, width } = useWidth()
  const height = 260
  const { years } = result.input
  const plot = width - M.left - 26
  const bottom = height - M.bottom
  const series = [
    { kind: 's1', label: 'Ahead of what you paid in', values: result.probPositive },
    { kind: 's2', label: 'Ahead of inflation too', values: result.probBeatInflation },
  ]
  // Year 0 has no outcome yet, so the lines start after year 1.
  const x = (yr: number) => M.left + (years === 1 ? 0.5 : (yr - 1) / (years - 1)) * plot
  const y = (v: number) => bottom - v * (bottom - M.top)
  return (
    <figure>
      <figcaption>
        <h2>Chance of being ahead, by year</h2>
        <ul className="legend">{series.map((s) => <li key={s.kind}><Key kind={`line ${s.kind}`} />{s.label}</li>)}</ul>
      </figcaption>
      <div className="plot" ref={ref}>
        <Frame
          width={width} height={height} count={years} indexX={(i) => x(i + 1)}
          toIndex={(px) => (years === 1 ? 0 : Math.round(((px - M.left) / plot) * (years - 1)))}
          label="Chance of being ahead of the amount paid in, and ahead of inflation, for each year. Use the arrow keys to read each year."
          tooltip={(i) => (
            <>
              <p>After {i + 1} {i === 0 ? 'year' : 'years'}</p>
              <table><tbody>{series.map((s) => <TipRow key={s.kind} value={percent(s.values[i + 1])} label={s.label.toLowerCase()} kind={`line ${s.kind}`} />)}</tbody></table>
            </>
          )}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((t) => (
            <g key={t}>
              {t > 0 && <line className="grid" x1={M.left} x2={M.left + plot} y1={y(t)} y2={y(t)} />}
              <text className="tick" x={M.left - 8} y={y(t) + 4} textAnchor="end">{t * 100}%</text>
            </g>
          ))}
          <line className="axis" x1={M.left} x2={M.left + plot} y1={bottom} y2={bottom} />
          {[...new Set([1, ...yearTicks(years, plot).filter((t) => t > 0 && x(t) - x(1) > 50)])].map((t) => (
            <text key={t} className="tick" x={x(t)} y={bottom + 18} textAnchor="middle">Year {t}</text>
          ))}
          {series.map((s) =>
            years === 1 ? (
              <circle key={s.kind} className={`dot ${s.kind}`} cx={x(1)} cy={y(s.values[1])} r={5} />
            ) : (
              <path key={s.kind} className={`series ${s.kind}`} d={s.values.slice(1).map((v, i) => `${i ? 'L' : 'M'}${x(i + 1).toFixed(1)},${y(v).toFixed(1)}`).join('')} />
            ),
          )}
        </Frame>
      </div>
    </figure>
  )
}

/** Number of sorted values below `v`. */
function countBelow(sorted: Float32Array, v: number): number {
  let lo = 0
  let hi = sorted.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (sorted[mid] < v) lo = mid + 1
    else hi = mid
  }
  return lo
}

export function OutcomeChart({ result, real }: { result: SimResult; real: boolean }) {
  const { ref, width } = useWidth()
  const [active, setActive] = useState<number | null>(null)
  const height = 260
  const sorted = real ? result.finalRealSorted : result.finalSorted
  const { years } = result.input
  const paid = (real ? result.paidReal : result.paid)[years]
  const n = sorted.length
  const plot = width - M.left - 26
  const bottom = height - M.bottom

  // The long right tail would flatten everything else, so the axis stops near the 98th percentile.
  const scale = ticks(Math.max(sorted[Math.floor(n * 0.98)], paid), 8)
  const max = scale[scale.length - 1]
  const perTick = Math.max(2, Math.round(Math.min(48, plot / 12) / (scale.length - 1)))
  const bins = perTick * (scale.length - 1)
  const size = max / bins
  const shares = Array.from({ length: bins }, (_, i) => (countBelow(sorted, (i + 1) * size) - countBelow(sorted, i * size)) / n)
  const beyond = 1 - countBelow(sorted, max) / n
  const top = Math.max(...shares)
  const slot = plot / bins
  const bar = Math.min(24, slot - 2)
  const x = (v: number) => M.left + (v / max) * plot
  const h = (s: number) => (s / top) * (bottom - M.top - 18)

  return (
    <figure>
      <figcaption>
        <h2>Value after {years} {years === 1 ? 'year' : 'years'}{real ? ', in today’s money' : ''}</h2>
        <ul className="legend">
          <li><Key kind="box solid" />Share of paths</li>
          <li><Key kind="line ref" />Paid in</li>
        </ul>
      </figcaption>
      <div className="plot" ref={ref}>
        <Frame
          width={width} height={height} count={bins} crosshair={false} onActive={setActive}
          indexX={(i) => M.left + (i + 0.5) * slot} toIndex={(px) => Math.floor((px - M.left) / slot)}
          label="Distribution of simulated end values. Use the arrow keys to read each bar."
          tooltip={(i) => (
            <>
              <p>{money(i * size)} to {money((i + 1) * size)}</p>
              <table><tbody>
                <TipRow value={percent(shares[i])} label="of paths end here" />
                <TipRow value={percent(countBelow(sorted, i * size) / n)} label="end lower" />
                <TipRow value={percent(1 - countBelow(sorted, (i + 1) * size) / n)} label="end higher" />
              </tbody></table>
            </>
          )}
        >
          {shares.map((s, i) => {
            const left = M.left + i * slot + (slot - bar) / 2
            const t = bottom - h(s)
            const r = Math.min(4, h(s), bar / 2)
            return s > 0 && (
              <path
                key={i} className={i === active ? 'bar active' : 'bar'}
                d={`M${left},${bottom}V${t + r}Q${left},${t} ${left + r},${t}H${left + bar - r}Q${left + bar},${t} ${left + bar},${t + r}V${bottom}Z`}
              />
            )
          })}
          <line className="axis" x1={M.left} x2={M.left + plot} y1={bottom} y2={bottom} />
          {scale.filter((_, i) => scale.length <= 7 || width > 520 || i % 2 === 0).map((t) => (
            <text key={t} className="tick" x={x(t)} y={bottom + 18} textAnchor="middle">{short(t)}</text>
          ))}
          <line className="reference" x1={x(paid)} x2={x(paid)} y1={M.top} y2={bottom} />
          <text className="end-label" x={x(paid) + 6} y={M.top + 8}>Paid in {short(paid)}</text>
        </Frame>
      </div>
      {beyond > 0 && <p className="hint">{percent(beyond)} of paths end above {short(max)}, beyond the chart.</p>}
    </figure>
  )
}
