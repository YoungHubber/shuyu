// overlays.js — find anything (/), preferences, and the short messages at the foot of the page.
import { html, useState, useEffect, useMemo, useRef, cx, R, T, signal, useSignal, ways, composing } from './core.js';
import { cap, capTick, canAsk, canSpeak, notify, toast, saveFile, canSave, alone } from './platform.js';
import * as S from './store.js';
import { DATA, KINDS } from './cards.js';
import { Icon, Say, Head, useAsk, Waiting, Problem } from './ui.js';
import * as C from './coach.js';
import { termsBy } from './view-terms.js';
import { phrasesFor } from './view-write.js';
import { session } from './view-review.js';
import { hasShortcut, shortcutBound, setShortcut } from './desktop.js';

export const finder = signal(false);
export const prefsOpen = signal(false);

/** A native dialog: focus is trapped, Escape closes it and never reaches the page behind. */
function Sheet({ open, onClose, label, cls, children }) {
  const ref = useRef(null), outside = useRef(false);
  useEffect(() => { const d = ref.current; if (!d) return; if (open && !d.open) d.showModal(); if (!open && d.open) d.close(); }, [open]);
  // A click counts as "outside" only if it also began there: letting go of a text selection does not close the sheet.
  return html`<dialog ref=${ref} class=${cls} aria-label=${label} onClose=${onClose} onPointerDown=${e => { outside.current = e.target === ref.current; }} onClick=${e => { if (e.target === ref.current && outside.current) onClose(); }}>${open && html`${children}<${Toast} />`}</dialog>`;
}

