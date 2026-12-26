// view-terms.js — the glossary: terms by domain, confusable pairs, words with several meanings.
import { html, useState, useEffect, useRef, cx, R, T, useSignal, useMedia, fold, fmtReview, ways, longest } from './core.js';
import { canAsk, capTick, notify } from './platform.js';
import * as S from './store.js';
import { DATA, termsIn, mastery } from './cards.js';
import { Icon, Say, Head, others, Memory, Pie, Tabs, Chips, More, PieKey, STATUS, Field, useAsk, Waiting, Problem, speakable } from './ui.js';
import * as C from './coach.js';
import { startSession, practise, Options } from './view-review.js';

/* ---------- one term, as a page of a book ---------- */
export function TermBody({ t, brief, near = true }) {
  const also = others(t).slice(0, 5);
  return html`<div class=${cx('term', brief && 'brief')}>
    <h2 lang="en" style=${longest(t.en)}><${Head} text=${t.en} k=${t.id} /></h2>
    <p class="sub">${t.ipa && html`<span class="ipa">${t.ipa}</span>`}<span class="zh">${t.zh}</span>${also.length > 0 && html`<span class="aka" lang="en">${also.join(', ')}</span>`}</p>
    ${t.tex && html`<p class="nota"><${T} src=${t.tex} /> <span class="aloud" lang="en"><${Head} text=${t.read.split(/;\s*/).join(' / ')} parts=${t.read.split(';')[0]} k=${t.id + '/read'} title="听记号的读法" /></span></p>`}
    <p class="def" lang="en"><${R} t=${t.def} /></p>
    <p class="note"><${R} t=${t.note} /></p>
    ${!brief && html`<h3>搭配</h3><ul class="use" lang="en">${t.use.map((u, i) => html`<li key=${i}><${R} t=${u} /></li>`)}</ul>`}
    ${!brief && html`<h3>例句</h3>${t.ex.map((e, i) => html`<p class="paperline" key=${i} lang="en"><${Head} text=${e} k=${t.id + '/x' + i} parts=${speakable(e)} title="听例句" /></p>`)}`}
    ${t.trap && html`<p class="trap"><${R} t=${t.trap} /></p>`}
    ${t.near && near && html`<h3>相近但不同</h3><ul class="near">${t.near.map(([n, how]) => html`<li key=${n}><b lang="en">${n.split('|').join(', ')}</b><${R} t=${how} /></li>`)}</ul>`}
    ${brief && S.note(t.id) && html`<p class="mynote"><b>我的笔记</b>${S.note(t.id)}</p>`}
  </div>`;
}

function TermPage({ t, onBack }) {
  const [note, setNote] = useState(S.note(t.id)), saved = useRef(note), modes = [['~n', '说出术语'], ['~c', '搭配'], ['~d', '定义']];
  const latest = useRef(note), keep = () => { if (latest.current !== saved.current) { S.setNote(t.id, latest.current); saved.current = latest.current; } }; latest.current = note;
  useEffect(() => { if (note === saved.current) return; const h = setTimeout(keep, 600); return () => clearTimeout(h); }, [note]);
  useEffect(() => { addEventListener('visibilitychange', keep, true); return () => { removeEventListener('visibilitychange', keep, true); keep(); }; }, []);          // leaving, however quickly, keeps the note (and before the store writes itself down)
  useEffect(() => { const n = S.note(t.id); if (n !== saved.current && latest.current === saved.current) { saved.current = n; setNote(n); } });                             // a note that arrives from another device shows up here
  const rel = t.rel.map(id => DATA.term.get(id)).filter(Boolean), sets = DATA.lists.sets.filter(x => x.items.some(i => [t.en, ...t.aka, ...(t.near || []).flatMap(n => n[0].split('|'))].map(fold).includes(fold(i.t)))), all = modes.map(([m]) => t.id + m);
  const retired = all.every(id => S.status(S.card(id)) === 'known');
  return html`<article class="termpage">
    <button type="button" class="btn quiet onlysmall" onClick=${onBack}><${Icon} n="back" size=${15} />${DATA.dom[t.dom].zh}</button>
    <${TermBody} t=${t} />
    ${rel.length > 0 && html`<h3>相关</h3><p class="chips wrapchips">${rel.map(r => html`<a class="chip" key=${r.id} href=${'#t-' + r.id}><span lang="en">${r.en}</span> ${r.zh}</a>`)}</p>`}
    ${sets.length > 0 && html`<h3>容易混的</h3>${sets.map(x => html`<${SetBody} x=${x} key=${x.id} />`)}`}
    <${AskTerm} t=${t} key=${t.id} />
    <h3>记忆</h3><ul class="memo">${modes.map(([m, zh]) => { const c = S.card(t.id + m); return html`<li key=${m}><${Memory} id=${t.id + m} size=${22} /><span>${zh}</span><span class="dim">${c ? S.status(c) === 'known' ? '不再出现' : `${STATUS[S.status(c)]}，${fmtReview(c.due)}` : '还没学'}</span></li>`; })}</ul>
    <div class="row"><button type="button" class="btn line" onClick=${() => practise(all)}>现在练这个词</button>${retired ? html`<button type="button" class="btn quiet" onClick=${() => { all.forEach(id => S.retire(id, false)); notify('已放回复习'); }}>放回复习</button>` : html`<button type="button" class="btn quiet" onClick=${() => { all.forEach(id => S.retire(id)); notify('已掌握，不再出现'); }}>已掌握，不再出现</button>`}</div>
    <h3><label for="termnote">我的笔记</label></h3><textarea id="termnote" class="plainbox" rows="2" maxlength=${S.NOTE_MAX} value=${note} placeholder="记下你自己的例子或提醒" onInput=${e => setNote(e.target.value)} />
  </article>`;
}

