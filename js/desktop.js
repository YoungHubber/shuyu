// desktop.js — extras when the page runs in its own desktop window: an icon, the number of waiting cards on it,
// and a system-wide shortcut that brings up the finder while you are writing somewhere else.
import { cap, notify } from './platform.js';
import * as S from './store.js';
import { plan } from './cards.js';

const KEY = 'Alt+Shift+M';
export const hasShortcut = () => !!cap.desktop?.globalShortcut;
const shortcutOn = () => !!S.memo('hotkey');
const allowed = async () => await cap.desktop?.permissions?.state('shortcuts').catch(() => '') === 'granted';
/** Is the shortcut really in force? The system asks again for every new version of the page. */
export const shortcutBound = async () => shortcutOn() && hasShortcut() && await allowed();
let show = () => {};

function icon() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#ffd21f'; g.beginPath(); g.roundRect(10, 10, 236, 236, 52); g.fill();
  g.fillStyle = '#000'; g.font = '900 142px "Song Head", "Songti SC", serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText('数', 128, 160);
  [['#d4291c', 44, 62], ['#0a5da8', 112, 72], ['#fff', 190, 22]].forEach(([f, x, w]) => { g.fillStyle = f; g.fillRect(x, 190, w, 16); });
  return c.toDataURL('image/png');
}
/** Called once when the page turns out to be running as an app. `open` brings up the finder. */
export async function dress(open) {
  show = open; const d = cap.desktop; if (!d?.app) return;
  try { await document.fonts.load('900 142px "Song Head"', '数'); await d.app.dock.setIcon(icon()); } catch { /* the stock icon stays */ }
  badge(); S.rev.sub(badge);
  if (await shortcutBound()) bind();
}
let last = null, timer = 0;
function badge() { clearTimeout(timer); timer = setTimeout(() => { const n = plan().due.length, t = n ? String(n) : ''; if (t !== last) { last = t; cap.desktop?.app?.dock.setBadge(t).catch(() => {}); } }, 800); }
const bind = () => cap.desktop.globalShortcut.register(KEY, () => { cap.desktop.window?.show().catch(() => {}); show(); }).catch(() => false);
/** From a click in preferences. */
export async function setShortcut(on) {
  if (!on) { S.memo('hotkey', 0); await cap.desktop.globalShortcut.unregister(KEY).catch(() => {}); return false; }
  const ok = await bind(); if (ok) S.memo('hotkey', 1); else notify('快捷键没有注册成功，可能被别的应用占用，或没有得到许可'); return !!ok;
}
