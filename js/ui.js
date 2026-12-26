// ui.js — the pieces every view is built from.
import { html, useState, useEffect, useLayoutEffect, useRef, cx, texHTML, R, diffWords, useSignal, fmtReview, composing, lastWord } from './core.js';
import { speakable } from './aloud.js';
export { speakable } from './aloud.js';
import { voice, mic, speak, stopVoice, listen, hangUp, canSpeak, canListen, capTick, askJSON, askRefused, REFUSED, announce, alone } from './platform.js';
import * as S from './store.js';

/* ---------- small geometric icons ---------- */
const ICON = {
  play: 'M5 3l11 7-11 7z', stop: 'M4 4h12v12H4z', next: 'M4 3l8 7-8 7zM13 3h3v14h-3z', close: 'M4 2.6L2.6 4 8.6 10l-6 6L4 17.4l6-6 6 6 1.4-1.4-6-6 6-6L16 2.6l-6 6z',
  search: 'M8.5 2a6.5 6.5 0 104 11.6l4.4 4.4 1.6-1.6-4.4-4.4A6.5 6.5 0 008.500 2zm0 2.200a4.300 4.300 0 110 8.600 4.300 4.300 0 010-8.600z',
  mic: 'M10 1.500a3 3 0 00-3 3V10a3 3 0 006 0V4.500a3 3 0 00-3-3zM4 9v1a6 6 0 005 5.900V18.500h2v-2.600A6 6 0 0016 10V9h-2v1a4 4 0 01-8 0V9z',
  back: 'M12.500 3L5 10l7.500 7 1.500-1.600L8.200 10 14 4.600z', check: 'M3 10.500l1.700-1.700L8 12.100l7.300-7.500L17 6.300l-9 9.200z', undo: 'M8 3L2.500 8 8 13V9.800h3.500a2.900 2.900 0 010 5.800H6v2.200h5.500a5.100 5.100 0 000-10.200H8z',
  plus: 'M8.800 3h2.400v5.800H17v2.400h-5.800V17H8.800v-5.800H3V8.800h5.800z', copy: 'M3 3h10v3H8.500A2.500 2.500 0 006 8.500V13H3zM8 8h9v9H8z',
  tune: 'M3 5h8v2H3zM15 5h2v2h-2zM12 3h2v6h-2zM3 13h2v2H3zM9 13h8v2H9zM6 11h2v6H6z',
};
export const Icon = ({ n, size = 18 }) => html`<svg class="ico" width=${size} height=${size} viewBox="0 0 20 20" aria-hidden="true"><path d=${ICON[n]} fill="currentColor" fill-rule="evenodd" /></svg>`;

/* ---------- memory drawn as an angle: the sector is the chance you still recall it ---------- */
export function Pie({ share, tone = 'ink', size = 18, title }) {
  const c = 10, a = Math.min(0.9999, Math.max(0, share)) * 2 * Math.PI, x = c + 9 * Math.sin(a), y = c - 9 * Math.cos(a);
  return html`<svg class=${'pie ' + tone} width=${size} height=${size} viewBox="0 0 20 20" role="img" aria-label=${title || ''}>
    ${title && html`<title>${title}</title>`}<circle cx="10" cy="10" r="9" class="rim" />
    ${share >= 0.9999 ? html`<circle cx="10" cy="10" r="9" class="fill" />` : share > 0 ? html`<path class="fill" d=${`M10 10L10 1A9 9 0 ${a > Math.PI ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}Z`} />` : null}
  </svg>`;
}
export const STATUS = { new: '还没学', learning: '学习中', young: '渐熟', firm: '牢固', known: '已掌握' };
export function Memory({ id, size }) {
  const c = S.card(id), k = S.status(c);
  const label = !c ? '还没学' : k === 'known' ? '已掌握，不再出现' : `${STATUS[k]}，现在想得起来的概率约 ${Math.round(S.recallNow(c) * 100)}%，${fmtReview(c.due)}`;
  return html`<${Pie} size=${size} share=${!c ? 0 : S.recallNow(c)} tone=${k} title=${label} />`;
}

/** A second tap that lands on what has just appeared under the finger is not meant for it. */
export const tap = { guard: 320 };
export const tooSoon = (e, since) => e.detail > 0 && Date.now() - since < tap.guard;

