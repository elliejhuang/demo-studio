// Keyboard helpers for the one-key shortcuts (C, T, M).

// Whether keys pressed now type text: focus in a text box, a text area or editable text. A
// checkbox, switch, range, select or button doesn't count, so one-key shortcuts (C, T, M) still
// work after you've clicked one. Focus left on something no longer on the page doesn't either.
const NOT_TEXT = new Set(['button', 'checkbox', 'color', 'file', 'hidden', 'image', 'radio', 'range', 'reset', 'submit'])
export function typingIn(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement) || !target.isConnected) return false
  if (target.isContentEditable) return true
  if (target instanceof HTMLTextAreaElement) return !target.readOnly && !target.disabled
  if (target instanceof HTMLInputElement) return !NOT_TEXT.has(target.type) && !target.readOnly && !target.disabled
  return false
}

// The letter a key press means for a one-key shortcut: the key's own letter, or (on a keyboard
// that types other letters, like Cyrillic) the letter printed where it sits on a US keyboard.
export function shortcutLetter(e: KeyboardEvent): string {
  if (/^[a-z]$/i.test(e.key)) return e.key.toLowerCase()
  return /^Key[A-Z]$/.test(e.code) ? e.code.slice(3).toLowerCase() : ''
}
