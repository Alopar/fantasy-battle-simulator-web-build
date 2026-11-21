import { t } from '../i18n/index.js';

let pending = false;
const subscribers = new Set();
const notify = () => { for (const refresh of subscribers) refresh(); };

export const isFullscreen = () => Boolean(document.fullscreenElement);
export const fullscreenAvailable = () => Boolean(document.fullscreenEnabled && document.documentElement.requestFullscreen);

/** Both controls reflect browser state, including exits through Escape. */
export function bindFullscreen(button, { checkbox = false, errorElement } = {}) {
 let disposed = false;
 const refresh = () => {
  const active = isFullscreen(), supported = fullscreenAvailable();
  button.disabled = pending || !supported;
  button.setAttribute(checkbox ? 'aria-checked' : 'aria-pressed', String(active));
  if (checkbox) button.dataset.kState = active ? 'checked' : 'empty';
  else {
   button.dataset.fullscreen = String(active);
   button.setAttribute('aria-label', t(active ? 'settings.exitFullscreen' : 'settings.enterFullscreen'));
  }
 };
 const toggle = async () => {
  if (pending || !fullscreenAvailable()) { refresh(); return; }
  if (errorElement) { errorElement.hidden = true; errorElement.textContent = ''; }
  pending = true;
  notify();
  try {
   if (isFullscreen()) await document.exitFullscreen();
   else await document.documentElement.requestFullscreen();
  } catch {
   if (!disposed && errorElement) {
    errorElement.textContent = t('settings.fullscreenError');
    errorElement.hidden = false;
   }
  } finally {
   pending = false;
   notify();
  }
 };
 const changed = () => { if (errorElement) errorElement.hidden = true; refresh(); };
 subscribers.add(refresh);
 document.addEventListener('fullscreenchange', changed);
 button.addEventListener(checkbox ? 'k-change' : 'click', toggle);
 refresh();
 return {
  refresh,
  dispose() {
   disposed = true;
   subscribers.delete(refresh);
   document.removeEventListener('fullscreenchange', changed);
   button.removeEventListener(checkbox ? 'k-change' : 'click', toggle);
  },
 };
}