/* ---------- voice ---------- */
/** After a click with the mouse the keyboard belongs to the page again: the space bar goes on, it does not read the same thing twice. */
const letGo = e => { if (e.detail) e.currentTarget.blur(); };
export function Say({ k, parts, label, shadow, rate, big, title, keycap }) {
  useSignal(capTick); const v = useSignal(voice);
  if (!canSpeak()) return null;
  const on = v.key === k;
  return html`<button type="button" class=${cx('btn', big ? 'solid' : 'quiet', on && 'on', !label && 'round')} onClick=${e => { e.stopPropagation(); letGo(e); speak(k, parts, { shadow, rate }); }}
    aria-label=${on ? '停止朗读' : title || label || '听发音'} title=${title || ''}><${Icon} n=${on ? 'stop' : 'play'} size=${label ? 15 : 14} />${label && html`<span>${on ? '停' : label}</span>`}${keycap && html`<kbd>${keycap}</kbd>`}</button>`;
}

/** Quick change of speaking pace; the exact value is in preferences. */
export function Pace() {
  useSignal(capTick); useSignal(S.rev); if (!canSpeak()) return null; const steps = [0.8, 1, 1.2], r = S.prefs().rate;
  return html`<button type="button" class="btn quiet" onClick=${() => S.setPrefs({ rate: steps.find(x => x > r + 0.01) || steps[0] })} title="换一档语速">语速 ${r}×</button>`;
}
/** A word or a sentence with a speaker button that never drops to a line of its own. */
export function Head({ text, blank, ...say }) {
  useSignal(capTick); if (!canSpeak()) return html`<${R} t=${text} blank=${blank} />`; const [a, b] = lastWord(text);
  return html`${a && html`<${R} t=${a} blank=${blank} />`}<span class="nb">${b && html`<${R} t=${b} blank=${blank} />`} <${Say} parts=${speakable(text)} ...${say} /></span>`;
}
/** A question that is heard before it is read, as in a seminar room. Without a voice it is simply shown. */
export function Heard1st({ text, k, title = '再听一遍', open, onOpen }) {
  useSignal(capTick); const [seen, setSeen] = useState(false); useEffect(() => setSeen(false), [k]);
  return !canSpeak() || open || seen ? html`<span class="shown"><${Head} text=${text} k=${k} title=${title} /></span>` : html`<span class="row unheard"><${Say} k=${k} parts=${speakable(text)} label="听问题" big /><button type="button" class="btn quiet" onClick=${() => { setSeen(true); onOpen?.(); }}>显示文字</button></span>`;
}
/** Synonyms worth showing: spelling variants of the headword are only for checking answers. */
export function others(t) {
  const key = s => s.toLowerCase().replace(/[^a-z0-9α-ω]/g, ''), seen = new Set([key(t.en)]);
  return t.aka.filter(a => { const k = key(a); if (!k || seen.has(k) || [...seen].some(x => x.replace(/s$/, '') === k.replace(/s$/, ''))) return false; seen.add(k); return true; });
}

/* ---------- formula with its reading set underneath, chunk by chunk ---------- */
const OPERATOR = /^\s*(?:\\[,;:!]|\\quad|\s)*(?:[=<>+\-:]|\\(?:le|ge|leq|geq|lt|gt|ll|gg|approx|propto|sim|succeq|preceq|succ|prec|coloneqq|to|implies|iff|Longrightarrow|Rightarrow|longrightarrow|Longleftrightarrow|Leftrightarrow|mapsto|longmapsto|cdot|times|pm|in|mid|equiv|neq|ne|lesssim|gtrsim|subseteq|subset|cup|cap|leftarrow|gets|circ|otimes|oplus|odot|cong|asymp)(?![a-zA-Z])|\\xrightarrow.*)(?:\\[,;:!]|\\quad|\s)*$/;
export function toneOf(seg) { let k = 0; return seg.map(([t]) => OPERATOR.test(t) ? 0 : 1 + (k++ % 3)); }

