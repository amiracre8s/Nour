import type { Verse } from './quran';

/** Stop signs (ۚ ۖ …) are their own tokens in the text but belong to the word before them. */
export const SIGN = /^[ۖ-ۭؕ-ؚ]+$/;
export type Range = [number, number]; // first and last word kept, in words (stop signs folded in)

/** The ayah's words as shown: each word with the stop signs that follow it. */
export function verseWords(v: Verse): string[] {
  const out: string[] = [];
  for (const tok of v.text.split(/\s+/).filter(Boolean)) {
    if (SIGN.test(tok) && out.length) out[out.length - 1] += ` ${tok}`;
    else out.push(tok);
  }
  return out;
}

/** Token positions where each word starts, plus the end. */
function wordTokens(v: Verse): number[] {
  const toks = v.text.split(/\s+/).filter(Boolean);
  const at: number[] = [];
  toks.forEach((t, i) => { if (!SIGN.test(t) || !at.length) at.push(i); });
  at.push(toks.length);
  return at;
}

/** Keep words a..b of the ayah (text and tajweed together). The ayah mark shows only when the last word is kept. */
export function cutVerse(v: Verse, r: Range | null): Verse {
  if (!r) return v;
  const at = wordTokens(v);
  const n = at.length - 1;
  const a = Math.max(0, Math.min(r[0], n - 1));
  const b = Math.max(a, Math.min(r[1], n - 1));
  if (a === 0 && b === n - 1) return v;
  const toks = v.text.split(/\s+/).filter(Boolean);
  return { ...v, text: toks.slice(at[a], at[b + 1]).join(' '), tajweed: v.tajweed?.slice(at[a], at[b + 1]), noNumber: b < n - 1 };
}

/** Word timings follow the same cut, so the word highlight stays exact. */
export function cutTimes<T>(times: T[] | null | undefined, r: Range | null, n: number): T[] | null | undefined {
  if (!times || !r || times.length !== n) return times;
  return times.slice(Math.max(0, r[0]), Math.min(n, r[1] + 1));
}
