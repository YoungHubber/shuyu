// platform.js — what the page can borrow from Claude: a voice, dictation, answers, storage, downloads, the desktop window.
// Every one of them may be missing; the app has to stay useful without it.
import { signal } from './core.js';

export const cap = { tts: null, dict: null, ask: null, dl: null, desktop: null, db: null, uid: null };
/** Bumped whenever a capability arrives or goes away. */
export const capTick = signal(0);
const bump = () => { capTick.v = capTick.v + 1; };
const use = name => { try { return window.claude?.use ? Promise.resolve(window.claude.use(name)).catch(() => null) : Promise.resolve(null); } catch { return Promise.resolve(null); } };

export const toast = signal(null);
let toastTimer = 0;
export function notify(text, action) {
  clearTimeout(toastTimer);
  toast.v = { text, action, id: Date.now() };
  toastTimer = setTimeout(() => { toast.v = null; }, action ? 7000 : 3600);
}

/** Short news for screen readers only. */
export const spoken = signal('');
export const announce = text => { spoken.v = ''; setTimeout(() => { spoken.v = text; }, 60); };

/* ---------- voice ---------- */
/** What is being read right now: key of the button that started it, and which chunk is sounding. */
export const voice = signal({ key: null, chunk: -1 });
const IDLE = { key: null, chunk: -1 };
let asked = false;
/** Has the reader pressed a speaker button since the page opened? Only then may a card start talking by itself. */
export const soundWelcome = () => asked;
let ticket = 0, msPerChar = 68, forbidden = false;
export const voicePrefs = { rate: 1, name: '' };

const synth = typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined' ? speechSynthesis : null;
// Voices arrive late, and iOS does not announce them: look again a few times.
if (synth) { try { synth.getVoices(); synth.addEventListener?.('voiceschanged', bump); for (const ms of [400, 1500, 4000]) setTimeout(() => { if (!cap.tts && browserVoice()) bump(); }, ms); } catch { /* some web views throw */ } }
function browserVoice() {
  const all = synth ? synth.getVoices().filter(v => /^en/i.test(v.lang)) : [];
  const liked = [/natural/i, /ava|allison|samantha|evan|zoe/i, /google us/i, /aria|jenny|guy/i];
  for (const r of liked) { const v = all.find(x => r.test(x.name) && /us/i.test(x.lang)); if (v) return v; }
  return all.find(v => /us/i.test(v.lang)) || all[0] || null;
}
export const canSpeak = () => !forbidden && (!!cap.tts || (!!synth && !!browserVoice()));

export function stopVoice() {
  ticket++;
  voice.v = IDLE;
  cap.tts?.stop().catch(() => {});
  if (synth) synth.cancel();
}

/**
 * Read text aloud. `parts` is a string or the chunks of one sentence.
 * With { shadow: true } the chunks are spoken one by one, each followed by a silence long enough to repeat it.
 * Pressing the same button again stops the reading.
 */
