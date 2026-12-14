import { useId, useLayoutEffect, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { useMobile, type RemoteActions } from './Mobile'

const fonts = ['System', 'Inter', 'DM Sans', 'Manrope', 'Source Sans 3', 'Oswald', 'Roboto Slab', 'Comic Sans']
const fontKey = 'ray-font'

function savedFont() {
  try {
    const saved = localStorage.getItem(fontKey)
    if (saved && fonts.includes(saved)) return saved
  } catch { /* Storage may be disabled. */ }
  return fonts[0]
}

// Keep either popover attached to its trigger while the header scrolls or resizes.
function useMenu() {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    if (!open) return
    function position() {
      const box = trigger.current!.getBoundingClientRect()
      const menu = panel.current!
      if (box.bottom <= 0) return menu.hidePopover()
      menu.style.right = Math.max(10, innerWidth - box.right) + 'px'
      menu.style.top = box.bottom + 6 + 'px'
      menu.style.maxHeight = Math.max(100, innerHeight - box.bottom - 18) + 'px'
    }
    position()
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position)
    return () => {
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position)
    }
  }, [open])
  return {
    button: {ref:trigger, popoverTarget:id, 'aria-controls':id, 'aria-expanded':open},
    menu: {id, ref:panel, popover:'auto' as const},
    open, setOpen,
    close() {
      panel.current?.hidePopover()
      trigger.current?.focus({preventScroll:true})
    },
  }
}

export function FontMenu() {
  const { button, menu, open, setOpen, close } = useMenu()
  const [choice, setChoice] = useState(savedFont)
  const [preview, setPreview] = useState('')
  useLayoutEffect(() => {
    document.documentElement.dataset.font = preview || choice
  }, [preview, choice])
  useLayoutEffect(() => {
    if (!open) return setPreview('')
    const selected = menu.ref.current?.querySelector<HTMLButtonElement>('[aria-checked=true]')
    selected?.focus({preventScroll:true})
    selected?.scrollIntoView({block:'nearest'})
  }, [open, menu.ref])

  function navigate(e: KeyboardEvent<HTMLDivElement>) {
    const rows = [...e.currentTarget.querySelectorAll('button')]
    const i = rows.indexOf(document.activeElement as HTMLButtonElement)
    const next: Record<string,number> = {
      ArrowDown:(i+1)%rows.length, ArrowUp:(i+rows.length-1)%rows.length, Home:0, End:rows.length-1
    }
    if (e.key === 'Escape') { e.preventDefault(); close() }
    else if (Object.hasOwn(next, e.key)) { e.preventDefault(); rows[next[e.key]].focus() }
    else if (e.key.length === 1 && e.key.trim()) {
      const ordered = [...rows.slice(i+1), ...rows.slice(0,i+1)]
      ordered.find(row => row.innerText.toLowerCase().startsWith(e.key.toLowerCase()))?.focus()
    }
  }
  return <>
    <button {...button} className="toolbar-icon font-trigger" title="Fonts" aria-label="Fonts" aria-haspopup="menu"
      onKeyDown={e=>{
        if (e.key==='ArrowUp' || e.key==='ArrowDown') { e.preventDefault(); menu.ref.current?.showPopover() }
      }}>Aa</button>
    <div {...menu} className="header-menu font-menu" role="menu" aria-label="Fonts"
      onToggle={e=>setOpen(e.currentTarget.matches(':popover-open'))}
      onPointerLeave={()=>setPreview('')} onKeyDown={navigate}>
      {fonts.map(font=><button key={font} role="menuitemradio" aria-checked={choice===font}
        tabIndex={choice===font ? 0 : -1} data-font={font}
        onPointerEnter={e=>{
          if (e.pointerType!=='touch' && matchMedia('(hover: hover) and (pointer: fine)').matches) setPreview(font)
        }}
        onFocus={e=>{if (e.currentTarget.matches(':focus-visible')) setPreview(font)}}
        onClick={()=>{
          try { localStorage.setItem(fontKey,font) } catch { /* Keep the choice for this session. */ }
          setChoice(font)
          setPreview('')
          close()
        }}>{font}{choice===font && <span aria-hidden="true">✓</span>}</button>)}
    </div>
  </>
}

function PasswordForm({change}: {change:RemoteActions['password']}) {
  const [message,setMessage] = useState('')
  const [busy,setBusy] = useState(false)
  return <details onToggle={e=>{if (!e.currentTarget.open) {
    e.currentTarget.querySelector('form')?.reset()
    setMessage('')
  }}}>
    <summary>CHANGE PASSWORD</summary>
    <form onSubmit={async e=>{
      e.preventDefault()
      const form = e.currentTarget
      const fields = new FormData(form)
      if (fields.get('new')!==fields.get('repeat')) return setMessage('Passwords do not match.')
      setBusy(true)
      setMessage('Saving…')
      const ok = await change(String(fields.get('new')))
      if (ok) form.reset()
      setBusy(false)
      setMessage(ok ? 'Password updated.' : 'Could not change password. Sign in again and retry.')
    }}>
      <input name="new" aria-label="New Password" placeholder="New Password" type="password" minLength={3} required autoComplete="new-password"/>
      <input name="repeat" aria-label="Repeat Password" placeholder="Repeat Password" type="password" required autoComplete="new-password"/>
      <button disabled={busy}>SAVE PASSWORD</button>
      {message && <span role="status">{message}</span>}
    </form>
  </details>
}

export function Settings({remote, teams, preferred, save}:{
  remote?:RemoteActions; teams:{key:string; name:string}[]; preferred:string; save:(key:string)=>void
}) {
  const { button, menu, open, setOpen } = useMenu()
  const mobile = useMobile()
  return <>
    <button {...button} className="toolbar-icon" title="Settings" aria-label="Settings" aria-haspopup="dialog">
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
        <path d="M10 2h4l.65 2.5 2 .98 2.45-.82 2 3.46-1.85 1.8v4.16l1.85 1.8-2 3.46-2.45-.82-2 .98L14 22h-4l-.65-2.5-2-.98-2.45.82-2-3.46 1.85-1.8V9.92L2.9 8.12l2-3.46 2.45.82 2-.98Z"/>
        <circle cx="12" cy="12" r="3.5"/>
      </svg>
    </button>
    <div {...menu} className="header-menu settings-menu" role="dialog" aria-label="Settings"
      onToggle={e=>setOpen(e.currentTarget.matches(':popover-open'))}>
      {open && <>
        <label>DEFAULT TEAM
          <select value={preferred} disabled={!teams.length} onChange={e=>save(e.target.value)}>
            <option value="">League Default</option>
            {teams.map(team=><option key={team.key} value={team.key}>{team.name}</option>)}
          </select>
        </label>
        {remote && <PasswordForm change={remote.password}/>}
        {mobile && <details>
          <summary>INSTALL ON HOME SCREEN</summary>
          <p>In your browser, tap share/settings and choose "Add to Home Screen" to use the application as a phone app.</p>
        </details>}
        {remote && <button className="sign-out" onClick={remote.logout}>SIGN OUT</button>}
      </>}
    </div>
  </>
}
