import { Picker, useMobile, Sheet, Strip } from './Mobile'
import { useEffect, useRef, useState } from 'react'
import { DataTable, fmt } from './components'
import { productionColumns } from './playerColumns'
import type { Column } from './components'
import type { Dashboard, Player } from './types'

function Headshot({ player, lazy = false }: { player: Player; lazy?: boolean }) {
  const [fallback, setFallback] = useState(false)
  return <img src={fallback ? player.image_fallback || player.image : player.image} alt="" loading={lazy ? 'lazy' : 'eager'} onError={() => setFallback(true)}/>
}

export function PlayerCard({ player, close }: { player: Player; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const dialog = ref.current; if (dialog && !dialog.open) dialog.showModal() }, [])
  return <dialog ref={ref} onClose={close} onClick={e => { if (e.target === e.currentTarget) close() }} aria-labelledby="player-name">
    <button className="close-button" onClick={close} aria-label="Close Player Card">×</button>
    <div className="player-identity">{player.image && <Headshot key={player.image} player={player}/>}<div><small>{player.nhl_team} · {player.positions.join(' / ')}</small><h2 id="player-name">{player.name}</h2>{player.status && <p>{player.status}</p>}</div></div>
    <div className="player-summary"><span>Season Fantasy Points</span><strong>{fmt(player.points)}</strong></div>
    <div className="empty">UNDER CONSTRUCTION</div>
  </dialog>
}

export function PlayerSearch({ query, change }: { query: string; change: (value: string) => void }) {
  return <div className="player-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/></svg><input aria-label="Search by Player" type="search" value={query} onChange={e => change(e.target.value)} placeholder="SEARCH BY PLAYER"/></div>
}

const statusCode = (p: Player) => {
  if (p.status_code) return p.status_code.toUpperCase()
  const value = p.status.toLowerCase()
  if (!value) return ''
  if (value.includes('reserve+') || value.includes('reserve plus')) return 'IR+'
  if (value.includes('reserve')) return 'IR'
  if (value.includes('not active') || value === 'na') return 'NA'
  if (value.includes('day-to-day')) return 'DTD'
  if (value === 'out') return 'O'
  if (value.includes('suspend')) return 'SUSP'
  return p.status.toUpperCase().slice(0, 4)
}

