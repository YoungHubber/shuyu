// store.js — everything the app remembers: answers, notes, preferences, saved cards.
//
// A card is not stored as a state ("due in nine days") but as the set of answers given to it, and its state is worked out from
// them. Sets can be joined in any order and any number of times, from any number of tabs and devices, and nothing gets lost; an
// answer that was taken back is marked as such and stays taken back everywhere. Everything else (notes, settings, own cards) is a
// map key -> value in which each value carries its own time, and the latest one wins.
// Local first. When the db capability is there, the same documents live under data/users/<id>/.
import { signal, dayStart, dayKey, addDays, hash, DAY, dayNumber, dayFrom } from './core.js';
import * as F from './fsrs.js';
import { cap, voicePrefs } from './platform.js';

const PREFIX = 'shuyu1:';
const local = {
  get(k) { try { return JSON.parse(localStorage.getItem(PREFIX + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); return true; } catch { return false; } },          // a private window, or full
  keys(start) { try { return Object.keys(localStorage).filter(k => k.startsWith(PREFIX + start)).map(k => k.slice(PREFIX.length)); } catch { return []; } },
  drop(k) { try { localStorage.removeItem(PREFIX + k); } catch { /* nothing to drop */ } },
};

/** Bumped on every change of stored data. */
export const rev = signal(0);
/** This browser refuses to keep data. While the db copy works that does no harm. */
export const unkept = signal(false);
/** 'asking' (is there a db?) · 'local' (this browser only) · 'loading' · 'ok' · 'late' (not reachable yet) · 'part' (some of it was refused) · 'off' (cannot write) */
export const sync = signal(window.claude?.use ? 'asking' : 'local');
setTimeout(() => { if (sync.v === 'asking') sync.v = 'local'; }, 5000);
/** Nothing is known yet about earlier progress: too soon to greet the reader as a newcomer. */
export const unsure = () => sync.v === 'asking' || sync.v === 'loading';
/** Becomes 1 when everything the db holds has been taken in for the first time. */
export const arrived = signal(0);

/* ---------- documents, and how two copies of one entry are joined ---------- */
const docs = new Map(), nowS = () => Math.round(Date.now() / 1000), mtime = v => (Array.isArray(v) ? v[7] : v?.m) || 0;
/** A change is always newer than what it replaces, even within one second or against a device whose clock runs ahead. */
const stamp = old => Math.max(nowS(), mtime(old) + 1);
/** Documents whose entries are sets: { r: { <second, base 36>_<page>: code }, f: { on, m } }. The code 0 means "taken back". */
const isDeck = name => name.startsWith('deck-'), isSet = name => isDeck(name) || name === 'said';
/** Documents that are about practice on certain days, and go when the reader clears the records. */
const DATED = /^(deck|srs|log|time)-/;
const secondOf = k => parseInt(k, 36);                       // stops at the underscore
/** Of two shelf marks the later one counts; of two made in the same second, on different devices, the one that puts away. */
const newer = (x, y) => mtime(x) > mtime(y) || (!!x && mtime(x) === mtime(y) && (x.on || 0) > (y?.on || 0));
/** Each page load signs what it writes, so that two tabs or devices never write under one name. */
const writer = Math.random().toString(36).slice(2, 5);
/** Answers up to this second were cleared by the reader. */
const cleared = () => docs.get('meta')?.x.cleared?.at || 0;
const sorted = v => JSON.stringify(v, Object.keys(v).sort()), same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b) || sorted(a) === sorted(b);
/** What copy `a` amounts to once `b` is known; `a` itself when `b` has nothing to add. Of two values of the same second the one in the db (`final`) stands. */
function join(name, a, b, final = false) {
  if (!b || typeof b !== 'object') return a; const gone = DATED.test(name) ? cleared() : 0;
  if (!isSet(name)) return gone && mtime(b) <= gone ? a : a === undefined || mtime(b) > mtime(a) || (final && mtime(b) === mtime(a) && !same(a, b)) ? (Array.isArray(b) ? [...b] : { ...b }) : a;
  let r = a?.r || {}, changed = false;
  for (const t in b.r) {
    if (gone && secondOf(t) <= gone) continue;
    const mine = r[t], v = mine === undefined ? b.r[t] : mine && b.r[t] ? Math.max(mine, b.r[t]) : 0;
    if (v !== mine) { if (!changed) { r = { ...r }; changed = true; } r[t] = v; }
  }
  const f = b.f && mtime(b.f) > gone && (!a?.f || newer(b.f, a.f)) ? { ...b.f } : a?.f;
  return changed || f !== a?.f ? (f ? { r, f } : { r }) : a;
}
/** The part of `mine` that is worth sending to a db that has `there`. */
function lacking(name, mine, there) {
  if (!isSet(name) || !there) return mine;
  const r = {}; for (const t in mine.r) if (there.r?.[t] !== mine.r[t] && there.r?.[t] !== 0) r[t] = mine.r[t];
  return { r, ...(newer(mine.f, there.f) && { f: mine.f }) };
}

