// core.js — rendering and text helpers shared by every view.
const P = window.htmPreact;
export const { h, html, render, useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, useReducer } = P;

export const cx = (...a) => a.filter(Boolean).join(' ');
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* A tiny observable value, and the hook that re-renders on change. */
export function signal(v) {
  const subs = new Set();
  return {
    get v() { return v; },
    set v(x) { v = x; for (const f of [...subs]) f(); },
    sub(f) { subs.add(f); return () => subs.delete(f); },
  };
}
export function useSignal(s) {
  const [, bump] = useReducer(x => x + 1, 0);
  useEffect(() => s.sub(bump), [s]);
  return s.v;
}

/** One window-level key listener that always sees the latest render (no gap in which a quick second key press is lost). */
export function useKeys(fn, capture = false) {
  const latest = useRef(fn); latest.current = fn;
  useLayoutEffect(() => { const f = e => latest.current(e); addEventListener('keydown', f, capture); return () => removeEventListener('keydown', f, capture); }, []);
}

/** Is this key press part of typing Chinese? Safari ends the composition before it sends the Enter, with key code 229. */
export const composing = e => e.isComposing || e.keyCode === 229;
/** True while a media query matches. */
export function useMedia(query) {
  const m = useMemo(() => matchMedia(query), [query]), [on, set] = useState(m.matches);
  useEffect(() => { const f = () => set(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, [m]);
  return on;
}

/* ---------- LaTeX and rich text ---------- */
const texCache = new Map();
export function texHTML(src, { display = false, quiet = false } = {}) {
  const key = (display ? 'D' : 'i') + (quiet ? 'q' : 'a') + src;
  let out = texCache.get(key);
  if (out === undefined) {
    try {
      out = window.katex.renderToString(String(src), { displayMode: display, throwOnError: true, strict: 'ignore', trust: false, maxSize: 20, maxExpand: 300, output: quiet ? 'html' : 'htmlAndMathml' });
    } catch { out = `<code class="badtex">${esc(src)}</code>`; }
    if (texCache.size > 6000) texCache.clear();
    texCache.set(key, out);
  }
  return out;
}
export const texOK = (src, display = false) => !texHTML(src, { quiet: true, display }).startsWith('<code class="badtex"');
/** A formula copied out of a paper: without its delimiters, labels and tags, and with the few commands KaTeX calls by another name. */
export function tidyTex(src) {
  let s = String(src).replace(/(^|[^\\])%.*$/gm, '$1').replace(/\\(?:label|tag\*?|eqref|ref|cite[a-z]*)\{[^{}]*\}|\\(?:nonumber|notag|allowdisplaybreaks|displaybreak)(?![a-zA-Z])/g, '').trim();
  s = s.replace(/^\$+|\$+$/g, '').replace(/^\\[[(]|\\[\])]\s*[.,;]?$/g, '').trim().replace(/\\(begin|end)\{(equation|displaymath|math|align|gather|multline|eqnarray|flalign)\*?\}(?:\{\d+\})?/g, (m, side, name) => ['equation', 'displaymath', 'math'].includes(name) ? '' : `\\${side}{${name === 'gather' || name === 'multline' ? 'gathered' : 'aligned'}}`);
  return s.replace(/\\mathbbm|\\mathds|\\mathbbold/g, '\\mathbb').replace(/\\mbox(?![a-z])/g, '\\text').replace(/\\bm(?![a-z])/g, '\\boldsymbol').replace(/\\(?:ensuremath|xspace|protect)(?![a-z])/g, '').trim().replace(/[.,;]$/, '').trim();
}
/** The command KaTeX does not know, if that is what is wrong. */
export function unknownCommand(src) { try { window.katex.renderToString(src, { displayMode: true, throwOnError: true, strict: 'ignore' }); return ''; } catch (e) { return /Undefined control sequence: (\\[a-zA-Z]+)/.exec(String(e.message))?.[1] || ''; } }

/** Split a string at `sep`, but never inside $…$. */
export const splitOutside = (s, sep) => { const out = ['']; let maths = false; for (const c of String(s)) { if (c === '$') maths = !maths; if (c === sep && !maths) out.push(''); else out[out.length - 1] += c; } return out; };
/** Cut into [kind, text]: 't' words, 'm' maths, 'b' a {{blank}} (whose answer may itself hold maths). */
function pieces(s) {
  const out = []; let i = 0, t = '';
  const flush = () => { if (t) out.push(['t', t]); t = ''; };
  while (i < s.length) {
    if (s.startsWith('\\$', i)) { t += '$'; i += 2; continue; }
    if (s[i] === '$') { const j = s.indexOf('$', i + 1); if (j > i) { flush(); out.push(['m', s.slice(i + 1, j)]); i = j + 1; continue; } }
    else if (s.startsWith('{{', i)) {
      let j = i + 2, maths = false; while (j < s.length && (maths || !s.startsWith('}}', j))) { if (s[j] === '$') maths = !maths; j++; }
      if (j < s.length) { flush(); out.push(['b', s.slice(i + 2, j)]); i = j + 2; continue; }
    }
    t += s[i++];
  }
  flush(); return out;
}
/** Letters in the longest word: the stylesheet makes a heading smaller when that word would not fit on a phone. */
export const longest = s => `--n:${Math.max(8, ...String(s ?? '').split(/[\s–-]+/).map(w => w.length))}`;
/** Cut the last word (with its formula, if it ends in one) off a text, so that a small button can stay beside it. */
export function lastWord(s) {
  const parts = pieces(String(s ?? '')), raw = ([k, v]) => k === 't' ? v : k === 'm' ? `$${v}$` : `{{${v}}}`, wide = ([k, v]) => k === 't' ? v.length : k === 'm' ? v.replace(/\\[a-zA-Z]+/g, 'x').length : v.split('|')[0].length; let tail = '', n = 0, i = parts.length;
  while (i-- > 0 && n <= 20) {
    const [k, v] = parts[i]; if (k !== 't') { tail = raw(parts[i]) + tail; n += wide(parts[i]); continue; }
    const w = tail ? v : v.trimEnd(), j = Math.max(w.lastIndexOf(' '), w.search(/[\u3400-\u9fff][^\u3400-\u9fff\s]*$/) - 1); if (j < 0) { tail = v + tail; n += v.length; continue; }
    n += v.length - j - 1; return n > 20 ? [String(s), ''] : [parts.slice(0, i).map(raw).join('') + v.slice(0, j + 1), v.slice(j + 1) + tail];
  }
  return n <= 20 ? ['', tail] : [String(s ?? ''), ''];                                                       // too much to keep on one line
}
/** Plain text with $…$ maths. {{answer|alternative}} is the tested collocation: blank = 'mark' | 'hide' | 'plain'. */
export function richHTML(s, blank = 'mark') {
  const parts = pieces(String(s ?? '')); let out = '';
  for (let i = 0; i < parts.length; i++) {
    const [k, v] = parts[i];
    if (k === 't') out += esc(v);
    else if (k === 'b') out += blank === 'hide' ? '<span class="gap" role="img" aria-label="空格"></span>' : blank === 'mark' ? `<mark>${richHTML(splitOutside(v, '|')[0], 'plain')}</mark>` : richHTML(splitOutside(v, '|')[0], 'plain');
    else {
      // What belongs to a formula is never parted from it at the end of a line: punctuation, a bracket, the “-th” of $k$-th.
      const after = parts[i + 1]?.[0] === 't' ? parts[i + 1] : null, tail = after ? /^(?:[-\u2010\u2011](?:[a-zA-Z]{1,14}|[\u3400-\u9fff]))?[,.;:!?)\]”’，。；：！？）、》]*/.exec(after[1])[0] : ''; if (tail) after[1] = after[1].slice(tail.length);
      const lead = /[(\[“（《]$/.exec(out)?.[0] || ''; if (lead) out = out.slice(0, -1);
      if (!tail && !lead) out += texHTML(v); else if (v.length < 46) out += `<span class="nb">${lead}${texHTML(v)}${esc(tail)}</span>`;
      else { const one = texHTML((lead && `\\text{${lead}}`) + v + (tail && `\\text{${tail}}`)); out += one.startsWith('<code') ? lead + texHTML(v) + esc(tail) : one; }      // too long for one line: the marks become part of the formula
    }
  }
  return out;
}
/** On a narrow screen, set a piece of maths that cannot break any smaller until it fits its paragraph. */
export function fitMaths(root) {
  if (innerWidth > 760) return;
  for (const m of root.querySelectorAll('.katex')) {
    if (m.closest('.fx,.scroll,.katex-display')) continue;
    const box = m.closest('p,li,dd,dt,div'); if (!box) continue;
    const css = getComputedStyle(box), room = box.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight); if (room < 60) continue;
    const kept = m.closest('.nb'); if (kept && kept.offsetWidth > room) kept.style.whiteSpace = 'normal';   // let it break first
    const wide = Math.max(0, ...[...m.querySelectorAll('.base')].map(b => b.offsetWidth)); if (wide > room) m.style.fontSize = Math.max(0.62, room / wide * 1.08).toFixed(3) + 'em';
  }
}
export const T = ({ src, display, quiet, as = 'span', ...p }) => h(as, { ...p, dangerouslySetInnerHTML: { __html: texHTML(src, { display, quiet }) } });
export const R = ({ t, blank, as = 'span', ...p }) => h(as, { ...p, dangerouslySetInnerHTML: { __html: richHTML(t, blank) } });
/** Text for a voice or a plain-text field: maths removed, blank filled in. */
export const plain = s => String(s ?? '').replace(/\{\{([^|}]+)[^}]*\}\}/g, '$1').replace(/\$([^$]*)\$/g, '$1');

