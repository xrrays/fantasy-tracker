import { useEffect, useState } from 'react'
import { createClient } from '@supabase/supabase-js'
import App from './App'
import type { Snapshot } from './types'

// Persist only the Supabase session, never the entered password.
let remember = false
const authStorage = {
  getItem(key: string) {
    return sessionStorage.getItem(key) ?? localStorage.getItem(key)
  },
  setItem(key: string, value: string) {
    const persist = remember || localStorage.getItem(key) !== null
    const target = persist ? localStorage : sessionStorage
    target.setItem(key, value)
    const other = persist ? sessionStorage : localStorage
    other.removeItem(key)
  },
  removeItem(key: string) {
    sessionStorage.removeItem(key)
    localStorage.removeItem(key)
  },
}

const client = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY, {
  auth: { detectSessionInUrl: false, storage: authStorage, storageKey: "ray-auth" },
})

type Published = Snapshot & {publishedAt: string}
async function readSnapshot(previous?:Published): Promise<Published> {
  // Recheck membership on each request, keeping the decoded data in memory only.
  if (previous?.publishedAt) {
    const result = await client.from('league_snapshot').select('published_at').single()
    if (result.error || !result.data) throw new Error('Unavailable')
    if (result.data.published_at === previous.publishedAt) return previous
  }
  const {data, error} = await client.from('league_snapshot').select('payload,published_at').single()
  if (error || !data) throw new Error('Unavailable')
  const bytes = Uint8Array.from(atob(data.payload), c => c.charCodeAt(0))
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  const league = await new Response(stream).json()
  if (!league?.teams?.length) throw new Error('Invalid snapshot')
  return { publishedAt:data.published_at, data: league, running: false, error: null, message: '', requests: 0, budget: 0 }
}

export default function Hosted() {
  const [user, setUser] = useState<string | null>(null)
  const [snapshot, setSnapshot] = useState<Published>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [checking,setChecking] = useState(false)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const {data} = client.auth.onAuthStateChange((event, session) => {
      if (!session || event === 'SIGNED_OUT') setSnapshot(undefined)
      setUser(session?.user.id ?? null)
    })
    return () => data.subscription.unsubscribe()
  }, [])
  useEffect(() => {
    if (!user) return
    let active = true
    setError('')
    setChecking(true)
    readSnapshot(snapshot).then(value => { if (active) setSnapshot(value) }).catch(() => {
      if (active) { setSnapshot(undefined); setError('NO DASHBOARD AVAILABLE FOR THIS ACCOUNT.') }
    }).finally(()=>{ if (active) setChecking(false) })
    return () => { active = false }
  }, [user, revision])
  const refresh = () => setRevision(v => v + 1)
  useEffect(()=>{
    if (!user) return
    let hiddenAt = Date.now()
    const onVisibility = () => {
      if(document.hidden) hiddenAt = Date.now()
      else if(Date.now()-hiddenAt > 300000) setRevision(v=>v+1)
    }
    document.addEventListener('visibilitychange',onVisibility)
    return ()=>document.removeEventListener('visibilitychange',onVisibility)
  },[user])
  const logout = async () => {
    setSnapshot(undefined)
    setUser(null)
    setError('')
    try {
      await client.auth.signOut({ scope: 'local' })
    } finally {
      authStorage.removeItem('ray-auth')
      location.reload()
    }
  }
  if (user && snapshot) return <App remote={{snapshot, refresh, logout, checking, account:user,
    password:async password=>{
      try {return !(await client.auth.updateUser({password})).error} catch {return false}
    }}}/>
  return <main className="sign-in" style={{maxWidth:420,margin:'14vh auto',padding:16}}>
    <section className="panel" style={{padding:30}}>
      <h1 className="brand-name">RAY<span style={{color:'#f58220'}}>.</span></h1>
      <p>Fantasy Hockey League</p>
      {user ? <>{!error && <p>Loading dashboard…</p>}
        {error && <button onClick={refresh}>RETRY</button>} <button onClick={logout}>SIGN OUT</button></> :
      <form style={{display:'grid',gap:14,marginTop:28}} onSubmit={async e => {
        e.preventDefault()
        const fields = new FormData(e.currentTarget)
        const name = String(fields.get('username')).trim().toLowerCase()
        remember = fields.has('remember')
        setBusy(true)
        setError('')
        try {
          const result = await client.auth.signInWithPassword({
            email: name + '@rayfantasy.invalid', password: String(fields.get('password')),
          })
          if (result.error) setError('Sign-in failed. Check your username and password.')
        } catch { setError('Could not reach the sign-in service.') }
        finally { setBusy(false) }
      }}>
        <label htmlFor="username">USERNAME</label>
        <input id="username" name="username" autoComplete="username" required pattern="[a-zA-Z0-9_]+" style={{padding:12}}/>
        <label htmlFor="password">PASSWORD</label>
        <input id="password" name="password" type="password" required autoComplete="current-password" style={{padding:12}}/>
        <label style={{display:'flex',alignItems:'center',gap:9,fontSize:13,fontWeight:600,cursor:'pointer'}}>
          <input type="checkbox" name="remember" disabled={busy}
            style={{accentColor:'var(--accent)',width:17,height:17,minHeight:0,margin:0}}/>
          STAY SIGNED IN
        </label>
        <button disabled={busy} style={{background:'#f58220',color:'#171819',padding:12,fontWeight:700}}>SIGN IN</button>
      </form>}
      {error && <p role="alert">{error}</p>}
    </section>
  </main>
}
