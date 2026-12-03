import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

// Prevent iOS Safari text-selection loupe & long-press copy menu across the UI
const isEditableTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === 'TEXTAREA' ||
    (target.tagName === 'INPUT' &&
      !['checkbox', 'radio', 'range', 'file', 'button'].includes(
        (target as HTMLInputElement).type
      ))
  );
};

document.addEventListener('selectstart', (e) => {
  if (!isEditableTarget(e.target)) e.preventDefault();
});

document.addEventListener('contextmenu', (e) => {
  if (!isEditableTarget(e.target)) e.preventDefault();
});

// Purge any legacy Workbox cache that intercepted CheerpJ HTTP Range requests
if ('caches' in window) {
  void window.caches.delete('cheerpj-runtime-cache').catch(() => {});
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
