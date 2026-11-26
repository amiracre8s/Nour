import { normalize, sim } from './arabic';

export type Word = { word: string; start: number; end: number };

/**
 * Match recognised words (with times) to the known verse text; returns each verse's start time.
 * Semi-global DP: all verse words must be placed, extra leading/trailing recognised words
 * (ta'awwudh, bismillah, noise) are free. Banded so a whole surah stays cheap.
 */
export function alignVerses(verses: string[], hyp: Word[]): { starts: number[]; end: number; ratio: number } {
  const exp: string[] = [];
  const vidx: number[] = [];
  verses.forEach((v, i) =>
    v.split(/\s+/).filter(Boolean).forEach((w) => {
      exp.push(normalize(w));
      vidx.push(i);
    }),
  );
  const hw = hyp.map((h) => normalize(h.word.trim()));
  const n = exp.length;
  const m = hw.length;
  if (!n || !m) throw new Error('Nothing to align');

  const GAP = 0.6;
  const B = Math.max(60, Math.ceil(0.15 * Math.max(n, m)));
  const W = 2 * B + 1;
  const lo = (i: number) => Math.max(0, Math.round((i * m) / n) - B);
  const dp: Float32Array[] = [];
  const bt: Uint8Array[] = []; // 1 diagonal, 2 skip expected, 3 skip recognised
  for (let i = 0; i <= n; i++) {
    dp.push(new Float32Array(W).fill(Infinity));
    bt.push(new Uint8Array(W));
  }
  const at = (i: number, j: number) => {
    const k = j - lo(i);
    return k < 0 || k >= W || j > m ? Infinity : dp[i][k];
  };
  for (let j = 0; j < W && j <= m; j++) dp[0][j] = 0; // free recognised prefix

  for (let i = 1; i <= n; i++) {
    const l = lo(i);
    for (let j = l; j <= Math.min(m, l + W - 1); j++) {
      const k = j - l;
      let best = at(i - 1, j) + GAP;
      let how = 2;
      if (j >= 1) {
        const c = at(i - 1, j - 1) + (1 - sim(exp[i - 1], hw[j - 1]));
        if (c < best) (best = c), (how = 1);
        if (k > 0 && dp[i][k - 1] + GAP < best) (best = dp[i][k - 1] + GAP), (how = 3);
      }
      dp[i][k] = best;
      bt[i][k] = how;
    }
  }

  let j = lo(n);
  for (let x = lo(n); x <= Math.min(m, lo(n) + W - 1); x++) if (at(n, x) < at(n, j)) j = x; // free suffix
  if (!isFinite(at(n, j))) throw new Error('Could not match the recitation to these verses');
  const match: (number | null)[] = new Array(n).fill(null);
  let i = n;
  while (i > 0) {
    const how = bt[i][j - lo(i)];
    if (how === 1) {
      if (sim(exp[i - 1], hw[j - 1]) >= 0.5) match[i - 1] = j - 1;
      i--, j--;
    } else if (how === 2) i--;
    else if (how === 3) j--;
    else break;
  }

  const known = match.map((h, k) => (h === null ? null : k)).filter((k): k is number => k !== null);
  if (!known.length) throw new Error('Could not match the recitation to these verses');
  const t: number[] = new Array(n);
  for (const k of known) t[k] = hyp[match[k]!].start;
  for (let k = 0, prev = -1; k < n; k++) {
    if (match[k] !== null) {
      prev = k;
      continue;
    }
    const next = known.find((x) => x > k);
    if (prev < 0) t[k] = t[next!];
    else if (next === undefined) t[k] = t[prev];
    else t[k] = t[prev] + ((t[next] - t[prev]) * (k - prev)) / (next - prev);
  }
  const starts = verses.map((_, v) => t[vidx.indexOf(v)]);
  for (let s = 1; s < starts.length; s++) starts[s] = Math.max(starts[s], starts[s - 1] + 0.05);
  const lastKnown = known[known.length - 1];
  const end = Math.max(hyp[match[lastKnown]!].end ?? hyp[match[lastKnown]!].start + 0.4, starts[starts.length - 1] + 0.3);
  return { starts, end, ratio: known.length / n };
}
