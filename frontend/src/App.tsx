import { FontMenu, Settings } from './Preferences'
import { Picker, type RemoteActions, useMobile } from './Mobile'
import { useEffect, useState, useRef } from 'react'
import Home from './Home'
import Rosters, { RosterSelector } from './Rosters'
import Teams from './Teams'
import Managers, { ManagerSelector } from './Managers'
import Players, { PlayerCard, PlayerSearch } from './Players'
import Editorial from './Editorial'
import { lazy, Suspense } from 'react'
const hosted = import.meta.env.MODE === 'hosted'
const GroupChat = hosted ? null : lazy(() => import('./GroupChat'))
import type { Player, Snapshot } from './types'

const pages = ['Home', 'Standings', 'Rosters', 'Transactions', 'Players', 'History', 'Editorial', ...(hosted ? [] : ['Group Chat'])]
const pageSlug = (page: string) => page.toLowerCase().replace(' ', '-')
function currentPage() {
  const slug = window.location.hash.slice(2).toLowerCase()
  const aliases: Record<string, string> = { columns: 'editorial', teams: 'standings', managers: 'transactions' }
  return pages.find(p => pageSlug(p) === (aliases[slug] ?? slug)) ?? 'Home'
}
const initial: Snapshot = { data: null, running: false, message: 'Connecting to the local backend…', error: null, requests: 0, budget: 240 }
export default function App({remote}: {remote?: RemoteActions & {snapshot: Snapshot}}) {
  const [page, setPage] = useState(currentPage)
  const isChat = !hosted && page === 'Group Chat'
  const [local, setSnapshot] = useState<Snapshot>(initial)
  const snapshot = remote?.snapshot ?? local
  const mobile = useMobile()
  const teamKey = 'ray-team-' + (remote?.account ?? 'local')
  const [preferred,setPreferred] = useState(()=>localStorage.getItem(teamKey) ?? '')
  const [selected, setSelected] = useState(preferred)
  const positions = useRef<Record<string,number>>({})
  const [visited,setVisited] = useState(()=>new Set([page]))
  useEffect(()=>{
    const handle = () => {
      positions.current[page] = window.scrollY
      const next = currentPage()
      setVisited(old=>new Set(old).add(next))
      setPage(next)
      setPlayer(null)
      requestAnimationFrame(()=>window.scrollTo(0,positions.current[next] ?? 0))
    }
    window.addEventListener('hashchange',handle)
    return ()=>window.removeEventListener('hashchange',handle)
  },[page])
  useEffect(() => {
    if (mobile) document.querySelector('.dock [aria-current]')?.scrollIntoView({block:'nearest', inline:'nearest'})
  }, [page, mobile])
  const [week, setWeek] = useState<number | null>(null)
  const [player, setPlayer] = useState<Player | null>(null)
  const [connectionError, setConnectionError] = useState('')
  const [retry, setRetry] = useState(0)
  const [cooldown, setCooldown] = useState(false)
  const [playerQuery, setPlayerQuery] = useState('')
  const [manager, setManager] = useState('all')
  const [rosterSelection,setRosterSelection]=useState(preferred || 'all')
  useEffect(() => { document.title = `${page.toUpperCase()} · RAY` }, [page])
  useEffect(() => {
    if (hosted || isChat) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout>
    async function read(first = false) {
      try {
        const response = await fetch('/api/v1/dashboard', { signal: AbortSignal.timeout(12000) })
        if (!response.ok) throw new Error('Backend unavailable')
        let result: Snapshot = await response.json()
        if (cancelled) return
        if (first && !result.data && !result.running && !result.error) {
          const start = await fetch('/api/v1/refresh', { method: 'POST' })
          if (!start.ok) throw new Error('Refresh unavailable')
          result = await start.json()
        }
        if (!cancelled) { setSnapshot(result); setConnectionError(''); timer = setTimeout(() => read(), result.running ? 2000 : 15000) }
      } catch { if (!cancelled) { setConnectionError('The local data server is unavailable. Run npm run dev from frontend to start both servers.'); timer = setTimeout(() => read(), 15000) } }
    }
    void read(true)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [isChat, retry])
  const data = snapshot.data
  const activeTeam = data?.teams.find(t => t.key === selected)?.key ?? data?.teams.find(t => t.key === data.favorite_team_key)?.key ?? data?.teams[0]?.key ?? ''
  const currentWeek = week != null && data?.matchups.some(m => m.week === week) ? week : data?.league.week ?? 1
  async function request(path: string) {
    if (hosted) {
      if (path === '/api/v1/refresh') remote?.refresh()
      return
    }
    try {
      const response = await fetch(path, { method: 'POST', signal: AbortSignal.timeout(12000) })
      if (!response.ok) throw new Error('Request failed')
      setSnapshot(await response.json()); setConnectionError(''); setRetry(v => v + 1)
      if (path.endsWith('/refresh')) { setCooldown(true); setTimeout(() => setCooldown(false), 60000) }
    } catch { setConnectionError('Could not start the data request. Check that the local backend is running.') }
  }
  const selectTeam = (key: string) => { positions.current.Home=0; setSelected(key); window.location.hash = '/home' }
  return <div className="app-shell"><a className="skip-link" href="#main-content" onClick={e => { e.preventDefault(); document.getElementById('main-content')?.focus() }}>Skip to Content</a>
    <header className="site-header"><a className="brand" href="#/home" aria-label="RAY Home"><span className="brand-name">RAY<span className="brand-dot">.</span></span><span className="brand-description">Fantasy Hockey League</span></a>
      <nav className={mobile ? 'dock' : 'navigation'} aria-label="Main Navigation">{pages.map(p => <a key={p} href={`#/${pageSlug(p)}`} aria-current={p === page ? 'page' : undefined}>{p.toUpperCase()}</a>)}</nav>
      <div className="header-actions">{!isChat && <>{data && <small className="fetched-time">{remote?.checking ? 'Checking…' : <>Updated <time dateTime={data.updated_at}>{new Date(data.updated_at).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</time></>}</small>}
      {remote ? <button className="reload-icon" disabled={remote.checking} aria-label="Check for a newer snapshot" title="Check for a newer snapshot" onClick={remote.refresh}>↻</button> : <button className="refresh-button" title={snapshot.running&&snapshot.progress_percent!=null?'Estimated overall progress from completed fetch stages and batches':undefined} disabled={snapshot.running || cooldown} onClick={() => void request('/api/v1/refresh')}>{snapshot.running ? snapshot.progress_percent==null?'FETCHING…':`FETCHING ${Math.min(99,Math.max(0,Math.floor(snapshot.progress_percent)))}%` : cooldown ? 'REFRESHED' : '↻ REFRESH'}</button>}</>}
        <FontMenu/>
        <Settings remote={remote} teams={data?.teams ?? []} preferred={preferred} save={key=>{
          localStorage.setItem(teamKey,key)
          setPreferred(key)
          setSelected(key)
          setRosterSelection(key || 'all')
        }}/>
      </div>
    </header>
    <main className={`page page-${pageSlug(page)}`} id="main-content" tabIndex={-1}><h1 className="sr-only">{page.toUpperCase()}</h1>
      {isChat && GroupChat && <Suspense fallback={null}><GroupChat/></Suspense>}
      <div hidden={isChat}><div className="page-toolbar">{page === 'Players' && <PlayerSearch query={playerQuery} change={setPlayerQuery}/>}<div className="home-selectors" hidden={page !== 'Home'}><label className="team-selector">SELECT A TEAM<Picker aria-label="Selected Team" value={activeTeam} onChange={e => setSelected(e.target.value)} disabled={!data}>{data ? data.teams.map(t => <option key={t.key} value={t.key}>{t.name}</option>) : <option>LOADING TEAMS…</option>}</Picker></label>{data && <Picker aria-label="Matchup Week" value={currentWeek} onChange={e => setWeek(Number(e.target.value))}>{[...new Set(data.matchups.map(m => m.week))].sort((a, b) => a - b).map(w => <option key={w} value={w}>Week {w}</option>)}</Picker>}</div>{data && page === 'Rosters' && <RosterSelector data={data} selected={rosterSelection} change={setRosterSelection}/>}
      {data && page === 'Transactions' && <ManagerSelector data={data} manager={manager} change={setManager}/>}<div className="context-controls">{data && <>{data.preview && <span className="tag">Synthetic Preview</span>}<span className="season-label">{data.league.season}–{String(Number(data.league.season) + 1).slice(-2)}</span></>}</div></div>
      {(snapshot.running || snapshot.error || connectionError) && <div className={`status-banner ${snapshot.error || connectionError ? 'error' : ''}`} role="status">{connectionError || snapshot.error || snapshot.message}{(snapshot.error || connectionError) && data && ' Showing last available data.'}</div>}
      {page === 'History' && <section className="panel empty">UNDER CONSTRUCTION</section>}
      {page !== 'History' && !data ? <div className="panel initial-state"><span className="loading-mark">R</span><h2>{connectionError || snapshot.error ? 'League Data Unavailable' : 'Loading Your League'}</h2><p>{connectionError || snapshot.error || snapshot.message}</p><small>One shared fetch, paced at two seconds per request. The first load can take a minute or two.</small><button onClick={() => void request('/api/v1/refresh')} disabled={snapshot.running}>Retry Connection</button></div> : data && <>
        {visited.has('Home') && <div hidden={page !== 'Home'}><Home choose={key=>{setSelected(key);window.scrollTo(0,0)}} data={data} selected={activeTeam} week={currentWeek}/></div>}
        {visited.has('Standings') && <div hidden={page !== 'Standings'}><Teams preferred={preferred} teams={data.teams} rate={data.credited?.standings_rate} select={selectTeam}/></div>}
        {visited.has('Rosters') && <div hidden={page !== 'Rosters'}><Rosters data={data} selected={rosterSelection} change={setRosterSelection} open={setPlayer} busy={snapshot.running} loadCredited={()=>void request('/api/v1/credited/refresh')}/></div>}
        {visited.has('Transactions') && <div hidden={page !== 'Transactions'}><Managers data={data} manager={manager} open={setPlayer} busy={snapshot.running}/></div>}
        {visited.has('Players') && <div hidden={page !== 'Players'}><Players data={data} query={playerQuery} open={setPlayer} busy={snapshot.running} loadRecent={days => void request(`/api/v1/recent/${days}`)}/></div>}
        {visited.has('Editorial') && <div hidden={page !== 'Editorial'}><Editorial data={data}/></div>}
      </>}
      {player && data && <PlayerCard key={player.key} player={player} close={() => setPlayer(null)}/>}
      </div>
    </main><footer className="yahoo-credit"><a href="https://hockey.fantasysports.yahoo.com/" target="_blank" rel="noreferrer">FANTASY DATA PROVIDED BY YAHOO FANTASY</a></footer>
  </div>
}
