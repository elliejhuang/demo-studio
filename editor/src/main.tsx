import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './glass-reset.css'
import './index.css'
import App from './App.tsx'
import './glass.css'
import './glass-panels.css'
import './glass-parts.css'
import './glass-export.css'
import './glass-narrow.css'
import './glass-timeline.css'
import './glass-blocks.css'
import './glass-fields.css'
import './glass-things.css'
import './glass-lists.css'
import './glass-sides.css'
import './glass-words.css'
import './glass-cards.css'

// The Glass look is the editor's alone: the page an export is made from never gets it.
if (!new URLSearchParams(window.location.search).has('export')) document.documentElement.classList.add('glass')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
