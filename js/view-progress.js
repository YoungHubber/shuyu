// view-progress.js — what is remembered, what is coming, what keeps slipping.
import { html, cx, R, useSignal, dayStart, dayKey, addDays, fmtDue } from './core.js';
import * as S from './store.js';
import { DATA, KINDS, cardOf, mastery, termsIn } from './cards.js';
import { Memory, More, PieKey, STATUS } from './ui.js';
import { notify } from './platform.js';
import { practise, titleOf, linkOf } from './view-review.js';

const md = t => { const d = new Date(t); return `${d.getMonth() + 1} 月 ${d.getDate()} 日`; };
const week = '日一二三四五六';

export function Progress() {
  useSignal(S.rev);
  const hist = S.history(), t0 = dayStart(), target = Math.round(S.prefs().retention * 100);
  let r = 0, p = 0, total = 0; for (let i = 0; i < 30; i++) { const v = hist.get(dayKey(addDays(t0, -i))); r += v?.r || 0; p += v?.p || 0; } for (const v of hist.values()) total += v.n || 0;
  const known = []; for (const c of [...S.mine().map(m => cardOf(m.id)), ...DATA.cards.values()]) { const m = S.card(c.id); if (m) known.push([c, m]); }
  const dom = DATA.doms.map(d => ({ d, ...mastery(termsIn(d.key)) })), firmAll = dom.reduce((s, x) => s + x.firm, 0), all = DATA.lists.terms.length;
  return html`<section class="stage head"><div class="wrap"><div class="titlebar"><h1>进度</h1></div>
      <dl class="figures"><div><dt>近 30 天记得住</dt><dd>${r >= 10 ? Math.round(p / r * 100) + '%' : '—'}</dd><p>${r >= 10 ? `目标 ${target}%，来自 ${r} 次隔天复习` : '隔天复习满 10 次后显示'}</p></div><div><dt>牢固的术语</dt><dd>${firmAll}<small>条</small></dd><p>共 ${all} 条</p></div><div><dt>连续练习</dt><dd>${S.streak(hist)}<small>天</small></dd><p>一共练了 ${total} 张</p></div></dl></div></section>
    <section class="paper"><div class="wrap charts">
      ${known.length === 0 && html`<p class="lead">还没有记录。练完第一轮，这里会显示哪些记住了、哪天该复习、哪类最容易忘。</p>`}
      <div class="col"><${Weak} known=${known} /><${Forecast} known=${known} t0=${t0} /><${Year} hist=${hist} t0=${t0} /></div>
      <div class="col"><article><h2>各领域的术语</h2><p class="legend"><span><i class="k firm" />牢固</span><span><i class="k some" />在学</span><span><i class="k none" />没学</span></p>
        <table class="dtable"><thead><tr><th scope="col">领域</th><th scope="col" class="wide">构成</th><th scope="col" class="num">牢固</th><th scope="col" class="num">在学</th><th scope="col" class="num">没学</th></tr></thead><tbody>${dom.map(({ d, total: n, some, firm }) => html`<tr key=${d.key}><th scope="row"><a href=${'#terms-' + d.key}>${d.zh}</a></th><td class="wide"><span class="seg" role="img" aria-label=${`${d.zh}：${firm} 条牢固，${some - firm} 条在学，${n - some} 条没学`}>${[['firm', firm], ['some', some - firm], ['none', n - some]].filter(x => x[1] > 0).map(([k, v]) => html`<i key=${k} class=${k} style=${{ flexGrow: v }} />`)}</span></td><td class="num">${firm}</td><td class="num">${some - firm}</td><td class="num">${n - some}</td></tr>`)}</tbody></table></article>
        <${Slips} known=${known} /><${Shelved} known=${known} /></div>
    </div></section>`;
}

function Forecast({ known, t0 }) {
  const days = Array.from({ length: 14 }, (_, i) => ({ t: addDays(t0, i), n: 0 })); for (const [, m] of known) if (m.f !== 2) { const i = Math.max(0, Math.round((dayStart(m.due) - t0) / 864e5)); if (i < 14) days[i].n++; }
  const max = Math.max(...days.map(d => d.n)); if (!max) return null; const peak = days.findIndex(d => d.n === max);
  return html`<article><h2>未来两周到期</h2><p class="dim">按现在的记忆算，不含之后学的新卡。</p>
    <div class="cols" role="list">${days.map((d, i) => html`<div class="colm" key=${i} role="listitem" tabindex="0" data-tip=${`${d.n} 张　${md(d.t)}`} aria-label=${`${md(d.t)}，${d.n} 张`}><span class="val">${i === 0 || i === peak ? d.n : ''}</span><i style=${{ height: d.n ? Math.max(2, d.n / max * 120) + 'px' : 0 }} /><small>${i === 0 ? '今天' : i === 1 ? '明天' : i % 2 ? '' : new Date(d.t).getDate() + '日'}</small></div>`)}</div></article>`;
}

