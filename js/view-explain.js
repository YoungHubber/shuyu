// view-explain.js — saying it at the whiteboard: open questions with feedback and follow-ups, the reader's own results, quantifier drills.
import { html, useState, useEffect, useRef, cx, R, useSignal, shuffleBy, dayKey, dayNumber } from './core.js';
import { canAsk, canSpeak, capTick, speak, stopListening, stopVoice, mic, notify } from './platform.js';
import * as S from './store.js';
import { DATA, talkAgain } from './cards.js';
import { Icon, Say, Head, Heard1st, Memory, Tabs, Chips, More, Field, Send, Fixes, useAsk, Waiting, Problem, NeedClaude, speakable } from './ui.js';
import * as C from './coach.js';
import { startSession, Quantified, keepEdit, Second, go } from './view-review.js';

export const KIND = { state: ['精确陈述', '一两句话，量词和条件都要到位'], explain: ['讲给跨方向的同行', '先给直觉，再给准确说法'], derive: ['边写边讲', '每一步说清楚为什么'], defend: ['回应质疑', '先承认什么，再守住什么'] };
const TIME = { state: 55, explain: 90, derive: 120, defend: 60 };
/** Seconds for the first, second and any later telling: the same again, faster, is what makes it fluent. */
export const timeFor = (kind, round = 0) => Math.round(TIME[kind] * [1, 2 / 3, 1 / 2][Math.min(round, 2)] / 5) * 5;
const isOwn = q => q.id.startsWith('u-');
/** An objection is heard before it is read, so nothing that leads to it gives its words away. */
export const byEar = q => q.kind === 'defend' && canSpeak();
/** What an objection is about, in the few words the speaker would know beforehand; the objection itself is for the ear. */
export const topic = q => q.topic || q.title || '';
/** “讲过 2 次，3 天后再讲” */
export function record(id) {
  const n = S.talks()[id] || 0, days = S.talkDays(id); if (!n) return ''; const left = talkAgain(days) - dayNumber(), today = days[days.length - 1] === dayNumber();
  return `讲过 ${n} 次，` + (today ? '今天刚讲过' : left <= 0 ? '该再讲一遍了' : `${left} 天后再讲`);
}

export function ExplainPage({ route }) {
  useSignal(S.rev); useSignal(capTick); useSignal(S.sync);
  const id = route.prompt, q = !id ? null : id.startsWith('u-') ? S.ownTalks().find(x => x.id === id) : DATA.item.get(id), tab = q ? 'board' : route.tab || 'board';
  if (q) return html`<${Board} q=${q} key=${q.id} />`;
  return html`<section class="stage head"><div class="wrap"><div class="titlebar"><h1>讲解</h1><${Tabs} label="讲解" value=${tab} items=${[['board', '白板题', 'explain', DATA.lists.prompts.length], ['logic', '量词操练', 'explain-logic', DATA.lists.logic.length]]} /></div></div></section>${id && S.unsure() ? html`<section class="paper"><div class="wrap"><p class="lead">正在读取你的题目。</p></div></section>` : tab === 'logic' ? html`<${Logic} at=${route.at} />` : html`<${Prompts} start=${id ? 'mine' : ''} />`}`;
}

function Prompts({ start }) {
  const [kind, setKind] = useState(start || S.memo('qkind') || 'state'), done = S.talks(), list = DATA.lists.prompts.filter(q => q.kind === kind), next = shuffleBy(DATA.lists.prompts.filter(q => !done[q.id]), dayKey(), q => q.id)[0]; useEffect(() => S.memo('qkind', kind), [kind]);
  return html`<section class="paper"><div class="wrap"><p class="lead">用英语开口讲，再对照要点。${canAsk() ? 'Claude 会按要点点评，还能扮听众追问。' : ''}</p>
    <div class="filter"><${Chips} label="类型" value=${kind} onPick=${setKind} items=${[...Object.entries(KIND).map(([k, v]) => [k, v[0]]), ['mine', '我的题']]} />${kind !== 'mine' && next && html`<a class="btn line" href=${'#' + next.id}>随便来一题</a>`}</div>
    ${kind === 'mine' ? html`<${Rehearse} />` : html`<p class="dim">${KIND[kind][1]}。</p>
    <ul class="prompts">${list.map(q => html`<li key=${q.id}><a href=${'#' + q.id}>${byEar(q) ? html`<span class="zh">${topic(q)}</span>` : html`<span class="qline" lang="en"><${R} t=${q.ask} /></span><${R} class="zh" t=${q.zh} />`}<span class="dim">${DATA.dom[q.dom].zh}${done[q.id] ? '，' + record(q.id) : ''}</span></a></li>`)}</ul>`}</div></section>`;
}

