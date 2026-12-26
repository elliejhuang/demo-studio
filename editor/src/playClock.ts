// The playhead's time while the video plays. It changes on every screen refresh, and passing that
// through the whole editor redrew all of it 60 times a second, which left a long project no time
// for its video. So what moves every frame (the playhead line, the clock, the timeline's follow)
// listens here, and the rest of the editor hears it a couple of times a second (STATE_MS).
import { useEffect, useState } from 'react'
import { fmt } from './edit'

export const STATE_MS = 500

export class PlayClock {
  t = 0
  private subs = new Set<(t: number) => void>()
  set(t: number) {
    if (t === this.t) return
    this.t = t
    for (const f of [...this.subs]) f(t)
  }
  on(f: (t: number) => void): () => void {
    this.subs.add(f)
    return () => void this.subs.delete(f)
  }
}

// Whether the rest of the editor should hear the time now: always when paused, at once in a new
// clip, else every STATE_MS.
export class StateBeat {
  private at = -Infinity
  private clip = -1
  due(now: number, playing: boolean, clip: number): boolean {
    if (playing && clip === this.clip && now - this.at < STATE_MS) return false
    this.at = now
    this.clip = clip
    return true
  }
}

// The time as text, drawing itself only when the text changes.
export function ClockText({ clock, playing, time }: { clock: PlayClock; playing: boolean; time: number }) {
  const [text, setText] = useState('')
  useEffect(() => {
    if (!playing) return
    setText(fmt(clock.t))
    return clock.on((t) => setText(fmt(t)))
  }, [clock, playing])
  return playing && text ? text : fmt(time)
}