function doc(name) {
  let d = docs.get(name);
  if (!d) docs.set(name, d = { name, x: {}, v: 0, there: null, dirty: new Set(), exists: undefined, busy: 0, again: false, refused: 0, retried: false, wipe: false, sent: 0, rest: 0 });
  return d;
}
let edition = 0, formerV = 0, saveTimers = new Map(), bumpQueued = false;
function touched() { edition++; if (!bumpQueued) { bumpQueued = true; queueMicrotask(() => { bumpQueued = false; rev.v = rev.v + 1; }); } }
function saveLocal(d) {
  if (saveTimers.has(d.name)) return;
  saveTimers.set(d.name, setTimeout(() => { saveTimers.delete(d.name); writeLocal(d); }, 120));
}
/** The account this page works for. If another tab has since signed in as somebody else, what is stored under the common names is theirs. */
let me = null;
const strangers = () => { const o = local.get('owner'); return !!me && !!o && o !== me; };
/** Another tab may have saved since: take in what is there before writing. */
function writeLocal(d) {
  if (strangers()) { local.set(`kept:${me}:${d.name}`, d.x); return; }
  if (takeIn(d.name, local.get('doc:' + d.name))) touched();
  if (!local.set('doc:' + d.name, d.x) && !unkept.v) unkept.v = true;
}
addEventListener('storage', e => {
  if (!e.key?.startsWith(PREFIX + 'doc:') || !e.newValue || strangers()) return;
  try { if (takeIn(e.key.slice(PREFIX.length + 4), JSON.parse(e.newValue))) { applyPrefs(); touched(); } } catch { /* not ours */ }
});
function takeIn(name, other, final = false) {
  if (!other || typeof other !== 'object') return false; const d = doc(name); let changed = false;
  for (const k in other) { const both = join(name, d.x[k], other[k], final); if (both !== d.x[k]) { d.x[k] = both; d.v++; changed = true; } }
  if (changed && name === 'meta') prune(); if (changed && name.startsWith('srs-')) formerV++; return changed;
}
function change(name, key, value) { const d = doc(name); d.x[key] = value; d.v++; d.dirty.add(key); saveLocal(d); schedule(d); touched(); }
const put = (name, key, value) => change(name, key, { ...value, m: stamp(docs.get(name)?.x[key]) });
for (const k of local.keys('doc:')) { const x = local.get(k); if (x && typeof x === 'object') doc(k.slice(4)).x = x; }

