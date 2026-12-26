// view-write.js — writing mathematics: sentence patterns, typical errors, polishing a passage, mining a paper, saved cards.
import { html, useState, useEffect, useMemo, useRef, useMedia, R, useSignal, fold, ranker, diffWords } from './core.js';
import { canAsk, capTick, notify, copyText } from './platform.js';
import * as S from './store.js';
import { DATA } from './cards.js';
import { Icon, Say, SayLines, Lines, Memory, Tabs, Chips, More, Diff, Fixes, useAsk, Waiting, Problem, NeedClaude, speakable } from './ui.js';
import * as C from './coach.js';
import { startSession, PhraseBody, OwnBody, keepEdit } from './view-review.js';

const TABS = [['phrases', '句式', 'write'], ['errors', '改错', 'write-errors'], ['polish', '改我的稿子', 'write-polish'], ['mining', '拆一段论文', 'write-mining'], ['mine', '我的', 'write-mine']];
const TAGS = { article: '冠词', prep: '介词', number: '单复数', logic: '逻辑词', word: '用词', symbol: '符号', punct: '标点', order: '语序', style: '文风', english: '英文', math: '数学', precision: '精确度' };

export function WritePage({ route }) {
  useSignal(S.rev); useSignal(capTick);
  const tab = route.tab || 'phrases', L = DATA.lists, n = { phrases: L.phrases.length, errors: L.pitfalls.length, mine: S.mine().length || undefined };
  const Body = { phrases: Phrases, errors: Errors, polish: Polish, mining: Mining, mine: Mine }[tab] || Phrases;
  return html`<section class="stage head"><div class="wrap"><div class="titlebar"><h1>行文</h1><${Tabs} label="行文" value=${tab} items=${TABS.map(([k, zh, href]) => [k, zh, href, n[k]])} /></div></div></section><${Body} at=${route.at} />`;
}

/** The patterns for what somebody wants to say, with their rank: by pattern and intention, by the words that lead there (换句话说, 消融), by purpose; `ex`: by their examples too. */
export const phrasesFor = (rank, ex) => DATA.lists.phrases.map(p => { const r = rank([p.pat, p.zh, ...p.alt], [...(p.find || []), DATA.lists.fns[p.fn]]); return [r < 9 || !ex ? r : rank([p.ex]) < 9 ? 8.5 : 9, p]; }).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0]);

function Phrases({ at }) {
  const all = DATA.lists.phrases, fns = DATA.lists.fns, [fn, setFn] = useState(S.memo('fn') || 'assume'), [q, setQ] = useState(''); useEffect(() => S.memo('fn', fn), [fn]); useEffect(() => { const p = at && DATA.item.get(at); if (p?.fn) { setQ(''); setFn(p.fn); } }, [at]);
  const f = q.trim(), touch = useMedia('(hover:none)'), list = f ? phrasesFor(ranker(f), true).map(x => x[1]) : all.filter(p => p.fn === fn);
  return html`<section class="paper"><div class="wrap"><div class="filter"><label class="find onpaper"><${Icon} n="search" size=${16} /><input id="phrasesearch" type="search" value=${q} placeholder="按中文意图或英文找" onInput=${e => setQ(e.target.value)} /></label><${Chips} label="用途" value=${f ? '' : fn} onPick=${k => { setQ(''); setFn(k); }} items=${Object.entries(fns)} /></div>
    <div class="row tools2"><button type="button" class="btn solid" onClick=${() => startSession({ kinds: ['phr'], ...(!f && { tag: fn }) })}>${f ? '练句式' : `练“${fns[fn]}”`}</button></div>
    <div class="phrases"><${More} k=${fn + f} at=${at} list=${list} step=${16} render=${p => html`<article key=${p.id} id=${p.id}><header><${Memory} id=${p.id} /><h2><${R} t=${p.zh} /></h2><span class="tag">${{ paper: '论文', talk: '口头', both: '都行' }[p.reg]}</span><button type="button" class="btn quiet round" title="复制例句" aria-label="复制例句" onClick=${() => copyText(p.ex)}><${Icon} n="copy" size=${15} /></button></header><${PhraseBody} x=${p} /></article>`} /></div>${!list.length && html`<p class="dim empty">没有找到。${touch ? '点右上角的放大镜' : '按 / '}打开全局查找，可以直接问 Claude 怎么说。</p>`}</div></section>`;
}

