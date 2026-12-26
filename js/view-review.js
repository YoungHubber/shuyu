// view-review.js — the daily session, one card at a time, and the quick sift of a domain.
import { html, useState, useEffect, useMemo, useRef, cx, R, T, signal, useSignal, useKeys, fold, splitOutside, judge, judgeName, compareReading, hash, fmtInterval, dayKey, composing, esc, longest, texOK, tidyTex, texShape } from './core.js';
import { notify, speak, canSpeak, canAsk, stopVoice, stopListening, capTick, soundWelcome, voice, mic, toast } from './platform.js';
import * as S from './store.js';
import { DATA, KINDS, cardOf, plan, weave, termsIn, talkToday, sentences, windowOf } from './cards.js';
import { Icon, Say, Head, SayLines, Lines, Field, Diff, Fixes, useAsk, Waiting, Problem, speakable, tooSoon } from './ui.js';
import * as C from './coach.js';
import { TermBody, SetBody } from './view-terms.js';

export const session = signal(null);
/** Go there now, not after the browser has got round to telling us: otherwise the old page is painted once more, half changed. */
export const go = h => { location.hash = h; dispatchEvent(new Event('hashchange')); };
// A round survives a reload: phones close pages in the background all the time.
session.sub(() => S.memo('session', session.v && { ...session.v, day: dayKey() }));
export function revive() { const s = S.memo('session'); if (s?.day === dayKey() && s.at < s.queue?.length) session.v = { ...s, closed: true }; }
/** Coming back to a round, or the cloud arrives in the middle of one: what was settled meanwhile, here or on another device, drops out, and so do new cards beyond today's number. */
export function resumed(s, from = s.at) {
  if (s.loose) return { ...s, closed: false }; let room = s.only ? Infinity : Math.max(0, S.prefs().newPerDay - (S.today().w || 0));
  return { ...s, closed: false, queue: s.queue.filter((id, i) => { if (i < from) return true; const m = S.card(id); return m ? S.isDue(m) : room-- > 0; }) };
}
S.arrived.sub(() => { const s = session.v; if (s) session.v = { ...resumed(s, s.at + 1), closed: s.closed }; });

export function startSession(only = null, max = 60) {
  const p = plan(only), ids = weave(p.due.slice(0, max), p.fresh.slice(0, Math.max(0, max - Math.min(max, p.due.length))));
  if (!ids.length && p.early.length) { begin(p.early.slice(0, 12).map(c => c.id), only, true); notify('这里没有到期的，先练记得最浅的几张'); return true; }
  if (!ids.length) { notify(p.pool ? '今天的新卡已经学完，明天再来' : '这里暂时没有要练的'); return false; }
  begin(ids, only); return true;
}
const past = [];   // the round as it was before each answer, for taking answers back
function begin(ids, only, loose = false) { past.length = 0; S.forgetUndo(); S.memo('typing', null); toast.v = null; session.v = { queue: ids, at: 0, marks: {}, total: ids.length, first: [...ids], only, loose, spent: 0 }; go('review'); scrollTo(0, 0); }
export const practise = ids => { const ok = ids.filter(cardOf); if (ok.length) begin(ok, { ids: ok }, true); };

/* ---------- the session ---------- */
export function Review() {
  const s = useSignal(session), backRef = useRef(null);
  useEffect(() => { if (!s) location.replace('#today'); }, [s]);
  useEffect(() => { if (session.v?.closed) session.v = resumed(session.v); return () => { stopVoice(); stopListening(); }; }, []);
  if (!s) return null;
  const id = s.queue[s.at], c = id && cardOf(id);
  const step = (g, secs = 0) => {
    const queue = [...s.queue]; if (g === 1) queue.splice(Math.min(queue.length, s.at + 5), 0, id);
    past.push(s); toast.v = null; session.v = { ...s, queue, at: s.at + 1, marks: { ...s.marks, [id]: g }, ...(g === 1 && { slipped: { ...s.slipped, [id]: 1 } }), spent: (s.spent || 0) + Math.min(180, secs) }; scrollTo(0, 0);
  };
  const back = () => { if (!past.length || !S.undo()) return; session.v = { ...past.pop(), closed: false }; scrollTo(0, 0); notify('已撤回上一张'); };
  const drop = () => { S.retire(id, true, true); past.push(s); session.v = { ...s, queue: s.queue.filter((x, i) => i <= s.at || x !== id), at: s.at + 1, marks: { ...s.marks, [id]: 4 } }; notify('这张不再出现', { zh: '撤回', run: () => backRef.current() }); };
  backRef.current = back;
  const leave = () => { session.v = id ? { ...s, closed: true } : null; go('today'); };
  const bar = html`<div class="sbar"><button type="button" class="btn quiet round" onClick=${leave} aria-label="先停在这里" title="先停在这里，稍后可以接着练（Esc）"><${Icon} n="close" /></button>
    <div class="blocks" role="img" aria-label=${`已完成 ${Object.keys(s.marks).length} 张，共 ${s.total} 张`}>${s.first.map(x => html`<i key=${x} class=${cx(s.marks[x] && 'g' + s.marks[x], x === id && 'now')} />`)}</div>
    <button type="button" class="btn quiet round" onClick=${back} disabled=${!past.length || !S.canUndo()} aria-label="撤回上一张" title="撤回上一张（U 或 Ctrl Z）"><${Icon} n="undo" /></button></div>`;
  if (!id) return html`<${Done} s=${s} bar=${bar} onUndo=${back} onLeave=${leave} />`;
  if (!c) { queueMicrotask(() => { if (session.v === s) session.v = { ...s, at: s.at + 1 }; }); return null; }                       // a card of one's own that was deleted meanwhile
  return html`<${Card} key=${id + s.at} c=${c} bar=${bar} onGrade=${step} onUndo=${back} onDrop=${drop} onLeave=${leave} />`;
}

