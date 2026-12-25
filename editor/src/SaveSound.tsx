import { useState } from 'react'

type Toast = (msg: string, actions?: { label: string; onPick: () => void }[], stay?: boolean) => void

// Export → More → Save sound as M4A: the finished video's sound on its own, for a podcast app or
// another editor. Same mix as the video, Even out loudness and Soften audio cuts included.
export function SaveSound({ name, save, showToast, onStart }: { name: string; save: () => Promise<boolean>; showToast: Toast; onStart: () => void }) {
  const [busy, setBusy] = useState(false)
  const go = async () => {
    if (busy) return
    setBusy(true)
    if (!(await save())) {
      setBusy(false)
      return showToast("Your edits aren't saved yet, so the sound wasn't made. Save, then try again.")
    }
    showToast('Saving the sound…', undefined, true)
    onStart()
    const res = (await fetch(`/api/export/sound?name=${encodeURIComponent(name)}`, { method: 'POST' })
      .then((x) => x.json())
      .catch(() => null)) as { file?: string; credits?: string[]; error?: string } | null
    setBusy(false)
    if (!res?.file) return showToast(`Couldn't save the sound. ${res?.error ?? ''}`.trim())
    const file = res.file
    showToast(`Saved ${file}${res.credits?.length ? ', with credits to paste beside it' : ''}`, [
      { label: 'Show in Finder', onPick: () => void fetch(`/api/export/reveal?file=${encodeURIComponent(file)}`, { method: 'POST' }) },
    ])
  }
  return (
    <button className="reset-btn" disabled={busy} title="The finished video's sound on its own, in outputs/ (for a podcast app)" onClick={() => void go()}>
      Save sound as M4A
    </button>
  )
}