/* ---------- find anything ---------- */
export function hits(q) {
  const L = DATA.lists;
  const collect = ({ of, words }) => {
    const out = [], add = (g, r, x, a, b, more) => out.push({ g, r, href: '#' + x.id, id: x.id, a, b, ...more });
    const best = (list, n, fields, src) => list.map(x => [of(fields(x), x.find, src?.(x)), x]).filter(x => x[0] < 9).sort((a, b) => a[0] - b[0] || (src ? src(a[1]).length - src(b[1]).length : 0)).slice(0, n);
    for (const [r, t] of termsBy(of).slice(0, 8)) out.push({ g: '术语', r, href: '#t-' + t.id, a: t.en, b: t.zh, tex: t.tex, say: t.en, id: t.id });
    for (const [r, x] of best(L.formulas, 4, x => [x.en, x.zh], x => x.seg.map(s => s[0]).join(' '))) add('公式', r, x, x.en, x.zh, { say: x.seg.map(s => s[1]) });
    for (const [r, x] of best(L.symbols, 5, x => [x.say, x.zh, ...x.alt], x => x.tex)) add('符号', words ? r : r - .1, x, x.say, x.zh, { tex: x.tex, say: x.say });
    if (words) for (const [r, x] of best(L.names, 4, x => [x.name, x.full, x.zh])) add('人名', r, x, `${x.name}  ${x.say}`, x.zh, { say: x.tts });
    if (words) for (const [r, x] of phrasesFor(of).slice(0, 5)) add('句式', r, x, x.pat, x.zh);
    for (const [r, x] of best(L.sets, 3, x => [x.en, x.zh])) add('辨析', r, x, x.en, x.zh);
    for (const [r, x] of best(L.overloaded, 2, x => [x.w, x.zh])) add('多义', r, x, x.w, x.zh);
    for (const [r, x] of best(L.logic, 2, x => [x.zh, x.stmt])) add('量词', r, x, x.stmt, x.zh);
    // Among words: first what is called so or begins so, then what has the word in it or is looked up under it, then the rest, each in the order above.
    return out.map((h, i) => [!words || h.r <= 1 ? h.r : h.r < 2 ? 1.5 : 2, i, h]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(x => x[2]);
  };
  for (const way of ways(q)) { const out = collect(way); if (out.length) return out; } return [];
}
export function Finder() {
  const open = useSignal(finder); useSignal(capTick);
  const [q, setQ] = useState(''), [at, setAt] = useState(0), list = useMemo(() => hits(q), [q]), a = useAsk(), box = useRef(null), asked = useRef('');
  const close = () => { finder.v = false; };
  useEffect(() => { if (open) { box.current?.focus(); box.current?.select(); } }, [open]);
  useEffect(() => { setAt(0); if (q !== asked.current) a.clear(); }, [q]);
  useEffect(() => { document.getElementById('hit-' + at)?.scrollIntoView({ block: 'nearest' }); }, [at]);
  const pick = h => { close(); location.hash = h.href; };
  const ask = () => { if (!q.trim()) return; asked.current = q; a.run(C.lookup(q), {}, C.checkLookup); };
  const key = e => { if (composing(e)) return; if (e.key === 'ArrowDown') { e.preventDefault(); setAt(x => Math.min(list.length - 1, x + 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(x => Math.max(0, x - 1)); } else if (e.key === 'Enter') { e.preventDefault(); if (list[at] && !(e.metaKey || e.ctrlKey)) pick(list[at]); else ask(); } };
  const d = a.data;
  return html`<${Sheet} open=${open} onClose=${close} label="查找" cls="finder"><div class="find big"><${Icon} n="search" size=${20} /><input id="finder" ref=${box} type="text" enterkeyhint="search" value=${q} placeholder="中文、英文或符号，例如：以高概率" aria-label="查找" role="combobox" aria-expanded=${list.length > 0} aria-controls="hits" aria-autocomplete="list" aria-activedescendant=${list[at] ? 'hit-' + at : null} autocomplete="off" onInput=${e => setQ(e.target.value)} onKeyDown=${key} /><button type="button" class="btn quiet round" onClick=${close} aria-label="关闭"><${Icon} n="close" /></button></div>
    <div class="found">${list.length > 0 && html`<ul id="hits" role="listbox" aria-label="结果">${list.map((h, i) => html`<li key=${h.g + h.id} id=${'hit-' + i} role="option" aria-selected=${i === at} onMouseMove=${e => { if (i !== at && (e.movementX || e.movementY)) setAt(i); }} onClick=${() => pick(h)}><span class="tag">${h.g}</span><span class="a" lang="en"><${R} t=${h.a} /></span><span class="b"><${R} t=${h.b} /></span>${h.tex && html`<span class="tx"><${T} src=${h.tex} quiet /></span>`}${h.say && html`<${Say} k=${'find-' + h.id} parts=${h.say} />`}</li>`)}</ul>`}
      ${q.trim() && !list.length && !a.busy && !d && html`<p class="dim empty">词库里没有。${canAsk() ? '可以直接问 Claude。' : ''}</p>`}
      ${!q.trim() && html`<p class="dim empty">写论文时卡住了，在这里查一句。↑↓ 选择，回车打开。</p>`}
      ${canAsk() && q.trim() && (a.busy ? html`<${Waiting} onStop=${a.stop} text="Claude 在查" />` : !d && html`<button type="button" class="btn line wide" onClick=${ask}>问 Claude：“${q.trim().slice(0, 30)}”用英文怎么说<kbd>${list.length ? 'Ctrl 回车' : '回车'}</kbd></button>`)}<${Problem} text=${a.error} />
      ${d && html`<div class="answerbox" aria-live="polite"><h2 lang="en"><${Head} text=${d.en} k="lookup" /></h2><p class="sub"><span class="zh own"><${R} t=${d.zh} /></span>${d.also.length > 0 && html`<span class="aka" lang="en"><${R} t=${d.also.join(', ')} /></span>`}</p>${d.tex && html`<p class="nota"><${T} src=${d.tex} /> <span class="aloud" lang="en">${d.read}</span></p>`}${d.def && html`<p class="def" lang="en"><${R} t=${d.def} /></p>`}${d.ex.map((e, i) => html`<p class="paperline" key=${i} lang="en"><${R} t=${e} /></p>`)}${d.note && html`<p class="note"><${R} t=${d.note} /></p>`}<div class="row"><button type="button" class="btn line" onClick=${() => { S.addMine({ t: 'term', en: d.en, zh: d.zh, def: d.def, ex: d.ex, note: d.note }); notify('已收进“我的”，会排进复习'); a.clear(); }}><${Icon} n="plus" size=${14} />收成卡片</button></div></div>`}</div><//>`;
}

/* ---------- preferences ---------- */
const VOICES = [['', '你在 Claude 里选的'], ['buttery', 'Buttery'], ['airy', 'Airy'], ['glassy', 'Glassy'], ['rounded', 'Rounded']];
export function Prefs() {
  const open = useSignal(prefsOpen); useSignal(S.rev); useSignal(capTick); const sync = useSignal(S.sync);
  const p = S.prefs(), set = S.setPrefs, close = () => { prefsOpen.v = false; }, [sure, setSure] = useState(false), [app, setApp] = useState(''), [hot, setHot] = useState(false), file = useRef(null);
  useEffect(() => { if (open) { setSure(false); shortcutBound().then(setHot); cap.desktop?.install?.state().then(setApp, () => {}); } }, [open]);
  const flip = (list, k) => list.includes(k) ? list.filter(x => x !== k) : [...list, k];
  const state = useSignal(S.unkept) && sync !== 'ok' ? '这个浏览器不让页面保存数据：关掉页面，进度就没了。请下载备份' + (alone ? '，或换个浏览器打开。' : '，或登录 claude.ai 后打开。') : { asking: '正在看能不能同步……', local: alone ? '进度只存在这个浏览器里。换设备时，先下载备份，再到那边恢复。' : '进度只存在这个浏览器里。在 claude.ai 登录后打开，会自动同步。', loading: '正在读取云端进度……', ok: '进度已同步到你的 Claude 账号，换设备也接得上。只有你自己看得到。', late: '云端暂时连不上，进度先存在本机，连上后自动补传。', part: '有一部分没能写入云端（可能是存满了），先留在这个浏览器里。建议下载一份备份。', off: '这里不能写入云端，进度只存在这个浏览器里。' }[sync];
  const load = async f => { for (let i = 0; i < 80 && S.unsure(); i++) await new Promise(r => setTimeout(r, 100)); try { const n = S.importAll(await f.text()); notify(n ? `已合并 ${n} 条记录` : '备份里没有更新的记录'); } catch { notify('这不是数语的备份文件'); } };
  return html`<${Sheet} open=${open} onClose=${close} label="设置" cls="prefs"><header><h2>设置</h2><button type="button" class="btn quiet round" onClick=${close} aria-label="关闭"><${Icon} n="close" /></button></header>
    <div class="body">
      <section><h3>每天的量</h3><label class="slide" for="newperday"><span>新卡 <b>${p.newPerDay}</b> 张</span><input id="newperday" type="range" min="0" max="40" step="2" value=${p.newPerDay} onInput=${e => set({ newPerDay: +e.target.value })} /></label>
        <label class="slide" for="retention"><span>到期时还记得 <b>${Math.round(p.retention * 100)}%</b></span><input id="retention" type="range" min="80" max="96" step="1" value=${Math.round(p.retention * 100)} onInput=${e => set({ retention: +e.target.value / 100 })} /></label><p class="dim">调高会复习得更勤，记得更牢。90% 是省力的折中。</p></section>
      <section><h3>练哪些领域</h3><div class="chips wrapchips"><button type="button" class="chip" aria-pressed=${!p.doms.length} onClick=${() => set({ doms: [] })}>全部</button>${DATA.doms.map(d => html`<button type="button" key=${d.key} class="chip" aria-pressed=${p.doms.includes(d.key)} onClick=${() => set({ doms: flip(p.doms, d.key) })}>${d.zh}</button>`)}</div></section>
      <section><h3>练哪些题</h3><ul class="kinds">${Object.entries(KINDS).filter(([k]) => k !== 'own').map(([k, v]) => html`<li key=${k}><label><input id=${'kind-' + k} type="checkbox" checked=${!p.off.includes(k)} onChange=${() => set({ off: flip(p.off, k) })} /><b>${v.zh}</b><span class="dim">${v.about}</span></label></li>`)}</ul></section>
      <section><h3>朗读</h3>${canSpeak() ? html`<label class="slide" for="rate"><span>语速 <b>${p.rate}</b></span><input id="rate" type="range" min="0.7" max="1.5" step="0.1" value=${p.rate} onInput=${e => set({ rate: +(+e.target.value).toFixed(1) })} /></label>${cap.tts && html`<label class="pickrow" for="voice"><span>声音</span><select id="voice" value=${p.voice} onChange=${e => set({ voice: e.target.value })}>${VOICES.map(([k, zh]) => html`<option value=${k} key=${k}>${zh}</option>`)}</select></label>`}
          <label class="tick"><input id="auto" type="checkbox" checked=${p.auto} onChange=${e => set({ auto: e.target.checked })} />翻开答案时自动朗读</label><div class="row"><${Say} k="prefs-try" parts="Taking the infimum over all couplings gives the Wasserstein distance." label="试听" /></div>` : html`<p class="dim">这个窗口不能朗读。用桌面版 Chrome、Edge${alone ? ' 或手机自带的浏览器' : ' 或 Claude 桌面应用'}打开就可以。</p>`}</section>
      ${canAsk() && html`<section><h3>Claude 点评</h3><label class="tick"><input id="deep" type="checkbox" checked=${p.deep} onChange=${e => set({ deep: e.target.checked })} />改稿和讲解用更强的模型，慢一些，用量也多一些</label></section>`}
      ${(app === 'available' || app === 'installed') && html`<section><h3>桌面应用</h3><p class="dim">装成独立窗口，写论文时放在旁边随手查。</p><button type="button" class="btn line" onClick=${() => cap.desktop.install[app === 'installed' ? 'open' : 'request']?.().then(s => { if (s === 'installed') setApp('installed'); }, () => {})}>${app === 'installed' ? '打开应用' : '安装'}</button></section>`}
      ${hasShortcut() && html`<section><h3>桌面快捷键</h3><label class="tick"><input id="hotkey" type="checkbox" checked=${hot} onChange=${async e => { const box = e.target, on = await setShortcut(box.checked); box.checked = on; setHot(on); }} />在任何应用里按 Option（Alt）+ Shift + M 打开查找</label></section>`}
      <section><h3>数据</h3><p class="dim">${state}</p><div class="row"><button type="button" class="btn line" onClick=${() => saveFile('shuyu-backup.json', S.exportAll())}>${canSave() ? '下载备份' : '复制备份'}</button><button type="button" class="btn line" onClick=${() => file.current.click()}>从备份恢复</button><input ref=${file} id="restore" type="file" accept="application/json,.json" hidden onChange=${e => { const f = e.target.files[0]; e.target.value = ''; if (f) load(f); }} />
        ${sure ? html`<span class="sure">所有复习记录都会清掉，笔记、讲解次数和自己的卡保留。<button type="button" class="btn danger" onClick=${() => { S.resetProgress(); session.v = null; setSure(false); notify('复习记录已清空'); }}>确定清空</button><button type="button" class="btn quiet" onClick=${() => setSure(false)}>算了</button></span>` : html`<button type="button" class="btn quiet" onClick=${() => setSure(true)}>清空复习记录</button>`}</div></section>
      <section><h3>快捷键</h3><dl class="keyhelp">${[['回车', '在今日页开始或接着复习'], ['空格', '看答案；看完按空格就按推荐的一档打分'], ['1 2 3 4', '忘了、吃力、记得、秒答；选择题里选第几项'], ['P', '听发音'], ['U', '撤回上一张；正在打字时用 Ctrl Z'], ['/', '随处查找'], ['← →', '速筛时说不出、说得出']].map(([k, v]) => html`<div key=${k}><dt><kbd>${k}</kbd></dt><dd>${v}</dd></div>`)}</dl></section>
    </div><//>`;
}

export function Toast() {
  const t = useSignal(toast);
  return html`<div class=${cx('toast', t && 'on')} role="status" aria-live="polite">${t && html`<span>${t.text}</span>${t.action && html`<button type="button" class="btn quiet" onClick=${() => { t.action.run(); toast.v = null; }}>${t.action.zh}</button>`}`}</div>`;
}