const GRADES = [['忘了', 1], ['吃力', 2], ['记得', 3], ['秒答', 4]];
function Card({ c, bar, onGrade, onUndo, onDrop, onLeave }) {
  const K = FACE[c.kind], [{ reps, turn }] = useState(() => ({ reps: S.card(c.id)?.reps || 0, turn: S.card(c.id)?.won || 0 })), ask = useRef(null), paper = useRef(null), here = useRef(true), closing = useRef(false), since = useRef(Date.now());
  const kept = useRef(null); if (!kept.current) { const k = S.memo('typing'); kept.current = k?.id === c.id && k.day === dayKey() ? k : { id: c.id, day: dayKey(), text: '' }; } const keep = o => { kept.current = { ...kept.current, ...o }; if (here.current) S.memo('typing', kept.current); };      // what was typed, and whether the answer was open
  const [shown, setShown] = useState(() => !!kept.current.shown), [text, putText] = useState(kept.current.text), [hint, putHint] = useState(kept.current.hint ?? null), t0 = useRef(Date.now()), took = useRef(0), said = useRef(text);
  const setText = t => { said.current = t; putText(t); keep({ text: t }); }, setHint = h => { putHint(h); keep({ hint: h }); };
  useEffect(() => { if (!document.activeElement?.matches('textarea')) ask.current?.focus({ preventScroll: true }); return () => { here.current = false; stopVoice(); }; }, []);
  useEffect(() => {
    if (!shown) return; paper.current?.focus({ preventScroll: true });
    requestAnimationFrame(() => { const el = paper.current?.querySelector('.solve'), bar = document.querySelector('.grades'); if (!el || !bar) return; const r = el.getBoundingClientRect(), low = Math.min(r.bottom + 14 - bar.getBoundingClientRect().top, r.top - 90); if (low > 0) scrollBy(0, low); });      // on a low window the answer must not open behind the buttons
  }, [shown]);
  const iv = useMemo(() => S.preview(c.id), [c.id]);
  const st = { c, x: c.item, reps, turn, shown, text, setText, suggest: setHint, show: () => reveal(), first: took.current }, of = v => typeof v === 'function' ? v(st) : v;
  const tone = o => K.key ? K.key(o) : o.x.id;                                                            // the name of the speaker button on the page, which then shows how to stop
  const open = () => {
    if (!here.current) return; took.current = (Date.now() - t0.current) / 1000; document.activeElement?.blur?.(); const now = { ...st, text: said.current };
    if (K.check && now.text.trim()) setHint(K.check(now, took.current));
    since.current = Date.now(); setShown(true); keep({ shown: true }); if (S.prefs().auto && canSpeak() && voice.v.key !== tone(now)) { const a = K.audio?.(now); if (a) speak(tone(now), a, { rate: K.rate?.(now) }); }
  };
  const reveal = () => {
    if (shown || closing.current) return; if (!mic.v.key) { open(); return; }
    closing.current = true; Promise.race([stopListening(), new Promise(r => setTimeout(r, 2500))]).then(open);       // the last words spoken are still on their way
  };
  const grade = g => { const secs = (Date.now() - t0.current) / 1000; S.grade(c.id, g, secs); S.memo('typing', null); onGrade(g, secs); };
  const pick = hint ?? 3, soon = e => tooSoon(e, since.current);                                          // 0: no suggestion
  useKeys(e => {
    if (composing(e) || document.querySelector('dialog[open]')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && !e.target.value) { e.preventDefault(); onUndo(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const typing = /^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName), onButton = e.target.tagName === 'BUTTON' || e.target.tagName === 'A';
    const hit = () => e.preventDefault();
    if (e.repeat) { if (!typing && [' ', 'Enter'].includes(e.key)) hit(); return; }                     // holding a key down answers one card, not ten
    // The answer box has the focus from the start: while it is empty, a space still means "show me".
    if (typing) {
      if (e.key === 'Escape') { hit(); if (voice.v.key) stopVoice(); else if (e.target.value) e.target.blur(); else onLeave(); }
      else if (e.target.id === 'answer' && !e.target.value && e.key === ' ' && !shown) { hit(); reveal(); }
      return;
    }
    if (!shown && (e.key === ' ' || e.key === 'Enter') && !onButton && !K.pick) { hit(); reveal(); }
    else if (shown && '1234'.includes(e.key)) { hit(); grade(+e.key); }
    else if (shown && (e.key === ' ' || e.key === 'Enter') && !onButton) { hit(); if (pick) grade(pick); }
    else if (e.key === 'p' || e.key === 'P') { const a = K.audio?.(st); if (a && (shown || K.early)) { hit(); speak(tone(st), a, { rate: K.rate?.(st) }); } }
    else if (e.key === 'u' || e.key === 'U') { hit(); onUndo(); }
    else if (e.key === 'Escape') { hit(); if (voice.v.key) stopVoice(); else onLeave(); }
  });
  return html`<div class="review">
    <section class="stage ask"><div class="wrap">${bar}<div id="question" ref=${ask} tabindex="-1"><p class="kind"><b>${KINDS[c.kind].zh}</b><span>${of(K.task) || KINDS[c.kind].about}</span></p><${K.front} ...${st} /></div></div></section>
    <section class="paper" ref=${paper} tabindex="-1" aria-label=${shown ? '答案' : '作答'}><div class="wrap answer">
      ${!shown ? html`${!K.pick && !K.silent && html`<${Field} id="answer" value=${text} onInput=${setText} onEnter=${reveal} placeholder=${of(K.ph) || '先说出来，也可以打在这里'} rows=${of(K.rows) || 1} focus=${!K.early} mute=${K.mute} about="question" />${K.under && html`<${K.under} ...${st} />`}`}
        ${!K.pick && html`<div class="row cta"><button type="button" class="btn solid" onClick=${e => soon(e) || reveal()}>看答案<kbd>${text.trim() ? '回车' : '空格'}</kbd></button><button type="button" class="btn quiet" onClick=${e => soon(e) || onDrop()}>已掌握，不再出现</button></div>`}` : html`<${K.back} ...${st} />
        <div class="row after">${linkOf(c).startsWith('#t-') || c.kind === 'spk' ? html`<a class="btn quiet" href=${linkOf(c)} onClick=${() => { session.v = { ...session.v, paused: true }; if (c.kind === 'spk') S.memo('again', c.item.id); }}>${c.kind === 'spk' ? '再讲一遍这道题' : '打开词条'}</a>` : null}<button type="button" class="btn quiet" onClick=${e => soon(e) || onDrop()}>已掌握，不再出现</button></div>`}
    </div></section>
    ${shown && html`<div class="grades" role="group" aria-label="记得怎么样"><div class="wrap">${GRADES.map(([zh, g]) => html`<button type="button" key=${g} class=${cx('grade', 'g' + g, pick === g && 'pick')} onClick=${e => soon(e) || grade(g)}><b>${zh}</b><small>${g === 1 ? '稍后再来' : fmtInterval(iv[g - 1])}</small><kbd>${g}</kbd></button>`)}</div></div>`}
  </div>`;
}

/* ---------- Claude's opinion on an answer ---------- */
export function Second({ text, latest = () => text, keep, prompt, suggest, min = 3, label = '请 Claude 判一下', words = { yes: '说对了', partly: '差一点', no: '不对' } }) {
  useSignal(capTick); const a = useAsk(keep);
  if (!canAsk()) return html`<${Problem} text=${a.error} />`;
  if (text.trim().length < min) return null;
  if (a.busy) return html`<${Waiting} onStop=${a.stop} />`;
  if (a.data && a.data.of === text) return html`<div class="verdict"><p><b>${words[a.data.ok]}</b> <${R} t=${a.data.say} /></p><${Fixes} list=${a.data.fixes} keep=${keepEdit(text, a.data.fixes, a.data.better)} />${a.data.better && a.data.ok !== 'yes' && html`<p class="better" lang="en"><${R} t=${a.data.better} /></p>`}</div>`;
  return html`<div class="second"><button type="button" class="btn line" onClick=${async () => { await stopListening(); const of = latest(); a.run(prompt(), {}, o => ({ ...C.checkVerdict(o), of })).then(v => v?.grade && suggest?.(v.grade)); }}>${label}</button><${Problem} text=${a.error} /></div>`;
}
/** Where `part` stands in a text as whole words. */
const spotsOf = (s, part) => { const out = [], w = /[\p{L}\p{N}]/u; if (part) for (let i = s.indexOf(part); i >= 0; i = s.indexOf(part, i + 1)) if (!(w.test(part[0]) && w.test(s[i - 1] || '')) && !(w.test(part[part.length - 1]) && w.test(s[i + part.length] || ''))) out.push(i); return out; };
/** The draft `text` against the mended text, word by word: runs that are the same or not, each with its words and its place in both. */
let lastCompared = [];
function compared(text, after) {
  if (lastCompared[0] === text && lastCompared[1] === after) return lastCompared[2];
  const cut = t => [...t.matchAll(/(?:\$[^$]*\$|[^\s$])+/g)], A = cut(text), B = cut(after), n = A.length, m = B.length, runs = [], start = (X, i, s) => i < X.length ? X[i].index : s.length, words = X => X.map(w => w[0]).join(' ');
  if (n && m && n * m <= 2e7) {
    const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1)), eq = (x, y) => x < n && y < m && A[x][0] === B[y][0]; for (let x = n - 1; x >= 0; x--) for (let y = m - 1; y >= 0; y--) L[x][y] = eq(x, y) ? L[x + 1][y + 1] + 1 : Math.max(L[x + 1][y], L[x][y + 1]);
    for (let x = 0, y = 0; x < n || y < m;) {
      const x0 = x, y0 = y, same = eq(x, y); if (same) { x++; y++; } else while ((x < n || y < m) && !eq(x, y)) if (y >= m || (x < n && L[x + 1][y] >= L[x][y + 1])) x++; else y++;
      const a = start(A, x0, text), b = start(B, y0, after); runs.push({ same, was: words(A.slice(x0, x)), now: words(B.slice(y0, y)), a, z: x > x0 ? A[x - 1].index + A[x - 1][0].length : a, b, y: y > y0 ? B[y - 1].index + B[y - 1][0].length : b });
    }
  }
  lastCompared = [text, after, runs]; return runs;
}
/** From where to where the sentences go in which s.slice(k, k + n) stands. */
function around(s, k, n) { let o = 0, a = 0, z = 0; for (const one of sentences(s)) { if (o <= k) a = o; z = o + one.length; if (z >= k + n) break; o = z + 1; } return [a, Math.max(z, k + n)]; }
/** How a correction becomes a card of one's own: a whole sentence that is right, and the same sentence with this one slip in it. Kept once only.
    `revised`: the whole text as Claude has mended it. Without it, or where it goes another way than the list, the sentence is the reader's own with everything mended that the list has. */