/* ---------- sync ---------- */
let base = null, confirmed = false, unsub = null, lateTimer = 0, dead = false;   // dead: this page has lost the db for good
const pushTimers = new Map();
const REFUSED = new Set(['invalid_argument', 'quota_exceeded', 'transform_error']), OVER = new Set(['not_granted', 'capability_disabled', 'capability_removed', 'revoked']);
/** What to tell the reader, once a document was written or refused. */
function settle() { if (dead) return; const all = [...docs.values()]; sync.v = !all.some(d => d.refused) ? 'ok' : all.some(d => d.exists) ? 'part' : 'off'; }
const size = d => JSON.stringify(d.x).length;
/** Write soon after the first change, and at most every second and a half while changes go on. Waiting for a quiet moment would leave a busy reader unsaved. */
function schedule(d, wait = 400) {
  if (!base || !confirmed || dead || (d.refused && size(d) >= d.refused)) return; d.refused = 0;                       // smaller than when it was refused: try again
  const at = Math.max(Date.now() + wait, d.sent + 1500, d.rest), t = pushTimers.get(d.name); if (t && t.at <= at) return; clearTimeout(t?.id);
  pushTimers.set(d.name, { at, id: setTimeout(() => { pushTimers.delete(d.name); push(d); }, at - Date.now()) });
}
const ahead = (name, mine, there) => join(name, there, mine) !== there;
/** `leaving`: the page may be gone in a moment, so nothing is asked first and nothing waited for. */
async function push(d, leaving = false) {
  if (!base || !confirmed || !(d.dirty.size || d.wipe) || d.refused || dead) return;
  if (d.busy && !(leaving && d.exists && !d.wipe)) { d.again = true; return; }
  const meta = docs.get('meta'); if (d.wipe && meta && (meta.dirty.size || meta.busy)) { schedule(d, 700); return; }   // first the news that everything was cleared
  d.busy++; d.sent = Date.now(); let keys = [...d.dirty]; const wipe = d.wipe, ref = cap.db.doc(`${base}/${d.name}`); d.dirty.clear(); d.wipe = false;
  try {
    if (wipe || (leaving && !d.exists && !d.retried && unkept.v)) { await ref.set({ x: { ...d.x } }); d.exists = true; }
    else {
      let there = d.there;
      if (!d.exists) {                                    // create it, unless another device got there first
        const found = await ref.get();
        if (found.exists) { there = found.data()?.x || {}; if (takeIn(d.name, there, true)) touched(); keys = Object.keys(d.x); }
        else { there = { ...d.x }; await ref.set({ x: there }); }
        d.exists = true;
      }
      const patch = {}; for (const k of keys) if (d.x[k] && ahead(d.name, d.x[k], there?.[k])) patch[k] = lacking(d.name, d.x[k], there?.[k]);
      if (Object.keys(patch).length) await ref.update({ x: patch });
    }
    d.retried = false; settle();
  } catch (e) {
    keys.forEach(k => d.dirty.add(k)); d.wipe ||= wipe;
    if (e?.code === 'invalid_argument' && d.exists && !wipe && !d.retried) { d.retried = true; d.exists = false; schedule(d, 800); }        // deleted elsewhere? then create it again, once
    else if (REFUSED.has(e?.code)) { d.refused = size(d); settle(); }                                       // this document only: too large, or no room for it
    else if (OVER.has(e?.code)) { dead = true; sync.v = 'off'; }
    else { if (e?.code === 'rate_limited') d.rest = Date.now() + 10000; sync.v = 'late'; schedule(d, 15000 + Math.random() * 10000); }
  } finally {
    d.busy--;
    if (d.again && !d.busy) { d.again = false; schedule(d); }
  }
}
/** What this browser holds belongs to one account. If somebody else signs in, put it aside, bring back theirs and start afresh. */
function claim(uid) {
  const was = local.get('owner'); local.set('owner', uid); if (!was || was === uid) return;
  for (const [n, t] of saveTimers) { clearTimeout(t); writeLocal(doc(n)); } saveTimers = new Map();
  for (const k of local.keys('doc:')) { local.set(`kept:${was}:${k.slice(4)}`, local.get(k)); local.drop(k); }
  const drafts = {}; for (const k of local.keys('ui:')) { drafts[k] = local.get(k); local.drop(k); } local.set(`kept:${was}:ui`, drafts);
  for (const k of local.keys(`kept:${uid}:`)) { const n = k.slice(`kept:${uid}:`.length), x = local.get(k) || {}; if (n !== 'ui') local.set('doc:' + n, x); else for (const [u, v] of Object.entries(x)) local.set(u, v); }
  docs.clear(); ui.clear(); dead = true; location.reload();                                          // nothing this page has shown so far belongs to the reader
}
/** Attach the viewer's private storage once it is known to be available. */
export function attach() {
  if (!cap.db || !cap.uid || unsub || dead) return;
  if (!me) claim(cap.uid); if (dead) return; me = cap.uid;
  base = 'data/users/' + cap.uid; sync.v = 'loading';
  clearTimeout(lateTimer); lateTimer = setTimeout(() => { if (sync.v === 'loading') sync.v = 'late'; }, 10000);
  unsub = cap.db.collection(base).onSnapshot(snap => {
    const live = !snap.metadata.fromCache, first = live && !confirmed, seen = new Set(); let changed = false;
    for (const s of [...snap.docs].sort((a, b) => (b.id === 'meta') - (a.id === 'meta'))) {        // first of all, whether anything was cleared
      const there = s.data()?.x, d = doc(s.id); seen.add(s.id); if (!there) continue;
      if (takeIn(s.id, there, true)) { changed = true; saveLocal(d); }
      if (!live) continue;
      d.exists = true; d.there = there;
      for (const k in d.x) if (ahead(s.id, d.x[k], there[k])) d.dirty.add(k); else d.dirty.delete(k);
      if (first && outdated(s.id, there)) d.wipe = true;
    }
    if (live) {
      clearTimeout(lateTimer); confirmed = true; settle();
      for (const d of docs.values()) {
        if (!seen.has(d.name) && !d.busy) { d.exists = false; d.there = null; Object.keys(d.x).forEach(k => d.dirty.add(k)); }
        if ((d.dirty.size || d.wipe) && !d.busy) schedule(d, 300);
      }
    }
    if (changed) { applyPrefs(); touched(); }
    if (first && restoring) { const t = restoring; restoring = null; importAll(t.text, t.at); }                   // what the cloud has cleared since must not undo a restoring
    if (first && !arrived.v) arrived.v = 1;
  }, e => {
    clearTimeout(lateTimer); unsub = null;
    if (OVER.has(e?.code) || e?.code === 'invalid_argument') { dead = true; sync.v = 'off'; return; }
    sync.v = 'late'; setTimeout(attach, 20000 + Math.random() * 10000);                              // a listener that ended this way needs a new one
  });
}
addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'hidden') return;
  for (const [n, t] of saveTimers) { clearTimeout(t); writeLocal(doc(n)); } saveTimers = new Map();
  for (const d of docs.values()) if (d.dirty.size || d.wipe) { clearTimeout(pushTimers.get(d.name)?.id); pushTimers.delete(d.name); push(d, true); }
});

