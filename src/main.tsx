import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import './ui/menus.css';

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

declare global {
  interface Window {
    __bootStarted?: boolean;
    __bootDone?: () => void;
    __bootError?: (text: string) => void;
  }
}

window.__bootStarted = true;

/** Any error while drawing the screens shows on the boot card (index.html) instead of a blank white page. */
class ShowErrors extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    window.__bootError?.(text);
  }
  componentDidMount() {
    window.__bootDone?.();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ShowErrors>
      <App />
    </ShowErrors>
  </StrictMode>,
);