/* ---------- comparing what was typed with what was expected ---------- */
const GREEK = { α: 'alpha', β: 'beta', γ: 'gamma', δ: 'delta', ε: 'epsilon', ϵ: 'epsilon', ζ: 'zeta', η: 'eta', θ: 'theta', κ: 'kappa', λ: 'lambda', μ: 'mu', ν: 'nu', ξ: 'xi', π: 'pi', ρ: 'rho', σ: 'sigma', τ: 'tau', φ: 'phi', ϕ: 'phi', χ: 'chi', ψ: 'psi', ω: 'omega', 'Λ': 'lambda', 'Σ': 'sigma', 'Ω': 'omega', 'Θ': 'theta' };
export const fold = s => String(s ?? '').replace(/[α-ωϵϕΛΣΩΘ]/g, c => GREEK[c] || c).normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[łŁ]/g, 'l').replace(/[øØ]/g, 'o').replace(/[’‘ʼ]/g, "'").toLowerCase();
const words = s => fold(s).replace(/var(?=epsilon|phi|theta|rho|sigma|kappa|pi)/g, '').replace(/(\w)is(?=(?:e|ed|es|er|ing|ations?)\b)/g, '$1iz').replace(/[\u2010-\u2015\u2212-]/g, ' ').replace(/[^a-z0-9' ]+/g, ' ').replace(/'s\b/g, 's').replace(/'/g, '').split(/\s+/).filter(Boolean);
const ARTICLE = new Set(['a', 'an', 'the']);

export function editDistance(a, b, max = 9) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2 = [], prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], prev2[j - 2] + 1);
    }
    prev2 = prev; prev = cur;
  }
  return prev[b.length];
}

