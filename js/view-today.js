// view-today.js — the front page: today's formula, what is waiting, one question, one sentence, and the map of domains.
import { html, useState, useMemo, useMedia, useKeys, R, useSignal, dayKey, hash } from './core.js';
import * as S from './store.js';
import { DATA, KINDS, usePlan, minutes, mastery, termsIn, pickOfDay, talkToday } from './cards.js';
import { SayLines, Lines, Pie } from './ui.js';
import { startSession, session, resumed, PhraseBody, go } from './view-review.js';
import { KIND, record, timeFor, byEar, topic } from './view-explain.js';
import { MiniQuiz } from './view-terms.js';

export function Today() {
  useSignal(S.rev); const cloud = useSignal(S.sync), going = useSignal(session), left = going ? resumed(going).queue.length - going.at : 0;
  const day = dayKey(), L = DATA.lists, p = usePlan(null), log = S.today(), streak = S.streak();
  const fav = useMemo(() => { const n = f => f.seg.reduce((s, x) => s + x[1].split(' ').length, 0); const good = L.formulas.filter(f => f.lvl < 3 && f.seg.length >= 4 && f.seg.length <= 7 && n(f) >= 15 && n(f) <= 34); return good.length ? good : L.formulas; }, []);
  const [turn, setTurn] = useState(0), [mask, setMask] = useState(false);
  const f = turn ? fav[Math.floor(hash(day + 'f' + turn) * fav.length)] : pickOfDay(fav, 'formula', day);
  const set = pickOfDay(L.sets, 'set', day), phrase = pickOfDay(L.phrases, 'phrase', day), virgin = p.seen === 0;
  const max = 60, n = p.due.length + p.fresh.length, first = p.due.slice(0, max), round = [...first, ...p.fresh.slice(0, max - first.length)], added = round.length - first.length, waiting = p.fresh.length - added;
  const mix = {}; for (const c of round) mix[c.kind] = (mix[c.kind] || 0) + 1;
  const narrow = useMedia('(max-width:760px)'), t = talkToday();
  // Enter begins, or goes on, unless something on the page has been chosen.
  useKeys(e => { if (e.key !== 'Enter' || e.repeat || e.metaKey || e.ctrlKey || e.altKey || !n && !left || !/^(BODY|MAIN)$/.test(e.target.tagName) || document.querySelector('dialog[open]')) return; e.preventDefault(); if (left > 0) go('review'); else startSession(); });
  const board = html`<h2>今天讲一道</h2>${t.done ? html`<p class="dim">今天已经讲过：<span lang="en"><${R} t=${t.done.ask} /></span></p><div class="row"><a class="btn line" href=${'#' + t.done.id} onClick=${() => S.memo('again', t.done.id)}>趁热再讲一遍</a></div>` : html`<p class=${byEar(t.q) ? 'zhsub' : 'ofday'} lang=${byEar(t.q) ? null : 'en'}><${R} t=${byEar(t.q) ? `有人质疑：${topic(t.q) || '你的结果'}` : t.q.ask} /></p><p class="dim">${KIND[t.q.kind]?.[0]}，${timeFor(t.q.kind)} 秒。${record(t.q.id) && record(t.q.id) + '。'}</p><div class="row"><a class="btn line" href=${'#' + t.q.id}>开口讲</a></div>`}`;
  const sentence = html`<h2>今天的句式</h2><${R} as="p" class="zhsub" t=${phrase.zh} /><${PhraseBody} x=${phrase} />`;
  const size = `${round.length} 张，大约 ${minutes(round.length)} 分钟。`;
  const start = virgin && S.unsure() ? html`<h1>正在读取你的进度</h1><p class="lead2">读到之后，就能接着上次练。</p>` : virgin && !left ? html`<h1><span class="nb">先花两分钟，</span><span class="nb">筛掉你已经会的</span></h1><p class="lead2">${L.terms.length} 条术语里，你多半能脱口说出一大半。挑一个领域：说得出就划过，说不出的才进复习。${cloud === 'late' ? '（云端暂时连不上。以前练过的话，连上后进度会自己回来。）' : ''}</p>
      <div class="chips wrapchips">${DATA.doms.map(d => html`<a class="chip" key=${d.key} href=${'#sift-' + d.key}>${d.zh}</a>`)}</div><div class="row start"><button type="button" class="btn line" onClick=${() => startSession()}>不筛了，直接开始</button></div>`
    : html`<h1>${p.due.length ? `今天有 ${p.due.length} 张要复习` : p.fresh.length ? `今天学 ${p.fresh.length} 张新卡` : '今天的练完了'}</h1>
      <p class="lead2">${left > 0 ? `上一轮还剩 ${left} 张。${log.n ? `今天已经练了 ${log.n} 张。` : ''}` : html`${!n ? '到期的都清空了。想多练，可以挑一个领域，或去讲一道白板题。' : p.due.length > max ? `这一轮先练 ${size}` : p.due.length && added ? `加上 ${added} 张新卡，这一轮 ${size}` : `这一轮 ${size}`}${waiting > 0 ? '新卡排在后面。' : ''}${log.n ? `今天已经练了 ${log.n} 张。` : ''}${streak > 1 ? `连续第 ${streak} 天。` : ''}`}</p>
      ${n > 0 && !left && !narrow && html`<p class="mix" aria-label="这一轮的构成">${Object.entries(mix).sort((a, b) => b[1] - a[1]).map(([k, c]) => html`<span key=${k}><b>${c}</b> ${KINDS[k].zh}</span>`)}</p>`}
      <div class="row start">${left > 0 ? html`<a class="btn solid big" href="#review">接着练，还剩 ${left} 张</a><button type="button" class="btn line big" onClick=${() => startSession()}>另开一轮</button>` : n > 0 ? html`<button type="button" class="btn solid big" onClick=${() => startSession()}>开始复习<kbd>回车</kbd></button>${n > 14 && html`<button type="button" class="btn line big" onClick=${() => startSession(null, 12)}>只练 12 张</button>`}` : html`<a class="btn line big" href=${'#' + t.q.id}>讲一道白板题</a>`}</div>`;
  return html`<section class="stage hero"><div class="wrap">
      ${narrow && html`<div class="begin">${start}</div>`}
      <p class="cap"><span>今天的式子</span> <b><${R} t=${f.zh} /></b> <span lang="en">${f.en}</span></p>
      <${Lines} k=${'day-' + f.id} seg=${f.seg} size="xl" mask=${mask} />
      <div class="row"><${SayLines} k=${'day-' + f.id} seg=${f.seg} /><button type="button" class="btn quiet" aria-pressed=${mask} onClick=${() => setMask(!mask)}>${mask ? '显示读法' : '遮住读法'}</button><button type="button" class="btn quiet" onClick=${() => { setMask(false); setTurn(turn + 1); }}>换一条</button></div>
    </div></section>
    <section class="paper"><div class="wrap today">
      ${!(narrow && virgin) && html`<div class="col">${!narrow && start}${!virgin && sentence}</div>`}
      <div class="col"><h2>先热个身</h2><p class="zhsub two"><span lang="en">${set.en}</span><b>${set.zh}</b></p><${MiniQuiz} x=${set} start=${Math.floor(hash(day) * 3)} key=${set.id} />${!virgin && board}${virgin && sentence}</div>
    </div>
    <div class="wrap"><h2>十六个领域</h2><p class="dim">扇形越满，能脱口说出的术语越多。</p><ul class="domains">${DATA.doms.map(d => { const m = mastery(termsIn(d.key)); return html`<li key=${d.key}><a href=${'#terms-' + d.key}><${Pie} size=${46} share=${m.firm / m.total} tone="firm" title=${`${m.firm} 条牢固，共 ${m.total} 条`} /><span><b>${d.zh}</b><small>${m.firm}/${m.total}${m.due ? `，${m.due} 条到期` : ''}</small></span></a></li>`; })}</ul></div></section>`;
}
