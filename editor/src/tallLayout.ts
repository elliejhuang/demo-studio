// A window taller than 900px: the timeline's rows get some of the extra height. (See also tall.css; the video's size is in
// glassPlace.ts.)
import { useEffect, useState } from 'react'

export const TALL_FROM = 900
export const tallBy = (vh: number) => Math.max(0, vh - TALL_FROM)

// The timeline's clips row and lanes: taller in a tall window, up to a limit.
export const rowHeights = (vh: number) => ({
  MAIN_H: 88 + Math.round(Math.min(32, tallBy(vh) * 0.16)),
  LANE_H: 36 + Math.round(Math.min(12, tallBy(vh) * 0.04)),
})

export function useRowHeights() {
  const [vh, setVh] = useState(() => window.innerHeight)
  useEffect(() => {
    const on = () => setVh(window.innerHeight)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return rowHeights(vh)
}