function Errors({ at }) {
  const all = DATA.lists.pitfalls, tags = Object.keys(TAGS).filter(t => all.some(p => p.tag === t)), [tag, setTag] = useState('all'), [open, setOpen] = useState(() => new Set()), [show, setShow] = useState(false);
  const list = tag === 'all' ? all : all.filter(p => p.tag === tag); useEffect(() => { if (at) { setTag('all'); setOpen(new Set([at])); } }, [at]);
  return html`<section class="paper"><div class="wrap"><p class="lead">每句只有一处错。先自己找，再点开看。</p><div class="filter"><${Chips} label="类型" value=${tag} onPick=${setTag} items=${[['all', '全部'], ...tags.map(t => [t, TAGS[t]])]} /></div>
    <div class="row tools2"><button type="button" class="btn line" aria-pressed=${show} onClick=${() => { setShow(!show); setOpen(new Set()); }}>${show ? '遮住答案' : '全部摊开'}</button><button type="button" class="btn solid" onClick=${() => startSession({ kinds: ['fix'], ...(tag !== 'all' && { tag }) })}>练${tag === 'all' ? '改错' : TAGS[tag]}</button></div>
    <ul class="errors"><${More} k=${tag} at=${at} list=${list} step=${20} render=${p => { const on = show || open.has(p.id); return html`<li key=${p.id} id=${p.id}><button type="button" class="reveal" aria-expanded=${on} onClick=${() => { const n = new Set(open); n.has(p.id) ? n.delete(p.id) : n.add(p.id); setOpen(n); }}><span class="tag">${TAGS[p.tag]}</span><span class="line1">${on ? html`<${Diff} from=${p.bad} to=${p.good} />` : html`<${R} t=${p.bad} lang="en" />`}</span></button>${on && html`<p class="note"><${R} t=${p.why} /></p>`}</li>`; }} /></ul></div></section>`;
}

