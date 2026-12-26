// FSRS-6 memory model (open-spaced-repetition), default weights.
// A memory state is {s, d}: stability in days and difficulty 1–10. Grades: 1 again, 2 hard, 3 good, 4 easy.
export const W = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614,
  0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542];

const DECAY = -W[20];
const FACTOR = Math.pow(0.9, 1 / DECAY) - 1;
const S_MIN = 0.001, S_MAX = 36500;
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/** Probability of recall t days after a review that left stability s. */
export const recall = (t, s) => Math.pow(1 + FACTOR * Math.max(0, t) / s, DECAY);

/** Days until recall falls to the target retention. */
export const interval = (s, target) => Math.max(1, Math.round(s / FACTOR * (Math.pow(target, 1 / DECAY) - 1)));

const d0 = g => W[4] - Math.exp((g - 1) * W[5]) + 1;

function nextDifficulty(d, g) {
  const step = -W[6] * (g - 3) * (10 - d) / 9;
  return clamp(W[7] * d0(4) + (1 - W[7]) * (d + step), 1, 10);
}

/** State after grade g, given t whole days since the previous review. `state` is null for a new card. */
export function next(state, t, g) {
  if (!state) return { s: clamp(W[g - 1], S_MIN, S_MAX), d: clamp(d0(g), 1, 10) };
  const { s, d } = state;
  let s2;
  if (t < 1) {                                   // same-day repetition
    const inc = Math.pow(s, -W[19]) * Math.exp(W[17] * (g - 3 + W[18]));
    s2 = s * (g >= 2 ? Math.max(inc, 1) : inc);
  } else {
    const r = recall(t, s);
    if (g === 1) {
      const forgotten = W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp((1 - r) * W[14]);
      s2 = Math.min(forgotten, s / Math.exp(W[17] * W[18]));
    } else {
      s2 = s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp((1 - r) * W[10]) - 1)
        * (g === 2 ? W[15] : 1) * (g === 4 ? W[16] : 1));
    }
  }
  return { s: clamp(s2, S_MIN, S_MAX), d: nextDifficulty(d, g) };
}
