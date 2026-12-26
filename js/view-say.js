// view-say.js — reading mathematics aloud: formulas, symbols, pairs that sound alike, names, and the reader's own formulas.
import { html, useState, useEffect, useMemo, cx, R, T, useSignal, fold, seeker, texHTML, texOK, tidyTex, unknownCommand } from './core.js';
import { canAsk, canSpeak, capTick, notify } from './platform.js';
import * as S from './store.js';
import { DATA } from './cards.js';
import { Icon, Say, Head, Pace, SayLines, Lines, Memory, Tabs, Chips, More, useAsk, Waiting, Problem, NeedClaude } from './ui.js';
import * as C from './coach.js';
import { startSession } from './view-review.js';

const TABS = [['formulas', '公式', 'say'], ['symbols', '符号', 'say-symbols'], ['pairs', '听辨', 'say-pairs'], ['names', '人名', 'say-names'], ['mine', '读我的公式', 'say-mine']];

export function SayPage({ route }) {
  useSignal(S.rev); useSignal(capTick);
  const tab = route.tab || 'formulas', L = DATA.lists, n = { formulas: L.formulas.length, symbols: L.symbols.length, pairs: L.contrasts.length, names: L.names.length };
  const Body = { formulas: Formulas, symbols: Symbols, pairs: Pairs, names: Names, mine: Mine }[tab] || Formulas;
  return html`<section class="stage head"><div class="wrap"><div class="titlebar"><h1>读式</h1><${Tabs} label="读式" value=${tab} items=${TABS.map(([k, zh, href]) => [k, zh, href, n[k]])} /></div>
    ${!canSpeak() && html`<p class="notice">这个窗口不能朗读。用桌面版 Chrome、Edge 或 Claude 桌面应用打开，就能听发音。</p>`}</div></section><${Body} route=${route} />`;
}

function Formulas({ route }) {
  const all = DATA.lists.formulas, have = DATA.doms.filter(d => all.some(f => f.dom === d.key)), [dom, setDom] = useState(route.dom || S.memo('saydom') || 'info'), [mask, setMask] = useState(false);
  useEffect(() => S.memo('saydom', dom), [dom]); useEffect(() => { const f = route.at && DATA.item.get(route.at); if (f?.dom) { setDom(f.dom); setMask(false); } }, [route.at]);
  const list = all.filter(f => f.dom === dom);
  return html`<section class="paper"><div class="wrap"><div class="filter"><${Chips} label="领域" value=${dom} onPick=${setDom} items=${have.map(d => [d.key, d.zh])} /></div>
    <div class="row tools2"><button type="button" class="btn line" aria-pressed=${mask} onClick=${() => setMask(!mask)}>${mask ? '显示读法' : '遮住读法自测'}</button><button type="button" class="btn solid" onClick=${() => startSession({ kinds: ['read'], dom })}>练这组公式</button><${Pace} /></div>
    <div class="formulas"><${More} k=${dom} at=${route.at} list=${list} step=${10} render=${f => html`<article key=${f.id} id=${f.id}><header><${Memory} id=${f.id} /><h2><span lang="en">${f.en}</span> <${R} t=${f.zh} /></h2><div class="row"><${SayLines} k=${f.id} seg=${f.seg} /></div></header>
      <${Lines} k=${f.id} seg=${f.seg} mask=${mask} /><p class="talk" lang="en"><${Head} text=${f.talk} k=${f.id + '/talk'} parts=${f.talk} title="听这句" /></p><p class="note"><${R} t=${f.note} /></p></article>`} /></div></div></section>`;
}

