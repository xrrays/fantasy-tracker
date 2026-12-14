import { useRef, useState } from 'react'
import ChatActivityChart, { dateStamp } from './ChatActivityChart'
import type { Bucket, CountRow } from './ChatActivityChart'
import type { ChatBookmark } from './ChatBookmarks'
import ChatJump from './ChatJump'
import { chatApi, useArchive } from './chatArchive'
import './chatInsights.css'

type Metric = [label: string, count: number]
interface Statistics {
  messages: number
  active_days: number
  participants: number
  voice_notes: number
  photos?: number | null
  videos?: number | null
  busiest_day: Metric | null
  busiest_month: Metric | null
  busiest_year: Metric | null
  reactions: Metric[]
  reaction_count: number
  most_reacted: { id: number; day: string; sender: string; excerpt: string; count: number; media?: string[] }[]
  top_senders: Metric[]
  top_givers: Metric[]
  top_receivers: Metric[]
  messages_per_active_day?: Metric[]
  reactions_per_message?: Metric[]
  reaction_balance?: Metric[]
  leaderboard_min_messages?: number
}

const tabs = ['Chat Trends', 'Search Term', 'Statistics'] as const
type StatsTab = typeof tabs[number]
const count = new Intl.NumberFormat('en-CA')
const rate = new Intl.NumberFormat('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const signed = new Intl.NumberFormat('en-CA', { signDisplay: 'exceptZero' })
const formatted = (value: number) => count.format(value)
const dayLabel = new Intl.DateTimeFormat('en-CA', { dateStyle: 'long', timeZone: 'UTC' })
const monthLabel = new Intl.DateTimeFormat('en-CA', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const fullRange = { first: '', last: '' }
const maxTerms = 4
const leaderboardRows = 15

function LeaderTable({ title, values, description, numberFormat = count }: {
  title: string
  values: Metric[]
  description?: string
  numberFormat?: Intl.NumberFormat
}) {
  const [lowestFirst, setLowestFirst] = useState(false)
  const rows = lowestFirst ? values.slice(-leaderboardRows).reverse() : values.slice(0, leaderboardRows)
  const sortLabel = lowestFirst ? 'Show Highest First' : 'Show Lowest First'

  return <div className="chat-stats-table-frame"><table className="chat-stats-table chat-leader-table">
    <caption title={description}>
      {title}{description && <small className="sr-only"> {description}</small>}
      <button type="button" className="chat-icon chat-leader-sort" title={sortLabel}
        aria-label={`${title}: ${sortLabel}`} onClick={() => setLowestFirst(value => !value)}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d={lowestFirst ? 'M12 19V5m-5 5 5-5 5 5' : 'M12 5v14m-5-5 5 5 5-5'}/>
        </svg>
      </button>
    </caption>
    <tbody>{rows.map(([name, total], index) =>
      <tr key={index}><th scope="row" title={name}>{name}</th><td>{numberFormat.format(total)}</td></tr>,
    )}</tbody>
  </table></div>
}

function StatisticsTable({ days, onOpen }: { days: string[]; onOpen: (id: number) => void }) {
  const result = useArchive<Statistics>(`${chatApi}/statistics`)
  const stats = result?.data
  if (!stats) return <p className="chat-notice" role="status">{result?.error ?? 'Calculating archive statistics…'}</p>
  const calendarDays = days.length ? (dateStamp(days[days.length - 1]) - dateStamp(days[0])) / 86_400_000 + 1 : 0
  const metrics = [
    ['Messages', formatted(stats.messages)],
    ['Active Days', formatted(stats.active_days)],
    ['Unique Senders', formatted(stats.participants)],
    ['Average Messages per Day', calendarDays ? formatted(Math.round(stats.messages / calendarDays)) : 'Unavailable'],
    ['Voice Notes', formatted(stats.voice_notes)],
    ['Photos', stats.photos == null ? '-' : formatted(stats.photos)],
    ['Videos', stats.videos == null ? '-' : formatted(stats.videos)],
    ['Reactions Given', formatted(stats.reaction_count)],
  ]
  const busiest = [
    ['Busiest Day', stats.busiest_day, (value: string) => dayLabel.format(dateStamp(value))],
    ['Busiest Month', stats.busiest_month, (value: string) => monthLabel.format(dateStamp(`${value}-01`))],
    ['Busiest Year', stats.busiest_year, (value: string) => value],
  ] as const
  for (const [label, value, format] of busiest) {
    metrics.push([label, value ? `${format(value[0])} (${formatted(value[1])} Messages)` : 'Unavailable'])
  }
  const minimum = stats.leaderboard_min_messages
  return <div className="chat-statistics" tabIndex={0} aria-label="Archive Statistics">
    <div className="chat-stats-overview">
      <div className="chat-stats-table-frame"><table className="chat-stats-table chat-archive-records">
        <caption>Archive Records</caption>
        <tbody>{metrics.map(([label, value]) => <tr key={label}><th scope="row">{label}</th><td>{value}</td></tr>)}</tbody>
      </table></div>
      <div className="chat-stats-table-frame"><table className="chat-stats-table chat-reacted-messages">
        <caption>Most Reacted-To Messages</caption>
        <tbody>{stats.most_reacted.map(reacted => <tr key={reacted.id}>
          <th scope="row">
            <strong>{reacted.sender}</strong> · <small>{dayLabel.format(dateStamp(reacted.day))}</small>
            <small className="chat-stat-excerpt" title={reacted.excerpt || undefined}>
              {reacted.excerpt || reacted.media?.join(' · ') || 'Content Unavailable'}
            </small>
          </th>
          <td>{formatted(reacted.count)}<span className="sr-only"> Reactions</span></td>
          <td><ChatJump open={() => onOpen(reacted.id)}/></td>
        </tr>)}</tbody>
      </table></div>
    </div>
    {minimum != null && <p className="chat-leader-eligibility">MIN {formatted(minimum)} MESSAGES</p>}
    <div className="chat-stats-leaders chat-stats-message-leaders">
      <LeaderTable title="Most Messages" values={stats.top_senders}/>
      {stats.messages_per_active_day && <LeaderTable title="Messages per Active Day" values={stats.messages_per_active_day}
        description="Average on days each sender posted." numberFormat={rate}/>}
      {stats.reactions_per_message && <LeaderTable title="Reactions per Message" values={stats.reactions_per_message}
        description="All emoji reactions received divided by messages sent." numberFormat={rate}/>}
    </div>
    <div className="chat-stats-leaders">
      <LeaderTable title="Most Reactions Given" values={stats.top_givers}/>
      <LeaderTable title="Most Reactions Received" values={stats.top_receivers}/>
      {stats.reaction_balance && <LeaderTable title="Reaction Plus/Minus" values={stats.reaction_balance}
        description="Reactions received minus reactions given." numberFormat={signed}/>}
      <LeaderTable title="Most-Used Reactions" values={stats.reactions}/>
    </div>
  </div>
}

export default function ChatStats({ days, senders, bookmarks, onOpen }: {
  days: string[]
  senders: { value: string; label: string }[]
  bookmarks: ChatBookmark[]
  onOpen: (id: number) => void
}) {
  const [tab, setTab] = useState<StatsTab>('Chat Trends')
  const [mode, setMode] = useState<'activity' | 'people'>('activity')
  const [people, setPeople] = useState<string[] | null>(null)
  const [range, setRange] = useState(fullRange)
  const [preset, setPreset] = useState('all')
  const [bucket, setBucket] = useState<Bucket>('month')
  const [rolling, setRolling] = useState(true)
  const [termInput, setTermInput] = useState('')
  const [terms, setTerms] = useState<string[]>([])
  const [armedTerm, setArmedTerm] = useState(false)
  const termField = useRef<HTMLInputElement>(null)
  const choices = senders.filter(sender => sender.value !== '__other__')
  const selected = people ?? choices.slice(0, 3).map(sender => sender.value)
  const earliest = days[0]
  const latest = days[days.length - 1]
  const years = [...new Set(days.map(day => day.slice(0, 4)))]
  const isYear = years.includes(preset)
  const yearStart = `${preset}-01-01`
  const yearEnd = `${preset}-12-31`
  const first = isYear && yearStart > earliest ? yearStart : range.first || earliest
  const last = isYear && yearEnd < latest ? yearEnd : range.last || latest
  const invalid = !first || !last || first > last || first < earliest || last > latest
  const params = new URLSearchParams()
  if (!invalid) {
    params.set('first', first)
    params.set('last', last)
  }
  if (mode === 'people' && tab === 'Chat Trends') {
    selected.forEach(person => params.append('people', person))
  }
  const activity = useArchive<CountRow[]>(
    !invalid && tab === 'Chat Trends' && (mode === 'activity' || selected.length)
      ? `${chatApi}/activity?${params}` : null,
  )
  terms.forEach(term => params.append('terms', term))
  const search = useArchive<CountRow[]>(
    !invalid && tab === 'Search Term' && terms.length ? `${chatApi}/term-comparison?${params}` : null,
  )
  const rows = tab === 'Search Term' ? search?.data ?? [] : activity?.data
  const status = (tab === 'Search Term' ? search : activity)?.error

  function clearFilters() {
    setRange(fullRange)
    setPreset('all')
    setBucket('month')
    setRolling(true)
    if (tab === 'Search Term') {
      setTerms([])
      setTermInput('')
      setArmedTerm(false)
    } else {
      setMode('activity')
      setPeople(null)
    }
  }

  return <section className="panel chat-insight-card chat-stats-card" aria-labelledby="chat-stats-heading">
    <header className="panel-heading"><h2 id="chat-stats-heading">Chat Stats</h2></header>
    <div className="chat-card-tabs navigation" role="group" aria-label="Chat statistics views">
      {tabs.map(name => <button key={name} type="button" aria-pressed={tab === name} onClick={() => {
        if (name === tab) return
        setTab(name)
        setRange(fullRange)
        setPreset('all')
        setBucket('month')
        if (name === 'Search Term') {
          setTerms([])
          setTermInput('')
          setArmedTerm(false)
        }
      }}>{name}</button>)}
    </div>
    {tab === 'Statistics' ? <StatisticsTable days={days} onOpen={onOpen}/> : <>
      <div className="chat-stats-controls chat-stats-filter-row">
        {tab === 'Search Term' && <form className="chat-term-search" onSubmit={event => {
          event.preventDefault()
          const term = termInput.trim()
          if (!term || terms.length >= maxTerms) return
          if (!terms.some(value => value.toLowerCase() === term.toLowerCase())) setTerms([...terms, term])
          setTermInput('')
          setArmedTerm(false)
        }}>
          <div className="chat-term-field">
            <label htmlFor="chat-term-input">Search Terms</label>
            <div className="chat-term-chips">
              {terms.map((term, index) => <span className={`chat-term-chip${armedTerm && index === terms.length - 1 ? ' is-armed' : ''}`} key={term}>{term}
                <button type="button" aria-label={`Remove ${term}`} onClick={() => {
                  setTerms(terms.filter(value => value !== term))
                  setArmedTerm(false)
                  requestAnimationFrame(() => termField.current?.focus())
                }}>×</button>
              </span>)}
              <input id="chat-term-input" ref={termField} type="search" value={termInput} maxLength={160}
                placeholder={terms.length >= maxTerms ? 'Four terms added' : 'Enter a word or phrase'}
                readOnly={terms.length >= maxTerms} onBlur={() => setArmedTerm(false)}
                onChange={event => { setTermInput(event.target.value); setArmedTerm(false) }}
                onKeyDown={event => {
                  if (event.key === 'Backspace' && !termInput && terms.length) {
                    event.preventDefault()
                    if (event.repeat) return
                    if (armedTerm) setTerms(previous => previous.slice(0, -1))
                    setArmedTerm(!armedTerm)
                  } else if (armedTerm) {
                    setArmedTerm(false)
                  }
                }}/>
            </div>
          </div>
          <button type="submit" disabled={!termInput.trim() || terms.length >= maxTerms}>Add Term</button>
        </form>}
        {tab === 'Chat Trends' && <label>View<select value={mode} onChange={event =>
          setMode(event.target.value === 'people' ? 'people' : 'activity')
        }><option value="activity">Overall Activity</option><option value="people">Per Person</option></select></label>}
        <label>Time Range<select value={preset} onChange={event => {
          const value = event.target.value
          setRange(value === 'custom' ? { first, last } : fullRange)
          setPreset(value)
        }} disabled={!days.length}>
          {years.map(year => <option key={year} value={year}>{year}</option>)}
          <option value="custom">Custom</option><option value="all">Full Archive</option>
        </select></label>
        {preset === 'custom' && <>
          <label>From<input type="date" value={first ?? ''} min={earliest} max={latest}
            onChange={event => setRange(previous => ({ ...previous, first: event.target.value }))}/></label>
          <label>Through<input type="date" value={last ?? ''} min={earliest} max={latest}
            onChange={event => setRange(previous => ({ ...previous, last: event.target.value }))}/></label>
        </>}
        <label>Group By<select value={bucket} onChange={event => setBucket(event.target.value as Bucket)}>
          <option value="day">Day</option><option value="week">Week</option><option value="month">Month</option><option value="year">Year</option>
        </select></label>
        {tab === 'Chat Trends' && mode === 'people' && <details className="chat-people">
          <summary>People ({selected.length})</summary>
          <div className="chat-people-options">
            <button className="chat-link chat-unselect-people" type="button" disabled={!selected.length}
              onClick={() => setPeople([])}>Unselect All</button>
            {choices.map(person => <label key={person.value}>
              <input type="checkbox" checked={selected.includes(person.value)} disabled={selected.length >= 8 && !selected.includes(person.value)}
                onChange={event => setPeople(event.target.checked ? [...selected, person.value] : selected.filter(id => id !== person.value))}/>
              {person.label}
            </label>)}
          </div>
        </details>}
        <label className="chat-rolling-toggle" title="Plot the trailing average of four grouped periods">
          <input type="checkbox" checked={rolling} onChange={event => setRolling(event.target.checked)}/>
          Rolling Average
        </label>
        <button className="chat-clear" type="button" onClick={clearFilters}>CLEAR FILTERS</button>
      </div>
      {!days.length ? <p className="chat-notice">Archive dates are unavailable.</p>
        : invalid ? <p className="chat-notice" role="status">Choose a valid range within the archive.</p>
          : tab === 'Chat Trends' && mode === 'people' && !selected.length ? <p className="chat-notice">Choose up to eight people.</p>
              : !rows ? <p className="chat-notice" role="status">{status ?? 'Loading message counts…'}</p>
                : <>
                  {tab === 'Search Term' && terms.length > 0 && !search?.data &&
                    <small className="chat-term-count" role="status">{status ?? 'Loading message counts.'}</small>}
                  <ChatActivityChart key={`${tab}:${bucket}:${params}`} rows={rows}
                    series={tab === 'Search Term' && search?.data ? terms : undefined}
                    showEmpty={tab === 'Search Term'} first={first} last={last} bucket={bucket} rolling={rolling}
                    bookmarks={tab === 'Search Term' && !terms.length ? [] : bookmarks} onOpen={onOpen}/>
                </>}
    </>}
  </section>
}