/* The words the app teaches with. A typed word that is one of them, but not the expected one, is another word and never a slip. */
let vocabulary = () => new Set();
export function setVocabulary(texts) { let v = null; vocabulary = () => v ||= new Set(`a an the of on in to for from by with at as about over under up out into onto upon off between among through via per within without against than and or nor not no if is are was were be been has have had it its this that these those which all any each every some both either neither there exist exists do does`.split(' ').concat(texts().flatMap(words))); }

/** Is it the same phrase with a word or two mistyped? */
function slip(got, want, strict) {
  if (got.length !== want.length) return false; let wrong = 0; const s = (a, b) => a === b + 's' || a === b + 'es';
  for (let i = 0; i < want.length; i++) if (got[i] !== want[i]) {
    const n = want[i].length, slack = n < 4 ? 0 : n < 8 ? 1 : 2;
    if (++wrong > 2 || !slack || vocabulary().has(got[i]) || (strict && (s(got[i], want[i]) || s(want[i], got[i]))) || editDistance(want[i], got[i], slack) > slack) return false;
  }
  return true;
}
/** 'exact' | 'close' (a slip of spelling) | 'no', against any accepted answer. With `articles` every little word counts, and so does a final s. */
export function judge(input, answers, { articles = false } = {}) {
  const split = s => { const w = words(s), v = articles ? w : w.filter(x => !ARTICLE.has(x)); return v.length ? v : w; };
  const got = split(input), g = got.join(' '); let best = { verdict: 'no', answer: answers[0] };
  if (!g) return best;
  for (const a of answers) {
    const want = split(a), w = want.join(' ');
    if (w === g || w.replace(/ /g, '') === g.replace(/ /g, '')) return { verdict: 'exact', answer: a };
    if (!articles && w.replace(/s$/, '') === g.replace(/s$/, '')) best = { verdict: 'exact', answer: a };
    else if (best.verdict === 'no' && slip(got, want, articles)) best = { verdict: 'close', answer: a };
  }
  return best;
}

/** The name of a thing: any accepted name; else a neighbour that is broader, narrower or another part of speech, with what makes the difference. */
export function judgeName(input, t) {
  const v = judge(input, [t.en, ...t.aka]), near = v.verdict === 'exact' ? null : (t.near || []).find(([n]) => judge(input, n.split('|')).verdict === 'exact'); return near ? { ...v, verdict: 'near', how: near[1] } : v;
}

