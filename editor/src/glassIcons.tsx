// The Glass icons: one 16px line each, drawn as in the Glass mockups.
const PATHS = {
  zoom: 'M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10zM10.8 10.8L14 14M7 5v4M5 7h4',
  speed: 'M2.6 11.5a6 6 0 1 1 10.8 0M8 9.5l2.6-3.4',
  text: 'M3 5V3h10v2M8 3v10M6.3 13h3.4',
  sound: 'M2.5 6.2v3.6H5L8.2 12.5v-9L5 6.2zM10.8 6a3 3 0 0 1 0 4M12.6 4.2a5.4 5.4 0 0 1 0 7.6',
  music: 'M6 12.2V3.7l7-1.4v8.4M6 12.2a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 0 1 3.6 0zM13 10.7a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 0 1 3.6 0z',
  blur: 'M8 2s4.5 4.6 4.5 7.7a4.5 4.5 0 0 1-9 0C3.5 6.6 8 2 8 2z',
  spot: 'M8 10.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM2 5V2h3M11 2h3v3M14 11v3h-3M5 14H2v-3',
  layer: 'M2 3h9v7H2zM5 12.8h9V6',
  cc: 'M2 3.5h12v9H2zM6.8 7a1.4 1.4 0 1 0 0 2M11.3 7a1.4 1.4 0 1 0 0 2',
  split: 'M8 2v12M5 5.5L2.5 8 5 10.5M11 5.5L13.5 8 11 10.5',
  freeze: 'M8 2v12M2.8 5l10.4 6M13.2 5L2.8 11',
  detach: 'M2 4h12M2 8h5M10 8h4M2 12h12',
  swap: 'M3 5.5h9.5L10 3M13 10.5H3.5L6 13',
  pause: 'M5.5 3v10M10.5 3v10',
  scenes: 'M2 4h12v8H2zM6 4v8M10 4v8',
  comment: 'M2.5 3h11v8H7.5l-3 2.5V11h-2z',
  marker: 'M4 14V2.5h8.5l-2 2.75 2 2.75H4',
  trash: 'M3 4.5h10M6 4.5V2.8h4v1.7M4.5 4.5l.5 8.7h6l.5-8.7',
  look: 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM8 2v12M8 5h4.8M8 8h6M8 11h4.8',
  image: 'M2 3h12v10H2zM2 11l3.5-3.5 3 3L10.5 9l3.5 2.5',
  window: 'M2 3h12v10H2zM2 6h12',
  frame: 'M2.5 2.5h11v11h-11zM5.5 5.5h5v5h-5z',
  cursor: 'M4 2.5l8.8 5.2-4 1-1.7 4z',
  export: 'M8 10V2.5M5 5.3l3-3 3 3M3 9.5V13h10V9.5',
  history: 'M2.5 8a5.5 5.5 0 1 0 1.8-4.1L2.5 5.5M2.5 2.5v3h3M8 5v3.2l2 1.3',
  side: 'M2 3h12v10H2zM6 3v10',
  transcript: 'M3 4h10M3 7h7M3 10h10M3 13h5',
  wand: 'M3 13l7-7M11.5 2v3M10 3.5h3M13 7.5v2M12 8.5h2M6.5 2.5v2M5.5 3.5h2',
  level: 'M3 6v4M5.5 4v8M8 2.5v11M10.5 5v6M13 6.5v3',
  undo: 'M5.5 3L2.5 6l3 3M2.5 6h7a4 4 0 0 1 0 8H7',
  help: 'M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM6.2 6.3a1.8 1.8 0 1 1 2.5 1.7c-.5.2-.7.6-.7 1.1M8 11.3v.01',
  import: 'M8 2.5V10M5 7.2l3 3 3-3M3 9.5V13h10V9.5',
  plus: 'M8 3v10M3 8h10',
  close: 'M4 4l8 8M12 4l-8 8',
  fade: 'M2 13L14 3v10z',
  canvas: 'M2 3h12v10H2zM4.5 7.5v-2h2M11.5 8.5v2h-2',
}
export type IconName = keyof typeof PATHS

export const GlassIcon = ({ n }: { n: IconName }) => (
  <svg className="g-icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
    <path d={PATHS[n]} />
  </svg>
)
