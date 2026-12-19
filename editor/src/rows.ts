// The timeline's rows, top to bottom. Their order is yours to change (drag a row by its name):
// a view setting kept on this Mac, not in the project, so the export and the review agent never
// see it.
// 'audio' is clips' detached sound (detach.ts): it only shows once there is some.
export type RowId = 'layers' | 'clips' | 'audio' | 'zoom' | 'speed' | 'text' | 'sound'
export const ROW_IDS: RowId[] = ['layers', 'clips', 'audio', 'zoom', 'speed', 'text', 'sound']
export const ROW_NAMES: Record<RowId, string> = { layers: 'Clips 2', clips: 'Clips', audio: 'Clip audio', zoom: 'Zoom', speed: 'Speed', text: 'Text', sound: 'Sound' }
export const ORDER_KEY = 'demo-studio:timeline-rows'
export const sameOrder = (a: RowId[], b: RowId[]) => a.length === b.length && a.every((x, i) => x === b[i])
export function readOrder(raw: string | null = (() => {
  try {
    return localStorage.getItem(ORDER_KEY)
  } catch {
    return null
  }
})()): RowId[] {
  try {
    const v: unknown = JSON.parse(raw ?? 'null')
    if (Array.isArray(v) && v.every((id) => ROW_IDS.includes(id)) && new Set(v).size === v.length) {
      // An order kept before a row existed: the new row goes in its usual place (after the one
      // before it in the usual order).
      const o = [...v] as RowId[]
      for (const id of ROW_IDS)
        if (!o.includes(id)) {
          const prev = ROW_IDS[ROW_IDS.indexOf(id) - 1]
          o.splice(prev ? o.indexOf(prev) + 1 : 0, 0, id)
        }
      return o
    }
  } catch {
    // Nothing kept, or something unreadable: the usual order.
  }
  return ROW_IDS
}
// The row that holds what was just added (a zoom, a speed section, text, a sound), moved to just
// under the clips row so it's in view right away; the others keep their order. Unchanged when it's
// already there, or for the rows above the clips (On top).
export function raiseRow(order: RowId[], id: RowId): RowId[] {
  if (id === 'clips' || id === 'layers') return order
  const k = order.indexOf('clips')
  // Past a Clip audio row that sits right under the clips, which belongs with them.
  const under = order[k + 1] === 'audio' && id !== 'audio' ? k + 2 : k + 1
  if (order[under] === id) return order
  return insertRow(order, id, order.indexOf(id) < under ? under - 1 : under)
}
// The order with one row moved to place k.
export const insertRow = (o: RowId[], id: RowId, k: number) => {
  const rest = o.filter((x) => x !== id)
  return [...rest.slice(0, k), id, ...rest.slice(k)]
}