export async function speak(key, parts, { shadow = false, rate = voicePrefs.rate } = {}) {
  if (voice.v.key === key) return stopVoice();
  const my = ++ticket, list = (Array.isArray(parts) ? parts : [parts]).map(s => String(s).trim()).filter(Boolean);
  if (!list.length || forbidden) return; asked = true;
  if (synth) synth.cancel();
  voice.v = { key, chunk: list.length > 1 ? 0 : -1 };
  try {
    if (cap.tts) await claudeVoice(my, key, list, shadow, rate);
    else if (synth) await deviceVoice(my, key, list, shadow, rate);
  } catch (e) {
    const code = e?.code;
    if (code === 'not_granted') { forbidden = true; bump(); }
    else if (code === 'unavailable') { cap.tts = null; bump(); }
    else if (code === 'rate_limited') notify('朗读用得太密了，过一会儿再试');
    else if (code === 'busy') notify('正在听写，先停下再朗读');
    else if (code === 'no_gesture') notify('刚停过朗读，过几秒再点');
    else if (code === 'upstream_error') notify('这一句没读出来，再点一次试试');
  } finally {
    if (my === ticket) voice.v = IDLE;
  }
}
const gapAfter = s => Math.min(2000, 700 + s.length * 45);
async function claudeVoice(my, key, list, shadow, rate) {
  const t = cap.tts, off = [], opt = { language: 'en', rate };
  if (voicePrefs.name) opt.voice = voicePrefs.name;
  const text = list.join(' '), ends = []; let n = 0;
  for (const p of list) ends.push(n += p.length + 1);
  const at = i => { if (my === ticket && voice.v.chunk !== i) voice.v = { key, chunk: i }; };
  try {
    if (shadow) {
      off.push(t.onLine(({ id }) => at(Number(id))));
      await t.speak(list.map((p, i) => ({ text: p, id: String(i), gapBeforeMs: i ? gapAfter(list[i - 1]) : 0 })), opt);
    } else {
      if (list.length > 1) off.push(t.onPosition(({ ms }) => { const c = ms * rate / msPerChar, i = ends.findIndex(e => c < e); at(i < 0 ? list.length - 1 : i); }));
      const r = await t.speak(text, opt);
      if (r?.playedMs > 900) msPerChar = 0.6 * msPerChar + 0.4 * (r.playedMs * rate / text.length);
    }
  } finally { off.forEach(f => f()); }
}
function deviceVoice(my, key, list, shadow, rate) {
  const v = browserVoice();
  const one = (text, onWord) => new Promise((done, fail) => {
    const u = new SpeechSynthesisUtterance(text);
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-US';
    u.rate = rate;
    if (onWord) u.onboundary = e => onWord(e.charIndex);
    u.onend = done; u.onerror = e => (e.error === 'canceled' || e.error === 'interrupted') ? done() : fail({ code: 'upstream_error' });
    synth.speak(u);
  });
  const at = i => { if (my === ticket) voice.v = { key, chunk: i }; };
  if (!shadow) {
    const ends = []; let n = 0; for (const p of list) ends.push(n += p.length + 1);
    return one(list.join(' '), list.length > 1 ? c => { const i = ends.findIndex(e => c < e); if (i >= 0 && i !== voice.v.chunk) at(i); } : null);
  }
  return (async () => {
    for (let i = 0; i < list.length && my === ticket; i++) { at(i); await one(list[i]); await new Promise(r => setTimeout(r, gapAfter(list[i]))); }
  })();
}

/* ---------- dictation ---------- */
export const mic = signal({ key: null, state: 'idle', partial: '' });
let sink = null, waiting = null, starts = 0, spokenIn = 'en';   // `waiting`: the box that listens as soon as the previous one has its last words
const QUIET = { key: null, state: 'idle', partial: '' };
export const canListen = () => !!cap.dict;
function wireDictation(d) {
  d.onPartial(({ text }) => { if (mic.v.key) mic.v = { ...mic.v, partial: text }; });
  d.onFinal(({ text }) => { sink?.(text); if (mic.v.key) mic.v = { ...mic.v, partial: '' }; });
  d.onState(({ state, reason }) => {
    if (state !== 'idle') { if (mic.v.key) mic.v = { ...mic.v, state }; else if (state !== 'finishing') d.stop().catch(() => {}); return; }      // never open without a box that shows it
    if (waiting) { sink = waiting.sink; mic.v = { key: waiting.key, state: 'starting', partial: '' }; waiting = null; return; }
    mic.v = QUIET;
    if (reason === 'not_granted' || (reason === 'unavailable' && spokenIn === 'en')) { cap.dict = null; bump(); }
    if (reason === 'rate_limited') notify('听写暂时用不了，过一会儿再试');
  });
}
/** Call straight from a click. `onText` receives each settled piece of speech. */
export function listen(key, onText, language = 'en') {
  const d = cap.dict;
  if (!d) return;
  if (mic.v.key === key && mic.v.state !== 'finishing') { stopListening(); return; }
  if (voice.v.key) stopVoice();
  if (mic.v.key) { if (mic.v.state !== 'finishing') d.stop().catch(() => {}); waiting = { key, sink: onText }; }
  else { sink = onText; mic.v = { key, state: 'starting', partial: '' }; }
  const my = ++starts; spokenIn = language;
  d.start({ language }).catch(e => {
    if (my !== starts || e?.code === 'stopped') return;                                              // a later press has taken over, or it was stopped on purpose
    waiting = null; mic.v = QUIET;
    if (e?.code === 'unavailable' && language !== 'en') notify('这里不能听写中文，打字也一样');
    else if (e?.code === 'not_granted' || e?.code === 'unavailable') { cap.dict = null; bump(); notify('这里不能用麦克风，直接打字也一样'); }
    else if (e?.code === 'upstream_error' || e?.code === 'rate_limited') notify('没听到声音，再点一次话筒试试');
  });
}
/** The box is going away. */
export function hangUp(key) { if (waiting?.key === key) waiting = null; else if (mic.v.key === key) stopListening(); }
/** Resolves once the last words have reached the box. */
export const stopListening = () => { waiting = null; return cap.dict && mic.v.key ? cap.dict.stop().catch(() => {}) : Promise.resolve(); };