export const keepEdit = (context, all = [], revised = '') => {
  const even = t => C.dollars(String(t || '')).replace(/\s+/g, ' ').trim(), count = t => t.split(' ').filter(Boolean).length;
  // Paragraph by paragraph and item by item, if both texts have as many: a list is no sentence.
  const cut = t => C.dollars(String(t || '')).split(/\n\s*\n|\n(?=\s*(?:\d+[.)]|[-*•]|\\item)\s)/).map(b => b.replace(/^\s*(?:\d+[.)]|[-*•]|\\item)\s+/, '').replace(/\s+/g, ' ').trim()).filter(Boolean), was = cut(context), now = cut(revised), blocks = was.length > 1 && was.length === now.length ? was.map((b, i) => [b, now[i]]) : was.length > 1 && !now.length ? was.map(b => [b, '']) : [[even(context), even(revised)]];
  const edit = f => { const here = blocks.filter(([b]) => spotsOf(b, even(f.from)).length), [text, after] = here.find(([b, a]) => b !== a) || here[0] || blocks[0]; return editIn(f, text, after); };
  const editIn = (f, text, after) => {
    const bare = f.from && f.to ? { t: 'edit', bad: f.from, good: f.to, why: f.why } : null, from = even(f.from), to = even(f.to), places = spotsOf(text, from); if (!places.length) return bare;
    const pair = (left, good, bad, right) => {
      if (left.length + good.length + right.length > 260) {
        if (left.split('$').length % 2 === 0) { const i = left.lastIndexOf('$'), j = right.indexOf('$') + 1; return pair(left.slice(0, i), left.slice(i) + good + right.slice(0, j), left.slice(i) + bad + right.slice(0, j), right.slice(j)); }
        const w = windowOf(left + '\u0001' + right, '\u0001', 9, 9)?.split('\u0001'); if (!w) return bare; [left, right] = w;
      }
      const tie = (a, b) => /[\p{L}\p{N}$)]$/u.test(a) && /^[\p{L}\p{N}$(]/u.test(b) ? a + ' ' + b : a + b, [x, y] = [bad, good].map(t => tie(tie(left, t), right).replace(/\s+/g, ' ').replace(/ ([.,;:])/g, '$1').trim()); return x === y ? null : { t: 'edit', bad: x, good: y, why: f.why };      // nothing but a space: no card
    };
    const runs = after ? compared(text, after) : [], over = p => runs.filter(r => r.z > r.a ? r.a < p + from.length && r.z > p : r.a >= p && r.a <= p + from.length + 1), p = places.find(p => over(p).some(r => !r.same)) ?? places[0], hit = over(p), slips = hit.filter(r => !r.same);
    if (slips.length) {
      const low = hit[0].b, high = hit[hit.length - 1].y, near = low + p - hit[0].a, q = spotsOf(after, to).filter(q => q < high && q + to.length > low).sort((x, y) => Math.abs(x - near) - Math.abs(y - near))[0];
      // What else of the draft was changed in the same breath: other slips of the list are put right, but words that nobody mentions must not get lost.
      const others = all.filter(o => o !== f).flatMap(o => spotsOf(text, even(o.from)).map(k => [k, k + even(o.from).length])), lost = slips.some(r => [...r.was.matchAll(/\S+/g)].some(w => { const i = r.a + w.index, z = i + w[0].length; return !(i < p + from.length && z > p) && !others.some(([x, y]) => i < y && z > x); }));
      if (q !== undefined && !lost) { const [a, z] = around(after, q, to.length); return pair(after.slice(a, q), to, from, after.slice(q + to.length, z)); }
      const first = slips[0], last = slips[slips.length - 1], good = after.slice(first.b, last.y), bad = runs.slice(runs.indexOf(first), runs.indexOf(last) + 1).map(r => slips.includes(r) ? r.was : r.now).filter(Boolean).join(' ');
      if (count(bad) <= count(from) + 3) { const [a, z] = around(after, first.b, good.length); return pair(after.slice(a, first.b) + ' ', good, bad, ' ' + after.slice(first.b + good.length, z)); }
    }
    const [a, z] = around(text, p, from.length), one = text.slice(a, z), spots = [];
    for (const o of all) { const x = even(o.from), k = o === f ? undefined : spotsOf(one, x).find(k => [[p - a, from.length], ...spots].every(([n, l]) => k + x.length <= n || k >= n + l)); if (k !== undefined) spots.push([k, x.length, even(o.to)]); }
    const mended = (i, j) => spots.filter(([k]) => k >= i && k < j).sort((x, y) => y[0] - x[0]).reduce((t, [k, l, y]) => t.slice(0, k - i) + y + t.slice(k - i + l), one.slice(i, j));
    return pair(mended(0, p - a), to, from, mended(p - a + from.length, one.length));
  };
  const card = f => /[\u3400-\u9fff]/.test(f.from) ? { t: 'phrase', zh: f.from, pat: f.to, ex: '', note: f.why } : edit(f);
  const has = f => { const c = card(f); return !!c && S.mine().some(m => m.t === c.t && (c.t === 'edit' ? m.bad === c.bad && m.good === c.good : m.zh === c.zh && m.pat === c.pat)); };
  return { can: f => !!card(f), has, add: f => { if (!has(f) && card(f)) S.addMine(card(f)); notify('已收进“我的”，会排进复习'); } };
};