function Year({ hist, t0 }) {
  const weeks = 18, start = addDays(t0, -(new Date(t0).getDay()) - 7 * (weeks - 1)), cells = []; let max = 0, any = 0;
  for (let i = 0; i < weeks * 7; i++) { const t = addDays(start, i); if (t > t0) break; const n = hist.get(dayKey(t))?.n || 0; max = Math.max(max, n); any += n; cells.push({ t, n }); }
  if (!any) return null; const lv = n => n === 0 ? 0 : 1 + Math.min(3, Math.floor(n / (max + 1) * 4)), cut = [1, ...[1, 2, 3].map(k => Math.ceil((max + 1) * k / 4))];
  return html`<article><h2>近 ${weeks} 周练了多少</h2><div class="heat scroll"><div class="cal" role="list">${cells.map((c, i) => html`<i key=${i} role="listitem" tabindex=${c.n ? 0 : null} class=${'l' + lv(c.n)} data-tip=${`${c.n} 张　${md(c.t)} 周${week[new Date(c.t).getDay()]}`} aria-label=${`${md(c.t)}，${c.n} 张`} style=${{ gridRow: i % 7 + 1, gridColumn: Math.floor(i / 7) + 1 }} />`)}</div></div>
    <p class="legend"><span>每天张数</span>${[1, 2, 3, 4].filter(k => k === 1 || cut[k - 1] > cut[k - 2]).map(k => html`<span key=${k}><i class=${'k l' + k} />${cut[k - 1]} 起</span>`)}</p></article>`;
}

function Slips({ known }) {
  const by = {}; for (const [c, m] of known) { const x = by[c.kind] ||= { n: 0, l: 0 }; x.n += m.again; x.l += m.lapses; }
  const rows = Object.entries(by).filter(([, x]) => x.n >= 8).map(([k, x]) => ({ k, v: x.l / x.n, ...x })).sort((a, b) => b.v - a.v); if (rows.length < 2 || !rows[0].v) return null; const max = rows[0].v;
  return html`<article><h2>哪类最容易忘</h2><p class="dim">隔天再见时答不上来的比例。</p><ul class="ranks">${rows.map(x => html`<li key=${x.k} tabindex="0" data-tip=${`${x.l} 次忘记，共 ${x.n} 次`}><span>${KINDS[x.k].zh}</span><span class="track"><i style=${{ width: Math.max(1, x.v / max * 100) + '%' }} /></span><b>${Math.round(x.v * 100)}%</b></li>`)}</ul></article>`;
}

/** Cards put away for good: the only place from which every kind can be brought back. */
function Shelved({ known }) {
  const list = known.filter(([, m]) => m.f === 2).sort((a, b) => b[1].last - a[1].last); if (!list.length) return null;
  return html`<article><h2>不再出现的 ${list.length} 张</h2><ul class="plainlist"><${More} k="shelf" list=${list} step=${8} render=${([c]) => html`<li key=${c.id}><span class="tag">${KINDS[c.kind].zh}</span><a href=${linkOf(c)} lang="en"><${R} t=${titleOf(c)} blank="plain" /></a><button type="button" class="btn quiet" onClick=${() => { S.retire(c.id, false); notify('已放回复习'); }}>放回复习</button></li>`} /></ul></article>`;
}

function Weak({ known }) {
  const now = Date.now(), list = known.filter(([, m]) => m.f !== 2 && m.lapses > 0).map(([c, m]) => [c, m, m.lapses * 2 + (1 - S.recallNow(m, now)) * 3 - Math.log(1 + m.s) * 0.6]).sort((a, b) => b[2] - a[2]).slice(0, 10); if (!list.length) return null;
  return html`<article><h2>最值得再看一眼的</h2><${PieKey} /><ul class="plainlist">${list.map(([c, m]) => html`<li key=${c.id}><${Memory} id=${c.id} size=${20} /><span class="tag">${KINDS[c.kind].zh}</span><a href=${linkOf(c)} lang="en"><${R} t=${titleOf(c)} blank="plain" /></a><small class="dim">忘过 ${m.lapses} 次，${fmtDue(m.due)}</small></li>`)}</ul><div class="row"><button type="button" class="btn solid" onClick=${() => practise(list.map(x => x[0].id))}>现在练这 ${list.length} 张</button></div></article>`;
}
export { STATUS, cx };