const GROUPS = [['greek', '希腊字母'], ['font', '字体'], ['accent', '附加记号'], ['index', '上下标与序列'], ['bracket', '括号'], ['relation', '关系'], ['operator', '运算'], ['calculus', '微积分'], ['linalg', '线性代数'], ['prob', '概率'], ['set', '集合'], ['logic', '逻辑'], ['arrow', '箭头与收敛'], ['asym', '渐近'], ['number', '数与量级']];
function Symbols({ route }) {
  const all = DATA.lists.symbols, [g, setG] = useState(S.memo('symg') || 'greek'), list = all.filter(s => s.g === g); useEffect(() => S.memo('symg', g), [g]);
  useEffect(() => { const s = route.at && DATA.item.get(route.at); if (s?.g) setG(s.g); }, [route.at]);
  return html`<section class="paper"><div class="wrap"><div class="filter"><${Chips} label="类别" value=${g} onPick=${setG} items=${GROUPS.filter(([k]) => all.some(s => s.g === k))} /><button type="button" class="btn line" onClick=${() => startSession({ kinds: ['sym'], tag: g })}>练这组符号</button></div>
    <ul class="symbols"><${More} k=${g} at=${route.at} list=${list} step=${60} render=${s => html`<li key=${s.id} id=${s.id}><span class="glyph"><${T} src=${s.tex} /></span><div><p class="reads" lang="en"><strong><${Head} text=${s.say} parts=${s.say} k=${s.id} /></strong>${s.ipa && html`<span class="ipa">${s.ipa}</span>`}</p>${s.alt.length > 0 && html`<p class="alt" lang="en">${s.alt.join(' / ')}</p>`}<p class="note"><${R} t=${s.zh} />${s.note && html`。<${R} t=${s.note} />`}</p></div></li>`} /></ul></div></section>`;
}

function Pairs({ route }) {
  return html`<section class="paper"><div class="wrap"><p class="lead">读出来只差一个停顿的式子。粗体是台上该用的说法，不靠停顿也听得清。</p><div class="row tools2"><button type="button" class="btn solid" onClick=${() => startSession({ kinds: ['ear'] })}>练听辨</button></div>
    <div class="contrasts"><${More} k="c" at=${route.at} list=${DATA.lists.contrasts} step=${16} render=${x => html`<article key=${x.id} id=${x.id}><dl class="pairs">${['a', 'b'].map((p, i) => html`<div key=${p} class=${'t' + (i + 1)}><dt><${T} src=${x[p].tex} /></dt><dd lang="en"><span class="dim"><${Head} text=${x[p].say} parts=${x[p].say} k=${x.id + p + 's'} title="听含糊的读法" /></span><strong><${Head} text=${x.clear[i]} parts=${x.clear[i]} k=${x.id + p} title="听清楚的读法" /></strong></dd></div>`)}</dl><p class="note"><${R} t=${x.note} /></p></article>`} /></div></div></section>`;
}

function Names({ route }) {
  const [q, setQ] = useState(''), f = q.trim(), seek = seeker(q), sorted = useMemo(() => [...DATA.lists.names].sort((a, b) => fold(a.name).localeCompare(fold(b.name))), []);
  const list = f ? sorted.map(n => [seek(n.name, n.full, n.zh, n.for), n]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0]).map(x => x[1]) : sorted;
  return html`<section class="paper"><div class="wrap"><div class="filter"><label class="find onpaper"><${Icon} n="search" size=${16} /><input id="namesearch" type="search" value=${q} placeholder="找人名" onInput=${e => setQ(e.target.value)} /></label><button type="button" class="btn line" onClick=${() => startSession({ kinds: ['who'] })}>练人名</button></div>
    <ul class="names"><${More} k=${f} at=${route.at} list=${list} step=${48} render=${n => html`<li key=${n.id} id=${n.id}><p class="who" lang="en">${n.name} <${Say} k=${n.id} parts=${n.tts} /></p><p class="reads"><strong lang="en">${n.say}</strong> <span class="ipa">${n.ipa}</span></p><p class="note">${n.zh}，<span lang="en">${n.for}</span>${n.note && html`<br /><${R} t=${n.note} />`}</p></li>`} /></ul>${!list.length && html`<p class="dim empty">没有这个名字。</p>`}</div></section>`;
}