const Yours = ({ text, verdict, answer, how }) => text.trim() ? html`<p class=${cx('yours', verdict)}><span>${{ exact: '答对了', close: '拼写差一点', near: '相近但不同', no: '你写的是' }[verdict] || '你的答案'}</span> <span lang="en">${text}</span>${verdict === 'close' && html` <span class="dim" lang="en">应为 ${answer}</span>`}${how && html`<span class="how"><${R} t=${how} /></span>`}</p>` : null;
const quick = (v, secs) => v.verdict === 'exact' ? (secs < 7 ? 4 : 3) : v.verdict === 'close' ? 3 : v.verdict === 'near' ? 2 : 1;
/** A repair typed in full, or just the words that had to change. 0: not recognised, so the reader has to judge. */
function mended(text, x) {
  const loose = s => fold(s).replace(/\\(?:star|ast)(?![a-z])/g, '*').replace(/\\(?:mathbb|mathcal|mathrm|mathbf|text|operatorname|left|right|big[lr]?|lvert|rvert|[,;!: ])|[${}\\^_]/g, '').replace(/[^a-z0-9=<>+|*-]+/g, ' ').trim(), strict = s => String(s).replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
  const k = loose(x.good) === loose(x.bad) ? strict : loose, t = k(text), g = k(x.good), b = k(x.bad);      // where only a comma or a capital changes, those count
  return t === g || (t && ` ${g} `.includes(` ${t} `) && !` ${b} `.includes(` ${t} `)) ? 3 : t === b ? 1 : 0;
}
const reading = f => f.seg.map(s => s[1]).join(' ');
/** IPA with the stressed syllable in bold. */
const Ipa = ({ s }) => html`<span class="ipa" dangerouslySetInnerHTML=${{ __html: esc(s).replace(/ˈ[^ˈˌ.\s/aɑæeɛəɜɝɚiɪoɔuʊʌ]*[aɑæeɛəɜɝɚiɪoɔuʊʌ]+ː?/g, m => `<b>${m}</b>`) }} />`;
/** The remarks of an entry that are about its stress. */
const onStress = t => [t.trap, t.note].flatMap(s => String(s || '').match(/[^。；]+[。；]?/g) || []).filter(s => s.includes('重音')).join('').replace(/；$/, '。');
/** How much of a spoken or typed reading matches: a first guess at the grade, never the last word. */
const heardGrade = (text, refs) => { const s = Math.max(...refs.map(r => compareReading(text, r).share)); return s >= 0.9 ? 3 : s >= 0.5 ? 2 : 1; };

/** What was said or typed, next to the reference reading it comes closest to. */
function Heard({ text, refs }) {
  if (!text.trim()) return null;
  const r = refs.map(x => compareReading(text, x)).sort((a, b) => b.share - a.share)[0], fine = r.share >= 0.97;
  return html`<div class="heard"><p class="dim">${fine ? '读对了：' : '你的答案：'}<span lang="en">${text}</span></p>${!fine && html`<p lang="en">${r.words.map((w, i) => html`<span key=${i} class=${w.hit ? '' : 'miss'}>${w.w}</span> `)}</p><p class="dim">标红的词没对上。换一种正确说法也算对，按自己的判断打分。</p>`}</div>`;
}

const initials = s => s.replace(/[A-Za-zÀ-ž]+/g, w => w[0] + '·'.repeat(Math.max(0, w.length - 1)));
/** The notation behind a dictation, and whether what was typed is the same but for spelling. */
const writtenOf = x => x.stmt ? x.tex : x.seg.map(s => s[0]).join(' ');
const sameTex = (a, b) => { const x = String(a).trim() && texShape(a); return !!x && x === texShape(b); };
/** LaTeX, and not a sentence with a symbol or two in it, which would be set as one endless product of letters. */
const looksTex = s => /[\\^_=<>+|]/.test(s) && !/[A-Za-z]{3,}/.test(s.replace(/\\(?:operatorname\*?|text|math[a-z]+)\s*\{[^{}]*\}/g, ' ').replace(/\\[a-zA-Z]+/g, ' ')) && texOK(tidyTex(s));
const ownFront = x => x.zh || x.en || x.pat || '';
const exOf = (t, turn) => t.ex[turn % t.ex.length];
const blankOf = s => splitOutside(s.match(/\{\{(.+?)\}\}/)?.[1] || '', '|');

