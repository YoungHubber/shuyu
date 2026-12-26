// app.js — start-up, routing and the frame around every view.
import { html, render, useState, useEffect, useLayoutEffect, cx, useSignal, fitMaths } from './core.js';
import { cap, connect, capTick, stopVoice, spoken, notify } from './platform.js';
import * as S from './store.js';
import { DATA, install } from './cards.js';
import { Icon } from './ui.js';
import { Today } from './view-today.js';
import { Terms } from './view-terms.js';
import { SayPage } from './view-say.js';
import { WritePage } from './view-write.js';
import { ExplainPage } from './view-explain.js';
import { Progress } from './view-progress.js';
import { Review, Sift, session, revive } from './view-review.js';
import { Finder, Prefs, Toast, finder, prefsOpen } from './overlays.js';
import { DOMAINS, FUNCTIONS } from './labels.js';
import { dress } from './desktop.js';

/* ---------- routes: plain #names, so any view can be bookmarked or sent ---------- */
const HOME = { f: ['say', 'formulas'], s: ['say', 'symbols'], c: ['say', 'pairs'], n: ['say', 'names'], p: ['write', 'phrases'], e: ['write', 'errors'], x: ['terms', 'pairs'], o: ['terms', 'senses'], l: ['explain', 'logic'] };
const TABS = { terms: ['pairs', 'senses'], say: ['symbols', 'pairs', 'names', 'mine'], write: ['errors', 'polish', 'mining', 'mine'], explain: ['logic'] };
function route() {
  let h = location.hash.slice(1); try { h = decodeURIComponent(h); } catch { /* a stray % is just text */ }
  const tail = p => h.slice(p.length);
  if (/^[a-z]-/.test(h) && HOME[h[0]] && DATA.item.has(h)) { const [view, tab] = HOME[h[0]]; return { view, tab, at: h }; }
  if (h.startsWith('t-') && DATA.term.has(tail('t-'))) return { view: 'terms', term: tail('t-') };
  if ((h.startsWith('q-') && DATA.item.has(h)) || /^u-[a-z0-9]+$/.test(h)) return { view: 'explain', prompt: h };
  if (h.startsWith('sift-') && DATA.dom[tail('sift-')]) return { view: 'sift', dom: tail('sift-') };
  const [view, ...rest] = h.split('-'), sub = rest.join('-');
  if (view === 'terms') return DATA.dom[sub] ? { view, dom: sub } : { view, tab: TABS.terms.includes(sub) ? sub : 'list' };
  if (TABS[view]) return { view, tab: TABS[view].includes(sub) ? sub : undefined };
  if (['review', 'progress'].includes(view)) return { view };
  return { view: 'today' };
}
const NAV = [['today', '今日'], ['terms', '术语'], ['say', '读式'], ['write', '行文'], ['explain', '讲解'], ['progress', '进度']];
const TITLE = { today: '今日', terms: '术语', say: '读式', write: '行文', explain: '讲解', progress: '进度', review: '复习', sift: '速筛' };

