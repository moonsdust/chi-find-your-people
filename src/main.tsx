import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

// Remember whether the person last used a mouse/finger or the Tab key, so text boxes can skip their
// focus ring when clicked (the blinking cursor already shows where you are) but keep it for keyboard
// users. Only Tab counts as keyboard, so typing into a clicked box doesn't bring the ring back.
// See [data-input="pointer"] in index.css.
const root = document.documentElement
window.addEventListener('pointerdown', () => (root.dataset.input = 'pointer'), true)
window.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') root.dataset.input = 'keyboard'
}, true)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
