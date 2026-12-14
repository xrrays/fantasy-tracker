import { Strip, useMobile } from './Mobile'
import { useState } from 'react'
import type { ReactNode } from 'react'

export const fmt = (n: number | null | undefined, digits = 2) => n == null ? '-' : n.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })
export const signed = (n: number | null | undefined) => n == null ? '-' : `${n > 0 ? '+' : ''}${fmt(n)}`
export type Column<T> = { key: string; label: string; title?: string; value: (row: T) => string | number | null; render?: (row: T) => ReactNode }

export function DataTable<T>({ rows, columns: source, highlight, rowKey, initialSort, initialDesc = false, caption, scrollRows, allRows = false }: {
  highlight?:string; rows: T[]; columns: Column<T>[]; rowKey: (row: T) => string; initialSort?: string; initialDesc?: boolean; caption: string; scrollRows?: number; allRows?: boolean
}) {
  const mobile = useMobile()
  const [group,setGroup] = useState('Overview')
  const [limit,setLimit] = useState(25)
  const has = (key:string)=>source.some(c=>c.key===key)
  const groups:Record<string,string> = has('record') ? {
    Overview:'rank manager record total pct', Scoring:'manager pf pa diff', Advanced:'manager expected fp-per-game margin', Manager:'manager moves trades'
  } : has('posrank') ? {
    Overview:'rank name points pergame', Skaters:'name G A SOG HIT BLK', Goalies:'name W SV GA SHO', Details:'name owner draft posrank'
  } : has('pick') ? {Overview:'player pick points value', Teams:'player team current'}
    : has('source') ? {Overview:'player manager points', History:'player date source'}
    : has('average') ? {Overview:'team average F-fp D-fp G-fp', Ranks:'team F-rank D-rank G-rank'}
    : {Overview:'team points F-points D-points G-points', Stats:'team total-G total-A total-SOG total-SV total-W'}
  const compact = mobile && group!=='Full'
  const columns = compact ? groups[group].split(' ').flatMap(k=>source.filter(c=>c.key===k || (c.key.startsWith('stat-') && c.label===k))) : source.filter(c=>c.key!=='record')
  const short:Record<string,string> = {rank:'#',total:'PF+PA',points:'FP',pergame:'FP/GP',manager:'Manager',team:'Team',average:'Avg',margin:'Margin',pct:'W%',posrank:'Pos',draft:'Pick',owner:'Roster',current:'Now'}
  for (const pos of ['F','D','G']) for (const suffix of ['fp','rank','points']) short[pos+'-'+suffix]=pos
  const header = (c:Column<T>)=> compact ? short[c.key] ?? (c.key.startsWith('total-') ? c.key.slice(6) : c.label) : c.label
  const [sort, setSort] = useState({ key: initialSort ?? source[0].key, asc: !initialDesc })
  const [page, setPage] = useState(0)
  const column = source.find(c => c.key === sort.key) ?? columns[0]
  const sorted = [...rows].sort((a, b) => {
    const av = column.value(a), bv = column.value(b)
    if (av == null) return bv == null ? 0 : 1
    if (bv == null) return -1
    const result = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv))
    return result * (sort.asc ? 1 : -1)
  })
  const pageCount = scrollRows || allRows ? 1 : Math.max(1, Math.ceil(sorted.length / 25))
  const current = Math.min(page, pageCount - 1)
  const visible = mobile ? sorted.slice(0,limit) : scrollRows || allRows ? sorted : sorted.slice(current * 25, (current + 1) * 25)
  return <div className={compact?'compact-grid':'all-stats'}>
    {mobile && <Strip label="Statistics" value={group} options={[...Object.keys(groups),'Full']} change={v=>{setGroup(v);setLimit(25)}}/>}
    <div className={`table-wrap${scrollRows ? ' table-scroll' : ''}`} style={scrollRows ? { maxHeight: `var(--table-max-height, ${38 + scrollRows * 52}px)` } : undefined} tabIndex={scrollRows ? 0 : undefined} role={scrollRows ? 'region' : undefined} aria-label={scrollRows ? caption : undefined}><table><caption className={scrollRows || allRows ? 'sr-only' : undefined}>{caption}</caption><thead><tr>{columns.map(c => <th key={c.key} data-column={c.key}
    aria-sort={sort.key === c.key ? sort.asc ? 'ascending' : 'descending' : 'none'}><button title={c.title} onClick={() => { setSort({ key: c.key, asc: sort.key === c.key ? !sort.asc : true }); setPage(0); setLimit(25) }}>
      {header(c).toUpperCase()}<span aria-hidden="true">{sort.key === c.key ? sort.asc ? ' ↑' : ' ↓' : compact ? '' : ' ↕'}</span></button></th>)}</tr></thead>
    <tbody>{visible.map(row => <tr key={rowKey(row)} className={highlight===rowKey(row)?'my-team':undefined}>{columns.map(c => <td key={c.key} data-column={c.key}>{c.render ? c.render(row) : columnText(c.value(row))}{compact && c.key==='name' && <small>{source.filter(x=>['nhl','posrank'].includes(x.key)).map(x=>x.render?x.render(row):x.value(row)).join(' · ')}</small>}</td>)}</tr>)}</tbody></table>
    {!rows.length && <p className="empty">NO MATCHING RESULTS IN THE LOADED DATA.</p>}</div>{mobile && limit<sorted.length && <button className="more-rows" onClick={()=>setLimit(limit+25)}>Load more · {limit} of {sorted.length}</button>}{!mobile && pageCount > 1 && <div className="table-pagination"><button disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</button><span>{current * 25 + 1}–{Math.min((current + 1) * 25, sorted.length)} of {sorted.length}</span><button disabled={current === pageCount - 1} onClick={() => setPage(current + 1)}>Next</button></div>}</div>
}
const columnText = (value: string | number | null) => value ?? '-'

export function Panel({ title, children, className = '', aside }: { title: string; children: ReactNode; className?: string; aside?: ReactNode }) {
  return <section className={`panel ${className}`}><div className="panel-heading"><h2>{title}</h2>{aside}</div>{children}</section>
}

export function Notice({ children }: { children: ReactNode }) { return <p className="notice">{children}</p> }