/* ---------- how each kind of card looks ---------- */
/** The words that can be read on the front of a naming card: in the Chinese name and in the notation. */
const onTheFront = x => [...x.zh.matchAll(/[A-Za-z][A-Za-z–-]*/g)].map(m => m[0]).concat([...(x.tex || '').matchAll(/\\(?:operatorname\*?|mathrm|text|mathsf)\s*\{([^{}]*)\}|\\(limsup|liminf|sup|inf|det|dim|ker|max|min|lim|exp|log)(?![a-z])/g)].map(m => (m[1] || m[2]).replace(/\\[,;! ]/g, ' ').trim())).filter(w => w.length > 1);
/** A notation that has the answer in it stays away until the answer is shown. */
const telltale = x => onTheFront({ zh: '', tex: x.tex }).some(w => judge(w, [x.en, ...x.aka]).verdict === 'exact');
/** What was typed for a name. An abbreviation that stands on the card already is not yet the name. */
function named(text, x) { const v = judgeName(text, x); return v.verdict === 'exact' && judge(text, [x.en]).verdict !== 'exact' && onTheFront(telltale(x) ? { zh: x.zh } : x).some(w => judge(w, [text]).verdict === 'exact') ? { ...v, verdict: 'near', how: `题面上已经写着，说全称：${x.en}。` } : v; }
const FACE = {
  name: {
    front: ({ x, shown }) => { const [h, setH] = useState(false); return html`<h2 class="huge">${x.zh}</h2>${x.tex && (shown || !telltale(x)) && html`<p class="nota"><${T} src=${x.tex} /></p>`}${!shown && (h ? html`<p class="hint" lang="en">${initials(x.en)}</p>` : html`<button type="button" class="btn quiet" onClick=${() => setH(true)}>给点提示</button>`)}`; },
    check: ({ x, text }, secs) => quick(named(text, x), secs),
    back: ({ x, text, suggest }) => { const v = named(text, x), other = v.verdict === 'no' && text.trim() && DATA.lists.terms.find(t => judge(text, [t.en, ...t.aka]).verdict === 'exact'); return html`<${Yours} text=${text} verdict=${v.verdict} answer=${v.answer} how=${other ? `这是另一个词：${other.zh}。` : v.how} />${v.verdict === 'no' && html`<${Second} text=${text} min=${2} suggest=${suggest} prompt=${() => C.judgeWord(`Give the English mathematical term for “${x.zh}”. Definition of the term meant: ${x.def}`, [x.en, ...x.aka].join(' / '), text)} />`}<${TermBody} t=${x} brief near=${v.verdict !== 'near'} />`; },
    audio: ({ x }) => x.en,
  },
  col: {
    task: '补上空里的词',
    front: ({ x, turn, shown }) => html`<p class="sentence" lang="en"><${R} t=${exOf(x, turn)} blank=${shown ? 'mark' : 'hide'} /></p>`,
    key: ({ x }) => x.id + '/ex', ph: '空里填什么', check: ({ x, turn, text }, secs) => quick(judge(text, blankOf(exOf(x, turn)), { articles: true }), secs),
    back: ({ x, turn, text, suggest }) => { const b = blankOf(exOf(x, turn)), v = judge(text, b, { articles: true }); return html`<${Yours} text=${text} verdict=${v.verdict} answer=${v.answer} />${v.verdict === 'no' && html`<${Second} text=${text} min=${2} suggest=${suggest} prompt=${() => C.judgeWord(`Fill the blank: ${exOf(x, turn).replace(/\{\{.+?\}\}/, '____')}`, b.join(' / '), text)} />`}
      <p class="solve" lang="en"><strong>${b[0]}</strong>${b.length > 1 && html` <span class="dim">也可以用 ${b.slice(1, 5).join(' / ')}${b.length > 5 ? ' 等' : ''}</span>`} <${Say} k=${x.id + '/ex'} parts=${speakable(exOf(x, turn))} title="听整句" /></p>
      <h2 class="entry"><span lang="en">${x.en}</span>${x.zh}</h2><ul class="use" lang="en">${x.use.map((u, i) => html`<li key=${i}><${R} t=${u} /></li>`)}</ul>${x.trap && html`<p class="trap"><${R} t=${x.trap} /></p>`}`; },
    audio: ({ x, turn }) => speakable(exOf(x, turn)),
  },
  def: {
    front: ({ x }) => html`<h2 class="huge en" lang="en" style=${longest(x.en)}>${x.en}</h2>${x.ipa && html`<p class="ipa">${x.ipa}</p>`}`,
    ph: '用一句英文给出定义，可以说也可以打', rows: 3,
    back: ({ x, text, suggest }) => html`${text.trim() && html`<p class="yours"><span>你的答案</span> <span lang="en">${text}</span></p>`}<${Second} text=${text} suggest=${suggest} prompt=${() => C.judgeDefinition(x.en, x.def, text)} /><${TermBody} t=${x} brief />`,
    audio: ({ x }) => x.en,
  },
  acc: {
    task: '重音在哪个音节？读出来', silent: true, front: ({ x }) => html`<h2 class="huge en" lang="en" style=${longest(x.en)}>${x.en}</h2>`,
    back: ({ x }) => html`<p class="solve"><${Ipa} s=${x.ipa} /> <${Say} k=${x.id} parts=${x.en} /></p><p class="note">${x.zh}。<${R} t=${onStress(x)} /></p>`,
    audio: ({ x }) => x.en,
  },
  read: {
    // Every other time the formula counts as shown on the slide already, and the point is what it says.
    task: ({ turn }) => turn % 2 ? '公式已经在幻灯片上：用一句话说它说了什么' : '把公式流利地读出来',
    front: ({ x, shown, turn }) => html`<p class="cap"><${R} t=${x.zh} /> <span lang="en">${x.en}</span></p><${Lines} k=${x.id} seg=${x.seg} size="l" mask=${!shown || turn % 2 > 0} />`,
    ph: ({ turn }) => turn % 2 ? '说一句话，不要逐个念符号' : '对着公式读一遍，也可以把读法打下来', rows: 2, check: ({ x, text, turn }) => turn % 2 ? null : heardGrade(text, [reading(x)]),
    back: ({ x, text, suggest, turn }) => turn % 2 ? html`${text.trim() && html`<p class="yours"><span>你说的</span> <span lang="en">${text}</span></p>`}<p class="solve talk" lang="en"><${Head} text=${x.talk} parts=${x.talk} k=${x.id + '/talk'} title="听这句" /></p><${Second} text=${text} suggest=${suggest} prompt=${() => C.judgeGist(x.seg.map(s => s[0]).join(' '), x.en, x.talk, text)} />
      <p class="note"><${R} t=${x.note} /></p><div class="row"><${SayLines} k=${x.id} seg=${x.seg} /></div>` : html`<div class="row"><${SayLines} k=${x.id} seg=${x.seg} /></div><${Heard} text=${text} refs=${[reading(x)]} /><${Second} text=${text} suggest=${suggest} prompt=${() => C.judgeReading(x.seg.map(s => s[0]).join(' '), reading(x), text)} />
      <h3>一句话讲出来</h3><p class="talk" lang="en"><${Head} text=${x.talk} k=${x.id + '/talk'} parts=${x.talk} title="听这句" /></p><p class="note"><${R} t=${x.note} /></p>`,
    audio: ({ x, turn }) => turn % 2 ? x.talk : x.seg.map(s => s[1]), key: ({ x, turn }) => turn % 2 ? x.id + '/talk' : x.id,
  },
  /* From the words back to the notation, at the speed of a seminar: faster once it goes well. */
  dic: {
    early: true, mute: true, key: ({ c }) => c.id, ph: '写在纸上，或把 LaTeX 打在这里', rows: 2, rate: ({ turn }) => S.prefs().rate * (turn > 3 ? 1.35 : turn > 1 ? 1.2 : 1),
    task: ({ x }) => x.stmt ? '写成带量词的式子：哪个量可以依赖哪个量' : '把听到的公式写下来',
    under: ({ text }) => looksTex(text) ? html`<p class="scroll preview" aria-hidden="true"><${T} src=${tidyTex(text)} display /></p>` : null,
    check: ({ x, text }) => sameTex(text, writtenOf(x)) ? 3 : 0,
    front: ({ c, x, turn, shown }) => {
      useSignal(capTick); const words = x.stmt ? x.say : x.seg.map(s => s[1]), rate = FACE.dic.rate({ turn }), voiceOn = canSpeak(); useEffect(() => { if (voiceOn && !shown && soundWelcome()) speak(c.id, words, { rate }); }, []);
      return html`${voiceOn ? html`<div class="row"><${Say} k=${c.id} parts=${words} rate=${rate} label="听" keycap="P" big /><${Say} k=${c.id + '/slow'} parts=${words} rate=${S.prefs().rate * 0.8} label="慢一点" /></div>` : html`<p class="sentence" lang="en">“${[words].flat().join(' ')}”</p>`}${!shown && voiceOn && html`<p class="hint">听完先写下来，再看答案。</p>`}`;
    },
    back: ({ x, text, suggest }) => html`${text.trim() && html`<div class=${cx('yours', sameTex(text, writtenOf(x)) && 'exact')}><span>${sameTex(text, writtenOf(x)) ? '写对了' : '你写的'}</span> ${looksTex(text) ? html`<p class="scroll"><${T} src=${tidyTex(text)} display /></p>` : html`<span lang="en">${text}</span>`}</div>`}${x.stmt ? html`<h2>${x.zh}</h2><p class="scroll"><${T} src=${x.tex} display /></p><p class="talk" lang="en">${x.say}</p>`
      : html`<p class="cap"><b><${R} t=${x.zh} /></b> <span lang="en">${x.en}</span></p><${Lines} k=${x.id} seg=${x.seg} size="l" />`}${!sameTex(text, writtenOf(x)) && html`<${Second} text=${text} suggest=${suggest} words=${{ yes: '说的是同一条', partly: '差一点', no: '不是这一条' }} prompt=${() => C.judgeDictation(x, x.stmt ? x.say : reading(x), writtenOf(x), text)} />`}<p class="note"><${R} t=${x.note} /></p>`,
    audio: ({ x }) => x.stmt ? x.say : x.seg.map(s => s[1]),
  },
  sym: {
    task: '怎么读', check: ({ x, text }) => heardGrade(text, [x.say, ...x.alt]), front: ({ x }) => html`<p class="nota big"><${T} src=${x.tex} display /></p>`,
    back: ({ x, text }) => html`<${Heard} text=${text} refs=${[x.say, ...x.alt]} /><p class="solve" lang="en"><strong><${Head} text=${x.say} parts=${x.say} k=${x.id} /></strong></p>${x.ipa && html`<p class="ipa">${x.ipa}</p>`}${x.alt.length > 0 && html`<p class="alt" lang="en">${x.alt.join(' / ')}</p>`}<p class="note"><${R} t=${x.zh} />${x.note && html`。<${R} t=${x.note} />`}</p>`,
    audio: ({ x }) => x.say,
  },
  ear: {
    pick: true, early: true, key: ({ c }) => c.id + '/q',
    task: '听到的是哪一条',
    front: ({ c, x, reps, shown, suggest, show }) => {
      useSignal(capTick); const k = hash(x.id + reps) < 0.5 ? 'a' : 'b', other = hash('swap' + x.id + reps) < 0.5, [mine, setMine] = useState(null), voiceOn = canSpeak();
      const pick = p => { if (shown) return; setMine(p); suggest(p === k ? 3 : 1); show(); }, order = other ? ['b', 'a'] : ['a', 'b'];
      const play = () => speak(c.id + '/q', x[k].say); useEffect(() => { if (voiceOn && soundWelcome()) play(); }, []);   // silent until the reader has once asked for a voice
      useKeys(e => { const i = '12 '.indexOf(e.key); if (shown || i < 0 || e.repeat || e.metaKey || e.ctrlKey || document.querySelector('dialog[open]') || (i === 2 && /^(BUTTON|A)$/.test(e.target.tagName))) return; e.preventDefault(); e.stopImmediatePropagation(); if (i < 2) pick(order[i]); else if (voiceOn) play(); }, true);
      return html`${voiceOn ? html`<div class="row"><${Say} k=${c.id + '/q'} parts=${x[k].say} label="听" keycap="空格" big /></div>` : html`<p class="sentence" lang="en">“${x[k].say}”</p>`}
        <div class="options two">${order.map((p, i) => html`<button type="button" key=${p} class=${cx('option', shown && p === k && 'right', shown && p === mine && p !== k && 'wrong')} onClick=${() => pick(p)}><kbd>${i + 1}</kbd><${T} src=${x[p].tex} />${shown && p === mine && p !== k && html`<small>你选的</small>`}${shown && p === k && html`<small>听到的</small>`}</button>`)}</div>`;
    },
    back: ({ x }) => html`<dl class="pairs">${['a', 'b'].map((p, i) => html`<div key=${p}><dt><${T} src=${x[p].tex} /></dt><dd lang="en"><span class="dim">${x[p].say}</span><strong><${Head} text=${x.clear[i]} parts=${x.clear[i]} k=${x.id + p} title="听不含糊的读法" /></strong></dd></div>`)}</dl><p class="note"><${R} t=${x.note} /></p>`,
    audio: ({ x, reps }) => x[hash(x.id + reps) < 0.5 ? 'a' : 'b'].say,
  },
  who: {
    task: '怎么读', silent: true,
    front: ({ x }) => html`<h2 class="huge en" lang="en" style=${longest(x.name)}>${x.name}</h2>`,
    back: ({ x }) => html`<p class="solve"><strong lang="en">${x.say}</strong> <${Say} k=${x.id} parts=${x.tts} /></p><p class="ipa">${x.ipa}</p><p class="note"><span lang="en">${x.full}</span>，${x.zh}。<span lang="en">${x.for}</span></p>${x.note && html`<p class="note"><${R} t=${x.note} /></p>`}`,
    audio: ({ x }) => x.tts,
  },
  phr: {
    task: '用英文写出这一句', front: ({ x }) => html`<h2 class=${cx('huge', x.zh.length > 14 && 'long')}><${R} t=${x.zh} /></h2><p class="hint">${DATA.lists.fns[x.fn]}</p>`, ph: '写一句完整的英文', rows: 2,
    back: ({ x, text, suggest }) => html`${text.trim() && html`<p class="yours"><span>你写的</span> <span lang="en">${text}</span></p>`}<${Second} text=${text} suggest=${suggest} prompt=${() => C.judgeSentence(x.zh, x.pat + '\n' + x.ex, text)} /><${PhraseBody} x=${x} />`,
    audio: ({ x }) => speakable(x.ex),
  },
  spk: {
    task: '白板上讲过的那段：补上空里的说法', key: ({ c }) => c.id, ph: '空里填什么',
    front: ({ x, shown }) => html`<p class="sentence" lang="en"><${R} t=${x.ex} blank=${shown ? 'mark' : 'hide'} /></p>${!shown && html`<p class="hint" lang="en">${initials(x.phr)}</p>`}`,
    check: ({ x, text }, secs) => quick(judge(text, [x.phr], { articles: true }), secs),
    back: ({ c, x, text, suggest }) => { const v = judge(text, [x.phr], { articles: true }); return html`<${Yours} text=${text} verdict=${v.verdict} answer=${v.answer} />${v.verdict === 'no' && html`<${Second} text=${text} min=${2} suggest=${suggest} prompt=${() => C.judgeWord(`Fill the blank in this sentence from a talk: ${x.ex.replace(/\{\{.+?\}\}/, '____')}`, x.phr, text)} />`}<p class="solve" lang="en"><strong>${x.phr}</strong></p><p class="paperline" lang="en"><${Head} text=${x.full} k=${c.id} title="听整句" /></p><p class="note">出自白板题：<span lang="en"><${R} t=${x.q.ask} /></span></p>`; },
    audio: ({ x }) => speakable(x.full),
  },
  fix: {
    task: '这句有一处错，改过来', check: ({ x, text }) => mended(text, x), front: ({ x, shown }) => html`<p class="sentence" lang="en">${shown ? html`<${Diff} from=${x.bad} to=${x.good} />` : html`<${R} t=${x.bad} />`}</p>`, ph: '写出改好的部分，或整句',
    back: ({ x, text }) => html`${text.trim() && html`<p class="yours"><span>你写的</span> <span lang="en">${text}</span></p>`}<p class="solve" lang="en"><${Head} text=${x.good} k=${x.id} parts=${speakable(x.good)} title="听整句" /></p><p class="note"><${R} t=${x.why} /></p>`,
    audio: ({ x }) => speakable(x.good),
  },
  cmp: {
    pick: true, task: '选对那个词',
    front: ({ x, turn, shown, suggest, show }) => { const q = x.quiz[turn % x.quiz.length]; return html`<${Filled} q=${q} shown=${shown} k=${x.id} /><${Options} q=${q} shown=${shown} onPick=${ok => { suggest(ok ? 3 : 1); show(); }} />`; },
    back: ({ x, turn }) => html`<p class="note"><${R} t=${x.quiz[turn % x.quiz.length].why} /></p><${SetBody} x=${x} />`,
    audio: ({ x, turn }) => { const q = x.quiz[turn % x.quiz.length]; return speakable(q.q.replace('____', q.o[q.a])); },
  },
  qnt: {
    task: ({ turn }) => turn % 2 ? '说出它的否定：每个量词都翻过来' : '说出带量词的陈述，先后不能错', ph: ({ turn }) => turn % 2 ? 'There exists … such that, for every …' : 'For every … there exists … such that …', rows: 2,
    front: ({ x }) => html`<h2 class="huge">${x.zh}</h2><p class="sentence" lang="en"><${R} t=${x.stmt} /></p>`,
    back: ({ x, turn, text, suggest }) => html`${text.trim() && html`<p class="yours"><span>你说的</span> <span lang="en">${text}</span></p>`}<${Second} text=${text} suggest=${suggest} prompt=${() => C.judgeQuantifiers(x, turn % 2 === 1, text)} /><${Quantified} x=${x} flip=${turn % 2 === 1} />`,
    audio: ({ x, turn }) => turn % 2 ? x.negsay : x.say, key: ({ x, turn }) => x.id + (turn % 2 ? '/neg' : ''),
  },
  own: {
    task: ({ x }) => ({ edit: '这句要改，改过来', term: '说出英文', formula: '把公式读出来', phrase: '用英文写出这一句' })[x.t],
    front: ({ x, shown }) => x.t === 'edit' ? html`<p class="sentence" lang="en">${shown ? html`<${Diff} from=${x.bad} to=${x.good} />` : html`<${R} t=${x.bad} />`}</p>`
      : x.t === 'formula' ? html`<p class="cap"><span>${x.zh}</span> <span lang="en">${x.en}</span></p><${Lines} k=${x.id} seg=${x.seg} size="l" mask=${!shown} />`
        : html`<h2 class=${cx('huge own', ownFront(x).length > 14 && 'long')}><${R} t=${ownFront(x)} /></h2>`,
    ph: '先说出来，也可以打在这里', rows: 1, check: ({ x, text }, secs) => x.t === 'term' ? quick(judge(text, [x.en]), secs) : x.t === 'edit' ? mended(text, x) : x.t === 'formula' ? heardGrade(text, [reading(x)]) : null,
    back: ({ x, text }) => html`${text.trim() && html`<p class="yours"><span>你写的</span> <span lang="en">${text}</span></p>`}<${OwnBody} x=${x} />`,
    audio: ({ x }) => x.t === 'formula' ? x.seg.map(s => s[1]) : speakable(x.good || x.pat || x.en),
  },
};

