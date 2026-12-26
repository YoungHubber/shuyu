// cards.js — turns the content into cards and decides what to practise next.
import { hash, dayStart, dayKey, dayNumber, DAY, useMemo, setVocabulary, setNames, fold, shuffleBy } from './core.js';
import * as S from './store.js';
import { speakable } from './aloud.js';

/** Kinds of card, in the order they are shown in preferences. `w` = share of each day's new cards. */
export const KINDS = {
  name: { zh: '术语', about: '看中文和记号，说出英文术语', w: 3 },
  col: { zh: '搭配', about: '补上句子里的介词或动词', w: 3 },
  def: { zh: '定义', about: '用一句英文给出精确定义', w: 1 },
  acc: { zh: '读音', about: '说对一个词的重音', w: 1 },
  read: { zh: '公式', about: '把公式读出来，再用一句话讲它说了什么', w: 3 },
  dic: { zh: '听写', about: '只听读法，把公式或陈述写下来', w: 1.2 },
  sym: { zh: '符号', about: '读出一个符号或构造', w: 1 },
  ear: { zh: '听辨', about: '听一遍，分清两条相近的式子', w: 1 },
  who: { zh: '人名', about: '读对数学家的名字', w: 1 },
  phr: { zh: '句式', about: '按意图写出论文里的句子', w: 2 },
  spk: { zh: '说法', about: '讲过的白板题里值得学的口头说法', w: 2 },
  fix: { zh: '改错', about: '找出并改掉一处错误', w: 1.5 },
  cmp: { zh: '辨析', about: '在相近的概念里选对那个词', w: 2 },
  qnt: { zh: '量词', about: '说出带量词的陈述和它的否定', w: 0.7 },
  own: { zh: '我的', about: '你自己收下来的卡', w: 6 },
};

/** Names a machine-learning theorist says every week: learnt before the others. */
const WEEKLY = new Set('lipschitz wasserstein rademacher hoeffding holder cauchy schwarz chebyshev hessian jacobian laplacian fourier frobenius schur cholesky lanczos krylov nesterov polyak lojasiewicz fenchel bregman moreau langevin ito fokker girsanov kantorovich sinkhorn nystrom renyi pinsker cramer lyapunov poincare lebesgue'.split(' ').map(n => 'n-' + n));
/** Words that anyone in the field says every day: naming them comes last, for there is nothing to learn. What goes with them, what they mean and how they are stressed is asked like everything else. */
const DAILY = new Set(Object.entries({
  logic: 'iff lemma corollary upper-bound heuristic counterexample induction monotone composition',
  linalg: 'rank basis trace determinant eigenvalue linear-map projection svd full-rank invertible low-rank pca psd change-of-basis',
  matcalc: 'gradient jacobian hessian chain-rule taylor-expansion backpropagation automatic-differentiation',
  analysis: 'norm metric inner-product convolution fourier-transform bounded differentiable lipschitz triangle-inequality supremum infimum',
  prob: 'density expectation variance independent iid random-variable bayes-rule standard-deviation covariance-matrix conditional-expectation central-limit-theorem law-of-large-numbers marginal multivariate-gaussian joint-distribution jensen mixture',
  stats: 'estimator likelihood mle prior posterior unbiased p-value confidence-interval bootstrap importance-sampling variational-inference logistic-regression overfitting robust latent-variable cross-validation mean-squared-error calibrated monte-carlo',
  hdp: 'high-probability random-matrix union-bound curse-of-dimensionality',
  info: 'entropy cross-entropy kl-divergence mutual-information perplexity elbo',
  opt: 'convex-function convex-set step-size momentum regularization objective gradient-descent sgd saddle-point learning-rate-schedule weight-decay ema loss-landscape nonconvex early-stopping newton-method linear-program local-minimum linear-convergence smooth',
  learn: 'generalization-gap softmax temperature attention inductive-bias overparameterized double-descent distribution-shift scaling-law feature-learning power-law phase-transition vanishing-gradient expressive-power margin ridge-regression ntk sample-complexity erm vc-dimension',
  sde: 'markov-chain diffusion-process brownian-motion mcmc langevin score-matching flow-matching noise-schedule guidance snr stochastic-differential-equation gaussian-process stationary-distribution',
  geom: 'manifold embedding optimal-transport neighborhood wasserstein',
  alg: 'group tensor equivariant invariant',
  num: 'condition-number residual sparse interpolation quantization fft discretization warm-start flop numerical-stability least-squares log-sum-exp',
  graph: 'vertex degree random-walk permutation big-o np-hard greedy dynamic-programming message-passing polynomial-time dag hash-function turing-complete worst-case',
  rl: 'mdp policy value-function advantage discount-factor return bellman-equation policy-gradient off-policy bandit regret rollout reward-shaping offline baseline reward-hacking horizon nash-equilibrium zero-sum exploration-exploitation temporal-difference',
}).flatMap(([d, ids]) => ids.split(' ').map(x => d + '-' + x)));
/** Words whose stress is worth practising although their entry does not mention it. */
const STRESS = new Set(['linalg-determinant', 'prob-covariance-matrix', 'learn-hypothesis-class', 'stats-asymptotic-normality', 'graph-polynomial-time']);

