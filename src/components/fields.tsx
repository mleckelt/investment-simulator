import { useId, useState, type ReactNode } from 'react'

interface NumberFieldProps {
  label: string
  value: number
  onChange: (v: number) => void
  min: number
  max: number
  /** Display multiplier: 100 shows a fraction as percent. */
  scale?: number
  unit?: string
  slider?: { min: number; max: number; step: number }
  hint?: ReactNode
  /** Shows the label to screen readers only. */
  hideLabel?: boolean
}

const show = (v: number, grouped: boolean) => {
  const n = Number(v.toFixed(4))
  return grouped ? n.toLocaleString('de-CH', { maximumFractionDigits: 4 }) : String(n)
}

export function NumberField({ label, value, onChange, min, max, scale = 1, unit, slider, hint, hideLabel }: NumberFieldProps) {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const parse = (s: string) => {
    const n = Number(s.replace(/[’'\s]/g, '').replace(',', '.'))
    return s.trim() !== '' && Number.isFinite(n) ? n / scale : null
  }
  const parsed = draft === null ? value : parse(draft)
  const invalid = parsed === null || parsed < min || parsed > max

  return (
    <div className="field">
      <label htmlFor={id} className={hideLabel ? 'sr-only' : undefined}>{label}</label>
      <div className="input">
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          value={draft ?? show(value * scale, scale === 1)}
          aria-invalid={invalid}
          aria-describedby={invalid ? `${id}-e` : undefined}
          onFocus={(e) => {
            setDraft(show(value * scale, false))
            const el = e.currentTarget
            requestAnimationFrame(() => el.select())
          }}
          onChange={(e) => {
            setDraft(e.target.value)
            const v = parse(e.target.value)
            if (v !== null && v >= min && v <= max) onChange(v)
          }}
          onBlur={() => setDraft(null)}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        {unit && <span className="unit">{unit}</span>}
        {invalid && (
          <p className="error range" id={`${id}-e`}>
            Enter a number from {show(min * scale, true)} to {show(max * scale, true)}.
          </p>
        )}
      </div>
      {slider && (
        <input
          type="range"
          aria-label={label}
          min={slider.min}
          max={slider.max}
          step={slider.step}
          value={Math.min(slider.max, Math.max(slider.min, value))}
          onChange={(e) => onChange(Number(e.target.value))}
        />
      )}
      {hint && <p className="hint">{hint}</p>}
    </div>
  )
}

interface SelectProps<T extends string | number> {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  hint?: ReactNode
}

export function Select<T extends string | number>({ label, value, options, onChange, hint }: SelectProps<T>) {
  const id = useId()
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={String(value)} onChange={(e) => onChange(options.find((o) => String(o.value) === e.target.value)!.value)}>
        {options.map((o) => (
          <option key={o.value} value={String(o.value)}>{o.label}</option>
        ))}
      </select>
      {hint && <p className="hint">{hint}</p>}
    </div>
  )
}

export function Segmented<T extends string>({ label, value, options, onChange }: Omit<SelectProps<T>, 'hint'>) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