/** A sentence with a gap that keeps its height when the gap is filled, so that nothing below it jumps. */
export function Filled({ q, shown, k }) {
  const full = q.q.replace('____', () => `{{${q.o[q.a]}}}`);
  return html`<div class="stack"><p class=${cx('sentence', shown && 'ghost')} aria-hidden=${shown} lang="en"><${R} t=${q.q.replace('____', '{{_}}')} blank="hide" /></p><p class=${cx('sentence', !shown && 'ghost')} aria-hidden=${!shown} lang="en"><${Head} text=${full} k=${k} title="听整句" /></p></div>`;
}
export function Options({ q, shown, onPick }) {
  const [mine, setMine] = useState(null);
  useKeys(e => {
    const i = '1234'.indexOf(e.key);
    if (shown || i < 0 || i >= q.o.length || e.repeat || e.metaKey || e.ctrlKey || /^(TEXTAREA|INPUT)$/.test(e.target.tagName) || document.querySelector('dialog[open]')) return;
    e.preventDefault(); e.stopImmediatePropagation(); setMine(i); onPick(i === q.a);
  }, true);
  return html`<div class="options">${q.o.map((o, i) => html`<button type="button" key=${i} class=${cx('option', shown && i === q.a && 'right', shown && i === mine && i !== q.a && 'wrong')} disabled=${shown && i !== q.a && i !== mine} onClick=${() => { if (!shown) { setMine(i); onPick(i === q.a); } }}><kbd>${i + 1}</kbd><${R} t=${o} lang="en" /></button>`)}</div>`;
}

