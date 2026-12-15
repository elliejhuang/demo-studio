import { useEffect, useRef, useState } from 'react'
import { BUILTIN_SOUNDS, DEFAULT_MUSIC, type AudioEngine, type LibraryItem, type SoundId } from './audio'
import type { EditState } from './edit'
import type { ProjectEdit } from './types'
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

// Music under the whole video, a sound on every click, and a place to find and keep
// sounds: free Creative Commons audio from the web, or files from your Mac.
// Music and sound effects belong to the whole project; the click sound and the video's own
// sound belong to one clip (the one open on the timeline), so `edit` is both together.
export type AudioEdit = EditState & ProjectEdit

export function AudioPanel(props: {
  edit: AudioEdit
  setEdit: (f: (e: AudioEdit) => AudioEdit) => void
  // Set when the project has several clips: which clip the Video and Clicks rows are for.
  clipLabel?: string
  library: LibraryItem[]
  refreshLibrary: () => Promise<LibraryItem[]>
  engine: AudioEngine
  hasClicks: boolean
  // The video file has its own sound (imported videos can).
  hasSound: boolean
  onSelectMusic: () => void
  // Puts a sound effect from the list at the playhead.
  onPlaceSound?: (sound: SoundId) => void
}) {
  const { edit, setEdit, library, engine } = props
  // Which finder is open: under Music, or under the sound effects list.
  const [finding, setFinding] = useState<Kind | null>(null)
  const kind: Kind = finding ?? 'music'
  const [q, setQ] = useState('')
  const [results, setResults] = useState<SearchResult[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null) // what is loading: 'search' or a result url
  const [error, setError] = useState<string | null>(null)
  const [playingUrl, setPlayingUrl] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const openFinder = (k: Kind) => {
    if (finding !== k) setResults(null)
    setError(null)
    setFinding(k)
  }
  const closeFinder = () => {
    setFinding(null)
    setResults(null)
    setError(null)
    engine.stopPreview()
    setPlayingUrl(null)
  }

  useEffect(() => () => engine.stopPreview(), [engine])

  const music = library.filter((i) => i.kind === 'music')
  const sounds = library.filter((i) => i.kind === 'sound')

  const audition = (src: string) => {
    if (playingUrl === src) {
      engine.stopPreview()
      setPlayingUrl(null)
      return
    }
    const a = engine.preview(src)
    setPlayingUrl(src)
    a.onended = () => setPlayingUrl((p) => (p === src ? null : p))
  }

  const pickMusic = (sound: SoundId | null) => {
    setEdit((e) => ({ ...e, music: sound ? { ...DEFAULT_MUSIC, ...e.music, sound, offset: e.music?.sound === sound ? e.music.offset : 0 } : null }))
    if (sound) props.onSelectMusic()
  }

  const search = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!q.trim()) return
    setBusy('search')
    setError(null)
    try {
      const r = await fetch(`/api/audio/search?kind=${kind}&q=${encodeURIComponent(q.trim())}`)
      const d = await r.json()
      if (!r.ok) throw new Error(d.error ?? 'Search failed')
      setResults(d)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setResults(null)
    } finally {
      setBusy(null)
    }
  }

  const add = async (r: SearchResult) => {
    setBusy(r.url)
    setError(null)
    try {
      const res = await fetch('/api/audio/fetch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: r.url, title: r.title, kind, license: r.license, creator: r.creator, credit: r.credit, sourceUrl: r.sourceUrl }),
      })
      const item = await res.json()
      if (!res.ok) throw new Error(item.error ?? 'Could not add it')
      await props.refreshLibrary()
      if (kind === 'music' && !edit.music) pickMusic(`library/${item.file}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(null)
    }
  }

  const importFiles = async (files: FileList | null, k: Kind = kind) => {
    if (!files?.length) return
    setError(null)
    // With no music yet, the first track you import becomes the music (not the last).
    let hasMusic = !!edit.music
    for (const f of Array.from(files)) {
      setBusy(f.name)
      try {
        const res = await fetch(`/api/audio/upload?kind=${k}&name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f })
        const item = await res.json().catch(() => ({ error: `The server answered ${res.status}.` }))
        if (!res.ok) throw new Error(item.error ?? 'Could not import it')
        if (k === 'music' && !hasMusic) {
          pickMusic(`library/${item.file}`)
          hasMusic = true
        }
      } catch (err) {
        setError(`${f.name}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    setBusy(null)
    await props.refreshLibrary()
  }

  // A file this video uses asks once, inline, before it goes: it would go silent here.
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null)
  const remove = async (item: LibraryItem) => {
    const id = `library/${item.file}`
    const inUse = edit.music?.sound === id || edit.sounds.some((s) => s.sound === id) || edit.clickSound.sound === id
    if (inUse && confirmRemove !== item.file) {
      setConfirmRemove(item.file)
      return
    }
    setConfirmRemove(null)
    setError(null)
    const res = await fetch(`/api/audio/file/${encodeURIComponent(item.file)}`, { method: 'DELETE' }).catch(() => null)
    if (!res?.ok) setError(`Couldn't remove "${item.title}".`)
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

  const cs = edit.clickSound

  // A sound or a track you have: listen, its length, and what you can do with it.
  const libraryRow = (item: LibraryItem, actions: React.ReactNode) => {
    const id = `library/${item.file}`
    return (
      <li key={item.file}>
        <PlayButton on={playingUrl === id} onClick={() => audition(id)} />
        <div className="audio-meta">
          <span className="audio-title">{item.title}</span>
          <span className="muted small">
            {fmt(item.duration)}
            {item.credit ? ' · needs credit' : ''}
          </span>
        </div>
        {actions}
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
          <button className="reset-btn" aria-label={`Remove ${item.title}`} onClick={() => void remove(item)}>
            Remove
          </button>
        )}
      </li>
    )
  }

  // Search free Creative Commons audio, or import files, for music or for sound effects.
  const finderEl = (k: Kind) => (
    <div className="finder">
      <div className="finder-head">
        <form className="finder-search" onSubmit={search}>
          <input
            className="text"
            autoFocus
            value={q}
            placeholder={k === 'music' ? 'Search free music, e.g. upbeat, lo-fi, calm' : 'Search free sounds, e.g. whoosh, click, chime'}
            onChange={(e) => setQ(e.target.value)}
          />
          <button className="reset-btn" type="submit" disabled={busy === 'search' || !q.trim()}>
            {busy === 'search' ? 'Searching…' : 'Search'}
          </button>
        </form>
        <button className="reset-btn" onClick={() => fileRef.current?.click()} title="Or drop audio files onto this panel">
          Import file
        </button>
        <input ref={fileRef} type="file" accept="audio/*" multiple hidden onChange={(e) => void importFiles(e.target.files).then(() => (e.target.value = ''))} />
        <button className="reset-btn" onClick={closeFinder}>
          Done
        </button>
      </div>
      {error && <p className="audio-error small">{error}</p>}
      {busy && busy !== 'search' && <p className="muted small">Adding {busy.startsWith('http') ? 'it' : busy}…</p>}

      {results && (
        <ul className="audio-list">
          {results.length === 0 && <li className="muted small">Nothing found. Try another word.</li>}
          {results.map((r) => (
            <li key={r.url}>
              <PlayButton on={playingUrl === r.url} onClick={() => audition(r.url)} />
              <div className="audio-meta">
                <span className="audio-title">{r.title}</span>
                <span className="muted small">
                  {r.creator ? `${r.creator} · ` : ''}
                  {r.duration ? fmt(r.duration) : ''}
                </span>
              </div>
              <span className={`license ${r.license === 'cc0' ? 'free' : ''}`} title={r.credit ? 'You need to credit the creator. The credit line is saved next to your export.' : 'No credit needed'}>
                {r.licenseName}
              </span>
              <button className="reset-btn" disabled={busy === r.url} onClick={() => void add(r)}>
                {busy === r.url ? 'Adding…' : 'Add'}
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* Your music lives here; your sound effects have their own list above. */}
      {k === 'music' && (
        <>
          <h4>Your music</h4>
          {music.length === 0 ? (
            <p className="muted small">Nothing yet. Search above, or drop audio files here.</p>
          ) : (
            <ul className="audio-list">
              {music.map((item) => {
                const id = `library/${item.file}`
                return libraryRow(
                  item,
                  <button className="reset-btn" disabled={edit.music?.sound === id} onClick={() => pickMusic(id)}>
                    {edit.music?.sound === id ? 'In use' : 'Use'}
                  </button>,
                )
              })}
            </ul>
          )}
        </>
      )}
      <p className="muted small">
        Search results are Creative Commons audio from{' '}
        <a href="https://openverse.org" target="_blank" rel="noreferrer">
          Openverse
        </a>
        , limited to CC0 (free to use) and CC BY (free with a credit). Files stay on your Mac in <code>audio/</code>.
      </p>
    </div>
  )

  return (
    <section
      className="panel audio"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        // Dropped files go where the open finder is (music when none is).
        void importFiles(e.dataTransfer.files, finding ?? 'music')
      }}
    >
      <div className="panel-head">
        <h3>Audio</h3>
      </div>

      {props.hasSound && (
        <div className="audio-row">
          <span className="audio-label">Video</span>
          {props.clipLabel && <span className="muted small">{props.clipLabel}</span>}
          <Toggle
            on={edit.videoSound.on}
            label={edit.videoSound.on ? "The video's own sound" : 'Video muted'}
            onChange={(on) => setEdit((e) => ({ ...e, videoSound: { ...e.videoSound, on } }))}
          />
          {edit.videoSound.on && <VolumeChips value={edit.videoSound.volume} onChange={(volume) => setEdit((x) => ({ ...x, videoSound: { ...x.videoSound, volume } }))} />}
        </div>
      )}

      <div className="audio-row">
        <span className="audio-label">Music</span>
        <select className="select" value={edit.music?.sound ?? ''} onChange={(e) => pickMusic(e.target.value || null)}>
          <option value="">None</option>
          {music.map((m) => (
            <option key={m.file} value={`library/${m.file}`}>
              {m.title}
            </option>
          ))}
        </select>
        {edit.music && (
          <button className="reset-btn" onClick={props.onSelectMusic} title="Volume, fades and where the track starts">
            Adjust
          </button>
        )}
        {finding !== 'music' && (
          <button className="reset-btn" onClick={() => openFinder('music')}>
            Find music
          </button>
        )}
      </div>
      {finding === 'music' && finderEl('music')}

      {props.hasClicks && (
      <div className="audio-row">
        <span className="audio-label">Clicks</span>
        {props.clipLabel && <span className="muted small">{props.clipLabel}</span>}
        <Toggle
          on={cs.on}
          label={cs.on ? 'A sound on every click' : 'No click sounds'}
          onChange={(on) => setEdit((e) => ({ ...e, clickSound: { ...e.clickSound, on } }))}
        />
        {cs.on && (
          <>
            <select className="select" value={cs.sound} onChange={(e) => setEdit((x) => ({ ...x, clickSound: { ...x.clickSound, sound: e.target.value } }))}>
              {soundOptions}
            </select>
            <VolumeChips value={cs.volume} onChange={(volume) => setEdit((x) => ({ ...x, clickSound: { ...x.clickSound, volume } }))} />
            <PlayButton on={playingUrl === cs.sound} onClick={() => audition(cs.sound)} />
          </>
        )}
      </div>
      )}

      {/* Sound effects: the ones you've added always listed here, and finding more under them. */}
      <div className="audio-row">
        <span className="audio-label">Sounds</span>
        <span className="muted small">
          Press <strong>Sound</strong> to put a sound effect at the playhead.
        </span>
      </div>
      {sounds.length > 0 && (
        <div className="audio-sub">
          <h4>Sound effects</h4>
          <ul className="audio-list">
            {sounds.map((item) =>
              libraryRow(
                item,
                props.onPlaceSound && (
                  <button className="reset-btn" title="Put this sound at the playhead" onClick={() => props.onPlaceSound?.(`library/${item.file}`)}>
                    Add at playhead
                  </button>
                ),
              ),
            )}
          </ul>
        </div>
      )}
      {finding === 'sound' ? (
        finderEl('sound')
      ) : (
        <div className="audio-sub">
          <button className="reset-btn" onClick={() => openFinder('sound')}>
            Find sound effects
          </button>
        </div>
      )}
    </section>
  )
}

export function PlayButton(props: { on: boolean; onClick: () => void }) {
  return (
    <button className="play-mini" onClick={props.onClick} aria-label={props.on ? 'Stop' : 'Play'} title={props.on ? 'Stop' : 'Listen'}>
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
    <div className="chips">
      {VOLUMES.map(([label, v]) => (
        <button key={label} className={Math.abs(props.value - v) < 0.01 ? 'on' : ''} onClick={() => props.onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  )
}
