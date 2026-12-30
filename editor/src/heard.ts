// What each recording's speech says, for the transcript: asked from the dev server once per
// recording (server/captions.ts keeps the result on disk too), one at a time, with its word times
// settled against the waveform. Kept while the page is open, so the transcript reopens at once.
import { useEffect, useSyncExternalStore } from 'react'
import type { Word } from './captions'
import { PAUSE_DB, QUIET_MIN, type Quiet } from './pauses'
import { settleWords } from './transcript'

export type Heard =
  | { state: 'waiting' }
  | { state: 'listening'; progress: number | null }
  | { state: 'ready'; words: Word[]; source: string | null; quiet: Quiet[] | null } // source null: no sound; quiet: its pauses, null until known
  | { state: 'error'; error: string }

const heard = new Map<string, Heard>()
const pauses = new Map<string, Quiet[] | null>()
const queue: string[] = []
const listeners = new Set<() => void>()
let version = 0
let busy = false

function set(media: string, h: Heard) {
  heard.set(media, h)
  version++
  listeners.forEach((f) => f())
}

async function listen(media: string): Promise<Heard> {
  const base = `/api/recordings/${encodeURIComponent(media)}`
  const poll = async () => {
    const r = (await fetch(`${base}/transcribe`)
      .then((x) => x.json())
      .catch(() => null)) as { state?: string; progress?: number } | null
    if (r?.state === 'running' && typeof r.progress === 'number' && heard.get(media)?.state === 'listening') set(media, { state: 'listening', progress: r.progress })
  }
  // Its pauses, as Remove pauses hears them: a cut says so when it isn't at one. Asked for now, since a long
  // recording takes a few seconds, but the words don't wait for them.
  void fetch(`${base}/silences?noise=${PAUSE_DB}&min=${QUIET_MIN}&band=voice`)
    .then((r) => (r.ok ? (r.json() as Promise<Quiet[]>) : null))
    .catch(() => null)
    .then((q) => {
      pauses.set(media, q)
      const h = heard.get(media)
      if (h?.state === 'ready') set(media, { ...h, quiet: q })
    })
  const timers = [window.setTimeout(poll, 150), window.setInterval(poll, 700)]
  try {
    const res = await fetch(`${base}/transcribe`, { method: 'POST' })
    const body = (await res.json().catch(() => null)) as { words?: Word[]; source?: string | null; error?: string } | null
    if (!res.ok || !Array.isArray(body?.words)) return { state: 'error', error: body?.error ?? '' }
    const wave = body.words.length
      ? await fetch(`${base}/peaks`)
          .then((r) => (r.ok ? (r.json() as Promise<{ rate: number; peaks: number[] }>) : undefined))
          .catch(() => undefined)
      : undefined
    return { state: 'ready', words: settleWords(body.words, wave?.peaks?.length ? wave : undefined), source: body.source ?? null, quiet: pauses.get(media) ?? null }
  } catch {
    return { state: 'error', error: '' }
  } finally {
    window.clearTimeout(timers[0])
    window.clearInterval(timers[1])
  }
}

async function pump() {
  if (busy) return
  busy = true
  for (let media = queue.shift(); media; media = queue.shift()) {
    set(media, { state: 'listening', progress: null })
    set(media, await listen(media))
  }
  busy = false
}

export function hear(media: string, again = false) {
  if (heard.has(media) && !again) return
  set(media, { state: 'waiting' })
  queue.push(media)
  void pump()
}

const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}

// The recordings' words so far, asking for the ones not asked for yet. `version` changes with them.
export function useHeard(media: string[]): { of: (m: string) => Heard | undefined; version: number } {
  const v = useSyncExternalStore(subscribe, () => version)
  const key = media.join('\n')
  useEffect(() => {
    for (const m of new Set(key.split('\n'))) if (m) hear(m)
  }, [key])
  return { of: (m) => heard.get(m), version: v }
}

// What to say in place of the words while there are none.
export function trouble(h: Heard | undefined): { text: string; again?: boolean } | null {
  if (!h || h.state === 'waiting') return { text: 'Waiting to transcribe…' }
  if (h.state === 'listening') return { text: h.progress === null ? 'Transcribing…' : `Transcribing… ${Math.round(h.progress * 100)}%` }
  if (h.state === 'ready') return h.words.length ? null : { text: h.source ? 'No speech' : 'No sound' }
  if (/model is missing/i.test(h.error)) return { text: 'The speech model isn’t here yet. Put ggml-base.en.bin in the models folder, then try again.', again: true }
  if (/ENOENT|whisper-cli/i.test(h.error)) return { text: 'Couldn’t start whisper-cli. Install it with “brew install whisper-cpp”, then try again.', again: true }
  return { text: 'Couldn’t transcribe this.', again: true }
}