const SAMPLES = ['\\hat{g} = \\frac{1}{B}\\sum_{i=1}^{B} \\nabla_\\theta \\log \\pi_\\theta(a_i \\mid s_i)\\,\\big(R_i - b(s_i)\\big)', '\\inf_{\\pi \\in \\Pi(\\mu,\\nu)} \\int \\lVert x-y \\rVert^2 \\, \\mathrm{d}\\pi(x,y)', '\\Pr\\Big(\\sup_{h\\in\\mathcal{H}} |\\hat R_n(h) - R(h)| > \\varepsilon\\Big) \\le \\delta'];
function Mine() {
  const [src, setSrc] = useState(S.memo('myformula') || ''), a = useAsk('formula'), saved = S.mine().filter(m => m.t === 'formula'); useEffect(() => S.memo('myformula', src), [src]);
  const clean = tidyTex(src), ok = clean && texOK(clean, true), odd = clean && !ok ? unknownCommand(clean) : '';
  if (!canAsk() && !saved.length && !src) return html`<section class="paper"><div class="wrap"><${NeedClaude} what="给任意公式配读法" /></div></section>`;
  return html`<section class="paper"><div class="wrap narrow"><p class="lead">贴一条你论文里的公式，得到逐块对齐的读法。上台前过一遍最有用。</p>
    <label class="lab" for="myformula">LaTeX</label><textarea id="myformula" class="plainbox code" rows="3" spellcheck="false" autocapitalize="off" value=${src} placeholder=${SAMPLES[0]} onInput=${e => setSrc(e.target.value)} />
    ${ok && html`<p class="preview scroll" dangerouslySetInnerHTML=${{ __html: texHTML(clean, { display: true }) }} />`}
    ${a.busy ? html`<${Waiting} onStop=${a.stop} text="Claude 正在配读法" />` : html`<div class="row"><button type="button" class="btn solid" disabled=${!clean || !canAsk()} onClick=${() => a.run(C.readFormula(clean), {}, C.checkFormula)}>怎么读</button>${!src && SAMPLES.map((s, i) => html`<button type="button" class="btn quiet" key=${i} onClick=${() => setSrc(s)}>例 ${i + 1}</button>`)}${clean && !ok && html`<span class="dim">${odd ? html`预览认不出 <code>${odd}</code>，Claude 多半还是读得懂` : '预览排不出来，检查一下括号有没有配对'}</span>`}</div>`}
    ${canAsk() ? html`<${Problem} text=${a.error} />` : html`<${NeedClaude} what="给任意公式配读法" />`}
    ${a.data && html`<article class="result"><header><h2><span lang="en">${a.data.en}</span> <span>${a.data.zh}</span></h2><div class="row"><${SayLines} k="mine" seg=${a.data.seg} /><button type="button" class="btn line" onClick=${() => { S.addMine({ t: 'formula', ...a.data }); a.clear(); setSrc(''); notify('已收进“我的”，会排进复习'); }}><${Icon} n="plus" size=${14} />收成卡片</button></div></header><${Lines} k="mine" seg=${a.data.seg} /><p class="talk" lang="en"><${Head} text=${a.data.talk} k="mine/talk" parts=${a.data.talk} /></p>${a.data.note && html`<p class="note"><${R} t=${a.data.note} /></p>`}</article>`}
    ${saved.length > 0 && html`<h2 class="gap">收过的公式</h2><div class="formulas">${saved.map(f => html`<article key=${f.id}><header><${Memory} id=${f.id} /><h2><span lang="en">${f.en}</span> <span>${f.zh}</span></h2><div class="row"><${SayLines} k=${f.id} seg=${f.seg} /><button type="button" class="btn quiet" onClick=${() => { S.dropMine(f.id); notify('已删除', { zh: '撤销', run: () => S.restoreMine(f.id) }); }}>删除</button></div></header><${Lines} k=${f.id} seg=${f.seg} /></article>`)}</div>`}</div></section>`;
}
