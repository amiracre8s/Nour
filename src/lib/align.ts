import { normalize, sim } from './arabic';

export type Word = { word: string; start: number; end: number };

const GAP = 0.6; // a word heard but not in the text, or in the text but not heard
const JUMP = 2.5; // the reciter goes back to repeat (or skips ahead)
const EDGE = 0.6; // heard words before the first ayah or after the last (ta'awwudh, bismillah, a closing du'a, noise)
const MIN_WORDS = 2; // a stretch needs this many matched words to count as reciting that ayah

/**
 * Follow the recitation through the verse text and return when each shown ayah starts.
 * Reciters often repeat: the path may jump back to any earlier word, so one ayah can be shown
 * more than once. `order[k]` is the verse shown from `starts[k]`. Leading recognised words
 * (ta'awwudh, bismillah) cost little.
 */
export function alignVerses(verses: string[], hyp: Word[]): { starts: number[]; order: number[]; end: number; ratio: number } {
  const exp: string[] = [];
  const vidx: number[] = [];
  verses.forEach((v, i) =>
    v.split(/\s+/).filter(Boolean).forEach((w) => {
      const x = normalize(w);
      if (!x || /^[ۖ-ۭ]+$/.test(w)) return; // stop signs are not spoken
      exp.push(x);
      vidx.push(i);
    }),
  );
  const hw = hyp.map((h) => normalize(h.word.trim()));
  const n = exp.length;
  const m = hw.length;
  if (!n || !m) throw new Error('Nothing to align');

  // rows: heard words consumed (0..m); columns: text words consumed (0..n)
  // word similarity, computed once per distinct pair (long surahs repeat words a lot)
  const ids = (ws: string[]) => {
    const u = new Map<string, number>();
    return { id: ws.map((w) => u.get(w) ?? (u.set(w, u.size), u.size - 1)), words: [...u.keys()] };
  };
  const E = ids(exp);
  const H = ids(hw);
  const memo = new Float32Array(E.words.length * H.words.length).fill(-1);
  const S = (a: number, b: number) => {
    const k = E.id[a] * H.words.length + H.id[b];
    return memo[k] >= 0 ? memo[k] : (memo[k] = sim(E.words[E.id[a]], H.words[H.id[b]]));
  };
  const bt = Array.from({ length: m + 1 }, () => new Uint8Array(n + 1)); // 1 match, 2 skip heard, 3 skip text, 4 jump
  const jumpFrom = new Int32Array(m + 1);
  let prev = new Float32Array(n + 1).fill(Infinity);
  prev[0] = 0;
  for (let j = 1; j <= n; j++) (prev[j] = prev[j - 1] + GAP), (bt[0][j] = 3);
  let bestEnd = prev[n] + EDGE * m;
  let endRow = 0;
  for (let i = 1; i <= m; i++) {
    const cur = new Float32Array(n + 1);
    cur[0] = i * EDGE; // still before the recitation: cheap
    bt[i][0] = 2;
    for (let j = 1; j <= n; j++) {
      let best = prev[j - 1] + (1 - S(j - 1, i - 1));
      let how = 1;
      if (prev[j] + GAP < best) (best = prev[j] + GAP), (how = 2);
      if (cur[j - 1] + GAP < best) (best = cur[j - 1] + GAP), (how = 3);
      cur[j] = best;
      bt[i][j] = how;
    }
    // go back to repeat: from the best place on this row to any earlier word
    let arg = 1;
    for (let j = 2; j <= n; j++) if (cur[j] < cur[arg]) arg = j;
    jumpFrom[i] = arg;
    for (let j = 1; j < arg; j++) if (cur[arg] + JUMP < cur[j]) (cur[j] = cur[arg] + JUMP), (bt[i][j] = 4);
    const e = cur[n] + EDGE * (m - i);
    if (e < bestEnd) (bestEnd = e), (endRow = i);
    prev = cur;
  }
  let i = endRow;
  let j = n;

  // walk back, collecting matched (text word, heard word) pairs in time order
  const pairs: [number, number][] = [];
  while (i > 0 && j > 0) {
    const how = bt[i][j];
    if (how === 1) {
      if (S(j - 1, i - 1) >= 0.5) pairs.push([j - 1, i - 1]);
      i--, j--;
    } else if (how === 2) i--;
    else if (how === 3) j--;
    else if (how === 4) j = jumpFrom[i];
    else break;
  }
  pairs.reverse();
  if (!pairs.length) throw new Error('Could not match the recitation to these verses');

  // stretches of one verse; drop stretches too short to trust, then join neighbours of the same verse
  type Run = { v: number; first: number; last: number; words: number };
  let runs: Run[] = [];
  for (const [e, h] of pairs) {
    const r = runs[runs.length - 1];
    if (r && r.v === vidx[e]) (r.last = h), r.words++;
    else runs.push({ v: vidx[e], first: h, last: h, words: 1 });
  }
  if (runs.some((r) => r.words >= MIN_WORDS)) runs = runs.filter((r) => r.words >= MIN_WORDS);
  runs = runs.reduce<Run[]>((acc, r) => {
    const p = acc[acc.length - 1];
    if (p && p.v === r.v) (p.last = r.last), (p.words += r.words);
    else acc.push({ ...r });
    return acc;
  }, []);

  const pause = (k: number) => (k > 0 ? hyp[k].start - hyp[k - 1].end : Infinity); // silence before heard word k
  const PHRASE = 0.25;

  // a verse that was recited but not recognised sits between its neighbours
  const order: number[] = [];
  const starts: number[] = [];
  runs.forEach((r, k) => {
    const p = runs[k - 1];
    // switch at the longest pause between the two stretches; the first ayah starts with its phrase
    let at = r.first;
    if (p) {
      for (let x = r.first; x > p.last; x--) if (pause(x) > pause(at)) at = x;
    } else while (at > 0 && pause(at) < PHRASE) at--;
    const t = hyp[at].start;
    if (p && r.v > p.v + 1) {
      const t0 = hyp[p.last].end;
      const gap = r.v - p.v;
      for (let v = p.v + 1; v < r.v; v++) (order.push(v), starts.push(t0 + ((t - t0) * (v - p.v)) / gap));
    }
    order.push(r.v);
    starts.push(t);
  });
  for (let v = order[0] - 1; v >= 0 && order[0] > 0; v--) (order.unshift(v), starts.unshift(starts[0])); // never heard before the first match
  for (let s = 1; s < starts.length; s++) starts[s] = Math.max(starts[s], starts[s - 1] + 0.05);
  let lastHeard = runs[runs.length - 1].last;
  while (lastHeard + 1 < m && pause(lastHeard + 1) < PHRASE) lastHeard++; // the last ayah ends with its phrase
  const end = Math.max(hyp[lastHeard].end, starts[starts.length - 1] + 0.3);
  const seen = new Set(pairs.map(([e]) => e));
  // verses after the last recognised one (selected but not heard) are shown briefly at the end
  for (let v = Math.max(...order) + 1; v < verses.length; v++) (order.push(v), starts.push(end - 0.05 * (verses.length - v)));
  for (let s = 1; s < starts.length; s++) starts[s] = Math.max(starts[s], starts[s - 1] + 0.05);
  return { starts, order, end: Math.max(end, starts[starts.length - 1] + 0.3), ratio: seen.size / n };
}
