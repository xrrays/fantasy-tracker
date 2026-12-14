import { useCallback, useState } from 'react'
import type { ChatBookmark } from './ChatBookmarks'

export type Bucket = 'day' | 'week' | 'month' | 'year'
export type CountRow = [day: string, series: string, count: number]
export const dateStamp = (day: string) => Date.parse(`${day}T00:00:00Z`)
export const isoDay = (stamp: number) => new Date(stamp).toISOString().slice(0, 10)
const oneDay = 86_400_000
const colors = ['#f98944', '#70c8ec', '#bba3fc', '#82d9aa', '#f3d37a', '#fc9cb7', '#c9de8a', '#afc2e3']
const number = new Intl.NumberFormat('en-CA')
const rollingNumber = new Intl.NumberFormat('en-CA', { maximumFractionDigits: 2 })
const rollingPeriods = 4

function bucketDay(day: string, bucket: Bucket) {
  if (bucket === 'year') return `${day.slice(0, 4)}-01-01`
  if (bucket === 'month') return `${day.slice(0, 7)}-01`
  if (bucket === 'week') {
    const start = dateStamp(day)
    const weekday = new Date(start).getUTCDay()
    return isoDay(start - ((weekday + 6) % 7) * oneDay)
  }
  return day
}

function bucketLabel(day: string, bucket: Bucket) {
  if (bucket === 'year') return day.slice(0, 4)
  if (bucket === 'month') return day.slice(0, 7)
  return day
}

