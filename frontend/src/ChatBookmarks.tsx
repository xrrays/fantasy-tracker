import { useLayoutEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { chatApi, fetchArchive } from './chatArchive'
import ChatJump from './ChatJump'

export interface ChatBookmark {
  id: number
  title: string
  summary: string
  message_id: number
  first_day: string
  last_day: string
  event_day: string
}

export interface BookmarkAnchor {
  id: number
  day: string
  label: string
}

export const archiveDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Edmonton', year: 'numeric', month: '2-digit', day: '2-digit',
})

export function BookmarkEditor({ anchor, bookmark, days, onSaved, onCancel }: {
  anchor?: BookmarkAnchor
  bookmark?: ChatBookmark
  days: string[]
  onSaved: (bookmark: ChatBookmark) => void
  onCancel: () => void
}) {
  const [first, setFirst] = useState(anchor?.day ?? bookmark?.first_day ?? '')
  const [last, setLast] = useState(anchor?.day ?? bookmark?.last_day ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const titleField = useRef<HTMLInputElement>(null)

  useLayoutEffect(() => { titleField.current?.focus() }, [])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setSaving(true)
    setError('')
    try {
      const path = bookmark ? `/bookmarks/${bookmark.id}/edit` : '/bookmarks'
      const existingAnchor = bookmark && first <= bookmark.event_day && bookmark.event_day <= last
        ? bookmark.message_id : undefined
      const saved = await fetchArchive<ChatBookmark>(`${chatApi}${path}`, undefined, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: fields.get('title'), summary: fields.get('summary'),
          first_day: first, last_day: last, message_id: anchor?.id ?? existingAnchor,
        }),
      })
      onSaved(saved)
    } catch (reason) {
      setError((reason as Error).message)
      setSaving(false)
    }
  }

  return <form className="chat-bookmark-form" onSubmit={save}>
    {anchor && <small>Jump to {anchor.label}</small>}
    <label>Title<input name="title" ref={titleField} defaultValue={bookmark?.title} maxLength={100} required/></label>
    <label>Summary<textarea name="summary" defaultValue={bookmark?.summary} rows={3} maxLength={1000} required/></label>
    <div className="chat-stats-controls">
      <label>From<input type="date" required min={days[0]} max={anchor?.day || last || days.at(-1)}
        value={first} onChange={event => {
          const value = event.target.value
          setFirst(value)
          if (!last || last < value) setLast(value)
        }}/></label>
      <label>Through<input type="date" required min={anchor?.day || first || days[0]} max={days.at(-1)}
        value={last} onChange={event => setLast(event.target.value)}/></label>
    </div>
    {error && <small role="alert">{error}</small>}
    <div className="chat-stats-controls">
      <button className="chat-clear" disabled={saving}>{saving ? 'Saving…' : 'Save Bookmark'}</button>
      <button type="button" className="chat-link" onClick={onCancel} disabled={saving}>Cancel</button>
    </div>
  </form>
}

export default function ChatBookmarks({ bookmarks, status, editor, onNew, onOpen, onEdit, onDeleted }: {
  bookmarks: ChatBookmark[]
  status?: string
  editor: React.ReactNode
  onNew: () => void
  onOpen: (id: number) => void
  onEdit: (bookmark: ChatBookmark) => void
  onDeleted: (id: number) => void
}) {
  const [deleting, setDeleting] = useState<number>()
  const [confirming, setConfirming] = useState<number>()
  const [error, setError] = useState('')
  const confirmCancel = useRef<HTMLButtonElement>(null)
  const deleteTrigger = useRef<HTMLButtonElement>(null)
  const newBookmark = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    if (confirming !== undefined) confirmCancel.current?.focus()
  }, [confirming])

  function cancelDelete() {
    setConfirming(undefined)
    deleteTrigger.current?.focus()
  }

  async function remove(id: number) {
    setDeleting(id)
    setError('')
    try {
      await fetchArchive(`${chatApi}/bookmarks/${id}/delete`, undefined, { method: 'POST' })
      onDeleted(id)
      setConfirming(undefined)
      requestAnimationFrame(() => newBookmark.current?.focus())
    } catch (reason) {
      setError((reason as Error).message)
    } finally {
      setDeleting(undefined)
    }
  }

  return <section className="panel chat-card" aria-labelledby="chat-bookmarks-heading">
    <header className="panel-heading">
      <h2 id="chat-bookmarks-heading">Bookmarks</h2>
      {!editor && <button ref={newBookmark} className="chat-link" disabled={deleting !== undefined} onClick={() => {
        setConfirming(undefined)
        onNew()
      }}>New Bookmark</button>}
    </header>
    {editor}
    {error && <p className="chat-notice" role="alert">{error}</p>}
    {status && <p className="chat-notice" role="status">{status}</p>}
    {!status && !editor && bookmarks.length === 0 && <p className="chat-notice">Save a message or a date range to start.</p>}
    <div className="chat-bookmarks-list">
      {bookmarks.map(bookmark => <article key={bookmark.id} className="chat-bookmark">
        <details>
          <summary><strong>{bookmark.title}</strong><small>{bookmark.first_day === bookmark.last_day
            ? bookmark.first_day : `${bookmark.first_day} to ${bookmark.last_day}`}</small></summary>
          <p>{bookmark.summary}</p>
        </details>
        <div className="chat-bookmark-actions">
          <ChatJump open={() => onOpen(bookmark.message_id)}/>
          <button type="button" className="chat-icon chat-jump" title="Edit Bookmark" aria-label="Edit Bookmark"
            disabled={deleting !== undefined} onClick={() => {
              setConfirming(undefined)
              onEdit(bookmark)
            }}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 16 11-11a2.1 2.1 0 0 1 3 0l1 1a2.1 2.1 0 0 1 0 3L8 20H4zm9-9 4 4"/></svg>
          </button>
          <button type="button" className="chat-icon chat-jump" title="Delete Bookmark" aria-label="Delete Bookmark"
            aria-expanded={confirming === bookmark.id} disabled={deleting !== undefined || Boolean(editor)}
            onClick={event => {
              if (confirming === bookmark.id) {
                cancelDelete()
              } else {
                deleteTrigger.current = event.currentTarget
                setError('')
                setConfirming(bookmark.id)
              }
            }}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16m-2 0-1 13H7L6 7m3 0V4h6v3m-5 4v5m4-5v5"/></svg>
          </button>
          {confirming === bookmark.id && !editor && <div className="chat-bookmark-confirm" role="group"
            aria-label={`Delete ${bookmark.title}?`} onKeyDown={event => {
              if (event.key === 'Escape' && deleting === undefined) cancelDelete()
            }}>
            <button ref={confirmCancel} className="chat-icon" type="button" aria-label="Cancel" title="Cancel"
              disabled={deleting !== undefined} onClick={cancelDelete}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
            </button>
            <button className="chat-icon chat-bookmark-confirm-delete" type="button" aria-label="Confirm Delete"
              title="Confirm Delete" disabled={deleting !== undefined} onClick={() => void remove(bookmark.id)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>
            </button>
          </div>}
        </div>
      </article>)}
    </div>
  </section>
}
