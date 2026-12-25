import { TEXT_FONTS } from './overlay'

// The font menu, for one text or for every caption. Plain letters stay in it: typing one picks a font, and
// must not also run the editor's own shortcut for that letter. Escape, undo and the like still work.
export function FontField({ font, onChange }: { font?: string; onChange: (font: string | undefined) => void }) {
  return (
    <div className="field row text-font">
      <span>Font</span>
      <select className="select" aria-label="Font" value={font ?? ''} onKeyDown={(e) => e.key.length === 1 && !e.metaKey && !e.ctrlKey && e.stopPropagation()} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">System font</option>
        {/* A font a spec named that isn't in the list still shows as itself. */}
        {(font && !TEXT_FONTS.includes(font) ? [font, ...TEXT_FONTS] : TEXT_FONTS).map((f) => (
          <option key={f} value={f}>
            {f}
          </option>
        ))}
      </select>
    </div>
  )
}