/* ---------- cards: from answers to a state ---------- */
/* An answer is one number: study day * 8 + grade (1–4), or + 5 for "I can already say this" in the sift. */
const KNEW = 5, bornIn = id => new Date(parseInt(id.slice(2, 10), 36) || 0).toISOString().slice(0, 7);
const deck = id => 'deck-' + (id.includes('~') ? 't-' + id.split('-')[0] : id[0] === 'u' ? 'u-' + bornIn(id) : id[0]);
/** A state written by the first version of the app: the card's answers continue from there. */
const OLD = { f: 'say', s: 'say', c: 'say', n: 'say', p: 'write', e: 'write', x: 'think', l: 'think', u: 'mine' };
function former(id) { const a = docs.get('srs-' + (id.includes('~') ? 't-' + id.split('-')[0] : OLD[id[0]]))?.x[id]; return Array.isArray(a) && a[6] !== 3 && mtime(a) > cleared() ? a : null; }

/** Days until the next review after each of the four grades (0: again in this session). */
function spans(id, c, gap, target) {
  const wobble = hash(id + (c?.reps || 0)) * 2 - 1, iv = [1, 2, 3, 4].map(g => { const n = F.interval(F.next(c, gap, g).s, target); return n < 4 ? n : n + Math.round(wobble * Math.max(1, n * 0.06)); });
  iv[0] = 0; iv[1] = Math.min(iv[1], iv[2]); iv[2] = Math.max(iv[2], iv[1] + (iv[1] > 1 ? 1 : 0)); iv[3] = Math.max(iv[3], iv[2] + 1);
  return iv;
}
const states = new Map();
/** Everything that follows from the answers to one card; worked out again only when they change. */
function stateOf(id) {
  const e = docs.get(deck(id))?.x[id], old = former(id), target = prefs().retention, gone = cleared(), was = states.get(id);
  if (was && was.e === e && was.old === old && was.target === target && was.gone === gone) return was;
  let c = old && { s: old[1], d: old[2], reps: old[4], won: Math.max(0, old[4] - old[5]), lapses: old[5], again: old[8] ?? Math.max(old[5], old[4] - 1), day: dayNumber(old[3] * 1000), t: old[3], due: dayNumber(old[0] * 1000), g: old[6] === 1 ? 1 : 3 };
  const log = [], list = []; for (const k in e?.r) if (e.r[k] > 0 && e.r[k] < 8e8) { const t = secondOf(k); if (t > gone) list.push([t, e.r[k], k]); }
  let last = null;
  for (const [t, code] of list.sort((a, b) => a[0] - b[0] || (a[2] < b[2] ? -1 : 1))) {
    const g = code & 7, day = code >> 3;
    if (g === KNEW) { if (!c) { const s = 35 + hash(id) * 40; c = { s, d: 4, reps: 1, won: 1, lapses: 0, again: 0, day, t, due: day + F.interval(s, target), g: 3 }; } continue; }      // where there is a history, that counts for more
    const gap = c ? Math.max(0, day - c.day) : 0, n = F.next(c, gap, g);
    log.push([day, g, !c, gap > 0]); last = [c, gap, g];
    c = { s: n.s, d: n.d, reps: (c?.reps || 0) + 1, won: (c?.won || 0) + (g > 1 ? 1 : 0), lapses: (c?.lapses || 0) + (g === 1 && gap > 0 ? 1 : 0), again: (c?.again || 0) + (gap > 0 ? 1 : 0), day, t, due: day, g };
  }
  if (last && last[2] > 1) c.due = c.day + spans(id, last[0], last[1], target)[last[2] - 1];
  const f = old?.[6] === 2 && mtime(old) > mtime(e?.f) ? { on: 1, m: mtime(old) } : e?.f, off = !!f?.on && f.m > gone;
  if (off && !c) { const day = dayNumber(f.m * 1000); c = { s: 60, d: 4, reps: 0, won: 0, lapses: 0, again: 0, day, t: f.m, due: day + 60, g: 3 }; }
  /** won: how often it was known, which chooses the next face of a card · f: 0 in rotation · 1 failed today, comes back shortly · 2 put away by the reader */
  const view = c && { s: c.s, d: c.d, reps: c.reps, won: c.won, lapses: c.lapses, again: c.again, last: c.t * 1000, day: c.day, dueDay: c.due, due: dayFrom(c.due), f: off ? 2 : c.g === 1 ? 1 : 0 };
  const now = { e, old, target, gone, view, log }; states.set(id, now); return now;
}
export const card = id => stateOf(id).view;
export const recallNow = (c, now = Date.now()) => c.f === 2 ? 1 : F.recall(Math.max(0, (now - c.last) / DAY), c.s);
export const isDue = (c, now = Date.now()) => c.f !== 2 && c.dueDay <= dayNumber(now);
export const status = c => !c ? 'new' : c.f === 2 ? 'known' : c.f === 1 || c.s < 7 ? 'learning' : c.s < 30 ? 'young' : 'firm';
/** Days until the next review for grades 1–4. */
export function preview(id, now = Date.now()) { const c = card(id); return spans(id, c, c ? Math.max(0, dayNumber(now) - c.day) : 0, prefs().retention); }

