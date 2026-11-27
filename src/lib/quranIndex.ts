import { normalize, sim } from './arabic';
import type { Word } from './align';

export type Candidate = { surah: number; from: number; to: number; score: number; startWord: number; firstLen: number };

type VerseRef = { s: number; a: number };
export type QuranIndex = {
  words: string[]; // every word of the Quran, normalised
  verseOf: number[]; // word -> index into refs
  refs: VerseRef[];
  freq: Map<string, number>;
  uni: Map<string, number[]>;
  bi: Map<string, number[]>;
};

let cached: Promise<QuranIndex> | null = null;

/** Matching key that ignores Quran-script spelling (الحيوة/الحياة, متع/متاع, ءامنوا/آمنوا): no hamza, no inner alef. */
const key = (w: string) => normalize(w).replace(/ء/g, '').replace(/(?<=.)ا/g, '').replace(/(?<=..)وه$/, 'ه');

export function loadIndex(): Promise<QuranIndex> {
  return (cached ??= (async () => {
    const r = await fetch('https://api.quran.com/api/v4/quran/verses/uthmani_simple');
    if (!r.ok) throw new Error(`Could not load the Quran text (${r.status})`);
    const verses: { verse_key: string; text_uthmani_simple: string }[] = (await r.json()).verses;
    const idx: QuranIndex = { words: [], verseOf: [], refs: [], freq: new Map(), uni: new Map(), bi: new Map() };
    verses.forEach((v, vi) => {
      const [s, a] = v.verse_key.split(':').map(Number);
      idx.refs.push({ s, a });
      for (const w of v.text_uthmani_simple.split(/\s+/).filter(Boolean)) {
        idx.words.push(key(w));
        idx.verseOf.push(vi);
      }
    });
    idx.words.forEach((w, p) => {
      idx.freq.set(w, (idx.freq.get(w) ?? 0) + 1);
      (idx.uni.get(w) ?? idx.uni.set(w, []).get(w)!).push(p);
      if (p > 0 && idx.verseOf[p] === idx.verseOf[p - 1]) {
        const k = `${idx.words[p - 1]} ${w}`;
        (idx.bi.get(k) ?? idx.bi.set(k, []).get(k)!).push(p - 1);
      }
    });
    return idx;
  })().catch((e) => ((cached = null), Promise.reject(e))));
}

const BASMALA = ['بسم', 'الله', 'الرحمن', 'الرحيم'].map(key);
const TAAWWUDH = ['اعوذ', 'بالله', 'من', 'الشيطان', 'الرجيم'].map(key);

function stripPreamble(t: string[]): { words: string[]; hadBasmala: boolean } {
  let i = 0;
  const hit = (seq: string[]) => seq.filter((w, k) => t[i + k] && sim(t[i + k], w) >= 0.7).length >= seq.length - 1;
  if (hit(TAAWWUDH)) i += TAAWWUDH.length;
  let had = false;
  if (hit(BASMALA)) (i += BASMALA.length), (had = true);
  return { words: t.slice(i), hadBasmala: had };
}

/** Smith-Waterman between recognised words and a window of Quran words. */
function localAlign(T: string[], Q: string[]) {
  const n = T.length;
  const m = Q.length;
  const H = Array.from({ length: n + 1 }, () => new Float32Array(m + 1));
  const D = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1)); // 0 stop, 1 diag, 2 up, 3 left
  let best = 0;
  let bi = 0;
  let bj = 0;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const s = sim(T[i - 1], Q[j - 1]);
      let v = H[i - 1][j - 1] + (s >= 0.65 ? s : -0.6);
      let d = 1;
      if (H[i - 1][j] - 0.5 > v) (v = H[i - 1][j] - 0.5), (d = 2);
      if (H[i][j - 1] - 0.5 > v) (v = H[i][j - 1] - 0.5), (d = 3);
      if (v <= 0) (v = 0), (d = 0);
      H[i][j] = v;
      D[i][j] = d;
      if (v > best) (best = v), (bi = i), (bj = j);
    }
  }
  let i = bi;
  let j = bj;
  while (i > 0 && j > 0 && D[i][j] !== 0) {
    const d = D[i][j];
    if (d === 1) i--, j--;
    else if (d === 2) i--;
    else j--;
  }
  return { score: best, qStart: j, qEnd: bj - 1, tStart: i };
}

/** First recited word of the ayah: the guess, nudged to where the first two heard words match best. */
function startAt(T: string[], Q: string[], vs: number, ve: number, guess: number): number {
  let best = Math.max(vs, Math.min(ve, guess));
  let bestScore = 0.9;
  for (let p = Math.max(vs, guess - 3); p <= Math.min(ve, guess + 3); p++) {
    const sc = sim(T[0], Q[p]) + (T[1] && p + 1 < Q.length ? sim(T[1], Q[p + 1]) : 0);
    if (sc > bestScore) (bestScore = sc), (best = p);
  }
  return best;
}

/** Which surah and ayah range was recited? Returns the best few guesses, strongest first. */
export function detect(idx: QuranIndex, hyp: Word[]): Candidate[] {
  const { words: T, hadBasmala } = stripPreamble(hyp.map((h) => key(h.word.trim())).filter(Boolean));
  if (T.length < 3) return [];

  // vote for where in the Quran the recitation starts (rare words and word pairs count more)
  const votes = new Map<number, number>();
  const vote = (diag: number, w: number) => {
    const b = Math.floor(diag / 16);
    votes.set(b, (votes.get(b) ?? 0) + w);
  };
  T.forEach((w, i) => {
    const f = idx.freq.get(w);
    if (f && f <= 60) for (const p of idx.uni.get(w)!) vote(p - i, 1 / f);
    if (i > 0) for (const p of idx.bi.get(`${T[i - 1]} ${w}`) ?? []) vote(p - (i - 1), 3 / Math.max(1, (idx.bi.get(`${T[i - 1]} ${w}`) ?? []).length));
  });
  const top = [...votes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);

  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const [b] of top) {
    const lo = Math.max(0, b * 16 - 24);
    const hi = Math.min(idx.words.length, b * 16 + 16 + Math.ceil(T.length * 1.4) + 24);
    const r = localAlign(T, idx.words.slice(lo, hi));
    if (r.score <= 0) continue;
    const first = idx.refs[idx.verseOf[lo + r.qStart]];
    let last = idx.refs[idx.verseOf[lo + r.qEnd]];
    if (last.s !== first.s) last = { s: first.s, a: first.a }; // a range stays inside one surah
    let from = first.a;
    if (hadBasmala && first.s === 1 && from === 2) from = 1; // basmala was Fatiha's first ayah
    // where inside the first ayah the recitation begins (0 = at its first word)
    const pos = lo + r.qStart;
    let vs = pos;
    while (vs > 0 && idx.verseOf[vs - 1] === idx.verseOf[pos]) vs--;
    let ve = pos;
    while (ve + 1 < idx.words.length && idx.verseOf[ve + 1] === idx.verseOf[pos]) ve++;
    const id = `${first.s}:${from}-${last.a}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ surah: first.s, from, to: Math.max(from, last.a), score: Math.min(1, r.score / T.length), startWord: startAt(T, idx.words, vs, ve, pos - r.tStart) - vs, firstLen: ve - vs + 1 });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 3);
}
