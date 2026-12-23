import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// When a newer service worker takes control after deployment, reload once so
// returning users never remain stuck on an outdated cached bundle.
if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  let refreshing = false;
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || refreshing) return;
    refreshing = true;
    window.location.reload();
  });
}

createRoot(document.getElementById('root')!).render(<App />);
