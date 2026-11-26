import { mono } from './audio';

export type SyncResult = { starts: number[]; end: number; method: 'whisper' | 'silence'; note?: string };

const WIN = 0.02; // seconds per RMS window

/**
 * Fallback sync: find pauses, then pick the N-1 pauses that best match the expected
 * cumulative text-length proportions (weighted toward longer pauses).
 */
export function silenceSplit(buf: AudioBuffer, lens: number[]): SyncResult {
  const n = lens.length;
  const sr = buf.sampleRate;
  const d = mono(buf);
  const w = Math.round(WIN * sr);
  const nw = Math.floor(d.length / w);
  const db = new Float32Array(nw);
  for (let i = 0; i < nw; i++) {
    let s = 0;
    for (let k = i * w; k < (i + 1) * w; k++) s += d[k] * d[k];
    db[i] = 10 * Math.log10(s / w + 1e-12);
  }
  const sorted = Array.from(db).sort((a, b) => a - b);
  const floor = sorted[Math.floor(nw * 0.1)];
  const peak = sorted[Math.floor(nw * 0.95)];
  const thr = floor + 0.3 * (peak - floor);
  const voiced = Array.from(db, (v) => v > thr);

  const first = voiced.indexOf(true);
  const last = voiced.lastIndexOf(true);
  if (first < 0) return { starts: equal(0, buf.duration, n), end: buf.duration, method: 'silence', note: 'No speech detected.' };
  const t0 = first * WIN;
  const t1 = (last + 1) * WIN;

  // silent runs strictly inside the voiced span
  const gaps: { mid: number; end: number; dur: number }[] = [];
  let i = first;
  while (i <= last) {
    if (!voiced[i]) {
      let j = i;
      while (j <= last && !voiced[j]) j++;
      const dur = (j - i) * WIN;
      if (dur >= 0.12) gaps.push({ mid: ((i + j) / 2) * WIN, end: j * WIN, dur });
      i = j;
    } else i++;
  }
  if (n === 1) return { starts: [t0], end: t1, method: 'silence' };
  if (gaps.length < n - 1) {
    return { starts: equal(t0, t1, n), end: t1, method: 'silence', note: `Only ${gaps.length} pauses found for ${n} verses; split by text length instead. Adjust on the timeline.` };
  }

  const total = lens.reduce((a, b) => a + b, 0);
  const maxDur = Math.max(...gaps.map((g) => g.dur));
  let cum = 0;
  const frac = lens.slice(0, -1).map((l) => (cum += l) / total);
  const G = gaps.length;
  const cost = (g: number, k: number) =>
    3 * Math.abs((gaps[g].mid - t0) / (t1 - t0) - frac[k]) + (1 - gaps[g].dur / maxDur);

  // dp[k][g]: best cost placing boundaries 0..k with boundary k at gap g (increasing gaps)
  const dp: number[][] = [];
  const from: number[][] = [];
  for (let k = 0; k < n - 1; k++) {
    dp.push(new Array(G).fill(Infinity));
    from.push(new Array(G).fill(-1));
    let best = Infinity;
    let bestG = -1;
    for (let g = 0; g < G; g++) {
      if (k === 0) dp[k][g] = cost(g, 0);
      else {
        if (g > 0 && dp[k - 1][g - 1] < best) {
          best = dp[k - 1][g - 1];
          bestG = g - 1;
        }
        // keep running min over dp[k-1][0..g-1]
        if (bestG >= 0) {
          dp[k][g] = best + cost(g, k);
          from[k][g] = bestG;
        }
      }
    }
  }
  let g = 0;
  let bestEnd = Infinity;
  for (let x = 0; x < G; x++) if (dp[n - 2][x] < bestEnd) (bestEnd = dp[n - 2][x]), (g = x);
  const picks: number[] = [];
  for (let k = n - 2; k >= 0; k--) {
    picks.unshift(g);
    g = from[k][g];
  }
  const starts = [t0, ...picks.map((p) => gaps[p].end - Math.min(0.12, gaps[p].dur / 2))];
  return { starts, end: t1, method: 'silence' };
}

function equal(a: number, b: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => a + ((b - a) * i) / n);
}
