// The comments, down the right: the open ones, then the ones marked done, with Copy for Claude at the foot.
import { useEffect, useRef, type ReactNode } from 'react'
import { CommentText } from './CommentText'
import type { ReviewComment } from './types'
import { fmt } from './edit'
import { typingIn } from './keys'

export function CommentsDock(p: {
  comments: ReviewComment[]
  active: string | null
  placing: boolean
  asText: string
  handed: { text: string; ok: boolean } | null
  onAdd: () => void
  onPick: (c: ReviewComment) => void
  onSave: (id: string, text: string) => void
  actions: (c: ReviewComment, edit: () => void) => ReactNode
  onCopy: () => void
  onClearDone: () => void
  onBack: () => void
}) {
  // Esc closes it, like Transcript, once nothing else has a use for that Esc.
  const back = useRef(p.onBack)
  back.current = p.onBack
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && !typingIn(e.target) && !document.querySelector('.glass-panel') && back.current()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  const open = p.comments.filter((c) => !c.resolved)
  const done = p.comments.filter((c) => c.resolved)
  const list = (cs: ReviewComment[]) => (
    <ol className="comment-list">
      {cs.map((c) => (
        <li key={c.id} className={`${c.resolved ? 'done' : ''} ${c.id === p.active ? 'on' : ''}`}>
          <div className="comment-top">
            <span className="comment-n">{p.comments.indexOf(c) + 1}</span>
            <button className="comment-time" onClick={() => p.onPick(c)}>
              {fmt(c.t)}
            </button>
            {c.resolved && <DoneGlyph />}
          </div>
          <CommentText c={c} actions={(edit) => p.actions(c, edit)} onSave={(text) => p.onSave(c.id, text)} />
        </li>
      ))}
    </ol>
  )
  const handed = p.handed?.text === p.asText ? p.handed : null
  return (
    <section className="comments" aria-label="Comments">
      <div className="dock-scroll">
        {p.placing && (
          <p className="comment-placing">
            <span>Now click the spot in the video you want changed.</span>
            <button className="reset-btn" onClick={p.onAdd}>
              Cancel
            </button>
          </p>
        )}
        {!p.comments.length && !p.placing && (
          <div className="dock-none">
            <p>No comments yet</p>
            <button className="reset-btn" onClick={p.onAdd}>
              Add a comment
            </button>
          </div>
        )}
        {open.length > 0 && (
          <>
            <h2>
              Open <span className="count">{open.length}</span>
            </h2>
            {list(open)}
          </>
        )}
        {done.length > 0 && (
          <>
            <h2>
              Done <span className="count">{done.length}</span>
            </h2>
            {list(done)}
          </>
        )}
      </div>
      {(open.length > 0 || done.length > 0) && (
        <div className="dock-foot">
          {handed?.ok && (
            <p className="muted small waiting" role="status">
              Copied. Paste them into your chat with Claude.
            </p>
          )}
          {handed?.ok === false && (
            <div className="waiting" role="status">
              <p className="muted small">The browser blocked copying. Copy this text instead:</p>
              <textarea className="comment-edit" readOnly rows={5} aria-label="Comments as text" value={p.asText} onFocus={(e) => e.currentTarget.select()} onKeyDown={(e) => e.stopPropagation()} />
            </div>
          )}
          {open.length > 0 && (
            <button className="btn primary send-agent" onClick={p.onCopy} title="Copy every open comment as text, with its time">
              Copy for Claude ({open.length})
            </button>
          )}
          {done.length > 0 && (
            <button className="btn clear-done" onClick={p.onClearDone} title="Delete every comment that's marked done">
              Clear done ({done.length})
            </button>
          )}
        </div>
      )}
    </section>
  )
}

export function DoneGlyph() {
  return (
    <svg className="comment-tick" viewBox="0 0 12 12" width="12" height="12" aria-label="Done" role="img" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.75 6.25 5 8.5l4.25-5" />
    </svg>
  )
}
