// Shown on the video while a mode waits for a click there (Comment). It takes no clicks itself, so
// a press on it lands on the video under it.
export function StageHint({ children, esc }: { children: string; esc: string }) {
  return (
    <div className="stage-hint" data-stage-hint role="status">
      <span>{children}</span>
      <span className="stage-hint-esc">
        <kbd>Esc</kbd> {esc}
      </span>
    </div>
  )
}