/** The card of a phrase carries the mark of its words, not its place in the list: editing a talk never hangs old answers on another phrase. */
export const phraseId = (id, phr) => `${id}~p${Math.floor(hash(phr) * 36 ** 4).toString(36)}`;

export const DATA = { doms: [], dom: {}, term: new Map(), item: new Map(), cards: new Map(), lists: {} };

// Further Chinese spellings people type when searching.
const OTHER_NAMES = '伊藤 ito,丸山 maruyama,吾妻 azuma,角谷 kakutani,詹森 jensen,马尔科夫 markov,傅立叶 fourier,傅利叶 fourier,李普希茨 lipschitz,利普希兹 lipschitz,李普希兹 lipschitz,海森 hess,海塞 hess,黑森 hess,雅克比 jacobi,贝努利 bernoulli,沃瑟斯坦 wasserstein,瓦塞斯坦 wasserstein,瓦瑟施泰因 wasserstein,施瓦兹 schwarz,许瓦兹 schwarz,霍尔德 holder,赫夫丁 hoeffding,克拉美 cramer,费舍尔 fisher,费希尔 fisher,牛顿 newton,蒙特卡罗 monte carlo,辛霍恩 sinkhorn,布朗 brown,波利亚 polyak,斯特灵 stirling,里兹 riesz,索博列夫 sobolev,弗罗贝尼斯 frobenius,柯氏 kolmogorov'.split(',').map(x => [x.slice(0, x.indexOf(' ')), x.slice(x.indexOf(' ') + 1)]);
const OTHER_WORDS = '极大似然 最大似然,维度灾难 维数灾难,稳态分布 平稳分布,学习率 步长,收敛速度 收敛速率,数学期望 期望,本征 特征,大数律 大数定律,反向传递 反向传播,协方差阵 协方差矩阵,熵正则化 熵正则,凸集合 凸集,滤子 σ-代数流,滤流 σ-代数流,上图 上境图'.split(',').map(x => x.split(' '));

