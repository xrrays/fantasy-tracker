import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import ChatDatePicker, { type DateParts } from './ChatDatePicker'
import { chatApi as api, fetchArchive, useArchive } from './chatArchive'
import ChatBookmarks, { archiveDay, BookmarkEditor } from './ChatBookmarks'
import type { BookmarkAnchor, ChatBookmark } from './ChatBookmarks'
import ChatStats from './ChatStats'
import ChatJump from './ChatJump'
import './groupChat.css'

const audioBatch = 8
const visualBatch = 9
const mediaTabs = ['Audio', 'Photo', 'Video'] as const
const emptyDate: DateParts = { year: '', month: '', day_of_month: '' }
const zone = 'America/Edmonton'
const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: zone, weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
})
const noteDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: zone, year: 'numeric', month: 'short', day: 'numeric',
})
const timeFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: zone, hour: 'numeric', minute: '2-digit',
})

interface RouletteItem {
  id: number
  message_id: number
  sender: string
  timestamp_ms: number
}

interface Message {
  id: number
  timestamp_ms: number
  sender: string
  body: string
  attachments: string[]
  reactions: [string, string[] | number][]
  voice_notes: { id: number; playable: boolean }[]
  photos?: { id: number; available: boolean }[]
  videos?: { id: number; available: boolean }[]
}

interface MessagePage {
  messages: Message[]
  has_older: boolean
  has_newer: boolean
}

interface ArchiveSummary {
  message_count: number
  senders: { value: string; label: string }[]
  days: string[]
}

type Cursor = { direction: 'before' | 'after'; id: number }
function pageUrl(filters: string, cursor?: Cursor) {
  const params = new URLSearchParams(filters)
  if (cursor) params.set(cursor.direction, String(cursor.id))
  return `${api}/messages?${params}`
}

function highlighted(value: string, query: string) {
  if (!query) return value
  const words = query.match(/[\p{L}\p{N}]+/gu)
  const pattern = words
    ? `(?<![\\p{L}\\p{N}])(?:${words.sort((first, second) => second.length - first.length).join('|')})`
    : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return value.split(new RegExp(`(${pattern})`, 'giu')).map((part, index) =>
    index % 2 ? <mark key={index}>{part}</mark> : part,
  )
}

function AudioPlayer({ id, sender }: { id: number; sender: string }) {
  const [failed, setFailed] = useState(false)
  return failed
    ? <small className="chat-audio-error" role="status">This voice note could not be played.</small>
    : <audio
      aria-label={`Voice note from ${sender}`} controls preload="none"
      src={`${api}/voice-notes/${id}/audio`} onError={() => setFailed(true)}
    />
}

function ChatVisual({ id, sender, kind }: { id: number; sender: string; kind: 'Photo' | 'Video' }) {
  const [failed, setFailed] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const viewer = useRef<HTMLDialogElement>(null)
  const tile = useRef<HTMLButtonElement>(null)
  const [preview, setPreview] = useState(false)
  const video = kind === 'Video'
  const src = `${api}/${video ? 'videos' : 'photos'}/${id}`
  const label = `${kind} from ${sender}`

  useEffect(() => {
    const element = tile.current
    if (!video || !element) return
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setPreview(true)
        observer.disconnect()
      }
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [video])

  useLayoutEffect(() => {
    if (expanded && viewer.current && !viewer.current.open) viewer.current.showModal()
  }, [expanded])

  return failed
    ? <small className="chat-attachments">{kind} unavailable</small>
    : <>
      <button ref={tile} className={`chat-photo${video ? ' chat-video-tile' : ''}`} type="button"
        aria-haspopup="dialog" onClick={() => setExpanded(true)} aria-label={`${video ? 'Play' : 'Enlarge'} ${label}`}>
        {video
          ? <>{preview && <video aria-hidden="true" muted playsInline preload="metadata" src={`${src}#t=0.1`}
            onError={event => { event.currentTarget.hidden = true }}/>}
          <svg viewBox="0 0 36 36" width="36" height="36" aria-hidden="true">
            <circle cx="18" cy="18" r="16" fill="none" stroke="currentColor"/><path d="m15 11 11 7-11 7z" fill="currentColor"/>
          </svg></>
          : <img alt={label} src={src} loading="lazy" decoding="async" onError={() => setFailed(true)}/>}
      </button>
      {expanded && <dialog ref={viewer} className="chat-photo-viewer" aria-label={label}
        onClose={() => setExpanded(false)} onClick={event => {
          if (event.target === event.currentTarget) event.currentTarget.close()
        }}>
        <button className="chat-photo-close" type="button" aria-label={`Close ${kind.toLowerCase()}`} onClick={() => viewer.current?.close()}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="m4 4 8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
          </svg>
        </button>
        {video
          ? <VideoPlayer src={src} label={label}/>
          : <img alt={label} src={src}/>}
      </dialog>}
    </>
}