function level(box) {
  // A chunk wider than the screen is set smaller. Chunks in one row share a baseline: push the bars down to the deepest one.
  const rows = []; let prev = Infinity;
  for (const el of box.children) { el.style.removeProperty('--fit'); el.style.setProperty('--dn', '0px'); }
  for (const el of box.children) { const fx = el.firstElementChild; if (fx && fx.scrollWidth > fx.clientWidth + 1) el.style.setProperty('--fit', Math.max(0.6, (fx.clientWidth - 12) / (fx.scrollWidth - 12) - 0.01).toFixed(3)); }
  for (const el of box.children) {
    if (el.offsetLeft <= prev) rows.push([]);
    prev = el.offsetLeft;
    const fx = el.firstElementChild, base = fx?.lastElementChild; if (!base) continue;
    rows[rows.length - 1].push([el, fx.getBoundingClientRect().bottom - base.getBoundingClientRect().bottom]);
  }
  for (const r of rows) { const deep = Math.max(...r.map(x => x[1])); for (const [el, d] of r) if (deep - d > 0.5) el.style.setProperty('--dn', (deep - d).toFixed(1) + 'px'); }
}
export function Lines({ k, seg, size = 'm', mask = false }) {
  const box = useRef(null), [open, setOpen] = useState(() => new Set()), v = useSignal(voice), tone = toneOf(seg);
  useEffect(() => setOpen(new Set()), [mask, k]);
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    level(el); let raf = 0;
    const again = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => el.isConnected && level(el)); };
    const watch = new ResizeObserver(again); watch.observe(el); document.fonts?.ready.then(again);
    return () => { watch.disconnect(); cancelAnimationFrame(raf); };
  }, [k, seg, size]);
  const mineOn = v.key === k || v.key === k + '/s', single = v.key?.startsWith(k + '/') && /^\d+$/.test(v.key.slice(k.length + 1)) ? +v.key.slice(k.length + 1) : -1;
  return html`<div class=${cx('lines', 'sz-' + size, mineOn && v.chunk >= 0 && 'playing')} ref=${box} role="group" aria-label=${mask ? '公式，读法已遮住' : seg.map(s => s[1]).join(' ')}>
    ${seg.map(([t, w], i) => {
      const hidden = mask && !open.has(i);
      return html`<button type="button" class=${cx('ch', 't' + tone[i], (single === i || (mineOn && v.chunk === i)) && 'on', hidden && 'veil')} aria-label=${hidden ? '看这一块的读法' : w}
        onClick=${e => { letGo(e); if (hidden) setOpen(new Set([...open, i])); else speak(`${k}/${i}`, w); }}>
        <span class="fx" aria-hidden="true"><span dangerouslySetInnerHTML=${{ __html: texHTML('\\displaystyle ' + t, { quiet: true }) }} /><i /></span><span class="bar" /><span class="wd" lang="en">${w}</span></button>`;
    })}</div>`;
}
/** Listen / repeat-after-me buttons for a formula. */
export const SayLines = ({ k, seg }) => html`<${Say} k=${k} parts=${seg.map(s => s[1])} label="听一遍" /><${Say} k=${k + '/s'} parts=${seg.map(s => s[1])} shadow label="跟读" title="一块一块读，中间留空给你跟读" />`;

/* ---------- typing or dictating an answer ---------- */
export function Field({ id, value, onInput, onEnter, placeholder, rows = 1, label, focus, lang = 'en', voiceKey, about, mute }) {
  useSignal(capTick); const m = useSignal(mic), box = useRef(null), latest = useRef(value); latest.current = value;
  const key = voiceKey || id, live = m.key === key;
  useEffect(() => () => hangUp(key), [key]);   // a box that is gone cannot listen
  useEffect(() => { if (focus && matchMedia('(hover:hover)').matches) box.current?.focus({ preventScroll: true }); }, [focus, id]);
  // The box grows with the text. While listening, the newest words stay in view, those just arriving included, until the reader scrolls away from them.
  const with_ = useRef({ page: true, box: true, at: 0 }), floor = () => { const bar = document.querySelector('nav[aria-label="主导航"]')?.getBoundingClientRect(); return (bar && bar.top > innerHeight / 2 ? bar.top : innerHeight) - 12; };
  useEffect(() => {
    if (!live) return; const w = with_.current; w.page = w.box = true; w.at = scrollY;
    const f = () => { if (Math.abs(scrollY - w.at) > 2 && box.current) { w.at = scrollY; w.page = box.current.parentElement.getBoundingClientRect().bottom <= floor() + 40; } }; addEventListener('scroll', f, { passive: true }); return () => removeEventListener('scroll', f);
  }, [live]);
  useEffect(() => {
    const el = box.current; if (!el) return; const w = with_.current, was = el.scrollTop; el.style.height = 'auto'; const least = el.offsetHeight, room = floor() - 152;
    const most = rows > 3 ? Math.max(260, innerHeight * 0.55) : 220; el.style.height = Math.max(Math.min(least, live ? room : least), Math.min(most, live ? room : most, el.scrollHeight + 2)) + 'px';
    el.scrollTop = live && w.box ? el.scrollHeight : was; if (live && w.page) { const low = el.parentElement.getBoundingClientRect().bottom - floor(); if (low > 0) { scrollBy(0, low); w.at = scrollY; } }
  }, [value, live, live && m.partial]);
  const hear = () => listen(key, text => { const cur = latest.current || ''; const next = !cur ? text.trimStart() : /^[,.;:!?)]/.test(text) ? cur + text : cur.replace(/\s+$/, '') + ' ' + text.trim(); latest.current = next; onInput(next); }, lang);
  return html`<div class=${cx('field', live && 'live')}>
    <textarea id=${id} ref=${box} rows=${rows} value=${value} lang=${lang} placeholder=${live ? '正在听……' : placeholder} aria-label=${label || placeholder} aria-describedby=${about} autocomplete="off" autocapitalize="off" enterkeyhint=${onEnter ? 'go' : null} spellcheck=${false}
      onScroll=${e => { const t = e.target; with_.current.box = t.scrollHeight - t.scrollTop - t.clientHeight < 40; }} onInput=${e => onInput(e.target.value)} onKeyDown=${e => { if (e.key === 'Enter' && !composing(e) && onEnter && !e.shiftKey) { e.preventDefault(); if (!e.repeat) onEnter(); } }} />
    ${canListen() && !mute && html`<button type="button" class=${cx('btn', 'round', live ? 'hot' : 'quiet')} onClick=${hear} aria-label=${live ? '停止听写' : '用说的'} title=${lang === 'zh' ? '用中文说' : '用英语说'}><${Icon} n=${live ? 'stop' : 'mic'} /></button>`}
    ${live && m.partial && html`<p class="partial" aria-live="polite" lang="en">${m.partial}</p>`}
  </div>`;
}

