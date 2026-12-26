// aloud.js — turns the inline maths of an example sentence into words for the voice.
// Curated readings (formulas, notation) are written by hand elsewhere; this only has to be good enough to listen to.
const NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const same = s => Object.fromEntries(s.split(' ').map(w => [w, w]));
const SYM = {
  ...same('alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega log ln exp sin cos tan tanh ell star max min sup inf lim limsup liminf arg'),
  varepsilon: 'epsilon', varphi: 'phi', vartheta: 'theta', varrho: 'rho', Gamma: 'gamma', Delta: 'delta', Theta: 'theta', Lambda: 'lambda', Xi: 'xi', Pi: 'pi', Sigma: 'sigma', Phi: 'phi', Psi: 'psi', Omega: 'omega', Upsilon: 'upsilon',
  infty: 'infinity', emptyset: 'the empty set', varnothing: 'the empty set', nabla: 'grad', partial: 'partial', det: 'the determinant of', ker: 'the kernel of', dim: 'the dimension of', Pr: 'the probability of', gcd: 'the greatest common divisor of', deg: 'the degree of',
  sum: 'the sum', prod: 'the product', int: 'the integral', oint: 'the contour integral', bigcup: 'the union', bigcap: 'the intersection', dots: 'through', ldots: 'through', cdots: 'through', vdots: 'and so on',
  argmin: 'the arg min', argmax: 'the arg max', top: 'transpose', perp: 'perp', dagger: 'dagger', ast: 'star', circ: 'composed with', prime: 'prime', forall: 'for all', exists: 'there exists', neg: 'not', land: 'and', lor: 'or', wedge: 'wedge', vee: 'or',
  aleph: 'aleph', hbar: 'h bar', triangle: 'the Laplacian of', square: '', blacksquare: '', checkmark: '',
};
const REL = {
  '=': 'equals', '<': 'less than', '>': 'greater than', '+': 'plus', '-': 'minus', '/': 'over', '*': 'star', '!': 'factorial', '\u2212': 'minus',
  le: 'less than or equal to', leq: 'less than or equal to', leqslant: 'less than or equal to', ge: 'greater than or equal to', geq: 'greater than or equal to', geqslant: 'greater than or equal to', lt: 'less than', gt: 'greater than', ne: 'not equal to', neq: 'not equal to',
  approx: 'approximately', sim: 'distributed as', simeq: 'asymptotically equal to', cong: 'isomorphic to', equiv: 'identically equal to', propto: 'proportional to', ll: 'much less than', gg: 'much greater than', lesssim: 'at most, up to constants,', gtrsim: 'at least, up to constants,', asymp: 'of the same order as',
  to: 'to', rightarrow: 'to', longrightarrow: 'to', gets: 'gets', leftarrow: 'gets', mapsto: 'maps to', longmapsto: 'maps to', Rightarrow: 'implies', implies: 'implies', Longrightarrow: 'implies', iff: 'if and only if', Leftrightarrow: 'if and only if', hookrightarrow: 'embeds in', rightharpoonup: 'converges weakly to', downarrow: 'decreases to', uparrow: 'increases to', nearrow: 'increases to', searrow: 'decreases to', rightsquigarrow: 'converges in distribution to',
  in: 'in', notin: 'not in', ni: 'contains', subset: 'a subset of', subseteq: 'a subset of', subsetneq: 'a proper subset of', supset: 'a superset of', supseteq: 'a superset of', cup: 'union', cap: 'intersect', setminus: 'minus', backslash: 'minus',
  times: 'times', cdot: 'times', pm: 'plus or minus', mp: 'minus or plus', div: 'divided by', oplus: 'direct sum', otimes: 'tensor', odot: 'Hadamard', bullet: 'dot', mid: 'given', vert: 'given', coloneqq: 'is defined as', triangleq: 'is defined as', models: 'models', vdash: 'proves',
  succeq: 'succeeds or equals', preceq: 'precedes or equals', succ: 'succeeds', prec: 'precedes', colon: '', parallel: 'parallel to', nmid: 'does not divide', ltimes: 'semidirect product', rtimes: 'semidirect product',
};
const NAMED = { KL: 'the K L divergence of', TV: 'the total variation of', tr: 'the trace of', Tr: 'the trace of', rank: 'the rank of', Var: 'the variance of', Cov: 'the covariance of', diag: 'diag of', softmax: 'softmax of', sign: 'the sign of', sgn: 'the sign of', supp: 'the support of', span: 'the span of', conv: 'the convex hull of', dom: 'the domain of', epi: 'the epigraph of', prox: 'prox of', vec: 'vec of', poly: 'poly', polylog: 'polylog', Lip: 'the Lipschitz constant of', im: 'the image of', range: 'the range of', cond: 'the condition number of', id: 'the identity', proj: 'the projection of', dist: 'the distance from', diam: 'the diameter of', div: 'the divergence of', div2: '', op: 'op', argmin: 'the arg min', argmax: 'the arg max', 'arg min': 'the arg min', 'arg max': 'the arg max', 'arg\\,min': 'the arg min', 'arg\\,max': 'the arg max', 'a.s.': 'almost surely', 'w.p.': 'with probability', iid: 'i i d', 'i.i.d.': 'i i d', 's.t.': 'subject to', d: 'd', 'KL}(': '' };
const FONT = new Set(['mathbf', 'boldsymbol', 'bm', 'mathsf', 'mathfrak', 'mathbb', 'mathcal', 'mathscr', 'mathit', 'mathrm', 'mathop', 'textbf', 'textit', 'pmb', 'mathtt']);
const AFTER = { hat: 'hat', widehat: 'hat', tilde: 'tilde', widetilde: 'tilde', bar: 'bar', overline: 'bar', vec: 'vector', dot: 'dot', ddot: 'double dot', underline: 'underlined', check: 'check', mathring: 'interior' };
const SKIP = new Set(['left', 'right', 'big', 'Big', 'bigg', 'Bigg', 'bigl', 'bigr', 'Bigl', 'Bigr', 'biggl', 'biggr', 'displaystyle', 'textstyle', 'quad', 'qquad', 'limits', 'nolimits', 'middle', 'bigm', 'Bigm', 'scriptstyle', 'nonumber']);