export const PhraseBody = ({ x, k = x.id }) => html`<p class="solve" lang="en"><strong>${html`<${R} t=${x.pat} />`}</strong></p>${x.ex && html`<p class="paperline" lang="en"><${Head} text=${x.ex} k=${k} parts=${speakable(x.ex)} title="听例句" /></p>`}${x.alt?.length > 0 && html`<ul class="use" lang="en">${x.alt.map((a, i) => html`<li key=${i}><${R} t=${a} /></li>`)}</ul>`}${x.note && html`<p class="note"><${R} t=${x.note} /></p>`}`;

export const Quantified = ({ x, flip }) => {
  const one = (zh, tex, say, k) => html`${zh && html`<h3>${zh}</h3>`}<p class="scroll"><${T} src=${tex} display /></p><p class="talk" lang="en"><${Head} text=${say} parts=${say} k=${k} /></p>`, yes = zh => one(zh, x.tex, x.say, x.id), no = zh => one(zh, x.neg, x.negsay, x.id + '/neg');
  return html`<div class="qnt">${flip ? html`${no('')}${yes('原来的陈述')}` : html`${yes('')}${no('否定')}`}<p class="note"><${R} t=${x.note} /></p></div>`;
};

export const OwnBody = ({ x }) => x.t === 'edit' ? html`<p class="solve" lang="en"><${Head} text=${x.good} k=${x.id} parts=${speakable(x.good)} title="听整句" /></p><p class="note"><${R} t=${x.why} /></p>`
  : x.t === 'formula' ? html`<div class="row"><${SayLines} k=${x.id} seg=${x.seg} /></div>${x.talk && html`<p class="talk" lang="en">${x.talk}</p>`}${x.note && html`<p class="note"><${R} t=${x.note} /></p>`}`
    : x.t === 'phrase' ? html`<${PhraseBody} x=${x} />`
      : html`<p class="solve" lang="en"><strong>${x.en}</strong> <${Say} k=${x.id} parts=${x.en} /></p>${x.def && html`<p class="def" lang="en"><${R} t=${x.def} /></p>`}${[x.ex].flat().filter(Boolean).map((e, i) => html`<p class="paperline" key=${i} lang="en"><${R} t=${e} /></p>`)}${x.note && html`<p class="note"><${R} t=${x.note} /></p>`}`;

