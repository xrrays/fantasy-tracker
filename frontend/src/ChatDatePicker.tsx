export type DateParts = { year: string; month: string; day_of_month: string }

const fields = [
  { key: 'year', label: 'Year', empty: 'Any Year', position: 0 },
  { key: 'month', label: 'Month', empty: 'Any Month', position: 1 },
  { key: 'day_of_month', label: 'Day', empty: 'Any Day', position: 2 },
] as const
const monthFormat = new Intl.DateTimeFormat('en-CA', { month: 'long', timeZone: 'UTC' })

export default function ChatDatePicker({ days, selected, onChange }: {
  days: string[]
  selected: DateParts
  onChange: (date: DateParts) => void
}) {
  const dates = days.map(day => day.split('-'))
  return fields.map(field => {
    const matching = dates.filter(parts => fields.every(other =>
      other.key === field.key || !selected[other.key] || selected[other.key] === parts[other.position],
    ))
    const options = [...new Set(matching.map(parts => parts[field.position]))].sort()
    if (field.key === 'year') options.reverse()
    return <label key={field.key}>{field.label}
      <select value={selected[field.key]} disabled={!days.length} onChange={event =>
        onChange({ ...selected, [field.key]: event.target.value })
      }>
        <option value="">{field.empty}</option>
        {options.map(value => <option key={value} value={value}>{field.key === 'month'
          ? monthFormat.format(new Date(`2000-${value}-01T00:00:00Z`))
          : Number(value)}</option>)}
      </select>
    </label>
  })
}