/** Write down one answer. Returns the name under which it can be taken back. */
function answer(name, id, code, now) {
  const e = doc(name).x[id] || { r: {} }; let t = Math.max(Math.round(now / 1000), cleared() + 1); for (const k in e.r) t = Math.max(t, secondOf(k) + 1);   // after every other answer to this card, whatever the clocks say
  const k = t.toString(36) + '_' + writer; change(name, id, { ...e, r: { ...e.r, [k]: code } }); return k;
}
/** An answer is taken back for good, on every device. */
export function takeBack(id, k) { const name = deck(id), e = docs.get(name)?.x[id]; if (k && e?.r[k]) change(name, id, { ...e, r: { ...e.r, [k]: 0 } }); }

const undoStack = [];
export const canUndo = () => undoStack.length > 0;
export const forgetUndo = () => { undoStack.length = 0; };
export function grade(id, g, secs = 0, now = Date.now()) {
  secs = Math.min(180, Math.round(secs)); undoStack.push({ id, k: answer(deck(id), id, dayNumber(now) * 8 + g, now), secs, now }); if (undoStack.length > 80) undoStack.shift();
  spend(secs, now); return card(id);
}
export function undo() {
  const u = undoStack.pop(); if (!u) return null;
  if (u.k) { takeBack(u.id, u.k); spend(-u.secs, u.now); } else retire(u.id, u.on);
  return u.id;
}
/** The reader can already say it: skip the early repetitions and check back in a month or two. Returns what takeBack() needs, or null if the card has a history. */
export const markKnown = (id, now = Date.now()) => card(id) ? null : answer(deck(id), id, dayNumber(now) * 8 + KNEW, now);
/** Put a card away for good, or back into rotation. */
export function retire(id, on = true, undoable = false) {
  const name = deck(id), e = doc(name).x[id] || { r: {} }; if (undoable) undoStack.push({ id, on: status(card(id)) === 'known' });
  change(name, id, { ...e, f: { on: on ? 1 : 0, m: Math.max(stamp(e.f), mtime(former(id)) + 1, cleared() + 1) } });
}
/** Put a card at the front of the queue of new cards. */
export function wish(id, on = true) { put('wish', id, { on: on ? 1 : 0 }); }
export const wished = id => !!docs.get('wish')?.x[id]?.on;