/** The next talk is about the reader's own theorem: a question, a rubric and five hard follow-ups made from a passage of theirs. */
function Rehearse() {
  const [text, setText] = useState(S.memo('mytalk') || ''), [kind, setKind] = useState(S.memo('mykind') || 'explain'), a = useAsk(), list = S.ownTalks(), most = 4000, long = text.length > most;
  useEffect(() => S.memo('mytalk', text), [text]); useEffect(() => S.memo('mykind', kind), [kind]);
  const make = async () => { const v = await a.run(C.makeTalk(text, kind), { tier: S.prefs().deep ? 'complex' : 'default' }, C.checkMade); if (v) { const id = S.addMine({ t: 'talk', kind, ...v, src: text.trim() }); S.memo('mytalk', ''); go(id); } };
  return html`${list.length > 0 && html`<ul class="prompts mylist">${list.map(q => html`<li key=${q.id}><a href=${'#' + q.id}>${byEar(q) ? html`<${R} class="zh" t=${q.title || '你的听众在质疑'} />` : html`<span class="qline" lang="en"><${R} t=${q.ask} /></span><${R} class="zh" t=${q.zh} />`}<span class="dim">${KIND[q.kind]?.[0]}${record(q.id) && '，' + record(q.id)}</span></a><button type="button" class="btn quiet" onClick=${() => { S.dropMine(q.id); notify('已删除', { zh: '撤销', run: () => S.restoreMine(q.id) }); }}>删除</button></li>`)}</ul>`}
    <div class="narrow rehearse">${list.length > 0 && html`<h2>再出一题</h2>`}<p>下一场报告讲的是你自己的结果。贴一段定理、摘要或一页讲稿，Claude 据此出题、列出该讲到的要点，再替最挑剔的听众准备五个问题。</p>
      ${canAsk() || text ? html`<label class="lab" for="mytalk">你的定理、摘要或讲稿</label><textarea id="mytalk" class="plainbox" rows="7" value=${text} spellcheck="false" placeholder="Theorem 1. Suppose that $f$ is $L$-smooth and that the noise has bounded variance. Then, with probability at least $1-\\delta$, ..." onInput=${e => setText(e.target.value)} />
      <div class="row"><${Chips} label="练哪一种" value=${kind} onPick=${setKind} items=${['state', 'explain', 'defend'].map(k => [k, KIND[k][0]])} /></div>
      ${a.busy ? html`<${Waiting} onStop=${a.stop} text="Claude 在出题" />` : canAsk() && html`<div class="row"><button type="button" class="btn solid" disabled=${text.trim().length < 60 || long} onClick=${make}>出题</button><span class="dim">${long ? `太长了，最多 ${most} 个字符` : '中英文都行。题目存在你自己的账号里。'}</span></div>`}<${Problem} text=${a.error} />` : ''}${!canAsk() && html`<${NeedClaude} what="给自己的结果出题" />`}</div>`;
}

const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
/** Runs while the reader speaks; a telling that begins with an empty box begins at zero. */
function Clock({ limit, secs, onStart, onTick }) {
  const m = useSignal(mic), run = m.key === 'talk' && !['starting', 'finishing', 'idle'].includes(m.state), now = useRef(onTick); now.current = onTick;
  useEffect(() => { if (!run) return; onStart(); const t = setInterval(() => now.current(), 1000); return () => clearInterval(t); }, [run]);
  return secs ? html`<span class=${cx('clock', secs > limit && 'over')}>${mmss(secs)}<small> / ${limit} 秒</small></span>` : html`<span class="dim">限时 ${limit} 秒</span>`;
}