function AskTerm({ t }) {
  useSignal(capTick); const [q, setQ] = useState(''), a = useAsk();
  if (!canAsk()) return a.error ? html`<h3>问 Claude</h3><${Problem} text=${a.error} />` : null;
  const ask = (s, opt = {}) => { if (s.trim()) a.run(C.askAbout(t, s), opt, C.checkAbout); };
  return html`<h3>问 Claude</h3><${Field} id="askterm" value=${q} onInput=${setQ} onEnter=${() => ask(q)} placeholder="比如：和 ${DATA.term.get(t.rel[0])?.en || '近义词'} 有什么区别" lang="zh" />
    ${a.busy ? html`<${Waiting} onStop=${a.stop} text="Claude 在想" />` : html`<div class="row"><button type="button" class="btn line" disabled=${!q.trim()} onClick=${() => ask(q)}>问</button><button type="button" class="btn quiet" onClick=${() => { setQ(''); ask('Give me three more example sentences that show the typical collocations of this term in different contexts (a definition, a proof, a talk).', { cache: false }); }}>再给三个例句</button></div>`}
    <${Problem} text=${a.error} />${a.data && html`<div class="verdict"><p class="pre"><${R} t=${a.data.answer} /></p>${a.data.examples.map((e, i) => html`<p class="paperline" key=${i} lang="en"><${R} t=${e} /></p>`)}</div>`}`;
}

/* ---------- confusable terms ---------- */
export function SetBody({ x, quiz }) {
  return html`<div class="cset"><dl>${x.items.map((i, k) => html`<div key=${k} class=${'t' + (1 + k % 3)}><dt lang="en">${i.t} <span>${i.zh}</span></dt><dd lang="en"><${R} t=${i.d} /></dd></div>`)}</dl><p class="note"><${R} t=${x.key} /></p>${quiz && html`<${MiniQuiz} x=${x} />`}</div>`;
}
export function MiniQuiz({ x, start = 0 }) {
  const [n, setN] = useState(start), [ok, setOk] = useState(null), q = x.quiz[n % x.quiz.length];
  return html`<div class="mini" onKeyDown=${e => e.stopPropagation()}><p class="sentence" lang="en"><${R} t=${ok === null ? q.q.replace('____', '{{_}}') : q.q.replace('____', `{{${q.o[q.a]}}}`)} blank=${ok === null ? 'hide' : 'mark'} /></p>
    <${PlainOptions} key=${n} q=${q} shown=${ok !== null} onPick=${setOk} />${ok !== null && html`<p class="note"><b>${ok ? '对。' : '不对。'}</b><${R} t=${q.why} /></p><button type="button" class="btn quiet" onClick=${() => { setOk(null); setN(n + 1); }}>换一题</button>`}</div>`;
}
function PlainOptions({ q, shown, onPick }) {
  const [mine, setMine] = useState(null);
  return html`<div class="options">${q.o.map((o, i) => html`<button type="button" key=${i} class=${cx('option', shown && i === q.a && 'right', shown && i === mine && i !== q.a && 'wrong')} disabled=${shown && i !== q.a && i !== mine} onClick=${() => { if (!shown) { setMine(i); onPick(i === q.a); } }}><${R} t=${o} lang="en" /></button>`)}</div>`;
}

