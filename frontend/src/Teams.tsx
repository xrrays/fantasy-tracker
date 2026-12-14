import { useState } from 'react'
import { Sheet, useMobile } from './Mobile'
import { DataTable, fmt } from './components'
import type { Column } from './components'
import type { Dashboard, Team } from './types'

export default function Teams({ preferred, teams, rate, select }: {
  preferred?:string; teams: Team[]; rate?: NonNullable<Dashboard['credited']>['standings_rate']; select: (key: string) => void
}) {
  const mobile = useMobile()
  const [detail,setDetail] = useState<Team>()
  const pointsPerGame = (team: Team) => rate?.points_per_game[team.key] ?? null
  const columns: Column<Team>[] = [
    { key: 'rank', label: 'Rank', value: t => t.rank },
    { key: 'team', label: 'Team', value: t => t.name, render: t => <button className="text-button" title={t.name} onClick={() => select(t.key)}>{t.name}</button> },
    { key:'record', label:'W-L-T', value:t=>t.wins,render:t=>[t.wins,t.losses,t.ties].join('-') },
    { key: 'manager', label: 'Manager', value: t => t.manager, render:t=>!mobile ? t.manager : <button className="text-button" title={t.name} onClick={()=>setDetail(t)}>{t.manager}</button> },
    { key: 'wins', label: 'W', value: t => t.wins }, { key: 'losses', label: 'L', value: t => t.losses }, { key: 'ties', label: 'T', value: t => t.ties },
    { key: 'pct', label: 'Win %', value: t => t.win_pct, render: t => t.win_pct == null ? '-' : `${fmt(t.win_pct * 100, 1)}%` },
    { key: 'pf', label: 'PF', value: t => t.pf, render: t => fmt(t.pf) },
    { key: 'pa', label: 'PA', value: t => t.pa, render: t => fmt(t.pa) },
    { key: 'total', label: 'PF + PA', value: t => t.pf == null || t.pa == null ? null : t.pf + t.pa, render: t => fmt(t.pf == null || t.pa == null ? null : t.pf + t.pa) },
    { key: 'diff', label: 'Diff', value: t => t.pf == null || t.pa == null ? null : t.pf - t.pa, render: t => fmt(t.pf == null || t.pa == null ? null : t.pf - t.pa) },
    { key: 'avg', label: 'Avg PF', title: 'Average points for across complete regular-season weeks', value: t => t.average, render: t => fmt(t.average) },
    { key: 'schedule', label: 'Avg PA', title: 'Average opponent score across complete regular-season weeks', value: t => t.schedule_strength, render: t => fmt(t.schedule_strength) },
    { key: 'margin', label: 'Avg Margin', value: t => t.margin, render: t => fmt(t.margin) },
    { key: 'fp-per-game', label: 'FP/GP', title: rate && Object.keys(rate.points_per_game).length
        ? `Credited fantasy points per NHL game played in the starting lineup, from season start through ${rate.through}. All teams use the same dates.`
        : 'Fantasy points per NHL game played in the starting lineup. Requires complete credited lineup data from season start.',
      value: pointsPerGame, render: t => fmt(pointsPerGame(t)) },
    { key: 'expected', label: 'xWins', title: 'Expected wins: sum of weekly all-play win shares; ties count as half a win. Complete regular-season weeks only.', value: t => t.expected_wins, render: t => fmt(t.expected_wins) },
    { key: 'moves', label: 'Moves', value: t => t.moves }, { key: 'trades', label: 'Trades', value: t => t.trades },
  ]
  return <section className="panel standings-panel"><DataTable highlight={preferred} rows={teams} columns={columns} rowKey={t => t.key} caption="League Standings"/>
    {mobile && detail && <Sheet title={detail.name} close={()=>setDetail(undefined)}>
      <button className="apply" onClick={()=>{setDetail(undefined);select(detail.key)}}>View matchup</button>
      <dl className="team-details">{columns.filter(c=>!['team','wins','losses','ties'].includes(c.key)).map(c=>
        <div key={c.key}><dt>{c.label}</dt><dd>{c.key==='manager'?detail.manager:c.render?c.render(detail):c.value(detail)??'-'}</dd></div>)}</dl>
    </Sheet>}
  </section>
}