function App() {
  const [r, setR] = useState(route), going = useSignal(session), sheets = [useSignal(finder), useSignal(prefsOpen)], news = useSignal(spoken); useSignal(capTick); useSignal(S.rev);
  useEffect(() => {
    let last = route(), here = location.hash, list = null; const single = x => x.term || x.prompt;   // `list`: the page a single term or prompt was opened from
    /* The app does all the scrolling itself. Every step of the history remembers where the reader was on that page. */
    const spots = []; let step = 0, top = 0; const sign = i => { try { history.replaceState({ i }, ''); } catch { /* not allowed here: then only lists remember */ } };
    try { history.scrollRestoration = 'manual'; } catch { /* the browser decides */ } if (history.state?.i > 0) step = top = history.state.i; else sign(0);
    const f = () => {
      if (location.hash === here) return;                                                          // the app has already gone there by itself
      const n = route(), keep = n.view === 'terms' && last.view === 'terms' && innerWidth >= 1000 && !n.tab, seen = history.state?.i; let y = 0; spots[step] = scrollY; finder.v = prefsOpen.v = false;      // Back with a window open
      if (seen === undefined) { step = ++top; sign(step); } else { step = seen; y = spots[seen] || 0; }
      if (single(n) && !single(last)) list = { view: last.view, hash: here, y: scrollY }; else if (!single(n) && list?.view === n.view && list.hash === location.hash && single(last)) { n.back = list.y; if (seen === undefined) y = list.y; }
      if (list?.view === n.view) n.from = list.hash; here = location.hash;
      if (!keep && !n.at) { scrollTo(0, y); if (y) requestAnimationFrame(() => requestAnimationFrame(() => scrollTo(0, y))); }
      if (n.view !== last.view) document.getElementById('main')?.focus({ preventScroll: true }); stopVoice(); last = n; setR(n);
    };
    if (JSON.stringify(last) !== JSON.stringify(r)) setR(last);                                      // the first page has sent the reader on before anybody was listening: a round that is over, opened again
    addEventListener('hashchange', f); return () => removeEventListener('hashchange', f);
  }, []);
  useEffect(() => {
    const f = e => { if (((e.key === '/' && !/^(TEXTAREA|INPUT|SELECT)$/.test(e.target.tagName)) || ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k')) && !document.querySelector('dialog[open]')) { e.preventDefault(); finder.v = true; } };
    addEventListener('keydown', f); return () => removeEventListener('keydown', f);
  }, []);
  useEffect(() => {
    const main = document.getElementById('main'); let raf = 0; const fit = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => fitMaths(main)); };
    const watch = new MutationObserver(fit); watch.observe(main, { childList: true, subtree: true }); document.fonts?.ready.then(fit); fit(); return () => watch.disconnect();
  }, []);
  const focus = r.view === 'review' || r.view === 'sift', V = { today: Today, terms: Terms, say: SayPage, write: WritePage, explain: ExplainPage, progress: Progress, review: Review }[r.view];
  useLayoutEffect(() => { document.documentElement.classList.toggle('focus', focus); }, [focus]);
  return html`<header class="top"><a class="logo" href="#today" aria-label="数语，回到今日">数语</a>
      <nav aria-label="主导航">${NAV.map(([k, zh]) => html`<a key=${k} href=${'#' + k} aria-current=${r.view === k ? 'page' : null}>${zh}</a>`)}</nav>
      <span class="grow" />${going && !going.closed && going.at < going.queue.length && html`<a class="btn solid goback" href="#review">回到复习<span>，还剩 ${going.queue.length - going.at} 张</span></a>`}<button type="button" class="btn quiet seek" onClick=${() => { finder.v = true; }} aria-label="查找"><${Icon} n="search" /><span>查找</span><kbd>/</kbd></button><button type="button" class="btn quiet round" onClick=${() => { prefsOpen.v = true; }} aria-label="设置" title="设置"><${Icon} n="tune" /></button><claude-comment></claude-comment><claude-share></claude-share></header>
    <main id="main" tabindex="-1">${r.view === 'sift' ? html`<${Sift} dom=${r.dom} key=${r.dom} />` : html`<${V} route=${r} key=${r.view} />`}</main>
    <${Finder} /><${Prefs} />${!sheets.some(Boolean) && html`<${Toast} />`}<p class="sr" role="status">${news}</p>`;
}

/* ---------- start ---------- */
const FILES = ['terms', 'formulas', 'symbols', 'contrasts', 'names', 'phrases', 'pitfalls', 'sets', 'overloaded', 'prompts', 'logic'];
async function load() {
  const bar = document.getElementById('loadbar'), text = document.getElementById('loadtext'), want = +document.body.dataset.bytes || 1e6; let got = 0, live = true;
  const show = () => { const p = Math.min(99, Math.round(got / want * 100)); if (live && bar && text) { bar.style.width = p + '%'; text.textContent = `正在打开词库 ${p}%`; } };
  const read = async name => {
    const res = await fetch(`data/${name}.json`); if (!res.ok) throw new Error(`${name} ${res.status}`);
    if (!res.body?.getReader) return res.json();
    const rd = res.body.getReader(), parts = []; let mine = 0;
    try { for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); mine += value.length; got += value.length; show(); } } catch (e) { got -= mine; throw e; }
    return JSON.parse(await new Blob(parts).text());
  };
  const one = name => read(name).catch(() => new Promise(r => setTimeout(r, 700)).then(() => read(name))).then(d => [name, d]);   // one quiet retry
  try { return Object.fromEntries(await Promise.all(FILES.map(one))); } catch (e) { live = false; throw e; }
}
async function start(kept) {
  if (window.stuck) return;                                                                      // a script is missing: the page already says so
  const root = document.getElementById('app');
  try {
    const raw = await load(); install({ ...raw, domains: DOMAINS, fns: FUNCTIONS });
    S.recallMemos(kept?.memos); if (kept?.session?.queue) session.v = kept.session; else revive();
    root.textContent = ''; render(html`<${App} />`, root); document.body.classList.add('ready');
  } catch (e) {
    console.error(e); const t = document.getElementById('loadtext'); if (!t) throw e;
    t.textContent = '词库没有打开，可能是网络断了。'; const again = document.createElement('button'); again.type = 'button'; again.className = 'btn solid'; again.textContent = '再试一次';
    again.onclick = () => { again.remove(); start(kept); }; t.after(again); return;
  }
  connect().then(ok => { if (ok) S.attach(); else if (S.sync.v === 'asking') S.sync.v = 'local'; });
  S.unkept.sub(() => { if (S.unkept.v && S.sync.v !== 'ok') notify('这个浏览器不让页面保存数据，关掉后进度会丢。' + (window.claude ? '登录 claude.ai 打开，或先下载备份。' : '请先下载备份，或换个浏览器。')); });
  let dressed = false; capTick.sub(() => { if (!dressed && cap.desktop?.app) { dressed = true; dress(() => { prefsOpen.v = false; finder.v = true; }); } });
}
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({ session: session.v, memos: S.memos() }));
if (hot?.ready) hot.ready(start); else start(hot?.data ?? {});
export { TITLE, cx };