/** A button that sends what is in a box: it can be pressed as soon as enough words are there, those still being heard included. */
export function Send({ k, text, least = 1, most = Infinity, line, onClick, children }) {
  const m = useSignal(mic), n = text.trim().length + (m.key === k ? (m.partial || '').trim().length : 0); return html`<button type="button" class=${cx('btn', line ? 'line' : 'solid')} disabled=${n < least || n > most} onClick=${onClick}>${children}</button>`;
}

/* ---------- navigation inside a page ---------- */
/** Keep the chosen one in view when a row of choices scrolls sideways. */
function useShown(value) {
  const row = useRef(null);
  useLayoutEffect(() => { const el = row.current, on = el?.querySelector('[aria-pressed=true],[aria-current]'); if (on && el.scrollWidth > el.clientWidth) el.scrollLeft = on.offsetLeft - el.offsetLeft - (el.clientWidth - on.offsetWidth) / 2; }, [value]);
  return row;
}
export const Tabs = ({ items, value, label }) => html`<nav class="tabs" ref=${useShown(value)} aria-label=${label}>${items.map(([k, zh, href, n]) => html`<a key=${k} href=${'#' + href} aria-current=${value === k ? 'page' : null}>${zh}${n !== undefined && html`<small>${n}</small>`}</a>`)}</nav>`;
export const Chips = ({ items, value, onPick, label }) => html`<div class="chips" ref=${useShown(value)} role="group" aria-label=${label}>${items.map(([k, zh]) => html`<button type="button" key=${k} class="chip" aria-pressed=${value === k} onClick=${() => onPick(k)}>${zh}</button>`)}</div>`;

/** What the small circles in a list mean. */
export const PieKey = () => html`<p class="piekey">圆越满，现在越想得起来。<span><${Pie} share=${0.8} tone="learning" size=${13} />学习中</span><span><${Pie} share=${0.8} tone="young" size=${13} />渐熟</span><span><${Pie} share=${0.8} tone="firm" size=${13} />牢固</span></p>`;

/** Show the first n items (enough to include `at`, the item a link points to) and let the reader ask for more. */
export function More({ list, step = 24, render, k, at }) {
  const need = at ? list.findIndex(x => x.id === at) + 1 : 0, [more, setMore] = useState(0), n = Math.max(step, need) + more; useEffect(() => setMore(0), [k]);
  useEffect(() => {
    if (!need) return; const t = setTimeout(() => { const el = document.getElementById(at); if (!el) return; el.scrollIntoView({ block: el.offsetHeight > innerHeight * 0.7 ? 'start' : 'center' }); el.classList.add('found-it'); }, 60);
    return () => { clearTimeout(t); document.getElementById(at)?.classList.remove('found-it'); };
  }, [at, need > 0]);
  return html`${list.slice(0, n).map(render)}${list.length > n && html`<button type="button" class="btn line wide" onClick=${() => setMore(more + step)}>再看 ${Math.min(step, list.length - n)} 条，还剩 ${list.length - n} 条</button>`}`;
}