function VideoPlayer({ src, label }: { src: string; label: string }) {
  const [failed, setFailed] = useState(false)
  return failed
    ? <p className="chat-video-error" role="status">This video could not be played.</p>
    : <video aria-label={label} src={src} controls playsInline autoPlay onError={() => setFailed(true)}/>
}

function Transcript({ url, filters = '', query, anchor, startAtTop, filtered, newestFirst, onContext, onBookmark }: {
  url: string
  filters?: string
  query: string
  anchor?: number
  startAtTop?: boolean
  filtered?: boolean
  newestFirst?: boolean
  onContext?: (id: number) => void
  onBookmark: (message: Message) => void
}) {
  const viewport = useRef<HTMLDivElement>(null)
  const selected = useRef<HTMLElement>(null)
  const request = useRef<AbortController | null>(null)
  const scrollHeight = useRef<number | null>(null)
  const [more, setMore] = useState<MessagePage>()
  const [loading, setLoading] = useState(false)
  const [pageError, setPageError] = useState('')
  const result = useArchive<MessagePage>(url)
  const page = more ?? result?.data

  useEffect(() => () => request.current?.abort(), [])

  async function load(cursor: Cursor) {
    if (request.current || !page) return
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    setPageError('')
    try {
      const next = await fetchArchive<MessagePage>(pageUrl(filters, cursor), controller.signal)
      if (controller.signal.aborted) return
      if ((cursor.direction === 'before') !== Boolean(newestFirst)) {
        scrollHeight.current = viewport.current?.scrollHeight ?? null
      }
      if (cursor.direction === 'before') {
        setMore({ ...page, messages: [...next.messages, ...page.messages], has_older: next.has_older })
      } else {
        setMore({ ...page, messages: [...page.messages, ...next.messages], has_newer: next.has_newer })
      }
    } catch (error) {
      if (!controller.signal.aborted) setPageError((error as Error).message)
    } finally {
      request.current = null
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  useLayoutEffect(() => {
    const element = viewport.current
    if (!element || !page) return
    if (more) {
      if (scrollHeight.current !== null) {
        element.scrollTop += element.scrollHeight - scrollHeight.current
        scrollHeight.current = null
      }
    } else if (selected.current) {
      element.scrollTop = selected.current.getBoundingClientRect().top
        - element.getBoundingClientRect().top - element.clientHeight / 3
      selected.current.focus({ preventScroll: true })
    } else {
      element.scrollTop = startAtTop ? 0 : element.scrollHeight
    }
  }, [page, more, startAtTop])

  const messages = newestFirst ? page?.messages.slice().reverse() : page?.messages
  return <>
    <div className="chat-transcript" ref={viewport} tabIndex={0} aria-label="Messages">
      {!page && <p className="chat-notice" role="status">{result?.error ?? 'Loading messages…'}</p>}
      {page?.messages.length === 0 && <p className="chat-notice" role="status">No messages match these filters.</p>}
      {messages?.map((message, index) => {
        const previous = messages[index - 1]
        const day = dayFormat.format(message.timestamp_ms)
        const newDay = !previous || dayFormat.format(previous.timestamp_ms) !== day
        const photos = message.photos ?? []
        const videos = message.videos ?? []
        const noContent = !message.body.trim() && !message.attachments.length
          && !message.voice_notes.length && !photos.length && !videos.length
        const newSender = noContent || newDay || previous?.sender !== message.sender
          || Math.abs(message.timestamp_ms - previous.timestamp_ms) > 300_000
        const active = message.id === anchor
        const attachments = message.attachments.filter(kind =>
          !(kind === 'Photo' && photos.length) && !(kind === 'Video' && videos.length),
        )
        return <Fragment key={message.id}>
          {newDay && <h3 className="chat-day">{day}</h3>}
          <article className={`chat-message has-jump${newSender ? ' new-sender' : ''}${active ? ' selected-message' : ''}`}
            ref={active ? selected : undefined} tabIndex={active ? -1 : undefined}
            aria-label={`${message.sender}, ${timeFormat.format(message.timestamp_ms)}`}>
            <time dateTime={new Date(message.timestamp_ms).toISOString()}>{timeFormat.format(message.timestamp_ms)}</time>
            <div className="chat-message-body">
              {newSender && <strong>{highlighted(message.sender, query)}</strong>}
              {message.body && <div className="chat-text">{highlighted(message.body, query)}</div>}
              {attachments.length > 0 && <small className="chat-attachments">{attachments.join(' · ')}</small>}
              {(photos.length > 0 || videos.length > 0) && <div className="chat-photos">
                {(['Photo', 'Video'] as const).flatMap(kind => (kind === 'Photo' ? photos : videos).map(item =>
                  item.available
                    ? <ChatVisual key={`${kind}-${item.id}`} id={item.id} sender={message.sender} kind={kind}/>
                    : <small className="chat-attachments" key={`${kind}-${item.id}`}>{kind} unavailable</small>,
                ))}
              </div>}
              {message.voice_notes.map(note => note.playable
                ? <AudioPlayer key={note.id} id={note.id} sender={message.sender}/>
                : <small className="chat-attachments" key={note.id}>Voice note unavailable</small>)}
              {noContent && <small className="chat-attachments">Content Unavailable</small>}
              {message.reactions.length > 0 && <div className="chat-reactions" aria-label="Reactions">
                {message.reactions.map(([emoji, group]) => {
                  // The export includes bare U+2764, which can render as a white text glyph.
                  const redHeart = /^\u2764[\ufe0e\ufe0f]?$/.test(emoji)
                  const displayEmoji = redHeart ? '❤️' : emoji
                  const count = typeof group === 'number' ? group : group.length
                  const names = typeof group === 'number' ? '' : group.map(name => name || 'Unknown sender').join(', ')
                  const description = names ? `${displayEmoji} · ${names}` : `${displayEmoji} · ${count} reaction${count === 1 ? '' : 's'}`
                  return <span key={emoji} title={description} aria-label={description}>
                    {redHeart ? <svg className="chat-reaction-heart" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M12 21 3.8 13a5.4 5.4 0 0 1 7.6-7.7l.6.6.6-.6a5.4 5.4 0 0 1 7.6 7.7Z"/>
                    </svg> : displayEmoji}{count > 1 ? ` ${count}` : ''}
                  </span>
                })}
              </div>}
            </div>
            <div className="chat-message-actions">
              <button className="chat-icon chat-jump chat-bookmark-action" aria-label="Bookmark Message"
                title="Bookmark Message" onClick={() => onBookmark(message)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12v16l-6-4-6 4z"/></svg>
              </button>
              {onContext && <ChatJump open={() => onContext(message.id)}/>}
            </div>
          </article>
        </Fragment>
      })}
    </div>
    {page && page.messages.length > 0 && <div className="chat-pagination">
      <button disabled={loading || !page.has_older} onClick={() => void load({ direction: 'before', id: page.messages[0].id })}>
        Older {filtered ? 'Results' : 'Messages'}
      </button>
      {pageError && <small role="status">{pageError}</small>}
      <button disabled={loading || !page.has_newer} onClick={() => void load({ direction: 'after', id: page.messages[page.messages.length - 1].id })}>
        Newer {filtered ? 'Results' : 'Messages'}
      </button>
    </div>}
  </>
}

function MediaRoulette({ onOpen }: { onOpen: (id: number) => void }) {
  const [tab, setTab] = useState<typeof mediaTabs[number]>('Audio')
  const [voiceUrl, setVoiceUrl] = useState(`${api}/voice-notes?limit=${audioBatch}`)
  const [photoUrl, setPhotoUrl] = useState(`${api}/random-photos?limit=${visualBatch}`)
  const [videoUrl, setVideoUrl] = useState(`${api}/random-videos?limit=${visualBatch}`)
  const voices = useArchive<RouletteItem[]>(voiceUrl)
  const photos = useArchive<RouletteItem[]>(photoUrl)
  const videos = useArchive<RouletteItem[]>(tab === 'Video' ? videoUrl : null)
  const result = tab === 'Audio' ? voices : tab === 'Photo' ? photos : videos
  const limit = tab === 'Audio' ? audioBatch : visualBatch
  const items = result?.data?.slice(0, limit) ?? []

  function shuffle() {
    const params = new URLSearchParams({ batch: String(Date.now()), limit: String(limit) })
    for (const item of items) params.append('exclude', String(item.id))
    if (tab === 'Audio') setVoiceUrl(`${api}/voice-notes?${params}`)
    else if (tab === 'Photo') setPhotoUrl(`${api}/random-photos?${params}`)
    else setVideoUrl(`${api}/random-videos?${params}`)
  }

  return <section className="panel chat-card chat-media-card" aria-labelledby="chat-media-heading">
    <header className="panel-heading">
      <h2 id="chat-media-heading">Media Roulette</h2>
      <button className="chat-icon chat-shuffle" aria-label={`Shuffle ${tab}`} title={`Shuffle ${tab}`}
        onClick={shuffle} disabled={!result}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M20 7v5h-5M4 17v-5h5M5.5 8a7 7 0 0 1 11.7-2l2.8 3M4 15l2.8 3A7 7 0 0 0 18.5 16"/>
        </svg>
      </button>
    </header>
    <div className="chat-card-tabs navigation" role="group" aria-label="Media type">
      {mediaTabs.map(name => <button key={name} type="button" aria-pressed={tab === name}
        onClick={() => setTab(name)}>{name}</button>)}
    </div>
    <div className={`chat-media-list${tab !== 'Audio' ? ' chat-roulette-photos' : ''}`}
      style={tab === 'Audio' && items.length ? { gridTemplateRows: `repeat(${items.length}, minmax(0, 1fr))` } : undefined}
      aria-label={`Random ${tab}`}>
      {!result?.data ? <p className="chat-notice" role="status">{result?.error ?? `Loading ${tab.toLowerCase()}.`}</p>
          : result.data.length === 0 ? <p className="chat-notice">No available {tab.toLowerCase()} in the archive.</p>
            : items.map(item => <article className={tab === 'Audio' ? 'chat-voice' : 'chat-roulette-photo'} key={`${tab}-${item.id}`}>
              <div className={tab === 'Audio' ? 'chat-voice-meta' : 'chat-roulette-photo-meta'}>
                <strong>{item.sender}</strong>
                <time dateTime={new Date(item.timestamp_ms).toISOString()}>{noteDate.format(item.timestamp_ms)}</time>
                {tab !== 'Audio' && <ChatJump open={() => onOpen(item.message_id)}/>}
              </div>
              {tab === 'Audio' ? <>
                <AudioPlayer id={item.id} sender={item.sender}/>
                <ChatJump open={() => onOpen(item.message_id)}/>
              </> : <ChatVisual id={item.id} sender={item.sender} kind={tab}/>}
            </article>)}
    </div>
  </section>
}

export default function GroupChat() {
  const [query, setQuery] = useState('')
  const [settledQuery, setSettledQuery] = useState('')
  const [sender, setSender] = useState('')
  const [sort, setSort] = useState<'newest' | 'oldest' | null>(null)
  const [dateParts, setDateParts] = useState(emptyDate)
  const { year, month, day_of_month } = dateParts
  const day = year && month && day_of_month ? `${year}-${month}-${day_of_month}` : ''
  const hasDate = Boolean(year || month || day_of_month)
  const [context, setContext] = useState<number | null>(null)
  const [bookmarkDraft, setBookmarkDraft] = useState<{ anchor?: BookmarkAnchor; bookmark?: ChatBookmark; revision: number }>()
  const [bookmarkChanges, setBookmarkChanges] = useState<Record<number, ChatBookmark | null>>({})
  const activeMedia = useRef<HTMLMediaElement>(null)
  const contextHeader = useRef<HTMLButtonElement>(null)
  const lastContextTrigger = useRef<HTMLElement | null>(null)
  const messagesCard = useRef<HTMLElement>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => setSettledQuery(query.trim()), 240)
    return () => window.clearTimeout(timer)
  }, [query])

  const filters = new URLSearchParams()
  const browseDay = Boolean(day && !settledQuery && !sender && sort === null)
  const filtered = Boolean(settledQuery || sender || (hasDate && !browseDay))
  if (settledQuery) filters.set('q', settledQuery)
  if (sender) filters.set('sender', sender)
  if (sort === 'oldest') filters.set('sort', sort)
  if (browseDay) filters.set('day', day)
  else if (day) {
    filters.set('first', day)
    filters.set('last', day)
  } else {
    for (const [field, value] of Object.entries(dateParts)) {
      if (value) filters.set(field, value)
    }
  }
  const filterString = filters.toString()
  const summary = useArchive<ArchiveSummary>(api)?.data
  const bookmarkResult = useArchive<ChatBookmark[]>(`${api}/bookmarks`)
  const bookmarks = Object.values<ChatBookmark | null>({
    ...Object.fromEntries<ChatBookmark>((bookmarkResult?.data ?? []).map(bookmark => [bookmark.id, bookmark])),
    ...bookmarkChanges,
  }).filter((bookmark): bookmark is ChatBookmark => bookmark !== null).sort((a, b) => b.id - a.id)

  function openContext(id: number) {
    lastContextTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setContext(id)
  }

  function openFromCard(id: number) {
    openContext(id)
    messagesCard.current?.scrollIntoView({ block: 'start' })
  }

  function bookmarkMessage(message: Message) {
    setBookmarkDraft(previous => ({
      revision: (previous?.revision ?? 0) + 1,
      anchor: { id: message.id, day: archiveDay.format(message.timestamp_ms), label: `${message.sender} · ${noteDate.format(message.timestamp_ms)}` },
    }))
  }

  useEffect(() => {
    if (context !== null) contextHeader.current?.focus()
  }, [context])

  function closeContext() {
    setContext(null)
    requestAnimationFrame(() => lastContextTrigger.current?.focus({ preventScroll: true }))
  }

  return <div className="chat-layout" onPlayCapture={event => {
    if (event.target instanceof HTMLMediaElement) {
      if (activeMedia.current !== event.target) activeMedia.current?.pause()
      activeMedia.current = event.target
    }
  }}>
    <section className="panel chat-card" aria-labelledby="chat-messages-heading" ref={messagesCard}>
      <header className="panel-heading">
        <h2 id="chat-messages-heading">Messages</h2>
        {summary && <small>{summary.message_count.toLocaleString('en-CA')} messages</small>}
      </header>
      <div className="chat-search player-search">
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/></svg>
        <input aria-label="Search by Keyword or Person" type="search" maxLength={160}
          value={query} onChange={event => { setQuery(event.target.value); setContext(null) }}
          placeholder="SEARCH BY KEYWORD/PERSON"/>
      </div>
      <div className="chat-filters">
        <label>Person<select value={sender} onChange={event => { setSender(event.target.value); setContext(null) }}>
          <option value="">Everyone</option>
          {summary?.senders.map(person => <option key={person.value} value={person.value}>{person.label}</option>)}
        </select></label>
        <ChatDatePicker days={summary?.days ?? []} selected={dateParts}
          onChange={value => {
            setDateParts(value)
            setContext(null)
          }}/>
        <label>Sort By<select value={sort ?? (browseDay ? 'oldest' : 'newest')} onChange={event => {
          setSort(event.target.value === 'oldest' ? 'oldest' : 'newest')
          setContext(null)
        }}><option value="newest">Newest</option><option value="oldest">Oldest</option></select></label>
        <button className="chat-clear" disabled={!query && !hasDate && !sender && sort !== 'oldest'} onClick={() => {
          setQuery(''); setSettledQuery(''); setSender(''); setDateParts(emptyDate); setSort(null); setContext(null)
        }}>CLEAR FILTERS</button>
      </div>
      <div className="chat-view" hidden={context !== null}>
        <Transcript key={filterString} url={pageUrl(filterString)} filters={filterString}
          query={settledQuery} filtered={filtered} startAtTop={filtered || hasDate || sort === 'oldest'}
          newestFirst={filtered && sort !== 'oldest'}
          onContext={filtered || hasDate ? openContext : undefined} onBookmark={bookmarkMessage}/>
      </div>
      {context !== null && <div className="chat-view">
        <div className="chat-context-heading">
          <strong>Conversation</strong>
          <button ref={contextHeader} className="chat-link" onClick={closeContext}>
            BACK TO RESULTS
          </button>
        </div>
        <Transcript key={context} url={`${api}/messages/${context}/context`} query="" anchor={context} onBookmark={bookmarkMessage}/>
      </div>}
    </section>
    <ChatBookmarks bookmarks={bookmarks}
      status={bookmarkResult ? bookmarkResult.error : 'Loading bookmarks.'}
      onNew={() => setBookmarkDraft({ revision: 0 })} onOpen={openFromCard}
      onEdit={bookmark => setBookmarkDraft(previous => ({ bookmark, revision: (previous?.revision ?? 0) + 1 }))}
      onDeleted={id => {
        setBookmarkChanges(previous => ({ ...previous, [id]: null }))
        setBookmarkDraft(previous => previous?.bookmark?.id === id ? undefined : previous)
      }}
      editor={bookmarkDraft && <BookmarkEditor key={bookmarkDraft.revision} anchor={bookmarkDraft.anchor}
        bookmark={bookmarkDraft.bookmark} days={summary?.days ?? []} onCancel={() => setBookmarkDraft(undefined)}
        onSaved={bookmark => {
          setBookmarkChanges(previous => ({ ...previous, [bookmark.id]: bookmark }))
          setBookmarkDraft(undefined)
        }}/>}/>
    <ChatStats days={summary?.days ?? []} senders={summary?.senders ?? []} bookmarks={bookmarks} onOpen={openFromCard}/>
    <MediaRoulette onOpen={openFromCard}/>
  </div>
}