/* Show the edited passage with its changes; LaTeX source stays as typed. */
const Marked = ({ from, to }) => { const edits = useMemo(() => diffWords(from, to), [from, to]); return html`<p class="pre edited" lang="en">${edits.map((d, i) => d.k === 'same' ? d.t : d.k === 'del' ? html`<del key=${i}>${d.t}</del>` : html`<ins key=${i}>${d.t}</ins>`)}</p>`; };
/** On a small screen the answer appears below the fold: go there. */
function useArrival(a) { const at = useRef(null); useEffect(() => { if (a.fresh && at.current && at.current.getBoundingClientRect().top > innerHeight * 0.6) at.current.scrollIntoView({ block: 'start' }); }, [a.data]); return at; }
const hasChinese = s => /[\u3400-\u9fff]/.test(s);
function Polish() {
  const [text, setText] = useState(S.memo('draft') || ''), [reg, setReg] = useState(S.memo('reg') || 'paper'), [clean, setClean] = useState(false), [src, setSrc] = useState(S.memo('polished') || ''), a = useAsk('polish'), out = useArrival(a), long = text.length > C.MAX; useEffect(() => S.memo('polished', src), [src]);
  useEffect(() => S.memo('draft', text), [text]); useEffect(() => S.memo('reg', reg), [reg]);
  if (!canAsk() && !text) return html`<section class="paper"><div class="wrap"><${NeedClaude} what="改稿" /></div></section>`;
  const run = () => a.run(C.polish(text, reg), { tier: S.prefs().deep ? 'complex' : 'default' }, o => { const r = C.checkPolish(o); setSrc(text); return r; });      // the old draft and its edit stay together until there is a new one
  return html`<section class="paper"><div class="wrap split2"><div class="col">
      <label class="lab" for="draft">贴一段英文草稿，或直接写中文</label><textarea id="draft" class="plainbox tall" value=${text} spellcheck="false" placeholder="We prove that exist a unique solution $x^\\star$ and the error is upper bounded with $O(1/T)$ ..." onInput=${e => setText(e.target.value)} />
      <div class="row"><${Chips} label="用在哪里" value=${reg} onPick=${setReg} items=${[['paper', '论文'], ['rebuttal', '审稿回复'], ['talk', '讲稿']]} /></div>
      ${a.busy ? html`<${Waiting} onStop=${a.stop} text="Claude 在改" />` : canAsk() ? html`<div class="row"><button type="button" class="btn solid" disabled=${text.trim().length < 6 || long} onClick=${run}>帮我改</button><span class="dim">${long ? `太长了，分段来：每段不超过 ${C.MAX} 个字符` : '公式、引用和标签会原样保留'}</span></div>` : html`<${NeedClaude} what="改稿" />`}${canAsk() && html`<${Problem} text=${a.error} />`}</div>
    <div class="col" ref=${out}>${a.data ? html`<div class="result"><div class="row"><b>改好的</b>${!hasChinese(src) && html`<button type="button" class="btn quiet" aria-pressed=${clean} onClick=${() => setClean(!clean)}>${clean ? '显示改动' : '只看成稿'}</button>`}<button type="button" class="btn quiet" onClick=${() => copyText(a.data.text)}><${Icon} n="copy" size=${14} />复制</button></div>
        ${clean || hasChinese(src) ? html`<p class="pre edited" lang="en">${a.data.text}</p>` : html`<${Marked} from=${src} to=${a.data.text} />`}
        ${a.data.say && html`<p class="note"><b>最值得改的习惯：</b><${R} t=${a.data.say} /></p>`}${a.data.maths.length > 0 && html`<h3>数学上要核对</h3><ul class="use">${a.data.maths.map((m, i) => html`<li key=${i}><${R} t=${m} /></li>`)}</ul>`}
        ${a.data.edits.length > 0 && html`<h3>值得记住的改动</h3><${Fixes} list=${a.data.edits} keep=${keepEdit(src, a.data.edits, a.data.text)} />`}</div>`
      : html`<div class="blank text"><p class="dim">改好的稿子会出现在这里，标出每处改动和原因。值得记住的改动可以收成卡片，之后跟着复习出现。</p></div>`}</div></div></section>`;
}