/* What one question must keep when the page is left: the words, the time, the round, whether this telling has been counted, how long the one took that was judged, what was said about the last one,
   and one conversation for every question from the audience: `next`, the one Claude asked, or h0, h1, … from the reader's own list. */
const EMPTY = { day: '', text: '', secs: 0, round: 0, told: -1, judged: 0, read: false, before: null, probe: null, asking: '', threads: {} }, SILENCE = { turns: [], reply: '' };
const without = (o, k) => { const r = { ...o }; delete r[k]; return r; };
/** The comments on a telling and the conversations after it, to be folded away. */
const folded = (verdict, w, keys = ['next']) => { const talks = keys.map(k => w.threads[k]?.turns || []).filter(t => t.length > 2); return verdict || talks.length ? { say: '', errors: [], ...verdict, secs: w.judged, talks } : w.before; };
/** On another day, or when it is to be told once more, the box is empty and the last comments are folded away. A draft that nobody has judged stays. */
function recall(id) {
  const was = { ...EMPTY, ...S.memo('board:' + id) }, verdict = S.memo('ask:talk:' + id), once = S.memo('again') === id, today = was.day === dayKey(); if (once) S.memo('again', null);
  const over = verdict || was.told === was.round; if (!was.day || (today ? !once || !over : !over && was.text.trim())) return was;
  const next = { ...was, text: '', secs: 0, judged: 0, asking: '', round: today ? was.round + 1 : 0, told: -1, read: today && was.read, before: folded(verdict, was, today ? ['next'] : Object.keys(was.threads)), probe: null, threads: today ? without(was.threads, 'next') : {} };
  S.memo('ask:talk:' + id, null); S.memo('board:' + id, next); return next;
}
/** With a keyboard at hand, straight into the box for the answer. */
const toReply = () => { if (matchMedia('(hover:hover)').matches) document.getElementById('reply')?.focus({ preventScroll: true }); };
const deep = () => ({ tier: S.prefs().deep ? 'complex' : 'default', cache: false });

const Turns = ({ turns }) => { const mine = turns.filter(t => t.who === 'me').map(t => t.text).join('\n'); return turns.map((t, i) => i < 2 ? null : t.who === 'me' ? html`<p class="them past" key=${'q' + i} lang="en"><${R} t=${turns[i - 1].text} /></p><p class="me" key=${i} lang="en">${t.text}</p>` : t.say && html`<div class="verdict" key=${i}><p><${R} t=${t.say} /></p><${Fixes} list=${t.fixes} keep=${keepEdit(mine, t.fixes)} /></div>`); };

/** One question from the audience and what followed. A request still under way ends with it, so a late answer never lands in another conversation. */
function Thread({ id, k, q, first, said, t, latest, onChange, open, onOpen }) {
  const more = useAsk(), asked = t.turns.length ? t.turns[t.turns.length - 1].text : first;
  const answer = async () => {
    await stopListening(); const words = latest().reply.trim(); if (!words) return;                    // the last words come in while the microphone closes
    const log = [...(t.turns.length ? t.turns : [{ who: 'me', text: said }, { who: 'them', text: asked }]), { who: 'me', text: words }];
    const v = await more.run(C.pressOn(q, log), deep(), C.checkPress); if (v) onChange({ turns: [...log, { who: 'them', text: v.next, say: v.say, fixes: v.fixes }], reply: latest().reply.trim() === words ? '' : latest().reply });
    if (v && matchMedia('(hover:hover)').matches) setTimeout(() => { if (document.activeElement === document.body) document.getElementById('reply')?.focus({ preventScroll: true }); }, 40);      // the button that was pressed is gone
  };
  return html`<div class="dialogue"><h2>听众追问</h2><${Turns} turns=${t.turns} />
    <p class="them" lang="en"><${Heard1st} text=${asked} k=${`${id}/ask/${k}${t.turns.length}`} title="听追问" open=${!t.turns.length && open} onOpen=${t.turns.length ? null : onOpen} /></p>
    <${Field} id="reply" value=${t.reply} onInput=${v => onChange({ reply: v })} rows=${3} placeholder="接着答" voiceKey=${'reply/' + k} />${more.busy ? html`<${Waiting} onStop=${more.stop} text="Claude 在想下一个问题" />` : canAsk() ? html`<div class="row"><${Send} k=${'reply/' + k} text=${t.reply} least=${3} line onClick=${answer}>回答<//></div>` : !more.error && html`<${NeedClaude} what="接着追问" />`}<${Problem} text=${more.error} /></div>`;
}