/** Build lookups and cards once the JSON files are in. */
export function install(raw) {
  const D = DATA;
  D.doms = raw.domains; for (const d of D.doms) D.dom[d.key] = d;
  D.lists = raw;
  for (const t of raw.terms) {
    D.term.set(t.id, t); D.item.set(t.id, t);
    add(t.id + '~n', 'name', t, t.dom, DAILY.has(t.id) ? 5 : t.lvl); add(t.id + '~c', 'col', t, t.dom, t.lvl); add(t.id + '~d', 'def', t, t.dom, t.lvl);
    if (t.ipa && (STRESS.has(t.id) || /重音/.test((t.trap || '') + t.note))) add(t.id + '~s', 'acc', t, t.dom, t.lvl);
  }
  const simple = [['formulas', 'read'], ['symbols', 'sym'], ['contrasts', 'ear'], ['names', 'who'], ['phrases', 'phr'], ['pitfalls', 'fix'], ['sets', 'cmp'], ['logic', 'qnt']];
  // Records without a level: the first half of every group comes first, so that each purpose and each kind of symbol gets its turn from the start.
  for (const [list, kind] of simple) {
    const size = {}, nth = {}; for (const x of raw[list]) { const g = x.fn || x.g || ''; size[g] = (size[g] || 0) + 1; }
    for (const x of raw[list]) { const g = x.fn || x.g || '', i = nth[g] = (nth[g] || 0) + 1; D.item.set(x.id, x); add(x.id, kind, x, x.dom || '', x.lvl || (kind === 'who' ? WEEKLY.has(x.id) ? 1 : 2 : i <= size[g] / 2 ? 1 : 2)); }
  }
  // The same formulas and statements by ear: from the words back to the notation.
  for (const f of raw.formulas) if (f.seg.length <= 7 && f.lvl < 3) add(f.id + '~h', 'dic', f, f.dom, f.lvl);
  for (const l of raw.logic) add(l.id + '~h', 'dic', l, l.dom, l.lvl);
  // What is worth stealing from the model talks: the sentence, as it is spoken, with the phrase left out.
  for (const q of raw.prompts) q.phr.forEach(phr => { const find = list => list.find(s => s.includes(phr)), all = find(sentences(q.model)) || find(sentences(speakable(q.model))), ex = all && windowOf(all, phr); if (ex) add(phraseId(q.id, phr), 'spk', { id: q.id, q, phr, ex: ex.replace(phr, () => `{{${phr}}}`), full: all.replace(phr, () => `{{${phr}}}`) }, q.dom, q.lvl); });
  for (const list of ['overloaded', 'prompts']) for (const x of raw[list]) D.item.set(x.id, x);
  const said = s => s.replace(/\$[^$]*\$/g, ' ').replace(/[{}|]/g, ' ');
  setVocabulary(() => [...raw.terms.flatMap(t => [t.en, ...t.aka, t.def, ...t.use, ...t.ex]), ...raw.sets.flatMap(x => x.items.flatMap(i => [i.t, i.d])), ...raw.phrases.flatMap(p => [p.pat, p.ex, ...p.alt]), ...raw.pitfalls.map(p => p.good)].map(said));
  setNames([...raw.names.flatMap(n => n.zh.split(/[、，（）\s]+/).filter(z => /^[\u3400-\u9fff]{2,}$/.test(z)).map(z => [z, fold(n.name)])), ...OTHER_NAMES], OTHER_WORDS);
}
/** Cut into sentences, never inside $…$. */
const SHORT = /(?:^|[\s(“])(?:w\.r\.t|i\.e|e\.g|cf|resp|s\.t|vs|viz|approx|Prof|Dr|Mr|Ms|Eqs?|Figs?|Secs?|Sects?|Thms?|Lem|Props?|Cor|Defs?|Refs?|Ch|App|Alg|No|[A-Z])\.$/, PAUSE = /(?:^|[\s(])(?:a\.s|a\.e|i\.i\.d|w\.h\.p|etc|al)\.$/;      // the second kind may end a sentence
export const sentences = s => { const out = ['']; let maths = false; for (let i = 0; i < s.length; i++) { if (s[i] === '$') maths = !maths; const so = out[out.length - 1]; if (!maths && s[i] === ' ' && /[.?!][”’)]?$/.test(so) && !SHORT.test(so) && !(s[i + 1] === '$' && PAUSE.test(so)) && /[A-Z“$]/.test(s[i + 1] || '')) out.push(''); else out[out.length - 1] += s[i]; } return out; };
/** The words around `part` of a sentence, at most `a` before and `b` after it, never half a formula; null if it is not there. */
export function windowOf(s, part, a = 16, b = 12) {
  const i = part ? s.indexOf(part) : -1; if (i < 0) return null; const x = s.slice(0, i), y = s.slice(i + part.length), cut = t => t.match(/\$[^$]*\$[^\s$]*|[^\s$]+/g) || [], left = cut(x), right = cut(y);
  if (x.split('$').length % 2 === 0) return null;
  // A cut falls where a clause ends, if there is such a place near; for a handful of words there is none.
  const head = w => { const k = w.findIndex(t => /[,;:]$/.test(t)); return k >= 0 && k < w.length * .6 ? w.slice(k + 1) : w; }, tail = w => { const k = w.map(t => /[,;:]$/.test(t)).lastIndexOf(true); return k >= w.length * .3 ? w.slice(0, k + 1) : w; };
  return (left.length > a + 4 ? '… ' + head(left.slice(-a)).join(' ') : left.join(' ')) + (/\s$/.test(x) ? ' ' : '') + part + (/^\s/.test(y) ? ' ' : '') + (right.length > b + 5 ? tail(right.slice(0, b)).join(' ') + ' …' : right.join(' '));
}
function add(id, kind, item, dom, lvl) { DATA.cards.set(id, { id, kind, item, dom, lvl }); }

/** Card by id, including the reader's own. */
export function cardOf(id) {
  if (id.startsWith('u-')) { const m = S.mine().find(x => x.id === id); return m ? { id, kind: 'own', item: m, dom: '', lvl: 1 } : null; }
  return DATA.cards.get(id) || null;
}
const everyCard = () => [...S.mine().map(m => ({ id: m.id, kind: 'own', item: m, dom: '', lvl: 1 })), ...DATA.cards.values()];

const family = id => id.split('~')[0];
function allowed(c, p, only) {
  if (only?.kinds && !only.kinds.includes(c.kind)) return false;
  if (only?.dom && c.dom !== only.dom) return false;
  if (only?.tag && (c.item.tag || c.item.g || c.item.fn) !== only.tag) return false;
  if (only?.ids) return only.ids.includes(c.id);
  if (only?.kinds || only?.dom) return true;
  if (p.off.includes(c.kind)) return false;
  return !p.doms.length || !c.dom || p.doms.includes(c.dom);
}

/** What is waiting: due cards (most forgotten first) and the new cards for today. `only` narrows to kinds, a domain, a tag or ids;
    then `early` lists what is known there but not due yet, shakiest first. */
export function plan(only = null, now = Date.now()) {
  const p = S.prefs(), due = [], early = [], fresh = {}, touchedToday = new Set(), t0 = dayStart(now), told = S.talks();
  let seen = 0;
  for (const c of everyCard()) {
    const m = S.card(c.id);
    if (m) {
      seen++; if (m.last >= t0) touchedToday.add(family(c.id));
      if ((only || S.isDue(m, now)) && m.f !== 2 && allowed(c, p, only)) (S.isDue(m, now) ? due : early).push({ ...c, r: S.recallNow(m, now) });
    } else if (allowed(c, p, only) && (c.kind !== 'spk' || only?.ids || told[c.item.id])) (fresh[c.kind] ||= []).push(c);      // phrases from talks already given
  }
  due.sort((a, b) => a.r - b.r); early.sort((a, b) => a.r - b.r);
  const quota = only?.ids ? only.ids.length : only ? Math.max(8, p.newPerDay) : Math.max(0, p.newPerDay - (S.today(now).w || 0));
  return { due, early, fresh: pickNew(fresh, quota, touchedToday, due, now), seen, quota, pool: Object.values(fresh).reduce((n, a) => n + a.length, 0) };
}

/** Choose new cards: asked-for ones first, then a steady mixture of kinds; easier levels before harder; never two cards of one term. */
function pickNew(fresh, quota, used, due, now) {
  const taken = new Set([...used, ...due.map(c => family(c.id))]), out = [];
  const rank = c => (S.wished(c.id) ? -10 : 0) + c.lvl + hash(c.id) * 1.6;
  // Every day the mixture starts at another point of its cycle, so that rare kinds get their turn too.
  const cycle = Object.keys(fresh).reduce((s, k) => s + KINDS[k].w, 0), day = dayKey(now);
  const lanes = Object.entries(fresh).map(([k, list]) => ({ k, w: KINDS[k].w, list: list.map(c => [rank(c), c]).sort((a, b) => a[0] - b[0]).map(x => x[1]), i: 0, credit: hash(k + day) * cycle }));
  for (const c of lanes.flatMap(l => l.list.filter(c => S.wished(c.id))).slice(0, quota)) if (!taken.has(family(c.id))) { taken.add(family(c.id)); out.push(c); }
  // Then what the reader has kept, before anything the app thinks of; then phrases fresh from the whiteboard, while the talk is still in the ear.
  for (const [k, most] of [['own', quota], ['spk', 4]]) { const i = lanes.findIndex(l => l.k === k); if (i >= 0) out.push(...lanes.splice(i, 1)[0].list.filter(c => !out.includes(c)).slice(0, Math.min(most, Math.max(0, quota - out.length)))); }
  let guard = 0;
  while (out.length < quota && lanes.length && guard++ < 5000) {
    for (const l of lanes) l.credit += l.w;
    lanes.sort((a, b) => b.credit - a.credit);
    const l = lanes[0]; let c = null;
    while (l.i < l.list.length) { const x = l.list[l.i++]; if (!taken.has(family(x.id))) { c = x; break; } }
    if (!c) { lanes.shift(); continue; }
    l.credit -= lanes.reduce((s, x) => s + x.w, 0); taken.add(family(c.id)); out.push(c);
  }
  return out;
}

/** Weave new cards between due ones and avoid runs of the same kind. */
export function weave(due, fresh) {
  const all = []; const step = fresh.length ? Math.max(1, Math.round(due.length / fresh.length)) : 0;
  let i = 0, j = 0;
  while (i < due.length || j < fresh.length) { for (let k = 0; k < step && i < due.length; k++) all.push(due[i++]); if (j < fresh.length) all.push(fresh[j++]); else while (i < due.length) all.push(due[i++]); }
  for (let k = 1; k < all.length; k++) if (all[k].kind === all[k - 1].kind || family(all[k].id) === family(all[k - 1].id)) {
    const m = all.findIndex((c, q) => q > k && q < k + 9 && c.kind !== all[k - 1].kind && family(c.id) !== family(all[k - 1].id));
    if (m > 0) all.splice(k, 0, all.splice(m, 1)[0]);
  }
  return all.map(c => c.id);
}

/** Seconds per card, from the last two weeks, for time estimates. */
export function pace() {
  let n = 0, t = 0; const from = Date.now() - 14 * DAY;
  for (const [day, v] of S.history()) if (Date.parse(day) >= from) { n += v.n || 0; t += v.t || 0; }
  return n >= 20 ? Math.min(60, Math.max(5, t / n)) : 16;
}
export const minutes = n => Math.max(1, Math.round(n * pace() / 60));

/** How well a set of terms is known: share firm, share in progress, and mean recall now. */
export function mastery(terms) {
  let firm = 0, some = 0, due = 0; const now = Date.now();
  for (const t of terms) {
    const m = S.card(t.id + '~n');
    if (!m) continue;
    some++; const k = S.status(m); if (k === 'firm' || k === 'known') firm++; if (S.isDue(m, now)) due++;
  }
  return { total: terms.length, some, firm, due };
}
export const termsIn = dom => DATA.lists.terms.filter(t => t.dom === dom);

/* ---------- one whiteboard question a day ---------- */
const AGAIN = [3, 10, 30, 90], KINDS_OF_TALK = ['explain', 'state', 'defend', 'derive'];
/** When a question that was talked through should be told again: study day number, or 0. */
export const talkAgain = days => days.length ? days[days.length - 1] + AGAIN[Math.min(days.length, AGAIN.length) - 1] : 0;
/** Today's question: one whose time has come again, or the reader's own newest, or one never told. `done`: the one told today. */
export function talkToday(now = Date.now()) {
  const day = dayNumber(now), p = S.prefs(), all = [...S.ownTalks(), ...DATA.lists.prompts].map(q => ({ q, days: S.talkDays(q.id) })), done = all.find(x => x.days.includes(day));
  const due = all.filter(x => x.days.length && !x.days.includes(day) && talkAgain(x.days) <= day).sort((a, b) => talkAgain(a.days) - talkAgain(b.days))[0];
  const own = all.find(x => !x.days.length && x.q.id.startsWith('u-')), fresh = shuffleBy(all.filter(x => !x.days.length && (!p.doms.length || p.doms.includes(x.q.dom))), dayKey(now), x => x.q.id).sort((a, b) => (a.q.lvl || 1) - (b.q.lvl || 1));
  // Telling again and something new take turns, so that a reader who talks only now and then still meets new questions.
  const last = all.filter(x => x.days.length).sort((a, b) => b.days[b.days.length - 1] - a.days[a.days.length - 1])[0], kind = KINDS_OF_TALK[day % 4], other = own || fresh.find(x => x.q.kind === kind && x.q.lvl < 3) || fresh[0];
  return { ...((last?.days.length > 1 ? other || due : due || other) || all[0]), done: done?.q || null };
}

/** Today's pick from a list: the same all day, different every day. */
export function pickOfDay(list, salt, key) { return list.length ? list[Math.floor(hash(key + salt) * list.length)] : null; }

export const usePlan = (only) => { const v = S.rev.v; return useMemo(() => plan(only), [v, JSON.stringify(only || 0), Math.floor(Date.now() / 6e5)]); };