/* ---------- the diary: counted from the answers; only the time spent is written down ---------- */
function spend(secs, now) { if (!secs) return; const day = dayKey(now), name = 'time-' + day.slice(0, 7), key = day + '~' + writer, old = docs.get(name)?.x[key]; change(name, key, { t: Math.max(0, (old?.t || 0) + secs), m: Math.max(stamp(old), cleared() + 1) }); }
const add = (v, k, n = 1) => { v[k] = (v[k] || 0) + n; }, on = (book, day) => { let v = book.get(day); if (!v) book.set(day, v = {}); return v; };
/** Totals per study day from one document; counted again only when it changes. */
function pages(d) {
  const gone = cleared(), from = `${d.v}/${gone}/${formerV}`; if (d.book && d.bookFrom === from) return d.book; const book = new Map();
  if (isDeck(d.name)) for (const id in d.x) for (const [day, g, first, later] of stateOf(id).log) { const v = on(book, new Date(day * DAY).toISOString().slice(0, 10)); add(v, 'n'); add(v, ' ahge'[g]); if (first) add(v, 'w'); else if (later) { add(v, 'r'); if (g > 1) add(v, 'p'); } }
  else for (const k in d.x) if (mtime(d.x[k]) > gone) { const v = on(book, k.split('~')[0]); for (const f in d.x[k]) if (f !== 'm') add(v, f, d.x[k][f]); }
  d.book = book; d.bookFrom = from; return book;
}
let book = null, bookFrom = -1;
/** Totals per study day, all devices together: Map day -> {n, a, h, g, e, w: new, r: seen again after a day or more, p: remembered then, t: seconds}. */
export function history() {
  if (book && bookFrom === edition) return book; const out = new Map();
  for (const d of docs.values()) if (/^(deck|time|log)-/.test(d.name)) for (const [day, w] of pages(d)) { const v = on(out, day); for (const f in w) add(v, f, w[f]); }                       // log-: from the first version
  book = out; bookFrom = edition; return out;
}
export const today = (now = Date.now()) => history().get(dayKey(now)) || {};
export function streak(h = history()) {
  let n = 0, t = dayStart(); if (!h.get(dayKey(t))?.n) t = addDays(t, -1);
  while (h.get(dayKey(t))?.n) { n++; t = addDays(t, -1); }
  return n;
}

/* ---------- preferences, notes, talks, own cards ---------- */
export const DEFAULTS = { newPerDay: 12, retention: 0.9, doms: [], off: [], rate: 1, voice: '', auto: false, deep: true };
const num = (x, lo, hi) => typeof x === 'number' && x >= lo && x <= hi, str = (x, most = 40000) => typeof x === 'string' && x.length <= most, names = x => Array.isArray(x) && x.every(y => str(y, 60)), yes = x => typeof x === 'boolean';
/** What each setting may be. A value that makes no sense, from a damaged backup, counts as not set. */
const FIT = { newPerDay: x => num(x, 0, 60), retention: x => num(x, 0.7, 0.97), doms: names, off: names, rate: x => num(x, 0.5, 2), voice: x => str(x, 60), auto: yes, deep: yes };
let prefCache = null, prefFrom = -1;
/* Each setting is stored under its own name with its own time: changing one on a new device leaves the others as they were. */
export function prefs() {
  if (prefCache && prefFrom === edition) return prefCache;
  const x = docs.get('prefs')?.x, p = { ...DEFAULTS }; for (const k in DEFAULTS) { const v = x?.[k] && 'v' in x[k] ? x[k].v : x?.p?.[k]; if (v !== undefined && FIT[k](v)) p[k] = v; }
  prefFrom = edition; return prefCache = p;
}
export function setPrefs(patch) { for (const [k, v] of Object.entries(patch)) put('prefs', k, { v }); applyPrefs(); }
export function applyPrefs() { const p = prefs(); voicePrefs.rate = p.rate; voicePrefs.name = p.voice; cap.tts?.setRate?.(p.rate)?.catch?.(() => {}); }
applyPrefs();

/* Notes, one document per domain (each may hold 256 KiB); `notes` alone is from an earlier version. */
export const NOTE_MAX = 4000;
const noteDoc = id => 'notes-' + id.split('-')[0], noteOf = id => { const a = docs.get(noteDoc(id))?.x[id], b = docs.get('notes')?.x[id]; return mtime(b) > mtime(a) ? b : a; };
export const note = id => noteOf(id)?.t || '';
export const setNote = (id, t) => change(noteDoc(id), id, { t: String(t).slice(0, NOTE_MAX), m: stamp(noteOf(id)) });
/** How often each whiteboard question was talked through: { id: times }. */
export function talks() {
  const out = {}; for (const [id, v] of Object.entries(docs.get('talks')?.x || {})) if (v.n) out[id] = v.n;
  for (const [id, e] of Object.entries(docs.get('said')?.x || {})) { const n = Object.values(e.r).filter(Boolean).length; if (n) out[id] = n + (out[id] || 0); } return out;
}
export const saveTalk = (id, now = Date.now()) => answer('said', id, dayNumber(now), now);
/** The days (numbers) on which it was talked through, oldest first. */
export const talkDays = id => [...new Set(Object.values(docs.get('said')?.x[id]?.r || {}).filter(d => d > 0 && d < 1e5))].sort((a, b) => a - b);