function Board({ q }) {
  const id = q.id, own = isOwn(q), [b, setB] = useState(() => recall(id)), now = useRef(b), a = useAsk('talk:' + id), [show, setShow] = useState(false), [opened, setOpened] = useState(() => new Set()), top = useRef(null);
  // Kept at once: the last words may arrive when the page is already gone.
  const put = patch => { now.current = { ...now.current, ...patch, day: dayKey() }; S.memo('board:' + id, now.current); setB(now.current); };
  const change = (k, patch) => put({ threads: { ...now.current.threads, [k]: { ...SILENCE, ...now.current.threads[k], ...patch } } }), openOne = k => setOpened(new Set([...opened, k]));
  useEffect(() => () => { stopListening(); stopVoice(); }, []);
  /** One telling counts once, however often it is judged or compared. */
  const tell = () => { if (now.current.told !== now.current.round) { put({ told: now.current.round }); S.saveTalk(id); } };
  const grade = async () => { await stopListening(); if (now.current.text.trim().length < 20) { notify('没听清，再讲两句'); return; } const v = await a.run(C.judgeTalk(q, now.current.text), deep(), o => C.checkTalk(o, q.keys.length)); if (v) { tell(); put({ probe: null, read: true, judged: now.current.secs, threads: without(now.current.threads, 'next') }); setShow(!own); } };
  /** Once more, faster, while the corrections are fresh; they are folded away, not gone. */
  const again = async () => {
    await stopListening(); stopVoice(); const w = now.current; put({ text: '', secs: 0, judged: 0, round: w.round + 1, probe: null, before: folded(a.data, w), threads: without(w.threads, 'next') }); a.clear(); setShow(false);
    top.current?.scrollIntoView({ block: 'start' }); if (matchMedia('(hover:hover)').matches) document.getElementById('talk')?.focus({ preventScroll: true });
  };
  const k = b.probe === null ? 'next' : 'h' + b.probe, thread = b.threads[k] || SILENCE, first = b.probe === null ? a.data?.next : q.hard?.[b.probe];
  /** One of the hard questions: to where it is answered, and heard at once, as in the room. */
  const choose = async i => {
    const c = 'h' + i; await stopListening(); if (now.current.probe !== i) put({ probe: i });
    setTimeout(() => { const d = document.querySelector('.dialogue'); if (!d) return; d.scrollIntoView({ block: 'start' }); toReply(); if (canSpeak() && !opened.has(c) && !now.current.threads[c]?.turns.length) speak(`${id}/ask/${c}0`, speakable(q.hard[i])); }, 40);
  };
  /** Comparing ends the telling, as judging does. */
  const compare = async () => { if (show) { setShow(false); return; } await stopListening(); if (now.current.text.trim().length >= 20) tell(); setShow(true); };
  const list = own ? S.ownTalks() : DATA.lists.prompts.filter(x => x.kind === q.kind), nextQ = list[(list.findIndex(x => x.id === id) + 1) % list.length], mark = { yes: '到位', partly: '不够准', no: '没讲到' };
  const ear = byEar(q) && !(b.read || a.data || show), limit = timeFor(q.kind, b.round), more1 = html`<button type="button" class="btn solid" onClick=${again}>趁热再讲一遍，限 ${timeFor(q.kind, b.round + 1)} 秒</button>`;
  return html`<section class="stage ask" ref=${top}><div class="wrap"><div class="sbar"><a class="btn quiet" href="#explain" onClick=${() => S.memo('qkind', own ? 'mine' : q.kind)}><${Icon} n="back" size=${15} />白板题</a><span class="grow" />${nextQ && nextQ.id !== id && html`<a class="btn quiet" href=${'#' + nextQ.id}>下一题</a>`}</div>
      <p class="kind"><b>${KIND[q.kind]?.[0]}</b><span>${own ? '我的题' : DATA.dom[q.dom].zh}</span>${byEar(q) && topic(q) && html`<span>${topic(q)}</span>`}${record(id) && html`<span>${record(id)}</span>`}</p>
      <h1 class="asked" lang="en">${byEar(q) ? html`<${Heard1st} text=${q.ask} k=${id} open=${!ear} onOpen=${() => put({ read: true })} />` : html`<${Head} text=${q.ask} k=${id} title="听题目" />`}</h1>${ear ? html`<p class="zhsub">先听懂，再回应。听不清就显示文字，译文会一起出现。</p>` : html`<${R} as="p" class="zhsub" t=${q.zh} />`}</div></section>
    <section class="paper"><div class="wrap answer board">
      ${b.before && html`<details class="before"><summary>${b.before.say ? '上一遍的点评' : '上次的问答'}${b.before.secs ? `，用时 ${mmss(b.before.secs)}` : ''}</summary>${b.before.say && html`<p><${R} t=${b.before.say} /></p>`}<${Fixes} list=${b.before.errors} />${b.before.better && html`<p class="model" lang="en"><${R} t=${b.before.better} /></p>`}${[...(b.before.talks || []), ...(b.before.turns?.length > 2 ? [b.before.turns] : [])].map((t, i) => html`<div class="dialogue" key=${i}><${Turns} turns=${t} /></div>`)}</details>`}
      ${canSpeak() && q.model && !show && !a.data && !b.round && html`<div class="row blind"><${Say} k=${id + '/blind'} parts=${speakable(q.model)} label="先听参考讲法" title="只听不看，再用自己的话讲出来" /><span class="dim">只听不看文字，听完用自己的话再讲。</span></div>`}
      <div class="row talkhead"><label class="lab" for="talk">你的讲解</label><span class="grow" /><${Clock} limit=${limit} secs=${b.secs} onStart=${() => { if (!now.current.text.trim()) put({ secs: 0 }); }} onTick=${() => put({ secs: now.current.secs + 1 })} /></div>
      <${Field} id="talk" value=${b.text} onInput=${t => put({ text: t })} rows=${6} placeholder="点话筒开口讲，或者把要说的打下来" label="你的讲解" voiceKey="talk" />
      <div class="row">${a.busy ? html`<${Waiting} onStop=${a.stop} text="Claude 在听" />` : html`${canAsk() && html`<${Send} k="talk" text=${b.text} least=${20} most=${C.MAX} line=${!!a.data} onClick=${grade}>请 Claude 点评<//>${b.text.length > C.MAX && html`<span class="dim">太长了，最多 ${C.MAX} 个字符</span>`}`}${!(own && a.data) && html`<button type="button" class=${cx('btn', canAsk() ? 'line' : 'solid')} aria-expanded=${show} onClick=${compare}>${show ? '收起' : ''}${a.data ? '参考讲法' : show ? '要点' : '对照要点'}</button>`}`}</div><${Problem} text=${a.error} />
      ${a.data && html`<div class="verdict">${b.judged > 0 && html`<p class="dim">用时 ${mmss(b.judged)}，限 ${limit} 秒。</p>`}<p><${R} t=${a.data.say} /></p></div>`}
      ${(show || a.data) && html`<h2>要点</h2><ul class="keys">${q.keys.map((x, i) => { const c = a.data?.covered[i]; return html`<li key=${i} class=${c || ''}>${c && html`<b>${mark[c]}</b>`}<span lang="en"><${R} t=${x} /></span></li>`; })}</ul>`}
      ${show && !a.data && b.told !== b.round && html`<div class="row"><button type="button" class="btn line" onClick=${tell}>讲过了，记一次</button><span class="dim">没打字也算。记下之后，过几天提醒你再讲。</span></div>`}
      ${a.data && html`${a.data.errors.length > 0 && html`<h2>要改的地方</h2><${Fixes} list=${a.data.errors} keep=${keepEdit(b.text, a.data.errors, a.data.better)} />`}
        ${a.data.better && html`<h2>你的话，改好之后</h2><p class="model" lang="en"><${R} t=${a.data.better} /></p>`}<div class="row">${more1}${a.data.better && html`<${Say} k=${id + '/better'} parts=${speakable(a.data.better)} label="听一遍" />`}</div>`}
      ${show && q.model && html`<h2>参考讲法</h2><p class="model" lang="en"><${R} t=${q.model} /></p><div class="row">${!a.data && more1}<${Say} k=${id + '/model'} parts=${speakable(q.model)} label="听一遍" /></div><ul class="use" lang="en">${q.phr.map((p, i) => html`<li key=${i}><${R} t=${p} /></li>`)}</ul><p class="dim">讲过之后，这几个说法会排进新卡。</p>
        <h2>换你当听众</h2><p class="dim">假设刚听完上面这段，用英语问讲者一个问题。<a href="#write" onClick=${() => S.memo('fn', 'ask')}>看看常用的问法</a></p>${(canAsk() || b.asking) && html`<${Field} id="asking" value=${b.asking} onInput=${t => put({ asking: t })} rows=${2} placeholder="Where exactly do you use …?" label="你的提问" voiceKey="asking" /><${Second} text=${b.asking} latest=${() => now.current.asking} keep=${'asking:' + id} min=${12} prompt=${() => C.judgeQuestion(q, now.current.asking)} words=${{ yes: '问到点上', partly: '还差一点', no: '讲过了，或没问到点上' }} />`}`}
      ${own && q.hard?.length > 0 && html`<h2>听众会问的</h2><p class="dim">最难的在最前面。${canAsk() ? '挑一个，听完就答，Claude 会接着追问。' : '听完就答，像在现场一样。'}</p><ol class="hard">${q.hard.map((h, i) => html`<li key=${i} class=${cx(b.probe === i && 'on')} lang="en"><div><${Heard1st} text=${h} k=${id + '/hard' + i} open=${opened.has('h' + i)} onOpen=${() => openOne('h' + i)} />${canAsk() && html`<button type="button" class="btn quiet" lang="zh" aria-pressed=${b.probe === i} onClick=${() => choose(i)}>${b.threads['h' + i]?.turns.length ? '接着答' : '答这个'}</button>`}</div></li>`)}</ol>`}
      ${b.probe !== null && a.data?.next && html`<div class="row back2"><button type="button" class="btn quiet" onClick=${async () => { await stopListening(); put({ probe: null }); setTimeout(toReply, 40); }}><${Icon} n="back" size=${15} />回到 Claude 的追问</button></div>`}
      ${first && (canAsk() || thread.reply.trim() || thread.turns.length > 0) && html`<${Thread} key=${k} id=${id} k=${k} q=${q} first=${first} said=${b.text.trim() || q.src || q.ask} t=${thread} latest=${() => now.current.threads[k] || SILENCE} onChange=${p => change(k, p)} open=${opened.has(k)} onOpen=${() => openOne(k)} />`}
      ${own && q.src && html`<details class="before"><summary>出题用的原文</summary><p class="pre">${q.src}</p></details>`}
    </div></section>`;
}

function Logic({ at }) {
  const [open, setOpen] = useState(() => new Set()); useEffect(() => { if (at) setOpen(new Set([at])); }, [at]);
  return html`<section class="paper"><div class="wrap"><p class="lead">先把陈述写成带量词的形式，再把否定写到没有“非”字为止，最后用英语说出来。</p><div class="row tools2"><button type="button" class="btn solid" onClick=${() => startSession({ kinds: ['qnt'] })}>练量词</button></div>
    <ul class="logic"><${More} k="l" at=${at} list=${DATA.lists.logic} step=${14} render=${x => { const on = open.has(x.id); return html`<li key=${x.id} id=${x.id}><button type="button" class="reveal" aria-expanded=${on} onClick=${() => { const n = new Set(open); n.has(x.id) ? n.delete(x.id) : n.add(x.id); setOpen(n); }}><${Memory} id=${x.id} /><span class="line1"><b>${x.zh}</b> <span lang="en"><${R} t=${x.stmt} /></span></span></button>${on && html`<${Quantified} x=${x} />`}</li>`; }} /></ul></div></section>`;
}