/* ---------- the page ---------- */
const statusOf = t => S.status(S.card(t.id + '~n'));

export function Terms({ route }) {
  useSignal(S.rev);
  const t = route.term && DATA.term.get(route.term), tab = t ? 'list' : route.tab || 'list';
  const [dom, setDom] = useState(() => route.dom || t?.dom || S.memo('dom') || 'opt'), [q, setQ] = useState(''), [only, setOnly] = useState('all'), [veil, setVeil] = useState(''), [peeked, setPeeked] = useState(() => new Set()), touch = useMedia('(hover:none)');
  useEffect(() => setPeeked(new Set()), [veil, dom, q, only]);
  const peek = (e, id) => { if (!veil || !touch || peeked.has(id)) return; e.preventDefault(); setPeeked(new Set([...peeked, id])); };                       // without a mouse the first tap uncovers, the second opens
  useEffect(() => { const d = route.dom || t?.dom; if (!d || (route.back !== undefined && q)) return; setDom(d); if (!t) setQ(''); }, [route.dom, route.term]);   // coming back to a search finds it as it was
  useEffect(() => S.memo('dom', dom), [dom]);
  const D = DATA.dom[dom], list = termsIn(dom), m = mastery(list), counts = { all: list.length, new: 0, open: 0, firm: 0 };
  for (const x of list) { const k = statusOf(x); if (k === 'new') counts.new++; else if (k === 'firm' || k === 'known') counts.firm++; else counts.open++; }
  const rows = (q ? searchTerms(q) : list).filter(x => { const k = statusOf(x); return only === 'all' || (only === 'new' ? k === 'new' : only === 'firm' ? k === 'firm' || k === 'known' : k === 'learning' || k === 'young'); });
  const pane = t || rows.find(x => statusOf(x) !== 'firm' && statusOf(x) !== 'known') || rows[0];   // on a wide screen something is always open
  return html`<section class=${cx('stage head', t && 'hassel')}><div class="wrap">
      <div class="titlebar"><h1>术语</h1><${Tabs} label="术语" value=${tab} items=${[['list', '词条', 'terms', DATA.lists.terms.length], ['pairs', '辨析', 'terms-pairs', DATA.lists.sets.length], ['senses', '一词多义', 'terms-senses', DATA.lists.overloaded.length]]} /></div>
      ${tab === 'list' && html`<div class="tools"><label class="find"><${Icon} n="search" size=${16} /><input id="termsearch" type="search" value=${q} placeholder="在全部词条里找：中文、英文、记号" onInput=${e => setQ(e.target.value)} /></label></div>
        <${Chips} label="领域" value=${q ? '' : dom} onPick=${k => { setQ(''); setDom(k); location.hash = 'terms-' + k; }} items=${DATA.doms.map(d => [d.key, d.zh])} />`}
    </div></section>
    ${tab === 'pairs' ? html`<${Pairs} at=${route.at} />` : tab === 'senses' ? html`<${Senses} at=${route.at} />` : html`<section class="paper"><div class=${cx('wrap split', t && 'hassel')}>
      <div class="col list">
        ${!q && html`<div class="domhead"><h2><${Pie} share=${m.total ? m.firm / m.total : 0} size=${30} tone="firm" title=${`${m.firm} 条牢固，共 ${m.total} 条`} />${D.zh} <span lang="en">${D.en}</span></h2><p class="dim">${D.about}${m.firm ? `已经牢固 ${m.firm} 条，共 ${m.total} 条。` : ''}</p>
          <div class="row"><button type="button" class="btn solid" onClick=${() => startSession({ dom })}>练这个领域</button>${counts.new > 0 && html`<a class="btn line" href=${'#sift-' + dom}>速筛 ${counts.new} 条没学的</a>`}</div></div>`}
        <div class="filter"><${Chips} label="状态" value=${only} onPick=${setOnly} items=${[['all', '全部'], ['new', '没学'], ['open', '在学'], ['firm', '牢固']]} /><${Chips} label="自测" value=${veil} onPick=${k => setVeil(veil === k ? '' : k)} items=${[['en', '遮英文'], ['zh', '遮中文']]} /></div>${m.some > 0 && html`<${PieKey} />`}
        ${rows.length ? html`<ul class=${cx('rows', veil && 'veil-' + veil)}><${More} k=${dom + q + only} list=${rows} step=${60} render=${x => html`<li key=${x.id}><a href=${'#t-' + x.id} aria-current=${t?.id === x.id ? 'true' : null} class=${cx(!t && pane?.id === x.id && 'soft', peeked.has(x.id) && 'open')} onClick=${e => peek(e, x.id)}><${Memory} id=${x.id + '~n'} /><span class="en" lang="en">${x.en}</span><span class="zh">${x.zh}</span>${x.tex && html`<span class="tx" aria-hidden="true"><${T} src=${x.tex} quiet /></span>`}</a></li>`} /></ul>` : html`<p class="dim empty">${q ? `没有这个词条。${touch ? '点右上角的放大镜' : '按 / '}打开全局查找，可以直接问 Claude 怎么说。` : '这里没有符合条件的词条。'}</p>`}
      </div>
      <div class=${cx('col detail', !t && 'spare')} key=${pane?.id}>${pane && html`<${TermPage} t=${pane} onBack=${() => { location.hash = route.from || 'terms-' + pane.dom; }} />`}</div>
    </div></section>`}`;
}