/* ---------- searching ---------- */
/** What remains of a name when case, accents, spaces, dashes, apostrophes and brackets are ignored. */
export const squash = s => fold(s).replace(/ℓ/g, 'l').replace(/[\s'`´".,;:!?()[\]{}（）“”《》·•、，。／/\u2010-\u2015\u2212_-]+/g, '');
let zhNames = [], zhWords = [];
/** Chinese spellings of names (柯西 -> cauchy), and other Chinese words for what the glossary calls something else (学习率 -> 步长). */
export const setNames = (names, wordsFor) => { zhNames = names.sort((a, b) => b[0].length - a[0].length); zhWords = wordsFor; };
const latin = '[\\s\\u2010-\\u2015-]+', dash = new RegExp(latin), ENDING = /(?:i[sz]ations?|i[sz]e[ds]?|i[sz]ing|edness|ness|it(?:y|ies)|ly|[ea]nces?|[ea]nts?|ions?|ing|ed|es|al|ic|s)$/, HEAD = /(?:分布|函数|估计|定理|不等式|条件|方程|矩阵|变换|问题|方法|算法|模型|过程|空间|性)$/;
const stem = w => { const r = /^[a-z]{6,}$/.test(w) ? w.replace(ENDING, '') : /^[\u3400-\u9fff]{3,}$/.test(w) ? w.replace(HEAD, '') : w; return r.length > (/[a-z]/.test(r) ? 3 : 1) ? r : w; };
/* Every text of the library is prepared for searching once. */
const prepared = new Map();
function prepare(s) { let v = prepared.get(s); if (!v) { if (prepared.size > 30000) prepared.clear(); prepared.set(s, v = { key: squash(s), words: fold(s).split(dash).map(squash).filter(Boolean) }); } return v; }
/** Words that name no thing by themselves: a smooth function is looked up as smooth. */
const GENERIC = new Set('a an the of in on at to for by with from and or is are as its function functions matrix matrices method methods algorithm algorithms theorem lemma inequality distribution problem definition formula equation'.split(' '));
/** Turns a query into a test: 0 the very name · .8 its first word · 1 it begins so · 1.8 a whole word of it · 2 a word begins so · 3 contained · 4 every part is there · 5 every part but for its ending · 6 most parts · 9 no match. */
export function seeker(query, few) {
  const f = squash(query); if (!f) return () => 9; const tail = squash(/的([\u3400-\u9fff]{1,6})$/.exec(query.trim())?.[1]);      // 矩阵的迹 is looked up as 迹
  let other = fold(query); for (const [from, to] of zhWords) other = other.split(from).join(to);
  const singular = x => /[a-z]s$/.test(x) && x.length > 4 ? [x, x.slice(0, -1)] : [x], forms = [...new Set([f, squash(other)].flatMap(singular))];
  let spread = other; for (const [zh, en] of zhNames) if (spread.includes(zh)) spread = spread.split(zh).join(` ${en} `);
  const every = [...new Set(spread.replace(/([\u3400-\u9fff])(?=[a-z0-9])/g, '$1 ').replace(/([a-z0-9])(?=[\u3400-\u9fff])/g, '$1 ').split(dash).map(squash).filter(Boolean))], telling = every.filter(p => !GENERIC.has(p)), parts = telling.length ? telling : every, core = telling.length && telling.length < every.length ? telling.join('') : null;
  return (...texts) => {
    const all = texts.filter(Boolean).map(prepare); let best = 9;
    for (const x of forms) for (const { key, words: ws } of all) {
      if (key === x || key === x + 's') return 0;
      const n = key.startsWith(x) && (!few || ws.length < 4 || ws[0].startsWith(x)) ? ws[0] === x ? .8 : 1 : ws.includes(x) ? 1.8 : ws.some(w => w.startsWith(x)) ? 2 : key.includes(x) ? 3 : 9; if (n < best) best = n;
    }
    if (core) for (const { key } of all) if (key === core) best = Math.min(best, .9); else if (key.startsWith(core)) best = Math.min(best, 2.45);
    if (best < 9) return best;
    const whole = all.map(a => a.key).join(' '), in_ = x => /^[a-z]$/.test(x) ? all.some(a => a.words.includes(x)) : whole.includes(x), full = parts.filter(p => singular(p).some(in_)).length;      // a single letter counts only as a word
    if (full === parts.length) return 4;
    if (tail && all.some(a => a.key === tail)) return 5;
    const near = parts.filter(p => in_(stem(p))).length; return near === parts.length ? 5 : near > 1 && near >= parts.length * 2 / 3 ? 6 : 9;
  };
}
const GLYPH = Object.fromEntries('∇nabla ∂partial ∫int ∑sum ∏prod ≤le ≥ge ≪ll ≫gg ∞infty ∈in ∉notin ⊂subset ⊆subseteq ∪cup ∩cap ⊗otimes ⊕oplus ⊙odot ∀forall ∃exists →to ↦mapsto ⇒implies ⇔iff ≈approx ≡equiv ∼sim ∝propto ⪰succeq ⪯preceq ⟂perp ⊥perp √sqrt ±pm ×times ∘circ ∅varnothing ≠ne ∧wedge ∨vee ⌊lfloor ⌈lceil ⟨langle †dagger ⊤top ∥Vert ‖Vert ∣mid ℓell αalpha βbeta γgamma δdelta εepsilon ϵepsilon ζzeta ηeta θtheta κkappa λlambda μmu νnu ξxi πpi ρrho σsigma τtau φphi χchi ψpsi ωomega ΓGamma ΔDelta ΘTheta ΛLambda ΠPi ΣSigma ΦPhi ΨPsi ΩOmega ⟩rangle ⌋rfloor ⌉rceil ¬neg ·cdot ⋅cdot …ldots ℝmathbb{R} ℕmathbb{N} ℤmathbb{Z} ℚmathbb{Q} ℂmathbb{C} 𝔼mathbb{E} ℙmathbb{P}'.split(' ').map(x => { const [c] = x; return [c, '\\' + x.slice(c.length)]; }));
const RAISED = Object.fromEntries([...'⁰0¹1²2³3⁴4⁵5⁶6⁷7⁸8⁹9⁻-⁺+ⁿnᵖpᵈdᵏkⁱi'].join('').match(/../gu).map(x => [...x])), LOWERED = Object.fromEntries('₀0₁1₂2₃3₄4₅5₆6₇7₈8₉9₋-₊+ₙnᵢiⱼjₖkₚpₜt'.match(/../gu).map(x => [...x]));
/** Signs typed as such, and the arrows of a keyboard, as LaTeX: ‖x‖₂, ∇²f, ⇒, =>. */
const asTex = q => q.replace(/ᵀ/g, '^\\top ').replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺ⁿᵖᵈᵏⁱ]+/gu, s => `^{${[...s].map(c => RAISED[c]).join('')}}`).replace(/[₀-₉₋₊ₙᵢⱼₖₚₜ]+/gu, s => `_{${[...s].map(c => LOWERED[c]).join('')}}`)
  .replace(/<=>/g, '\\iff ').replace(/=>/g, '\\implies ').replace(/->/g, '\\to ').replace(/<=/g, '\\le ').replace(/>=/g, '\\ge ').replace(/!=/g, '\\ne ').replace(/[^\x00-\x7f]/gu, c => GLYPH[c] ? GLYPH[c] + ' ' : c);