/* ---------- showing an edit ---------- */
export const Diff = ({ from, to, show = 'both' }) => html`<span lang="en">${diffWords(from, to).map(d => d.k === 'same' ? html`<${R} t=${d.t} />` : d.k === 'del' ? show !== 'to' && html`<del><${R} t=${d.t} /></del>` : show !== 'from' && html`<ins><${R} t=${d.t} /></ins>`)}</span>`;

/* ---------- waiting for Claude ---------- */
/** One question to Claude at a time. With a `keep` name the answer is still there after leaving the page: it cost the reader some of their usage. */
export function useAsk(keep) {
  const [st, set] = useState(() => ({ busy: false, error: '', data: (keep && S.memo('ask:' + keep)) || null })), ctl = useRef(null), last = useRef(null), had = useRef(st.data);
  useEffect(() => () => ctl.current?.abort(), []);
  const settle = (error, data, fresh = false) => { had.current = data; set({ busy: false, error, data, fresh }); if (keep) S.memo('ask:' + keep, data); };
  const run = async (prompt, opt, check = x => x) => {
    ctl.current?.abort(); const c = ctl.current = new AbortController();
    // The platform replays an answer for five minutes. The same question twice in a row means: think again.
    const cache = opt?.cache ?? (last.current === prompt ? { refresh: true } : undefined); last.current = prompt;
    set({ busy: true, error: '', data: null });
    try {
      const raw = await askJSON(prompt, { ...opt, cache, signal: c.signal }); if (ctl.current !== c) return null;
      let data; try { data = check(raw); } catch (e) { throw { code: 'shape', text: e?.zh || '回答的格式不对，再试一次' }; }
      settle('', data, true); announce('Claude 回答好了'); return data;
    } catch (e) { if (ctl.current === c) settle(e.code === 'cancelled' ? '' : e.text || '没有成功，再试一次', had.current); return null; }
  };
  return { ...st, run, stop: () => ctl.current?.abort(), clear: () => { ctl.current?.abort(); ctl.current = null; settle('', null); } };
}
export function Waiting({ onStop, text = 'Claude 正在看' }) {
  const [s, setS] = useState(0); useEffect(() => { const t = setInterval(() => setS(x => x + 1), 1000); return () => clearInterval(t); }, []);
  return html`<div class="waiting" role="status"><span class="dots" aria-hidden="true"><i /><i /><i /></span><span>${text}<span aria-hidden="true">${s > 4 ? `，${s} 秒` : ''}</span></span><button type="button" class="btn quiet" onClick=${onStop}>停</button></div>`;
}
export const Problem = ({ text }) => text ? html`<p class="problem" role="alert">${text}</p>` : null;
export function NeedClaude({ what }) { useSignal(capTick); return html`<p class="dim">${askRefused.v ? REFUSED : alone ? `${what}要用到 Claude，这个网页版没有接，其他功能不受影响。` : `${what}要用到 Claude。在 claude.ai 里打开并登录后就能用，其他功能不受影响。`}</p>`; }

/** Fixes suggested by Claude: quoted words, better words, reason. `keep` turns one into a card, once. */
export function Fixes({ list, keep }) { useSignal(S.rev); return list?.length ? html`<ul class="fixes">${list.map((f, i) => html`<li key=${i}><span class="fx1">${f.from && html`<del lang="en"><${R} t=${f.from} /></del> `}${f.to ? html`<ins lang="en"><${R} t=${f.to} /></ins>` : html`<span class="dim" lang="zh">删去</span>`}</span><span class="why"><${R} t=${f.why} /></span>${keep?.can(f) && (keep.has(f) ? html`<span class="dim">已收下</span>` : html`<button type="button" class="btn quiet" onClick=${() => keep.add(f)}><${Icon} n="plus" size=${14} />收成卡片</button>`)}</li>`)}</ul>` : null; }

/** Close on Escape, but leave Escape to the platform when nothing is open. */
export function useEscape(active, close) {
  useEffect(() => { if (!active) return; const f = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }; addEventListener('keydown', f, true); return () => removeEventListener('keydown', f, true); }, [active, close]);
}
export { stopVoice };