/** Terms that match, best first: by English name, synonym, Chinese name or notation. */
export function searchTerms(q) {
  return rankTerms(q).map(x => x[1]);
}
/** The terms with their rank in one way of looking: [0 (the very name) … 8, term]. */
export const termsBy = of => DATA.lists.terms.map(t => [of([t.en, t.zh, ...t.aka], t.find, t.tex), t]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0] || a[1].en.length - b[1].en.length);
/** What the glossary has for a query. LaTeX is looked for in the notation; only if no entry has it does it count as words. */
export function rankTerms(q) { for (const { of } of ways(q)) { const out = termsBy(of); if (out.length) return out; } return []; }

function Pairs({ at }) {
  const [dom, setDom] = useState('all'); useEffect(() => { if (at) setDom('all'); }, [at]);
  const sets = DATA.lists.sets, have = DATA.doms.filter(d => sets.some(x => x.dom === d.key)), list = dom === 'all' ? sets : sets.filter(x => x.dom === dom);
  return html`<section class="paper"><div class="wrap"><div class="filter"><${Chips} label="领域" value=${dom} onPick=${setDom} items=${[['all', '全部'], ...have.map(d => [d.key, d.zh])]} /><button type="button" class="btn line" onClick=${() => startSession({ kinds: ['cmp'], ...(dom !== 'all' && { dom }) })}>练${dom === 'all' ? '' : DATA.dom[dom].zh}辨析</button></div>
    <div class="setlist"><${More} k=${dom} at=${at} list=${list} step=${12} render=${x => html`<article key=${x.id} id=${x.id}><h2 lang="en">${x.en}</h2><p class="zhsub">${x.zh}</p><${SetBody} x=${x} quiz /></article>`} /></div></div></section>`;
}
function Senses({ at }) {
  return html`<section class="paper"><div class="wrap"><p class="lead">同一个词换个领域，意思就变。第一次出现时用全称，别让读者猜。</p><div class="senses"><${More} k="s" at=${at} list=${DATA.lists.overloaded} step=${14} render=${x => html`<article key=${x.id} id=${x.id}><h2 lang="en"><${Head} text=${x.w} k=${x.id} /></h2><p class="sub">${x.ipa && html`<span class="ipa">${x.ipa}</span>`}<span class="zh">${x.zh}</span></p>
    <dl>${x.senses.map((s, i) => html`<div key=${i}><dt><span lang="en">${s.f}</span> <${R} t=${s.zh} as="b" /></dt><dd lang="en"><${R} t=${s.d} /></dd></div>`)}</dl><p class="note"><${R} t=${x.tip} /></p></article>`} /></div></div></section>`;
}
export { Options };
