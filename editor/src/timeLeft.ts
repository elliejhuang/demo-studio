// How long is left, from the speed since this page first saw the export running. Nothing until
// there's enough of it to go on.
export function timeLeft(first: { at: number; done: number }, now: number, done: number, total: number): string | null {
  const secs = (now - first.at) / 1000
  const made = done - first.done
  if (secs < 15 || made < Math.max(30, total * 0.01)) return null
  const left = ((total - done) / made) * secs
  return left < 50 ? 'under a minute left' : `about ${Math.round(left / 60)} min left`
}