export default function ChatActivityChart({ rows, series = [], showEmpty, first, last, bucket, rolling, bookmarks, onOpen }: {
  rows: CountRow[]
  series?: string[]
  showEmpty?: boolean
  first: string
  last: string
  bucket: Bucket
  rolling: boolean
  bookmarks: ChatBookmark[]
  onOpen: (id: number) => void
}) {
  const [hoverPoint, setHoverPoint] = useState<number>()
  const [keyboardPoint, setKeyboardPoint] = useState<number>()
  const [openEvents, setOpenEvents] = useState<string>()
  const [{ width, height }, setSize] = useState({ width: 690, height: 440 })
  const watchPlot = useCallback((element: HTMLDivElement | null) => {
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width > 0 && height > 0) setSize({ width, height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const dates = [...new Set(Array.from(
    { length: Math.floor((dateStamp(last) - dateStamp(first)) / oneDay) + 1 },
    (_, index) => bucketDay(isoDay(dateStamp(first) + index * oneDay), bucket),
  ))]
  const counts = new Map<string, Map<string, number>>(series.map(label => [label, new Map()]))
  for (const [day, series, count] of rows) {
    const key = bucketDay(day, bucket)
    const line = counts.get(series) ?? new Map<string, number>()
    const sum = (line.get(key) ?? 0) + count
    line.set(key, sum)
    counts.set(series, line)
  }
  if (!dates.length || (!counts.size && !showEmpty)) return <p className="chat-notice">No matching messages in this range.</p>

  const offset = rolling ? rollingPeriods - 1 : 0
  const lines = [...counts].map(([label, values]) => {
    const points = dates.map(day => values.get(day) ?? 0)
    const plotted = rolling ? points.slice(offset).map((_, index) =>
      points.slice(index, index + rollingPeriods).reduce((sum, count) => sum + count, 0) / rollingPeriods,
    ) : points
    return { label, plotted, total: points.reduce((sum, count) => sum + count, 0) }
  })
  const maximum = Math.max(1, ...lines.flatMap(line => line.plotted))
  const stepBase = 10 ** Math.floor(Math.log10(maximum / 4))
  const step = Math.max(1, Math.ceil(maximum / (4 * stepBase)) * stepBase)
  const marks = new Map<string, ChatBookmark[]>()
  for (const bookmark of bookmarks) {
    if (bookmark.event_day < first || bookmark.event_day > last) continue
    const key = bucketDay(bookmark.event_day, bucket)
    const list = marks.get(key) ?? []
    list.push(bookmark)
    marks.set(key, list)
  }
  const left = width < 420 ? 58 : 72
  const right = Math.max(left + 1, width - 36)
  const top = 25
  const bottom = Math.max(top + 1, height - 30)
  const xAt = (index: number) => left + (right - left) * (dates.length === 1 ? 0.5 : index / (dates.length - 1))
  const yAt = (count: number) => bottom - count * (bottom - top) / (step * 4)
  const labels = [...new Set([0, Math.round((dates.length - 1) / 2), dates.length - 1])]
  const point = hoverPoint ?? keyboardPoint
  const selected = point === undefined ? undefined : dates[point]
  const eventDay = openEvents ?? selected
  const averageLabel = `${rollingPeriods}-${bucket} rolling average`

  function openMark(day: string, events: ChatBookmark[]) {
    if (events.length === 1) onOpen(events[0].message_id)
    else setOpenEvents(current => current === day ? undefined : day)
  }

  return <div className="chat-chart" onBlur={event => {
    if (!event.currentTarget.contains(event.relatedTarget)) setKeyboardPoint(undefined)
  }}>
    <div className="chat-chart-plot" ref={watchPlot}>
      <svg viewBox={`0 0 ${width} ${height}`} role="group" aria-label="Message counts by date" tabIndex={0}
        onPointerMove={event => {
          if (event.pointerType === 'touch' || !matchMedia('(hover: hover) and (pointer: fine)').matches) return
          const area = event.currentTarget.getBoundingClientRect()
          const x = width * (event.clientX - area.left) / area.width
          setKeyboardPoint(undefined)
          setHoverPoint(Math.min(dates.length - 1, Math.max(0, Math.round((x - left) * (dates.length - 1) / (right - left)))))
        }}
        onPointerLeave={() => setHoverPoint(undefined)}
        onKeyDown={event => {
          if (event.key === 'Escape') {
            setKeyboardPoint(undefined)
            setOpenEvents(undefined)
          }
          if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
          event.preventDefault()
          setHoverPoint(undefined)
          setKeyboardPoint(Math.min(dates.length - 1, Math.max(0, (point ?? 0) + (event.key === 'ArrowRight' ? 1 : -1))))
        }}>
        {[0, 1, 2, 3, 4].map(tick => <g key={tick}>
          <line className="chat-chart-gridline" x1={left} x2={right} y1={yAt(tick * step)} y2={yAt(tick * step)}/>
          <text x={left - 7} y={yAt(tick * step) + 4} textAnchor="end">{number.format(tick * step)}</text>
        </g>)}
        {labels.map(index => <text x={xAt(index)} y={bottom + 19} textAnchor="middle" key={index}>
          {bucketLabel(dates[index], bucket)}
        </text>)}
        {selected && <line className="chat-chart-cursor" x1={xAt(dates.indexOf(selected))} x2={xAt(dates.indexOf(selected))}
          y1={top} y2={bottom}/>}
        {lines.map(({ label, plotted }, index) => plotted.length === 1
          ? <circle key={label} cx={xAt(offset)} cy={yAt(plotted[0])} r={4} fill={colors[index]}/>
          : plotted.length > 1 && <polyline key={label} fill="none" stroke={colors[index]}
            strokeWidth={2.15} strokeLinejoin="round" strokeDasharray={rolling ? undefined : '6 4'}
            points={plotted.map((value, i) => `${xAt(i + offset)},${yAt(value)}`).join(' ')}/>)}
        {[...marks].map(([day, events]) => <circle className="chat-chart-event" key={day} cx={xAt(dates.indexOf(day))}
          cy={13} r={5} role="button" tabIndex={0} aria-label={events.map(bookmark => bookmark.title).join(', ')}
          onFocus={event => {
            if (event.currentTarget.matches(':focus-visible')) setKeyboardPoint(dates.indexOf(day))
          }}
          onClick={() => openMark(day, events)}
          onKeyDown={event => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              openMark(day, events)
            }
          }}>
          <title>{events.map(bookmark => bookmark.title).join(', ')}</title>
        </circle>)}
      </svg>
    </div>
    <div className="chat-chart-legend">
      {lines.map(({ label, plotted, total }, index) => {
        const value = point === undefined ? total : plotted[point - offset]
        const formatter = point !== undefined && rolling ? rollingNumber : number
        return <span key={label}>
          <i style={{ backgroundColor: colors[index] }}/>{label}
          <strong>{value === undefined ? '–' : formatter.format(value)}</strong>
        </span>
      })}
    </div>
    <div className="chat-chart-detail">
      {(openEvents || selected) && eventDay && <small>{bucket === 'week' ? `Week of ${eventDay}` : bucketLabel(eventDay, bucket)}</small>}
      {point !== undefined && rolling && <small>{averageLabel}</small>}
      {point === undefined && !openEvents && lines.length > 0 && <small>Selected Range Totals</small>}
      {rolling && dates.length < rollingPeriods && <small>Choose a range with at least {rollingPeriods} grouped periods.</small>}
      {eventDay && marks.get(eventDay)?.map(bookmark =>
        <button key={bookmark.id} className="chat-link" onClick={() => onOpen(bookmark.message_id)}>{bookmark.title}</button>,
      )}
    </div>
  </div>
}
