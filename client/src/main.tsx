import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
// Bundled Noto fonts (OFL-1.1): Tamil and Devanagari render the same on every device, offline too.
import '@fontsource-variable/inter';
import '@fontsource/instrument-serif';
import '@fontsource-variable/noto-sans';
import '@fontsource-variable/noto-sans-tamil';
import '@fontsource-variable/noto-sans-devanagari';
import './index.css';
import { applyLook, loadSettings } from './state';

// Apply theme + text size before the first paint, so there is no flash of the wrong look.
applyLook(loadSettings());

// Offline shell (production build only; the dev server serves modules that shouldn't be cached).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => undefined));
}

const root = document.getElementById('root');
if (!root) throw new Error('index.html has no #root element');
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
