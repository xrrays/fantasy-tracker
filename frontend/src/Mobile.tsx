import { Children, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ReactElement, ReactNode } from 'react'
import { createPortal } from 'react-dom'

const narrow = matchMedia('(max-width: 850px)')
function subscribe(fn: () => void) {
  narrow.addEventListener('change', fn)
  return () => narrow.removeEventListener('change', fn)
}
export function useMobile() {
  return useSyncExternalStore(subscribe, () => narrow.matches)
}

export function Sheet({title, close, children}: {title:string; close:()=>void; children:ReactNode}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    el.querySelector<HTMLElement>('[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
    return () => el.close()
  }, [])
  return createPortal(<dialog ref={ref} className="sheet" aria-label={title}
    onCancel={close} onClick={e=>{if(e.target===e.currentTarget) close()}}>
    <div><header><h2>{title}</h2><button aria-label="Close" onClick={close}>×</button></header>
    {children}</div>
  </dialog>, document.body)
}

export function Picker({value, children, disabled, onChange, 'aria-label':label}: {
  value:string|number; children:ReactNode; disabled?:boolean; onChange:(event:{target:{value:string}})=>void; 'aria-label': string
}) {
  const [open,setOpen] = useState(false)
  const mobile = useMobile()
  const options = Children.toArray(children) as ReactElement<{value?:string|number; children:ReactNode}>[]
  const key = (o:typeof options[number]) => String(o.props.value ?? o.props.children)
  const selected = options.find(o=>key(o)===String(value)) ?? options[0]
  if (!mobile) return <select aria-label={label} disabled={disabled} value={value} onChange={onChange}>{children}</select>
  return <><button type="button" className="picker" disabled={disabled} aria-haspopup="dialog" aria-expanded={open}
    aria-label={label + ': ' + (selected ? Children.toArray(selected.props.children).join('') : '')}
    onClick={()=>setOpen(true)}><span>{selected?.props.children}</span></button>
    {open && <Sheet title={label} close={()=>setOpen(false)}>
      {options.map(o=><button type="button" className="choice" key={key(o)} aria-pressed={o===selected}
        onClick={e=>{e.stopPropagation();setOpen(false);onChange({target:{value:key(o)}})}}>{o.props.children}</button>)}
    </Sheet>}</>
}

export function Strip({options, value, change, label}: {options:string[]; value:string; change:(v:string)=>void; label:string}) {
  return <div className="strip" role="group" aria-label={label}>{options.map(v=>
    <button key={v} aria-pressed={v===value} onClick={e=>{change(v);e.currentTarget.scrollIntoView({block:'nearest',inline:'nearest'})}}>{v}</button>)}</div>
}

export type RemoteActions = {checking:boolean; logout:()=>void; refresh:()=>void; password:(value:string)=>Promise<boolean>; account:string}
