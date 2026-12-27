import { useState } from 'react'
import type { ReactNode } from 'react'
import type { ReviewComment } from './types'

// A comment's words with its buttons, the same in the Comments panel and in a pin's note on the
// video. Edit (or a double-click on the words) turns them into a text box: Enter or Save keeps
// the change, Esc or Cancel leaves the comment as it was. It keeps its number, time, pin and reply.
export function CommentText({ c, inNote, actions, onSave }: { c: ReviewComment; inNote?: boolean; actions: (edit: () => void) => ReactNode; onSave: (text: string) => void }) {
  const [text, setText] = useState<string | null>(null)
  const done = () => setText(null)
  const save = () => {
    const t = text?.trim()
    if (!t) return
    if (t !== c.text) onSave(t)
    done()
  }
  const words =
    text === null ? (
      <p onDoubleClick={() => setText(c.text)}>{c.text}</p>
    ) : (
      <textarea
        className="comment-edit"
        aria-label="Edit comment"
        autoFocus
        rows={3}
        value={text}
        onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            save()
          } else if (e.key === 'Escape') done()
        }}
      />
    )
  const buttons =
    text === null ? (
      actions(() => setText(c.text))
    ) : (
      <div className="comment-actions editing">
        <button className="reset-btn primary" disabled={!text.trim()} onClick={save}>
          Save
        </button>
        <button className="reset-btn" onClick={done}>
          Cancel
        </button>
      </div>
    )
  if (inNote)
    return (
      <>
        {words}
        {c.reply && <em>Agent: {c.reply}</em>}
        {buttons}
      </>
    )
  return (
    <>
      <div className="comment-body">
        {words}
        {c.reply && <p className="comment-reply">Agent: {c.reply}</p>}
      </div>
      {buttons}
    </>
  )
}
