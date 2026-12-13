export interface Cover {
  enabled: boolean
  height: number
  theme: 'light' | 'dark'
  label: string
  url: string
}

const icon = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

export function BrowserHeader({ cover }: { cover: Cover }) {
  return (
    <div className={`chrome ${cover.theme}`} style={{ height: `${cover.height}%` }}>
      <div className="chrome-tabs">
        <span className="dots">
          <i />
          <i />
          <i />
        </span>
        <span className="tab">
          <span className="fav" />
          <span className="tab-title">{cover.label || 'New Tab'}</span>
          <span className="x">×</span>
        </span>
        <span className="plus">+</span>
      </div>
      <div className="chrome-bar">
        <svg {...icon}>
          <path d="M19 12H5M12 19l-7-7 7-7" />
        </svg>
        <svg {...icon} className="dim">
          <path d="M5 12h14M12 5l7 7-7 7" />
        </svg>
        <svg {...icon}>
          <path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5" />
        </svg>
        <span className="omni">
          <svg {...icon}>
            <rect x="5" y="11" width="14" height="9" rx="2" />
            <path d="M8 11V8a4 4 0 0 1 8 0v3" />
          </svg>
          <span className="omni-text">{cover.url}</span>
        </span>
        <span className="avatar" />
        <svg viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="5" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="12" cy="19" r="1.8" />
        </svg>
      </div>
    </div>
  )
}
