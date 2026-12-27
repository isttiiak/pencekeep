import { useState } from 'react'
import { isValidMonth, PERIOD_OPTIONS, type AnalyticsPreset } from '@/lib/analyticsPeriod'
import './PeriodPicker.css'

export interface PeriodChoice {
  preset: AnalyticsPreset
  month: string
  from: string
  to: string
}

interface PeriodPickerProps {
  value: PeriodChoice
  onChange: (next: PeriodChoice) => void
}

export default function PeriodPicker({ value, onChange }: PeriodPickerProps) {
  return (
    <div className="period-picker">
      <select
        className="period-picker-field"
        aria-label="Period"
        value={value.preset}
        onChange={(e) => onChange({ ...value, preset: e.target.value as AnalyticsPreset })}
      >
        {PERIOD_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {value.preset === 'month' && (
        <MonthField label="Month" value={value.month} onChange={(month) => onChange({ ...value, month })} />
      )}
      {value.preset === 'custom' && (
        <div className="period-picker-range">
          <MonthField label="From month" value={value.from} onChange={(from) => onChange({ ...value, from })} />
          <span className="period-picker-to">to</span>
          <MonthField label="To month" value={value.to} onChange={(to) => onChange({ ...value, to })} />
        </div>
      )}
    </div>
  )
}

// Typing a year passes through values like 0202-05. The field keeps them while
// typing, and only a real month is passed on.
function MonthField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      type="month"
      className="period-picker-field"
      aria-label={label}
      value={draft ?? value}
      onChange={(e) => {
        setDraft(e.target.value)
        if (isValidMonth(e.target.value)) onChange(e.target.value)
      }}
      onBlur={() => setDraft(null)}
    />
  )
}
