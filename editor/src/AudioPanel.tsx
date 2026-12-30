import { useEffect, useRef, useState } from 'react'
import { addMusicAt, BUILTIN_SOUNDS, musicAt, type AudioEngine, type ClickSound, type LibraryItem, type SoundId } from './audio'
import type { ProjectEdit } from './types'
import { Row } from './StyleBits'
import { Toggle } from './ui'

interface SearchResult {
  title: string
  creator?: string
  license: string
  licenseName: string
  duration: number | null
  url: string
  sourceUrl?: string
  credit?: string
}

type Kind = 'music' | 'sound'

// Three parts, one shown at a time (`only`): Clicks (a sound on every click), Music (the track at the playhead; Add at
// playhead starts another there, crossfading from the one before) and Sounds
// (ones you've added, to put at the playhead). "Find music" and "Find sounds" turn into a search
// box in their row, with the results listed under it: free Creative Commons audio from the web.
// Audio files dropped on a row go into that row's list. Each clip's own sound is in its settings
// on the timeline, not here.

// The click sound as the panel shows it: one setting for the whole video. It's saved on every
// clip that has clicks; when those differ, the parts that differ show as mixed.
export interface ClicksSetting {
  on: boolean
  onMixed: boolean
  sound: SoundId
  soundMixed: boolean
  volume: number
  volumeMixed: boolean
  sounds: SoundId[] // every click sound in use, for "Used in this video"
}

