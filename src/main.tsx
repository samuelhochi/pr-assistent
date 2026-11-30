import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App';

createRoot(document.getElementById('root')!).render(<App />);

// Offline-Betrieb: Service Worker nur in der ausgelieferten Fassung (http/https, nicht file://).
if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !location.search.includes('nosw')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => undefined);
  });
}