/* ---------- the end of a session ---------- */
export const titleOf = c => { const x = c.item; return c.kind === 'own' ? x.en || x.zh || x.good : c.kind === 'fix' ? x.good : c.kind === 'sym' ? x.say : c.kind === 'who' ? x.name : c.kind === 'spk' ? x.phr : c.kind === 'phr' ? x.pat : c.kind === 'ear' ? x.clear[0] : x.en || x.stmt; };
export const linkOf = c => c.kind === 'own' ? '#write-mine' : ['name', 'col', 'def', 'acc'].includes(c.kind) ? '#t-' + c.item.id : '#' + c.item.id;
function Done({ s, bar, onUndo, onLeave }) {
  const g = Object.values(s.marks), ids = Object.keys(s.marks), slips = ids.filter(id => s.slipped?.[id]), shaky = ids.filter(id => s.marks[id] === 2);
  const p = useMemo(() => plan(s.only), [s]), rest = p.due.length + p.fresh.length, mins = Math.max(1, Math.round((s.spent || 0) / 60));
  const hard = [...new Set([...slips, ...shaky])].map(cardOf).filter(Boolean), talk = useMemo(() => talkToday(), []);
  useKeys(e => {
    if (e.repeat || document.querySelector('dialog[open]') || /^(TEXTAREA|INPUT)$/.test(e.target.tagName)) return; const z = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey; if (!z && (e.ctrlKey || e.metaKey || e.altKey)) return;
    if (z || e.key === 'u' || e.key === 'U') { e.preventDefault(); onUndo(); } else if (e.key === 'Escape') { e.preventDefault(); onLeave(); }
    else if (e.key === 'Enter' && !/^(A|BUTTON|SUMMARY)$/.test(e.target.tagName)) { e.preventDefault(); rest > 0 ? startSession(s.only) : onLeave(); }
  });
  return html`<div class="review"><section class="stage ask"><div class="wrap">${bar}<h1 class="done">练完 ${g.length} 张，用了 ${mins} 分钟</h1>
    <div class="row">${rest > 0 && html`<button type="button" class="btn solid" onClick=${() => startSession(s.only)}>接着练 ${Math.min(60, rest)} 张<kbd>回车</kbd></button>`}${!talk.done && html`<a class="btn line" href=${'#' + talk.q.id} onClick=${() => { session.v = null; }}>今天再讲一道白板题</a>`}<a class="btn quiet" href="#today" onClick=${() => { session.v = null; }}>回到今日</a></div></div></section>
    <section class="paper"><div class="wrap answer">${hard.length ? html`<h2>还不稳的 ${hard.length} 张</h2><ul class="plainlist">${hard.map(c => html`<li key=${c.id}><span class="tag">${KINDS[c.kind].zh}</span><a href=${linkOf(c)} lang="en"><${R} t=${titleOf(c)} blank="plain" /></a></li>`)}</ul>` : html`<h2>没有卡住的</h2><p class="dim">这些卡会在快要忘的时候回来。</p>`}</div></section></div>`;
}

/* ---------- sifting: tick off what you can already say ---------- */
export function Sift({ dom }) {
  const list = useMemo(() => termsIn(dom).filter(t => !S.card(t.id + '~n') && !S.wished(t.id + '~n')), [dom]);
  const [i, setI] = useState(0), [show, setShow] = useState(null), [bad, setBad] = useState([]), [good, setGood] = useState(0), timer = useRef(0), past = useRef([]), moved = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const t = list[i], D = DATA.dom[dom];
  // Progress may arrive from the cloud while sifting: what turns out to be known already is passed over, and never touched.
  const known = x => x < list.length && !!S.card(list[x].id + '~n') && !past.current.some(p => p[0] === x);
  const nextOne = () => { clearTimeout(timer.current); scrollTo(0, 0); setShow(null); setI(x => { x++; while (known(x)) x++; return x; }); };
  const know = () => { if (show || Date.now() - moved.current < 650) return; setShow('yes');                                   // a tap meant for “next” that comes just after the page moved on by itself
     past.current.push([i, S.markKnown(t.id + '~n')]); setGood(n => n + 1); timer.current = setTimeout(() => { moved.current = Date.now(); nextOne(); }, 1500); };
  const miss = () => { clearTimeout(timer.current); if (show === 'yes') { setGood(n => n - 1); S.takeBack(t.id + '~n', past.current.pop()?.[1]); } else if (show) return; past.current.push([i]); setShow('no'); S.wish(t.id + '~n'); setBad(b => [...b, t.id + '~n']); };
  const back = () => { const p = past.current.pop(); if (!p) return; clearTimeout(timer.current); const id = list[p[0]].id + '~n'; if (p.length > 1) { S.takeBack(id, p[1]); setGood(n => n - 1); } else { S.wish(id, false); setBad(b => b.filter(x => x !== id)); } setShow(null); setI(p[0]); };
  useKeys(e => {
    if ((e.key === 'u' || e.key === 'U' || ((e.metaKey || e.ctrlKey) && e.key === 'z')) && !e.repeat && !document.querySelector('dialog[open]')) { e.preventDefault(); back(); return; }
    if (!t || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]') || /^(TEXTAREA|INPUT)$/.test(e.target.tagName)) return;
    const k = e.key; if (!['ArrowRight', 'ArrowLeft', ' ', 'Enter'].includes(k) || ((k === ' ' || k === 'Enter') && e.target.tagName === 'BUTTON')) return; e.preventDefault(); if (e.repeat) return;
    if (k === 'ArrowLeft') { if (show !== 'no') miss(); } else if (!show) { if (k === 'ArrowRight') know(); } else nextOne();
  });
  const bar = html`<div class="sbar"><a class="btn quiet round" href=${'#terms-' + dom} aria-label="结束速筛"><${Icon} n="close" /></a><div class="meter" role="img" aria-label=${`第 ${Math.min(i + 1, list.length)} 条，共 ${list.length} 条`}><i style=${{ width: (list.length ? i / list.length * 100 : 100) + '%' }} /></div><span class="count">${Math.min(i + 1, list.length)}/${list.length}</span><button type="button" class="btn quiet round" onClick=${back} disabled=${!past.current.length} aria-label="撤回上一条" title="撤回上一条（U）"><${Icon} n="undo" /></button></div>`;
  if (!t) return html`<div class="review"><section class="stage ask"><div class="wrap">${bar}<h1 class="done">${list.length ? `${D.zh}：${good} 条说得出，${bad.length} 条要练` : `${D.zh}已经筛过了`}</h1><div class="row">${bad.length > 0 && html`<button type="button" class="btn solid" onClick=${() => practise(bad)}>马上练这 ${bad.length} 条</button>`}<a class="btn line" href="#today">回到今日</a></div></div></section>
    <section class="paper"><div class="wrap answer"><h2>再筛一个领域</h2><div class="chips wrapchips">${DATA.doms.filter(d => d.key !== dom && termsIn(d.key).some(x => !S.card(x.id + '~n') && !S.wished(x.id + '~n'))).map(d => html`<a class="chip" key=${d.key} href=${'#sift-' + d.key}>${d.zh}</a>`)}</div></div></section></div>`;
  return html`<div class="review sift"><section class="stage ask"><div class="wrap">${bar}<p class="kind"><b>${D.zh}</b><span>能立刻说出英文吗</span></p><h2 class="huge">${t.zh}</h2>${t.tex && html`<p class="nota"><${T} src=${t.tex} /></p>`}
    <p class=${cx('flash', show)} lang="en" aria-live="polite">${show ? t.en : '\u00a0'}</p></div></section>
    <section class="paper"><div class="wrap answer">${show !== 'no' ? html`<div class="row two"><button type="button" class="btn line big" onClick=${miss}>${show === 'yes' ? '其实没说对' : '说不出'}<kbd>←</kbd></button><button type="button" class="btn solid big" onClick=${show ? nextOne : know}>${show ? '下一条' : '说得出'}<kbd>→</kbd></button></div><p class="dim">说得出的一两个月后再抽查，说不出的排进新卡最前面。</p>`
      : html`<p class="ipa">${t.ipa || ''} <${Say} k=${t.id} parts=${t.en} /></p><p class="def" lang="en"><${R} t=${t.def} /></p><button type="button" class="btn solid big" onClick=${nextOne}>下一条<kbd>空格</kbd></button>`}</div></section></div>`;
}