export default function Players({ data, query, open, loadRecent, busy }: { data: Dashboard; query: string; open: (p: Player) => void; loadRecent: (days: number) => void; busy: boolean }) {
  const mobile = useMobile()
  const [period, setPeriod] = useState('season')
  const [position, setPosition] = useState('all')
  const [nhl, setNhl] = useState('all')
  const [roster, setRoster] = useState('all')
  const [status, setStatus] = useState('all')
  const requested = useRef(new Set<string>())
  const recent = period === 'season' ? undefined : data.recent[period]
  useEffect(() => {
    if (import.meta.env.MODE === 'hosted' || period === 'season' || (recent?.complete && recent?.stats && data.players.every(p => p.key in recent.stats!)) || busy || !data.players_loaded) return
    const key = `${data.updated_at}:${period}:${new Date().toDateString()}`
    if (requested.current.has(key)) return
    requested.current.add(key)
    loadRecent(Number(period))
  }, [period, recent, busy, data.players_loaded, data.updated_at, loadRecent])
  const teams = new Map(data.teams.map(t => [t.key, t]))
  const owner = (p: Player) => data.roster_owners?.[p.key]
  const ownerName = (p: Player) => teams.get(owner(p) ?? '')?.name ?? (data.rosters_loaded ? 'Free Agent' : 'Loading…')
  const points = (p: Player) => period === 'season' ? p.points : recent?.points[p.key] ?? null
  const stats = (p: Player) => period === 'season' ? p.stats : recent?.stats?.[p.key] ?? {}
  // Competition ranks share ties across the whole period, regardless of filters.
  const ordered = data.players.filter(p=>points(p)!=null).sort((a,b)=>points(b)!-points(a)!)
  const ranks = new Map<string,number>()
  const counts = new Map<string,number>()
  for (const p of ordered) {
    for (const scope of ['all',p.group]) {
      const key = scope+':'+points(p)
      const n = (counts.get(scope) ?? 0)+1
      counts.set(scope,n)
      if (!ranks.has(key)) ranks.set(key,n)
    }
  }
  const rank = (p:Player,positionOnly=false)=>ranks.get((positionOnly?p.group:'all')+':'+points(p)) ?? null
  const pool = data.players.filter(p => (position === 'all' || (position === 'F' ? p.positions.some(pos => ['C', 'LW', 'RW', 'F'].includes(pos)) : p.group === position || p.positions.includes(position))) &&
    (nhl === 'all' || p.nhl_team === nhl) && (roster === 'all' || owner(p) === roster) &&
    (status === 'all' || (data.rosters_loaded && (status === 'rostered' ? Boolean(owner(p)) : !owner(p)))) &&
    p.name.toLowerCase().includes(query.toLowerCase().trim()))
  const columns: Column<Player>[] = [
    { key: 'rank', label: 'Rank', value: p => rank(p) },
    { key: 'posrank', label: 'Pos Rank', title: 'Fantasy-points rank within F, D or G over the selected period, across the loaded pool', value: p => rank(p, true), render: p => rank(p, true) == null ? '-' : `${p.group}${rank(p, true)}` },
    { key: 'name', label: 'Player', value: p => p.name, render: p => <button className="text-button player-table-name" title={p.name} aria-label={p.name} onClick={() => open(p)}><span className="player-name-text">{p.name}</span>{p.status && <span className="player-status" title={p.status}>{statusCode(p)}</span>}</button> },
    { key: 'nhl', label: 'NHL', value: p => p.nhl_team },
    { key: 'position', label: 'Pos', value: p => p.positions.join('/') },
    { key: 'owner', label: 'Fantasy Roster', value: ownerName, render: p => <><span className="player-roster-name" title={ownerName(p)}>{ownerName(p)}</span><small>{teams.get(owner(p) ?? '')?.manager}</small></> },
    ...productionColumns(data,points,stats),
  ]
  const [filtersOpen,showFilters] = useState(false)
  const activeCount = [position,roster,nhl,status].filter(v=>v!=='all').length
  const filters = <div className="filter-selectors"><label>Fantasy Roster<Picker aria-label="Fantasy Roster" value={roster} onChange={e => { setRoster(e.target.value); if (e.target.value !== 'all') setStatus('rostered') }}><option value="all">All Rosters</option>{data.teams.map(t => <option key={t.key} value={t.key}>{t.manager} · {t.name}</option>)}</Picker></label>
        <label>NHL Team<Picker aria-label="NHL Team" value={nhl} onChange={e => setNhl(e.target.value)}><option value="all">All NHL Teams</option>{[...new Set(data.players.map(p => p.nhl_team))].filter(Boolean).sort().map(team => <option key={team}>{team}</option>)}</Picker></label>
        <label>Position<Picker aria-label="Position" value={position} onChange={e => setPosition(e.target.value)}>{[['all', 'All Positions'], ['F', 'Forwards'], ['D', 'Defense'], ['G', 'Goalies'], ['C', 'Center'], ['LW', 'Left Wing'], ['RW', 'Right Wing']].map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Picker></label>
        <label>Status<Picker aria-label="Status" value={status} onChange={e => { setStatus(e.target.value); if (e.target.value === 'unrostered') setRoster('all') }}><option value="all">All Players</option><option value="rostered">Rostered</option><option value="unrostered">Unrostered</option></Picker></label>
        <button className="reset-filters" onClick={() => { setPosition('all'); setNhl('all'); setRoster('all'); setStatus('all'); setPeriod('season') }}>Reset Filters</button>
      </div>
  return <div className="player-explorer">
    <section className="player-filters" aria-label="Player Filters">
      <div className="filter-period"><div className="pills" aria-label="Points Period">{['season', '7', '14', '30'].map(n => <button key={n} aria-pressed={period === n} onClick={() => setPeriod(n)}>{n === 'season' ? 'SEASON' : mobile ? n+'D' : `LAST ${n} DAYS`}</button>)}</div>
        <small className="period-coverage" title={period === 'season' ? 'Loaded pool: season leaders, drafted players and players in completed transactions; not every eligible NHL player.' : recent ? `${recent.start} through ${recent.end}. All columns use this period. Coverage includes the full loaded player list; unavailable values are not zero.` : 'The selected period loads automatically within the shared request budget.'}>{period === 'season' ? `${pool.length} Players` : recent ? `${pool.filter(p => points(p) != null).length}/${pool.length} Players Covered${recent.paused ? ' · Paused at Local Request Limit' : recent.complete === false ? ' · Partial' : ''}` : busy ? 'Loading…' : 'Not Loaded'}</small>
      </div>
      {mobile ? <div className="quick-filters">
        <Strip label="Position" options={['All','F','D','G']} value={position==='all'?'All':position} change={v=>setPosition(v==='All'?'all':v)}/>
        <button className="filter-open" onClick={()=>showFilters(true)}>Filters{activeCount ? ' · '+activeCount : ''}</button>
        {filtersOpen && <Sheet title="Player filters" close={()=>showFilters(false)}>{filters}<button className="apply" onClick={()=>showFilters(false)}>Show {pool.length} players</button></Sheet>}
      </div> : filters}
    {period !== 'season' && recent?.complete === false && <div className="recent-import-state" role="status"><span>{recent.paused ? 'Import paused at the local daily request limit. Saved progress is retained; unavailable stats show -.' : 'Some player dates are still unavailable. Saved results are retained.'}</span>{import.meta.env.MODE !== 'hosted' && <button disabled={busy} onClick={() => loadRecent(Number(period))}>{busy ? 'Loading…' : 'Resume Import'}</button>}</div>}
    </section>
    <section className="panel player-table-panel"><DataTable key={period} rows={pool} columns={columns} rowKey={p => p.key} initialSort="points" initialDesc scrollRows={12} caption="Player Statistics"/>
      {!data.players_loaded && <p role="status">Loading Players…</p>}
    </section>
  </div>
}