/* Own cards, one document per month (each may hold 256 KiB). A deleted card leaves only its id behind. */
const mineDocs = () => [...docs.values()].filter(d => d.name === 'mine' || d.name.startsWith('mine-'));
const mineDoc = id => docs.get('mine')?.x[id] ? 'mine' : 'mine-' + bornIn(id), ownCard = id => docs.get(mineDoc(id))?.x[id];
const OWN = { edit: v => str(v.bad) && str(v.good), term: v => str(v.en) && !!v.en, phrase: v => str(v.pat) && !!v.pat, formula: v => Array.isArray(v.seg) && v.seg.length > 0 && v.seg.every(x => Array.isArray(x) && str(x[0]) && str(x[1])), talk: v => str(v.ask) && Array.isArray(v.keys) && v.keys.length > 0 && v.keys.every(x => str(x)) };
const TEXT = ['en', 'zh', 'tex', 'read', 'def', 'note', 'why', 'bad', 'good', 'pat', 'talk', 'ask', 'src', 'title'], LIST = ['keys', 'hard', 'alt', 'also'], TALKS = ['state', 'explain', 'derive', 'defend'];
/** The record as the pages expect it, whatever a damaged file or an older version has written: a field of the wrong kind counts as empty. */
const whole = (id, v) => {
  const r = { ...v, id }; for (const k of TEXT) if (k in r && !str(r[k])) r[k] = ''; for (const k of LIST) if (k in r) r[k] = Array.isArray(r[k]) ? r[k].filter(x => str(x) && x) : [];
  if ('ex' in r && !str(r.ex)) r.ex = Array.isArray(r.ex) ? r.ex.filter(x => str(x)) : ''; if (r.t === 'talk' && !TALKS.includes(r.kind)) r.kind = 'explain'; return r;
};
const kept = () => mineDocs().flatMap(d => Object.entries(d.x)).filter(([, v]) => !v.gone && OWN[v.t]?.(v)).map(([id, v]) => whole(id, v)).sort((a, b) => (b.at || 0) - (a.at || 0));
export const mine = () => kept().filter(v => v.t !== 'talk');
/** Whiteboard questions about the reader's own work. */
export const ownTalks = () => kept().filter(v => v.t === 'talk');
export function addMine(v) { const id = 'u-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); put(mineDoc(id), id, { ...v, at: nowS() }); return id; }
const dropped = new Map(), emptied = v => typeof v === 'string' ? '' : Array.isArray(v) ? [] : v;   // the db merges objects: a field goes away only by being overwritten
export function dropMine(id) { const v = ownCard(id); if (!v) return; dropped.set(id, v); put(mineDoc(id), id, { ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, emptied(x)])), at: v.at, gone: 1 }); }
export const restoreMine = id => { const v = dropped.get(id); if (v) put(mineDoc(id), id, { ...v, gone: 0 }); };

/* Unsent text, the unfinished round and last-used tabs: kept in this browser only, and in this page where the browser keeps nothing. */
const ui = new Map();
export function memo(k, v) { if (v === undefined) return ui.has(k) ? ui.get(k) : local.get('ui:' + k); ui.set(k, v); local.set('ui:' + k, v); }
/** For a new version of the page that takes over in place. */
export const memos = () => Object.fromEntries(ui);
export const recallMemos = o => { for (const [k, v] of Object.entries(o || {})) if (!ui.has(k)) ui.set(k, v); };