function Mining() {
  const [text, setText] = useState(S.memo('passage') || ''), a = useAsk('mining'), out = useArrival(a), [kept, setKept] = useState(() => new Set(S.memo('minedkept') || [])), long = text.length > C.MAX; useEffect(() => S.memo('passage', text), [text]); useEffect(() => S.memo('minedkept', [...kept]), [kept]);
  if (!canAsk() && !text) return html`<section class="paper"><div class="wrap"><${NeedClaude} what="拆论文" /></div></section>`;
  const known = en => DATA.lists.terms.find(t => [t.en, ...t.aka].some(x => fold(x) === fold(en)));
  const keep = (key, v) => { S.addMine(v); setKept(new Set([...kept, key])); notify('已收进“我的”，会排进复习'); };
  const Keep = ({ k, v }) => kept.has(k) ? html`<span class="dim">已收下</span>` : html`<button type="button" class="btn quiet" onClick=${() => keep(k, v)}><${Icon} n="plus" size=${14} />收成卡片</button>`;
  return html`<section class="paper"><div class="wrap split2"><div class="col"><label class="lab" for="passage">贴一段写得好的论文</label><textarea id="passage" class="plainbox tall" value=${text} spellcheck="false" placeholder="摘要、引言、定理陈述都行。会挑出里面的术语、可以照着用的句式，以及公式的读法。" onInput=${e => setText(e.target.value)} />
      ${a.busy ? html`<${Waiting} onStop=${a.stop} text="Claude 在挑" />` : canAsk() ? html`<div class="row"><button type="button" class="btn solid" disabled=${text.trim().length < 40 || long} onClick=${() => a.run(C.dissect(text), {}, o => { const r = C.checkDissect(o); setKept(new Set()); return r; })}>挑出值得学的</button>${long && html`<span class="dim">太长了，分段来：每段不超过 ${C.MAX} 个字符</span>`}</div><${Problem} text=${a.error} />` : html`<${NeedClaude} what="拆论文" />`}</div>
    <div class="col" ref=${out}>${a.data ? html`<div class="result">${a.data.terms.length > 0 && html`<h3>术语</h3><ul class="mined">${a.data.terms.map((t, i) => { const k = known(t.en); return html`<li key=${i}><p><strong lang="en">${t.en}</strong> ${t.zh} ${k ? html`<a class="btn quiet" href=${'#t-' + k.id}>词条里有</a>` : html`<${Keep} k=${'t' + i} v=${{ t: 'term', ...t }} />`}</p><p lang="en"><${R} t=${t.def} /></p></li>`; })}</ul>`}
        ${a.data.phrases.length > 0 && html`<h3>句式</h3><ul class="mined">${a.data.phrases.map((p, i) => html`<li key=${i}><p>${p.zh} <${Keep} k=${'p' + i} v=${{ t: 'phrase', ...p }} /></p><p lang="en"><strong><${R} t=${p.pat} /></strong></p><p class="paperline" lang="en"><${R} t=${p.ex} /></p></li>`)}</ul>`}
        ${a.data.formulas.length > 0 && html`<h3>公式怎么读</h3><ul class="mined">${a.data.formulas.map((f, i) => html`<li key=${i}><${Lines} k=${'mined' + i} seg=${[[f.tex, f.say]]} /><div class="row"><${Say} k=${'mined' + i + 'v'} parts=${f.say} label="听" /><${Keep} k=${'f' + i} v=${{ t: 'formula', en: 'formula', zh: '论文里的公式', seg: [[f.tex, f.say]], talk: '', note: '' }} /></div></li>`)}</ul>`}</div>` : html`<div class="blank text"><p class="dim">读到写得漂亮的段落，贴进来。词库里已有的术语会直接链接过去，没有的可以收成自己的卡。</p></div>`}</div></div></section>`;
}

function Mine() {
  const list = S.mine(), name = { term: '术语', edit: '改动', formula: '公式', phrase: '句式' };
  if (!list.length) return html`<section class="paper"><div class="wrap narrow"><h2>还没有自己的卡</h2><p class="dim">改稿、拆论文、读公式、问 Claude 时，看到值得记的就点“收成卡片”。它们会排在每天新卡的最前面。</p><div class="row"><a class="btn line" href="#write-polish">改我的稿子</a><a class="btn line" href="#say-mine">读我的公式</a></div></div></section>`;
  return html`<section class="paper"><div class="wrap"><div class="row tools2"><button type="button" class="btn solid" onClick=${() => startSession({ kinds: ['own'] })}>练我的卡</button></div><div class="phrases"><${More} k="mine" list=${list} step=${20} render=${x => html`<article key=${x.id}><header><${Memory} id=${x.id} /><span class="tag">${name[x.t] || ''}</span><h2 class="own">${x.t === 'edit' ? html`<${Diff} from=${x.bad} to=${x.good} />` : html`<${R} t=${x.zh || x.en} />`}</h2><button type="button" class="btn quiet" onClick=${() => { S.dropMine(x.id); notify('已删除', { zh: '撤销', run: () => S.restoreMine(x.id) }); }}>删除</button></header>${x.t === 'formula' ? html`<${Lines} k=${x.id} seg=${x.seg} /><div class="row"><${SayLines} k=${x.id} seg=${x.seg} /></div>` : x.t === 'edit' ? html`<p class="note"><${R} t=${x.why} /></p>` : html`<${OwnBody} x=${x} />`}</article>`} /></div></div></section>`;
}