/* ---------- asking Claude ---------- */
export const canAsk = () => !!cap.ask;
/** Claude was there but the reader (or the organisation) said no, for as long as this page is open. */
export const askRefused = signal(false);
const ASK_ERROR = {
  rate_limited: 'Claude 现在有点忙，或你的用量到上限了，过一会儿再试', session_expired: '登录过期了，重新登录后再试',
  refused: 'Claude 没有回答这个请求，换个说法试试', invalid_json: '回答的格式不对，再试一次', empty_completion: 'Claude 没有给出内容，再试一次',
  prompt_too_large: '内容太长了，分段来', upstream_error: '连接中断了，再试一次',
};
export const REFUSED = '没有得到使用 Claude 的许可，其余功能照常可用。想用的话，重新打开页面再试。';
const GONE = new Set(['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed']);
/** Ask for JSON. Rejects with {code, text} where text is ready to show; code 'cancelled' needs no message. */
export async function askJSON(prompt, { signal: abort, tier = 'default', cache } = {}) {
  if (!cap.ask) throw { code: 'gone', text: '这里没有连上 Claude' };
  try {
    const opt = { modelTier: tier };
    if (abort) opt.signal = abort;
    if (cache !== undefined) opt.cache = cache;
    return await cap.ask.json(prompt, opt);
  } catch (e) {
    if (e?.code === 'invalid_json' && e.text) {                       // usually LaTeX with single backslashes
      const a = e.text.search(/[{[]/), b = Math.max(e.text.lastIndexOf('}'), e.text.lastIndexOf(']'));
      try { return JSON.parse(e.text.slice(a, b + 1).replace(/\\(?:(["\\/bfnrt])|u(?=[0-9a-fA-F]{4})|)/g, (m, ok) => ok || m.length > 1 ? m : '\\\\')); } catch { /* not that */ }
    }
    if (GONE.has(e?.code)) { cap.ask = null; askRefused.v = true; bump(); throw { code: 'gone', text: REFUSED }; }
    throw { code: e?.code || 'upstream_error', text: ASK_ERROR[e?.code] || ASK_ERROR.upstream_error };
  }
}

/* ---------- files and clipboard ---------- */
export async function copyText(text, done = '已复制') {
  try { await navigator.clipboard.writeText(text); notify(done); return true; } catch { notify('浏览器不让复制，请手动选中'); return false; }
}
/** Opened as an ordinary web page, not inside Claude. */
export const alone = !window.claude;
export const canSave = () => !!cap.dl || alone;
export async function saveFile(filename, text, type = 'application/json') {
  if (alone) { const a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type })); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000); return true; }
  if (!cap.dl) return copyText(text, '已复制到剪贴板');
  try { await cap.dl.save({ filename, data: new Blob([text], { type }) }); return true; } catch (e) {
    if (e?.code === 'declined') return false;
    if (e?.code === 'rate_limited') notify('上一次保存还没确认，稍等再点'); else { cap.dl = null; bump(); notify('这里不能保存文件，再点一次会改为复制'); }
    return false;
  }
}

/* ---------- start ---------- */
export function connect() {
  use('tts').then(t => { if (t) { cap.tts = t; t.setRate?.(voicePrefs.rate)?.catch?.(() => {}); t.onState?.(({ state, reason }) => { if (state === 'idle' && reason === 'not_granted') { forbidden = true; bump(); } }); bump(); } });
  use('dictation').then(d => { if (d) { cap.dict = d; wireDictation(d); bump(); } });
  use('sample').then(s => { if (s) { cap.ask = s; bump(); } });
  use('downloads').then(d => { if (d) { cap.dl = d; bump(); } });
  use('desktop').then(d => { if (d) { cap.desktop = d; bump(); } });
  return Promise.all([use('db'), use('user')]).then(async ([db, user]) => {
    const uid = user ? await Promise.resolve(user.id()).catch(() => null) : null;
    if (db && uid) { cap.db = db; cap.uid = uid; bump(); return true; }
    return false;
  });
}