/* ---------- backup ---------- */
export const exportAll = () => JSON.stringify({ app: 'shuyu', v: 2, at: new Date().toISOString(), docs: Object.fromEntries([...docs.values()].map(d => [d.name, d.x])) });
/** Entries that only say "this was cleared". */
const blank = (name, v) => Array.isArray(v) ? v[6] === 3 : name.startsWith('mine') ? !!v?.gone : name.startsWith('notes') ? !v?.t : false;
/** An entry from a file as far as it can be trusted; null if it cannot. */
function sound(name, k, v) {
  const soon = nowS() + 2 * 86400, count = o => Object.entries(o).every(([k, n]) => k === 'm' || num(n, 0, 1e9));
  if (!/^[A-Za-z0-9~-]{1,90}$/.test(k) || !v || typeof v !== 'object') return null;
  if (Array.isArray(v)) return name.startsWith('srs-') && v.length >= 8 && v.every(n => num(n, 0, 1e11)) ? v : null;
  if (isSet(name)) {
    const r = {}; for (const [t, c] of Object.entries(v.r || {})) { const at = secondOf(t), day = name === 'said' ? c : c >> 3; if (/^[0-9a-z]{6,7}_[0-9a-z]{1,8}$/.test(t) && num(at, 1.5e9, soon) && Number.isInteger(c) && (c === 0 || Math.abs(day - at / 86400) < 3)) r[t] = c; }
    const f = v.f && num(v.f.m, 1, soon) ? { on: v.f.on ? 1 : 0, m: v.f.m } : null; return f ? { r, f } : Object.keys(r).length ? { r } : null;
  }
  const fine = /^time-/.test(name) ? /^\d{4}-\d\d-\d\d~/.test(k) && num(v.t, 0, 2e5) : /^log-/.test(name) ? /^\d{4}-\d\d-\d\d/.test(k) && count(v) : /^notes/.test(name) ? str(v.t) : name === 'wish' ? 'on' in v : name === 'talks' ? count(v) : name === 'prefs' ? k === 'p' || !!FIT[k]?.(v.v) : /^mine/.test(name) ? v.gone || !!OWN[v.t]?.(v) : false;
  return fine ? num(v.m, 0, soon) ? v : { ...v, m: nowS() } : null;
}
let restoring = null;
export function importAll(text, since = 0) {
  const o = JSON.parse(text); if (o?.app !== 'shuyu' || !o.docs || typeof o.docs !== 'object') throw new Error('format');
  if (!confirmed) restoring = { text, at: nowS() };                                                                                                        // once more if a cloud answers later
  let n = 0; const at = o.docs.meta?.cleared?.at, until = num(at, 0, 1e11) ? at : 0; if (until < cleared() && !(since && cleared() >= since)) { put('meta', 'cleared', { at: until }); n++; }     // a backup from before a clearing undoes it
  for (const [name, x] of Object.entries(o.docs)) if (/^[a-z0-9-]+$/.test(name) && name !== 'meta' && x && typeof x === 'object') for (const [k, raw] of Object.entries(x)) {
    const v = sound(name, k, raw); if (!v || blank(name, v)) continue;
    const have = doc(name).x[k];
    if (since && have && !Array.isArray(have) && blank(name, have) && mtime(have) >= since) continue;                                            // deleted since the file was read in
    if (have !== undefined && !Array.isArray(have) && blank(name, have)) { put(name, k, name.startsWith('mine') ? { ...v, gone: 0 } : v); n++; }      // what was deleted comes back
    else { const both = join(name, have, v); if (both !== have) { change(name, k, both); n++; } }                                                     // the rest keeps its own time: anything newer, here or in the cloud, stays
  }
  applyPrefs(); touched(); return n;
}
/** Forget all progress; keeps notes, preferences and own cards. */
export function resetProgress() {
  restoring = null;
  let at = nowS(); for (const d of docs.values()) if (isDeck(d.name)) for (const e of Object.values(d.x)) { for (const k in e.r) at = Math.max(at, secondOf(k)); at = Math.max(at, mtime(e.f)); } else if (DATED.test(d.name)) for (const v of Object.values(d.x)) at = Math.max(at, mtime(v));      // also what a clock running ahead has written
  put('meta', 'cleared', { at }); prune(true); undoStack.length = 0;
}
/** Does this copy of a document still hold something that was cleared? */
function outdated(name, x) {
  const gone = cleared(); if (!gone) return false;
  return DATED.test(name) && Object.values(x).some(v => isDeck(name) ? (v.f && mtime(v.f) <= gone) || Object.keys(v.r || {}).some(k => secondOf(k) <= gone) : mtime(v) <= gone);
}
/** Drop what was cleared; with `wipe` also from the cloud. */
function prune(wipe = false) {
  const gone = cleared(); if (!gone) return;
  for (const d of docs.values()) if (outdated(d.name, d.x)) {
    const x = {}; for (const [k, v] of Object.entries(d.x)) {
      if (!isDeck(d.name)) { if (mtime(v) > gone) x[k] = v; continue; }
      const r = Object.fromEntries(Object.entries(v.r).filter(([k]) => secondOf(k) > gone)); const f = mtime(v.f) > gone && v.f; if (Object.keys(r).length || f) x[k] = f ? { r, f } : { r };
    }
    d.x = x; d.v++; if (!strangers()) local.drop('doc:' + d.name); saveLocal(d); if (wipe) { d.wipe = true; schedule(d); }
  }
  touched();
}