const ALIAS = { leq: 'le', geq: 'ge', neq: 'ne', varepsilon: 'epsilon', varphi: 'phi', vartheta: 'theta', lVert: '‖', rVert: '‖', Vert: '‖', lvert: '|', rvert: '|', vert: '|', mid: '|', parallel: '‖', rightarrow: 'to', longrightarrow: 'to', land: 'wedge', lor: 'vee', lnot: 'neg', emptyset: 'varnothing', dots: 'ldots', cdots: 'ldots', bm: 'mathbf', boldsymbol: 'mathbf', mathds: 'mathbb', dagger: 'dagger', langle: '<', rangle: '>', lt: '<', gt: '>', ast: '*', star: '*', widetilde: 'tilde', widehat: 'hat', overline: 'bar', implies: 'Rightarrow', Longrightarrow: 'Rightarrow', iff: 'Leftrightarrow', Longleftrightarrow: 'Leftrightarrow' };
/** LaTeX brought to one form, however it was typed: \\leq is \\le, \\left( is (, \\| is \\lVert; spaces and braces do not count. */
export const texForm = src => String(src).replace(/\\(?:mathbb|mathbf|mathds|mathbbm|boldsymbol|bm)\s*(?:\{\s*1\s*\}|1)/g, '𝟙').replace(/\^\s*(?:T|\{\s*T\s*\})/g, '^\\top ').replace(/\$+|\\begin\{[^}]*\}|\\end\{[^}]*\}/g, '').replace(/\\(?:left|right|[bB]igg?[lrm]?|displaystyle|operatorname\*?|mathrm|text|limits|nolimits|quad|qquad)(?![a-zA-Z])/g, '').replace(/\\\|/g, '‖').replace(/\\[,;:!> ]/g, '')
  .replace(/\\([a-zA-Z]+)/g, (m, w) => ALIAS[w]?.length === 1 ? ALIAS[w] : `\\${ALIAS[w] || w};`).replace(/[\s{}~]/g, '').replace(/\|\|/g, '‖').replace(/\\[tdc]frac;/g, '\\frac;').replace(/\\arg;?\\?(max|min);/g, 'arg$1').replace(/\\(min|max|log|ln|exp|sup|inf|det|dim|ker|lim|limsup|liminf|gcd|sin|cos|tan);/g, '$1;').replace(/(min|max|log|ln|exp|sup|inf|det|dim|ker|lim|gcd|sin|cos|tan);(?=[([])/g, '$1').replace(/\\mathcal;O(?=\()/g, 'O');
/** What to look for in the LaTeX of the library when somebody pastes a symbol or types a formula; null for ordinary words. */
const texKey = q => { const t = q.trim(); if (/[\u3400-\u9fff]/.test(t)) return null; const g = asTex(t); return /\\[a-zA-Z|]|\$|[_^|]|^[A-Za-z]+\s?[[(]|^\[.*\]$/.test(g) ? texForm(g) || null : null; };

/** Ranks an entry for the words typed: its names first, then the words that merely lead there. A few Latin letters are an abbreviation, not letters inside other words; written with dots (cf., i.i.d.) it must be written so there. `whole`: only whole names and whole words. */
export function ranker(q, whole) {
  const few = /^[A-Za-z]{2,4}$/.test(q.replace(/[.\s]/g, '')), seek = seeker(q, few), dots = few && q.includes('.'), bare = s => s.toLowerCase().replace(/\s|\.$/g, ''), fits = n => whole ? n !== 1 && n <= 1.8 : n <= (few ? 2.5 : 8);
  return (names, find = []) => { if (dots) return [...names, ...find].some(s => s?.includes('.') && bare(s) === bare(q.trim())) ? 0 : 9; const n = Math.min(seek(...names), find.length ? seek(...find) + 1.5 : 9); return fits(n) ? n : 9; };
}
/** The operation in a notation, as in det(A), \log x or \operatorname{rank}(A); null for everything that is only layout. */
const LAYOUT = new Set('frac dfrac tfrac cfrac binom sqrt sum prod int iint iiint oint bigcup bigcap left right big Big bigg Bigg mathbb mathcal mathbf mathrm mathfrak mathsf mathscr boldsymbol bm text begin end hat bar tilde vec dot ddot overline underline widehat widetilde partial nabla ell infty'.split(' '));
function headOf(q) {
  const t = q.replace(/^\\(?:operatorname\*?|mathrm|text)\s*\{\s*([A-Za-z]+)\s*\}/, '\\$1'), m = /^\\?([A-Za-z]{2,})(?=\s?[([]|[_^])/.exec(t) || /^\\([A-Za-z]{2,})/.exec(t);
  if (m) return LAYOUT.has(m[1]) ? null : m[1]; return /^[A-Za-z]\s*_\s*\{?\s*(?:\\(?:mathrm|text|operatorname)\s*\{?\s*)?([A-Za-z]{2,})/.exec(q)?.[1] || null;      // D_{KL}, d_{TV}
}
const letters = 'alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|chi|psi|omega', LETTER = new RegExp(`^(?:var)?(?:${letters})$`, 'i');
/** A notation without its scripts, and without its letters too: then P≪Q is μ≪ν, W_1(P,Q) is W_p(μ,ν) and ∇g(x) is ∇f(x). What stands before a bracket keeps its name, a norm its index, ∇² its two. */
const bald = f => f.replace(new RegExp(`(?<!‖)(?<!\\\\nabla;)[\\^_](?:\\\\(?:${letters}|infty|top);|[A-Za-z0-9*])`, 'gi'), ''), NAMED = new Set('kl tv js tr gp sg id op'.split(' '));
const bones = f => loose(bald(f.replace(/\\Delta;/g, '\\laplace;').replace(/(?<![A-Za-z\\])e\^/g, 'ｅ^'))).replace(/‖([\^_])(\\[a-z]+;|[^\\])/g, (m, a, x) => '‖' + (a + x).replace(/./g, c => String.fromCharCode(c.charCodeAt(0) + 0xfee0))).replace(/(\\(?:nabla|partial|laplace);(?:\^2)?)[a-z](?![a-z])/g, '$1•')
  .replace(new RegExp(`\\\\(?:${letters}|ell|infty);(?!\\()|\\d+(?:\\.\\d+)?`, 'g'), '•').replace(/(?<![a-z\\])([a-z]{1,2})(?![a-z;(])/g, w => NAMED.has(w) ? w : '•'.repeat(w.length));
/** The ways to look for what was typed, best first; the first that finds anything is the answer. Each ranks an entry by its names, the words that lead there and its notation, from 0, the very name, to 9, not at all. */
export function ways(query) {
  const q = query.trim().replace(/\barg\s+(max|min)\b/gi, 'arg$1').replace(/^(?:\\?Pr|P)\s*(?=[([])/, '\\mathbb{P}').replace(/^O_\{?\s*(?:\\mathbb\s*\{?)?\s*[pP]\s*\}*\s*(?=\()/, 'O_{\\mathbb{P}}'), out = []; if (!q) return out;
  const key = texKey(q), found = headOf(q), letter = found && LETTER.test(found), head = letter ? null : found, nota = (...keys) => (names, find, tex) => Math.min(...keys.map(k => texNear(k, tex, find))), frame = key ? bones(key) : '', built = /[^•]/.test(frame) && frame.length > 2 && !/^\\(?:sum|prod|int|frac|sqrt);/.test(frame) ? frame : '';
  /** The same notation in other letters, if it is what the entry is about: alone, or defined there. */
  const like = tex => { if (!built || !tex) return 9; const f = bonesOf(tex); return f === built ? 2.02 : f.startsWith(built) && /^:?=/.test(f.slice(built.length)) ? 2.1 : 9; };
  // Words with a formula among them: $\mu$-强凸, \ell_2 norm. Short formulas are part of the name, longer ones are left out.
  const spelt = t => t.replace(/\\([A-Za-z]+)/g, (m, w) => w === 'ell' ? 'ℓ' : Object.keys(GLYPH).find(c => GLYPH[c] === '\\' + w && LETTER.test(w)) || ' ').replace(/[\\_^{}]/g, ''), said = q.replace(/\$([^$]*)\$/g, (m, t) => /^\s*(?:[A-Za-z]|\\[A-Za-z]+)(?:[_^]\{?\w{1,2}\}?)?\s*$/.test(t) ? spelt(t).trim() : ' ').replace(/\\[A-Za-z]+[_^]?\{?\w?\}?/g, spelt).trim();
  const wordy = /[\u3400-\u9fff]/.test(said) || (!head && /(?:^|[\s-])\p{L}{3,}(?:[\s-]|$)/u.test(said.replace(/(?<!\p{L})(?:log|exp|sin|cos|max|min|sup|inf|det|dim|ker|lim|arg)(?!\p{L})/gu, ''))), names = ranker(wordy ? said : head || q), bare = !key && q.length > 1 && /[^A-Za-z\s]/.test(q) ? texForm(q) : '', words = { words: true, of: (n, find, tex) => { const r = names(n, find); return r < 9 ? r : bare && tex && formOf(tex).includes(bare) ? 5 : 9; } };
  if (wordy) { out.push(words); const rest = said.replace(/(?<![\p{L}\p{N}])[A-Zmα-ω](?![\p{L}\p{N}])-?/gu, ' ').trim(); if (rest && rest !== said) { const r = ranker(rest); out.push({ words: true, of: (n, find) => r(n, find) }); } }      // λ-Lipschitz leads to Lipschitz
  if (/^O_\\mathbb;P\(/.test(key || '')) out.push({ of: nota(key, 'O_\\mathbb;P(') });
  else if (/^O\(/.test(key || '')) out.push({ of: (n, find, tex) => Math.min(texNear(key, tex, find), tex && formOf(tex).includes('O(') ? texNear('O(', tex) + .3 : 9) });
  // An operation goes by its name, whatever it is applied to: det(A) leads to the determinant.
  else if (head) { const named = ranker(head, true), whole = nota(key || q), signs = nota(texForm('\\' + head), head + '('); out.push({ of: (n, find, tex) => { const r = named(n, find); return Math.min(r === .8 ? 2.5 : r === 1.8 ? 2.6 : r, whole(n, find, tex), like(tex), signs(n, [], tex) + 1); } }); }
  else if (key) out.push({ of: (n, find, tex) => Math.min(texNear(key, tex, find), like(tex)) });
  if (key && /\(/.test(key)) out.push({ of: (n, find, tex) => texNear(bald(key), tex, [], src => bald(formOf(src))) });      // Q(s,a) leads to Q^π(s,a), W_2(μ,ν) to W_p(μ,ν)
  const sign = letter ? texForm('\\' + found) : /^\\mathbb\{P\}/.test(q) ? texForm('\\mathbb{P}') : /^(?:\\[a-z]+;)?[A-Za-z](?=[([])/.exec(key ? bald(key) : '')?.[0] || ''; if (sign) out.push({ of: nota(sign + '(') });      // V(s') leads to V(s)
  if (built && built.length < 13) out.push({ of: (n, find, tex) => { const i = tex ? bonesOf(tex).indexOf(built) : -1; return i < 0 ? 9 : 2 + Math.min(.9, i * .02); } });
  if (!wordy && (!key || head)) out.push(words);
  if (/^[A-Za-z]{3,}$/.test(q)) out.push({ of: nota(texForm('\\' + q)) });
  return out;
}
const frames = new Map(), bonesOf = src => { let f = frames.get(src); if (f === undefined) { if (frames.size > 8000) frames.clear(); frames.set(src, f = bones(formOf(src))); } return f; };
const forms = new Map(), formOf = src => { let f = forms.get(src); if (f === undefined) { if (forms.size > 8000) forms.clear(); forms.set(src, f = texForm(src)); } return f; };
const loose = f => f.replace(/\\math(?:bb|cal|bf|rm|sf|frak|scr);/g, '').replace(/\[/g, '(').replace(/\]/g, ')').toLowerCase();
/** How near a formula of the library is to what is looked for: 0 a name of its own (`also`) · from 2, it begins so and hardly goes on, towards 3 · from 3, the same if fonts and capitals do not count · 9 it is not in there. */
function texNear(key, src, also = [], form = formOf) {
  const want = loose(key); if (also.some(w => loose(formOf(w)) === want)) return 0; if (!src) return 9;
  let f = form(src), i = f.indexOf(key), n = key.length, far = 0; if (i < 0) { f = loose(f); i = want ? f.indexOf(want) : -1; n = want.length; far = 1; } if (i < 0) return 9;
  const rest = f.slice(i + n); return 2 + far + Math.min(.95, i * .03 + (/^[\^_]/.test(rest) ? .2 : 0) + (i === 0 && /^(?::?=|$)/.test(rest) ? 0 : .1) + rest.length * .003);
}

/** The build of a formula, however it was spelt: the same text means the same formula. Fonts, sizes and spaces do not count; grouping, scripts and the bars of a norm do. null if it cannot be set. */
export function texShape(src) {
  const OTHER = { 'ϵ': 'ε', 'ϕ': 'φ', 'ϑ': 'θ', '⟹': '⇒', '⟺': '⇔', '⟶': '→', '⋯': '…', '∣': '|', '⋆': '*', '∗': '*', '⊤': 'T', '⊺': 'T', '−': '-', '⩽': '≤', '⩾': '≥', '≦': '≤', '≧': '≥', '≼': '⪯', '≽': '⪰', '‾': 'ˉ' };
  const plain = s => s.replace(/[\s\u2061-\u2064\u200b\u00a0]/g, ''), limits = /^(?:[∑∏∐∫∬∭∮⋃⋂⋁⋀⨁⨂⨀⨄⨆]|[a-zA-Z]{2,})$/;
  // A script is written behind what it belongs to, so that (x)^2 is the same whether the power hangs on the last bracket or on the whole.
  const flat = n => {
    if (n.nodeType === 3) return n.data; const k = (n.localName || '').toLowerCase(), parts = () => [...n.childNodes].map(flat); if (/^(?:annotation|mspace|mphantom)$/.test(k)) return '';
    if (/^m(?:sup|sub|subsup|under|over|underover)$/.test(k)) { const [base, ...rest] = parts(); if (/^m(?:under|over)/.test(k) && !limits.test(plain(base))) return `${k}⟦${[base, ...rest].join(';')}⟧`; const marks = /sub|under/.test(k) ? ['_', '^'] : ['^']; return base + rest.map((x, i) => `${marks[i]}⟦${x}⟧`).join(''); }
    return /^(?:mfrac|msqrt|mroot|mtable|mtr|mtd)$/.test(k) ? `${k}⟦${parts().join(';')}⟧` : parts().join('');
  };
  try {
    const box = document.createElement('div'); box.innerHTML = window.katex.renderToString(tidyTex(src).replace(/\|\|/g, '\\|').replace(/\\not\s*\\in(?![a-zA-Z])/g, '\\notin').replace(/\\not\s*=/g, '\\ne '), { output: 'mathml', displayMode: true, throwOnError: true, strict: 'ignore' });
    return plain(flat(box.querySelector('math'))).replace(/./gu, c => OTHER[c] || c).replace(/[.,;]+$/, '') || null;
  } catch { return null; }
}

/* Speech-to-text writes maths the way it sounds: "p of X" / "pea of ex", "sum" / "some". Fold the usual homophones. */
const SOUND = {};
const same = (to, ...from) => { for (const f of from) SOUND[f] = to; };
same('phi', 'fi', 'fee', 'fie', 'fy', 'five'); same('psi', 'sigh', 'sai', 'side', 'cy'); same('chi', 'kai', 'kite', 'ky', 'key'); same('xi', 'ksi', 'zai', 'sci', 'zi');
same('rho', 'row', 'roe', 'ro'); same('nu', 'new', 'knew', 'gnu'); same('mu', 'mew', 'moo', 'mule'); same('tau', 'tao', 'tow', 'towel', 'tall'); same('eta', 'ada', 'etta', 'ita'); same('pi', 'pie');
same('theta', 'data', 'fader', 'feta', 'thita'); same('beta', 'bita', 'better'); same('epsilon', 'upsilon', 'absolon'); same('lambda', 'lamda', 'lamb');
same('p', 'pea', 'pee'); same('q', 'queue', 'cue', 'que'); same('x', 'ex', 'eggs', 'axe'); same('y', 'why', 'wye'); same('z', 'zee', 'zed'); same('t', 'tea', 'tee'); same('b', 'be', 'bee'); same('c', 'see', 'sea'); same('d', 'dee');
same('g', 'gee'); same('j', 'jay'); same('k', 'kay', 'okay', 'ok', 'cay'); same('l', 'ell', 'el', 'elle'); same('m', 'em'); same('n', 'en', 'and'); same('r', 'are', 'our'); same('s', 'ess'); same('u', 'you'); same('v', 'vee', 'we'); same('i', 'eye', 'aye'); same('o', 'oh', 'owe'); same('f', 'ef', 'eff');
same('sum', 'some'); same('sup', 'soup', 'supp', 'supremum'); same('inf', 'imf', 'infimum'); same('over', 'overt'); same('log', 'lock', 'logged'); same('exp', 'exponential', 'xp', 'expo'); same('hat', 'had', 'hut'); same('star', 'start'); same('bar', 'bare', 'bark');
same('one', '1', 'won'); same('two', '2', 'to', 'too'); same('three', '3'); same('four', '4', 'for'); same('zero', '0'); same('half', '05'); same('ten', '10'); same('squared', 'square', 'square'); same('norm', 'normal', 'gnome'); same('gradient', 'grad', 'gradients'); same('expectation', 'expected'); same('equals', 'equal'); same('greater', 'grater'); same('least', 'lease'); same('transpose', 'transposed');
const soundKey = w => SOUND[w] || w;
const FILLER = new Set(['um', 'uh', 'er', 'like', 'so', 'okay', 'well', 'the', 'a', 'an', 'is', 'sub']);

/** Align a transcript with the reference reading. Returns the reference words flagged heard / not heard, and the share heard. */
export function compareReading(said, reference) {
  const ref = String(reference).replace(/([\w'’])-(?=\w)/g, '$1 ').split(/\s+/).filter(Boolean).map(w => ({ w, k: soundKey(words(w).join('')) }));
  const got = words(said).map(soundKey);
  const n = ref.length, m = got.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = ref[i].k === got[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  let i = 0, j = 0;
  while (i < n && j < m) { if (ref[i].k === got[j]) { ref[i].hit = true; i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
  const core = ref.filter(r => r.k && !FILLER.has(r.k));
  return { words: ref.map(r => ({ w: r.w, hit: !!r.hit || FILLER.has(r.k) || !r.k })), share: core.length ? core.filter(r => r.hit).length / core.length : 0 };
}

/** Word-level diff of two short texts, for showing an edit: [{t, k: 'same'|'del'|'add'}]. $…$ stays one token. */
export function diffWords(a, b) {
  const cut = s => String(s ?? '').match(/\$[^$]*\$[.,;:)]*|\s+|[^\s$]+/g) || [];
  const A = cut(a), B = cut(b), n = A.length, m = B.length;
  if (n * m > 3e7) return [{ t: b, k: 'same' }];                    // some 13,000 characters on both sides
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = []; const push = (t, k) => { const z = out[out.length - 1]; if (z && z.k === k) z.t += t; else out.push({ t, k }); };
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) { push(A[i], 'same'); i++; j++; }
    else if (j >= m || (i < n && L[i + 1][j] >= L[i][j + 1])) { push(A[i], 'del'); i++; }
    else { push(B[j], 'add'); j++; }
  }
  // Join edits separated only by a space so that phrases read as one change.
  for (let k = 1; k < out.length - 1; k++) if (out[k].k === 'same' && !out[k].t.trim() && out[k - 1].k !== 'same' && out[k + 1].k !== 'same') { out[k - 1].t += out[k].t; out[k].k = 'skip'; }
  return out.filter(x => x.k !== 'skip');
}

/* ---------- dates: a study day starts at 04:00 local time ---------- */
export const DAY = 864e5;
const studyDay = ms => { const d = new Date(ms); if (d.getHours() < 4) d.setDate(d.getDate() - 1); d.setHours(4, 0, 0, 0); return d; };   // by the clock on the wall, so that a change to summer time shifts nothing
export const dayStart = (ms = Date.now()) => studyDay(ms).getTime();
export const dayKey = (ms = Date.now()) => { const d = studyDay(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
/** Number of a study day by the calendar on the wall: the same for two answers given on one day, wherever they are counted. */
export const dayNumber = (ms = Date.now()) => { const d = studyDay(ms); return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY); };
/** When study day number n begins here. */
export const dayFrom = n => { const d = new Date(n * DAY); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 4).getTime(); };
export const addDays = (ms, n) => { const d = new Date(ms); d.setDate(d.getDate() + n); return d.getTime(); };
export const daysBetween = (a, b) => Math.round((dayStart(b) - dayStart(a)) / DAY);
export const fmtInterval = days => days < 1 ? '10 分钟' : days < 31 ? `${Math.round(days)} 天` : days < 365 ? `${(days / 30.4).toFixed(days < 91 ? 1 : 0).replace(/\.0$/, '')} 个月` : `${(days / 365).toFixed(1).replace(/\.0$/, '')} 年`;
export const fmtDue = (due, now = Date.now()) => { const n = daysBetween(now, due); return n < 0 ? `过期 ${-n} 天` : n === 0 ? '今天' : n === 1 ? '明天' : `${fmtInterval(n)}后`; };

/** The same as part of a sentence. */
export const fmtReview = (due, now = Date.now()) => { const n = daysBetween(now, due); return n < 0 ? `该复习了，过期 ${-n} 天` : n === 0 ? '今天复习' : n === 1 ? '明天复习' : `${fmtInterval(n)}后复习`; };

/* Small deterministic hash: the same item gets the same shuffle everywhere. */
export const hash = s => { let x = 2166136261; for (let i = 0; i < s.length; i++) x = Math.imul(x ^ s.charCodeAt(i), 16777619); return (x >>> 0) / 4294967296; };
export const shuffleBy = (arr, salt, id = x => x) => [...arr].sort((a, b) => hash(salt + id(a)) - hash(salt + id(b)));
