import '@fontsource-variable/kumbh-sans';
import '@fontsource-variable/noto-sans-devanagari';
import '@fontsource-variable/noto-serif-display/standard-italic.css';
import '@fontsource-variable/plus-jakarta-sans';
import './styles/base.css';
import './styles/home.css';
import './styles/app.css';
import './styles/ai.css';
import './styles/account.css';

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';

// Clean up any service worker left over from an earlier build (only on http/https origins).
if ('serviceWorker' in navigator && /^https?:$/.test(window.location.protocol)) {
  navigator.serviceWorker.getRegistrations().then((list) => list.forEach((reg) => reg.unregister())).catch(() => {});
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
