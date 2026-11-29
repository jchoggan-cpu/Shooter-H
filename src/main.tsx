import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

// Dev only: `?insets=top,right,bottom,left` (px) fakes a notched phone's safe-area insets by overriding the
// --sat / --sar / --sab / --sal variables styles.css reads from env(safe-area-inset-*). Used by the touch smoke.
if (import.meta.env.DEV) {
  const insets = new URLSearchParams(window.location.search).get('insets');
  if (insets) {
    const [t = 0, r = 0, b = 0, l = 0] = insets.split(',').map((v) => Math.max(0, Number(v) || 0));
    const root = document.documentElement.style;
    root.setProperty('--sat', `${t}px`);
    root.setProperty('--sar', `${r}px`);
    root.setProperty('--sab', `${b}px`);
    root.setProperty('--sal', `${l}px`);
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