/** [0,1] and (0,\infty) are intervals when they stand alone or follow "in", "subset of", "to"; elsewhere (N(0,1), a pair) they are not. */
const END = String.raw`(-?(?:\d+(?:\.\d+)?|\\infty))`, endValue = s => s.includes('infty') ? (s[0] === '-' ? -Infinity : Infinity) : +s, endWord = s => (s[0] === '-' ? 'minus ' : '') + (s.includes('infty') ? 'infinity' : NUM[+s.replace('-', '')] || s.replace('-', ''));
const INTERVAL = new RegExp(String.raw`(^|\\in|\\subset|\\subseteq|\\to|\\colon|:)(\s*)[\[(]\s*${END}\s*,\s*${END}\s*[\])](?!\s*[\^_(])`, 'g');
const intervals = s => s.replace(INTERVAL, (m, before, gap, a, b) => endValue(a) < endValue(b) ? `${before} \\text{the interval from ${endWord(a)} to ${endWord(b)}}` : m);

export function texWords(src) {
  const t = intervals(String(src)).replace(/\\(text|textrm|mbox|operatorname\*?|mathrm)\{([^{}]*)\}/g, (m, c, x) => `\\${c}{${x.trim().replace(/\s+/g, '\\,')}}`).match(/\\[a-zA-Z]+|\\.|\d+(?:\.\d+)?|[^\s]/g) || []; let i = 0;
  const peek = () => { while (i < t.length && (t[i] === '\\,' || t[i] === '\\;' || t[i] === '\\!' || t[i] === '\\:' || t[i] === '\\ ' || t[i] === '~' || (t[i][0] === '\\' && SKIP.has(t[i].slice(1))))) i++; return t[i]; };
  const raw = () => { if (peek() !== '{') return t[i++] || ''; let d = 0, s = ''; do { const x = t[i++]; if (x === '{') d++; else if (x === '}') d--; if (d > 0 && !(x === '{' && d === 1)) s += /^\\,$/.test(x) ? ' ' : x; } while (d > 0 && i < t.length); return s; };
  const arg = () => { if (peek() === '{') { i++; const s = seq('}'); i++; return s; } return atom(true); };
  const isName = s => /^[a-zA-Z]$/.test(s) || /^(alpha|beta|gamma|delta|epsilon|zeta|eta|theta|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|phi|chi|psi|omega|ell)$/.test(s);
  function atom(bare) {
    const c = peek(); if (c === undefined) return ''; i++;
    let w = '', call = false, big = false;
    if (c === '{') { w = seq('}'); i++; }
    else if (c === '(' || c === '[') { const inner = seq(c === '(' ? ')' : ']', ')', ']'); i++; w = inner; }
    else if (c === '\\{') { w = seq('\\}'); i++; }
    else if (c === '|' || c === '\\lvert' || c === '\\|' || c === '\\lVert' || c === '\\Vert' || c === '\\lfloor' || c === '\\lceil' || c === '\\langle') {
      const end = { '|': '|', '\\lvert': '\\rvert', '\\|': '\\|', '\\lVert': '\\rVert', '\\Vert': '\\Vert', '\\lfloor': '\\rfloor', '\\lceil': '\\rceil', '\\langle': '\\rangle' }[c];
      const at = i, inner = seq(end); if (t[i] !== end) { i = at; return c === '\\|' || c === '\\Vert' ? 'and' : 'given'; } i++;
      w = { '|': 'the absolute value of ', '\\lvert': 'the absolute value of ', '\\lfloor': 'the floor of ', '\\lceil': 'the ceiling of ', '\\langle': 'the inner product of ' }[c]; w = (w || 'the norm of ') + (c === '\\langle' ? inner.replace(',', ' and') : inner);
      if (/^the norm/.test(w) && peek() === '_') { i++; const s = arg(); w = w.replace('the norm', `the ${{ 'two': 'two', 'one': 'one', infinity: 'infinity', F: 'Frobenius', op: 'operator', star: 'dual' }[s] || s} norm`); }
    }
    else if (/^\d/.test(c)) w = /^\d+$/.test(c) && +c <= 10 ? NUM[+c] : c;
    else if (c[0] === '\\' && /[a-zA-Z]/.test(c[1])) {
      const n = c.slice(1);
      if (n === 'frac' || n === 'tfrac' || n === 'dfrac') { const a = arg(), b = arg(); w = a === 'one' && b === 'two' ? 'one half' : a === 'one' && b === 'four' ? 'one quarter' : `${a} over ${b}`; }
      else if (n === 'sqrt') { if (peek() === '[') { i++; seq(']'); i++; } w = 'the square root of ' + arg(); }
      else if (n === 'binom') { const a = arg(); w = `${a} choose ${arg()}`; }
      else if (AFTER[n]) { w = arg() + ' ' + AFTER[n]; call = true; }
      else if (n === 'operatorname' || n === 'text' || n === 'textrm' || n === 'mbox') { if (t[i] === '*') i++; const s = raw().trim(); w = NAMED[s] ?? s; big = / of$/.test(w); }
      else if (FONT.has(n)) { const s = raw().replace(/^\\/, ''); if (n === 'mathbb' && s === 'E') { w = 'the expectation'; big = true; } else if (n === 'mathbb' && s === 'P') { w = 'the probability'; big = true; } else if (n === 'mathrm' || n === 'mathsf') { w = NAMED[s] ?? s; big = / of$/.test(w); call = s === 'd' ? false : !big; } else { w = SYM[s] ?? s.replace(/\\([a-zA-Z]+)/g, (_, x) => SYM[x] || ''); if (n === 'mathcal' || n === 'mathscr') w = 'script ' + w; if (n === 'mathbf' && s === '1') w = 'the indicator of'; call = true; } }
      else if (n === 'xrightarrow' || n === 'xLeftarrow') { const s = raw(); return 'converges ' + ({ d: 'in distribution ', p: 'in probability ', P: 'in probability ' }[s] || (/a\.?s/.test(s) ? 'almost surely ' : '')) + 'to'; }
      else if (n === 'overset' || n === 'underset' || n === 'stackrel') { const a = arg(); w = arg() + (/^(dag|star|the|def)/.test(a) ? '' : ' ' + a); }
      else if (n === 'overbrace' || n === 'underbrace') w = arg();
      else if (n === 'pmod' || n === 'bmod' || n === 'mod') return 'mod';
      else if (n === 'cdot' && /^[(,|]$|^\\(?:lVert|\||langle)$/.test(t[i - 2] || '') && /^[),|]$|^\\(?:rVert|\||rangle|mid)$/.test(peek() || '')) return 'dot';
      else if (n === 'times' && /^[a-z0-9}]+$/.test(t[i - 2] || '') && /^[a-z0-9(]+$/.test(peek() || '')) return 'by';
      else if ((n === 'to' || n === 'rightarrow') && !t.slice(0, i).some(x => x === ':' || x === '\\colon')) return 'goes to';
      else if (n === 'colon') return 'from';
      else if (REL[n] !== undefined) { if ((n === 'succeq' || n === 'succ') && peek() === '0') { i++; return n === 'succeq' ? 'is positive semidefinite' : 'is positive definite'; } return REL[n]; }
      else { w = SYM[n] ?? ''; call = isName(w) || /^(log|ln|exp|sin|cos|tanh?)$/.test(w); big = /^(the (sum|product|integral|union|intersection|arg)|max|min|sup|inf|lim)/.test(w); if (/^(max|min|sup|inf)$/.test(w)) w = 'the ' + w; if (/^lim/.test(w)) w = 'the limit'; }
    }
    else if (REL[c] !== undefined) { if (c === '-' && (i === 1 || /^[({[,=<>]$|^\\(?:le|ge|in|to)$/.test(t[i - 2] || ''))) return 'minus'; return REL[c]; }
    else if (c === ',' || c === ';' || c === '.' || c === ':') return c === ':' ? (t.includes('\\to') ? 'from' : '') : c === '.' ? '' : ',';
    else { w = c; call = /[a-zA-Z]/.test(c); }
    if (bare && !big) return w;
    // limits, indices, powers, primes, arguments
    let from = '', upto = '';
    for (;;) {
      const n = peek();
      if (n === '_') { i++; const s = arg(); if (big) from = s; else w += ' ' + s; }
      else if (n === '^') { i++; const at = i, s = arg(), r = t.slice(at, i).join(''); if (big) { upto = s; continue; }
        w += /^\{?2\}?$/.test(r) ? ' squared' : /^\{?3\}?$/.test(r) ? ' cubed' : /^\{?(\\top|T|\\intercal|\\mathsf\{T\})\}?$/.test(r) ? ' transpose' : /^\{?-1\}?$/.test(r) ? ' inverse' : /^\{?(\*|\\star|\\ast)\}?$/.test(r) ? ' star' : /^\{?(\\dagger|\+)\}?$/.test(r) ? (r.includes('+') ? ' plus' : ' dagger') : /^\{?\\perp\}?$/.test(r) ? ' perp' : /^\{?(\\prime)+\}?$/.test(r) ? ' prime' : /^\{?c\}?$/.test(r) ? ' complement' : /^\{\(/.test(r) ? ' ' + s : /^(?:[RZNCSL]|ell)$/.test(w) ? ' ' + s.replace(/ times /g, ' by ') : ' to the ' + s; }
      else if (n === "'") { i++; w += ' prime'; }
      else if ((call || / prime$| hat$| tilde$| bar$| star$/.test(w)) && (n === '(' ) && !big) { const g = t.slice(i + 1); if (/^[a-zA-Z\\\d(|\[\-]/.test(g[0] || '')) { w += ' of ' + atom(true).replace(/^of /, ''); call = false; } else break; }
      else break;
    }
    if (big) {
      if (/^the (expectation|probability)/.test(w)) w += (from ? ', under ' + from + ',' : '') + (/^[[(\\]/.test(peek() || '') ? ' ' + (/probability/.test(w) ? 'that' : 'of') : '');
      else if (/^the (max|min|sup|inf|limit|arg)/.test(w)) w += from ? (/^the limit/.test(w) ? ' as ' : ' over ') + from + ' of' : ' of';
      else if (/^the (sum|product|union|intersection|integral)/.test(w)) w += (from ? (upto ? ' from ' : ' over ') + from : '') + (upto ? ' to ' + upto : '') + ' of';
    }
    return w;
  }
  function seq(...stop) { let s = []; while (i < t.length) { const n = peek(); if (n === undefined || stop.includes(n)) break; const at = i, w = atom(false); if (w) s.push(w); if (i === at) i++; } return s.join(' ').replace(/ ,/g, ','); }
  let out = ''; while (i < t.length) { const at = i; out += ' ' + seq('\u0000'); if (i === at) i++; }
  return out.replace(/ ,/g, ',').replace(/,? through,?/g, ' through').replace(/\bone over two\b/g, 'one half').replace(/\bone over four\b/g, 'one quarter').replace(/\bof of\b/g, 'of').replace(/\s+/g, ' ').trim();
}

/** A sentence with $…$ and {{…}} as something a voice can read. */
export const speakable = s => String(s ?? '').replace(/\{\{((?:[^|}$]|\$[^$]*\$)+)(?:\|(?:[^}$]|\$[^$]*\$)*)?\}\}/g, '$1').split('$').map((p, i) => i % 2 ? texWords(p) : p).join('').replace(/\s+([,.;:!?])/g, '$1').replace(/\s+/g, ' ').trim();
