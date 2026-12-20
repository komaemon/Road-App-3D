import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AppErrorBoundary } from './components/ErrorFallback.tsx';
import './index.css';

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    try {
      const swUrl = new URL('./sw.js', window.location.href).toString();
      navigator.serviceWorker
        .register(swUrl, { scope: './' })
        .then((reg) => reg.update().catch(() => undefined))
        .catch(() => {
          // Service worker registration failure should not block rendering
        });
    } catch {
      // Ignore invalid URL or restricted browser contexts
    }
  });
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>,
  );
}