export function AudioPanel(props: {
  edit: ProjectEdit
  setEdit: (f: (e: ProjectEdit) => ProjectEdit) => void
  // Null when no clip has clicks.
  clicks: ClicksSetting | null
  setClicks: (patch: Partial<ClickSound>) => void
  library: LibraryItem[]
  refreshLibrary: () => Promise<LibraryItem[]>
  engine: AudioEngine
  // The playhead and the video's length: the Music row is about the track playing there.
  time: number
  now: () => number // the playhead this very moment (while playing, `time` lags a little)
  total: number
  onSelectMusic: (id: string) => void
  // Puts a sound from the list at the playhead.
  onPlaceSound?: (sound: SoundId) => void
  // Bumped by the Music row of the Edit list: opens the music search, focused.
  findN?: number
  // Which part the floating panel shows: each has its own tool in the Sound group.
  only: 'clicks' | 'music' | 'sounds'
}) {
  const { edit, setEdit, library, engine } = props
  // Which search is open: in the Music row or in the Sounds row.
  const [finding, setFinding] = useState<Kind | null>(null)
  // The search box shrinks back into its button before it leaves (see closeFinder).
  const [leaving, setLeaving] = useState(false)
  const [q, setQ] = useState('')
  const [results, setResults] = useState<SearchResult[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null) // what is loading: 'search' or a result url
  const [importing, setImporting] = useState<{ kind: Kind; name: string } | null>(null)
  const [error, setError] = useState<{ kind: Kind; text: string } | null>(null)
  const [playingUrl, setPlayingUrl] = useState<string | null>(null)
  // Files being dragged over the panel: the row they'd go into.
  const [dropKind, setDropKind] = useState<Kind | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const importKind = useRef<Kind>('music')
  const stopListening = () => {
    engine.stopPreview()
    setPlayingUrl(null)
  }
  const openFinder = (k: Kind) => {
    if (finding !== k) {
      setResults(null)
      setQ('')
    }
    setError(null)
    setLeaving(false)
    setFinding(k)
  }
  const closeFinder = () => {
    if (finding && !leaving && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setLeaving(true)
      window.setTimeout(() => {
        setFinding(null)
        setLeaving(false)
      }, 160)
    } else setFinding(null)
    setResults(null)
    setQ('')
    setError(null)
    stopListening()
  }

  useEffect(() => () => engine.stopPreview(), [engine])
  useEffect(() => {
    if (props.findN) openFinder('music')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.findN])

  const music = library.filter((i) => i.kind === 'music')
  const sounds = library.filter((i) => i.kind === 'sound')

  const audition = (src: string) => {
    if (playingUrl === src) return stopListening()
    const a = engine.preview(src)
    setPlayingUrl(src)
    a.onended = () => setPlayingUrl((p) => (p === src ? null : p))
  }

  // The music track at the playhead. Picking a track changes it; with none there, the pick
  // starts one (at the start of the video when there's no music yet). None takes it out.
  const live = useRef(props)
  live.current = props
  const curMusic = musicAt(edit.music, props.time, props.total)
  const pickMusic = (sound: SoundId | null) => {
    const { edit: e, total } = live.current
    const time = live.current.now()
    const cur = musicAt(e.music, time, total)
    if (!sound) {
      if (cur) setEdit((x) => ({ ...x, music: x.music.filter((m) => m.id !== cur.id) }))
      return
    }
    if (cur) {
      setEdit((x) => ({ ...x, music: x.music.map((m) => (m.id === cur.id ? { ...m, sound, offset: m.sound === sound ? m.offset : 0 } : m)) }))
      props.onSelectMusic(cur.id)
      return
    }
    const r = addMusicAt(e.music, e.music.length ? time : 0, sound, total)
    setEdit((x) => ({ ...x, music: r.list }))
    props.onSelectMusic(r.id)
  }
  // Starts a new track at the playhead (the same one to begin with: pick another in the list).
  const musicHere = () => {
    const { edit: e, total } = live.current
    const time = live.current.now()
    const cur = musicAt(e.music, time, total)
    if (!cur) return
    const r = addMusicAt(e.music, time, cur.sound, total)
    setEdit((x) => ({ ...x, music: r.list }))
    props.onSelectMusic(r.id)
  }

  const search = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!q.trim() || !finding) return
    const k = finding
    setBusy('search')
    setError(null)
    try {
      const r = await fetch(`/api/audio/search?kind=${k}&q=${encodeURIComponent(q.trim())}`)
      const d = await r.json()
      if (!r.ok) throw new Error(d.error ?? 'Search failed')
      setResults(d)
    } catch (err) {
      setError({ kind: k, text: err instanceof Error ? err.message : String(err) })
      setResults(null)
    } finally {
      setBusy(null)
    }
  }

  // A result you've already added (the same page on the web), so it isn't downloaded twice.
  const owned = (r: SearchResult, k: Kind) => (r.sourceUrl ? library.find((i) => i.kind === k && i.sourceUrl === r.sourceUrl) : undefined)

  // Music: Use downloads the track (once) and puts it under the video. Sounds: Add puts it in your list.
  const add = async (r: SearchResult, k: Kind) => {
    const have = owned(r, k)
    if (have) {
      if (k === 'music') pickMusic(`library/${have.file}`)
      return
    }
    setBusy(r.url)
    setError(null)
    try {
      const res = await fetch('/api/audio/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: r.url, title: r.title, kind: k, license: r.license, creator: r.creator, credit: r.credit, sourceUrl: r.sourceUrl }),
      })
      const item = await res.json()
      if (!res.ok) throw new Error(item.error ?? 'Could not add it')
      await props.refreshLibrary()
      if (k === 'music') pickMusic(`library/${item.file}`)
    } catch (err) {
      setError({ kind: k, text: err instanceof Error ? err.message : String(err) })
    } finally {
      setBusy(null)
    }
  }

  const importFiles = async (files: FileList | null, k: Kind) => {
    if (!files?.length) return
    setError(null)
    // With no music yet, the first track you import becomes the music (not the last).
    let hasMusic = edit.music.length > 0
    for (const f of Array.from(files)) {
      setImporting({ kind: k, name: f.name })
      try {
        const res = await fetch(`/api/audio/upload?kind=${k}&name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f })
        const item = await res.json().catch(() => ({ error: `The server answered ${res.status}.` }))
        if (!res.ok) throw new Error(item.error ?? 'Could not import it')
        if (k === 'music' && !hasMusic) {
          pickMusic(`library/${item.file}`)
          hasMusic = true
        }
      } catch (err) {
        setError({ kind: k, text: `${f.name}: ${err instanceof Error ? err.message : String(err)}` })
      }
    }
    setImporting(null)
    await props.refreshLibrary()
  }

  // A sound this video uses asks once, inline, before it goes: it would go silent here.
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null)
  const remove = async (item: LibraryItem) => {
    const id = `library/${item.file}`
    const inUse = edit.music.some((m) => m.sound === id) || edit.sounds.some((s) => s.sound === id) || !!props.clicks?.sounds.includes(id)
    if (inUse && confirmRemove !== item.file) {
      setConfirmRemove(item.file)
      return
    }
    setConfirmRemove(null)
    setError(null)
    const res = await fetch(`/api/audio/file/${encodeURIComponent(item.file)}`, { method: 'DELETE' }).catch(() => null)
    if (!res?.ok) setError({ kind: item.kind, text: `Couldn't remove "${item.title}".` })
    await props.refreshLibrary()
  }

  const soundOptions = (
    <>
      <optgroup label="Built in">
        {BUILTIN_SOUNDS.map((s) => (
          <option key={s.id} value={s.id}>
            {s.title}
          </option>
        ))}
      </optgroup>
      {sounds.length > 0 && (
        <optgroup label="Your sounds">
          {sounds.map((s) => (
            <option key={s.file} value={`library/${s.file}`}>
              {s.title}
            </option>
          ))}
        </optgroup>
      )}
    </>
  )

  const cs = props.clicks
  // The songs in this video first, then the rest.
  const used = new Set(edit.music.map((m) => m.sound))
  const ordered = [...music].sort((a, b) => Number(used.has(`library/${b.file}`)) - Number(used.has(`library/${a.file}`)))

  // "Find music" / "Find sounds", which becomes the search box in the same place.
  const finder = (k: Kind) =>
    finding === k ? (
      <form className={leaving ? 'audio-search leaving' : 'audio-search'} onSubmit={search} role="search">
        <SearchGlyph />
        <input
          autoFocus
          value={q}
          aria-label={k === 'music' ? 'Search free music' : 'Search free sounds'}
          placeholder={k === 'music' ? 'Search free music' : 'Search free sounds'}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              closeFinder()
            }
          }}
        />
        {busy === 'search' && <span className="muted small">Searching…</span>}
        <button type="button" className="audio-search-close" aria-label="Close the search" title="Close (Esc)" onClick={closeFinder}>
          <CloseGlyph />
        </button>
      </form>
    ) : (
      <button className="reset-btn" onClick={() => openFinder(k)}>
        {k === 'music' ? 'Find music' : 'Find sounds'}
      </button>
    )
  const importButton = (k: Kind) => (
    <button
      className="reset-btn"
      aria-label={k === 'music' ? 'Import music from your Mac' : 'Import sounds from your Mac'}
      title="Import audio files from your Mac (or drop them on this row)"
      onClick={() => {
        importKind.current = k
        fileRef.current?.click()
      }}
    >
      From my Mac
    </button>
  )

  // What a search found, the licence in one line, and anything that went wrong.
  const below = (k: Kind) => (
    <>
      {error?.kind === k && <p className="audio-error small">{error.text}</p>}
      {importing?.kind === k && <p className="muted small audio-note">Importing {importing.name}…</p>}
      {finding === k && results && (
        <ul className="audio-list">
          {results.length === 0 && <li className="muted small">Nothing found. Try another word.</li>}
          {results.map((r) => {
            const have = owned(r, k)
            const inUse = k === 'music' && !!have && curMusic?.sound === `library/${have.file}`
            return (
              <li key={r.url}>
                <PlayButton on={playingUrl === r.url} onClick={() => audition(r.url)} />
                <div className="audio-meta">
                  <span className="audio-title" title={r.title}>{r.title}</span>
                  <span className="muted small">
                    {[r.creator, r.duration ? fmt(r.duration) : ''].filter(Boolean).join(' · ')}
                  </span>
                </div>
                <span className={`license ${r.license === 'cc0' ? 'free' : ''}`} title={r.credit ? 'Free with a credit: the credit line is saved next to your export.' : 'Free, no credit needed'}>
                  {r.licenseName}
                </span>
                {k === 'music' ? (
                  <button className="reset-btn" disabled={busy === r.url || inUse} onClick={() => void add(r, k)} title="Put this track under the video">
                    {busy === r.url ? 'Adding…' : inUse ? 'In use' : 'Use'}
                  </button>
                ) : (
                  <button className="reset-btn" disabled={busy === r.url || !!have} onClick={() => void add(r, k)} title="Add it to your sounds">
                    {busy === r.url ? 'Adding…' : have ? 'Added' : 'Add'}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {finding === k && results && <p className="muted small audio-note">Free Creative Commons audio from Openverse. CC BY needs a credit, saved next to your export.</p>}
    </>
  )

  // Dropped files go into the row they land on (else the open search's, else Music).
  const kindAt = (target: EventTarget | null): Kind => {
    const el = (target as Element | null)?.closest?.('[data-kind]')
    return (el?.getAttribute('data-kind') as Kind | null) ?? finding ?? (props.only === 'sounds' ? 'sound' : 'music')
  }

  return (
    <section
      className="panel audio"
      onDragOver={(e) => {
        if (![...e.dataTransfer.types].includes('Files')) return
        e.preventDefault()
        const k = kindAt(e.target)
        setDropKind((o) => (o === k ? o : k))
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropKind(null)
      }}
      onDrop={(e) => {
        e.preventDefault()
        const k = kindAt(e.target)
        setDropKind(null)
        void importFiles(e.dataTransfer.files, k)
      }}
    >
      <input
        ref={fileRef}
        type="file"
        accept="audio/*"
        multiple
        hidden
        onChange={(e) => void importFiles(e.target.files, importKind.current).then(() => (e.target.value = ''))}
      />

      {props.only === 'clicks' && !cs && <p className="muted small">No clicks in these recordings.</p>}
      {props.only === 'clicks' && cs && (
        <div className="audio-sec">
          <Toggle on={cs.on} mixed={cs.onMixed} label="Play on every click" onChange={(on) => props.setClicks({ on })} />
          {(cs.on || cs.onMixed) && (
            <>
              <Row label="Sound">
                <select className="select" aria-label="Click sound" value={cs.soundMixed ? '' : cs.sound} onChange={(e) => e.target.value && props.setClicks({ sound: e.target.value })}>
                  {cs.soundMixed && (
                    <option value="" disabled>
                      Mixed
                    </option>
                  )}
                  {soundOptions}
                </select>
              </Row>
              <VolumeChips value={cs.volumeMixed ? NaN : cs.volume} onChange={(volume) => props.setClicks({ volume })} />
              <button className="g-wide" onClick={() => audition(cs.sound)}>
                {playingUrl === cs.sound ? 'Stop' : 'Listen'}
              </button>
            </>
          )}
        </div>
      )}

      {props.only === 'music' && (
      <div className={`audio-sec ${dropKind === 'music' ? 'drop-on' : ''}`} data-kind="music">
        <div className="audio-row g-pair wraps">
          {finder('music')}
          {importButton('music')}
        </div>
        {music.length > 0 && finding !== 'music' && (
          <ul className="audio-list mine" aria-label="Your music">
            {ordered.map((m) => {
              const id = `library/${m.file}`
              const here = curMusic?.sound === id
              return (
                <li key={m.file}>
                  <PlayButton on={playingUrl === id} onClick={() => audition(id)} />
                  <div className="audio-meta">
                    <span className="audio-title" title={m.title}>{m.title}</span>
                    <span className="muted">
                      {fmt(m.duration)}
                      {m.credit ? ' · needs credit' : ''}
                    </span>
                  </div>
                  <button
                    className={here ? 'reset-btn on' : 'reset-btn'}
                    aria-pressed={here}
                    aria-label={here ? `Take out ${m.title}` : `Use ${m.title}`}
                    title={here ? 'Plays at the playhead. Press to take it out.' : 'Play this one at the playhead'}
                    onClick={() => pickMusic(here ? null : id)}
                  >
                    {here ? 'In use' : 'Use'}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
        {curMusic && finding !== 'music' && (
          <div className="g-pair">
            {props.time > curMusic.start + 0.5 && (
              <button className="reset-btn" onClick={musicHere} title="Start another track here. The one before crossfades into it over 2 seconds.">
                Add at playhead
              </button>
            )}
            <button className="reset-btn" onClick={() => props.onSelectMusic(curMusic.id)} title="Volume, fades and where the track starts">
              Adjust
            </button>
          </div>
        )}
        {below('music')}
      </div>
      )}

      {props.only === 'sounds' && (
      <div className={`audio-sec ${dropKind === 'sound' ? 'drop-on' : ''}`} data-kind="sound">
        <div className="audio-row g-pair">
          {finder('sound')}
          {finding !== 'sound' && importButton('sound')}
        </div>
        {below('sound')}
        {sounds.length > 0 && (
          <ul className="audio-list mine">
            {sounds.map((item) => {
              const id = `library/${item.file}`
              return (
                <li key={item.file}>
                  <PlayButton on={playingUrl === id} onClick={() => audition(id)} />
                  <div className="audio-meta">
                    <span className="audio-title" title={item.title}>{item.title}</span>
                    <span className="muted small">
                      {fmt(item.duration)}
                      {item.credit ? ' · needs credit' : ''}
                    </span>
                  </div>
                  {confirmRemove === item.file ? (
                    <>
                      <span className="muted small in-use">Used in this video</span>
                      <button className="reset-btn danger" autoFocus onClick={() => void remove(item)}>
                        Remove anyway
                      </button>
                      <button className="reset-btn" onClick={() => setConfirmRemove(null)}>
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      {props.onPlaceSound && (
                        <button className="reset-btn audio-icon" aria-label={`Add ${item.title} at the playhead`} title="Add at the playhead" onClick={() => props.onPlaceSound?.(id)}>
                          <PlusGlyph />
                        </button>
                      )}
                      <button className="reset-btn audio-icon" aria-label={`Remove ${item.title} from your sounds`} title="Remove from your sounds" onClick={() => void remove(item)}>
                        <CloseGlyph />
                      </button>
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
      )}
    </section>
  )
}

export function PlayButton(props: { on: boolean; onClick: () => void }) {
  return (
    <button className="play-mini" onClick={props.onClick} aria-label={props.on ? 'Stop' : 'Listen'} title={props.on ? 'Stop' : 'Listen'}>
      {props.on ? (
        <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden>
          <rect x="2" y="2" width="8" height="8" rx="1" fill="currentColor" />
        </svg>
      ) : (
        <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden>
          <path d="M3 1.5v9l7.5-4.5z" fill="currentColor" />
        </svg>
      )}
    </button>
  )
}

function SearchGlyph() {
  return (
    <svg className="audio-search-glyph" viewBox="0 0 14 14" width="14" height="14" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round">
      <circle cx="6.25" cy="6.25" r="4" />
      <path d="M9.25 9.25 12 12" />
    </svg>
  )
}

function PlusGlyph() {
  return (
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden>
      <path d="M6 2v8M2 6h8" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    </svg>
  )
}

function CloseGlyph() {
  return (
    <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden>
      <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
    </svg>
  )
}

// Track lengths as m:ss.
const fmt = (t: number) => {
  const s = Math.round(t)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const VOLUMES: [string, number][] = [
  ['Quiet', 0.3],
  ['Medium', 0.6],
  ['Loud', 1],
]

export function VolumeChips(props: { value: number; onChange: (v: number) => void }) {
  return (
    <div className="chips" role="group" aria-label="Volume">
      {VOLUMES.map(([label, v]) => (
        <button key={label} className={Math.abs(props.value - v) < 0.01 ? 'on' : ''} onClick={() => props.onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  )
}
