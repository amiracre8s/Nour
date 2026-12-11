import type { Word } from './align';

const SR = 16000;
const MIN_PAUSE = 0.3; // seconds of quiet that ends a phrase
const MAX_PHRASE = 25; // Whisper takes at most 30 s

/** Phrase time ranges (seconds), cut at pauses. */
export function splitPhrases(pcm: Float32Array): { start: number; end: number }[] {
  const w = Math.round(0.02 * SR);
  const nw = Math.floor(pcm.length / w);
  const db = new Float32Array(nw);
  for (let i = 0; i < nw; i++) {
    let s = 0;
    for (let k = i * w; k < (i + 1) * w; k++) s += pcm[k] * pcm[k];
    db[i] = 10 * Math.log10(s / w + 1e-12);
  }
  const sorted = Array.from(db).sort((a, b) => a - b);
  const thr = sorted[Math.floor(nw * 0.1)] + 0.3 * (sorted[Math.floor(nw * 0.95)] - sorted[Math.floor(nw * 0.1)]);
  const minGap = Math.round(MIN_PAUSE / 0.02);

  let segs: { start: number; end: number }[] = [];
  let s0 = -1;
  let lastVoiced = -1;
  for (let i = 0; i < nw; i++) {
    if (db[i] > thr) {
      if (s0 < 0) s0 = i;
      lastVoiced = i;
    } else if (s0 >= 0 && i - lastVoiced >= minGap) {
      segs.push({ start: s0 * 0.02, end: (lastVoiced + 1) * 0.02 });
      s0 = -1;
    }
  }
  if (s0 >= 0) segs.push({ start: s0 * 0.02, end: (lastVoiced + 1) * 0.02 });

  // blips shorter than 0.8 s join the previous phrase
  segs = segs.reduce<typeof segs>((acc, s) => {
    const prev = acc[acc.length - 1];
    if (prev && s.end - s.start < 0.8) prev.end = s.end;
    else acc.push({ ...s });
    return acc;
  }, []);
  // long run-on speech is cut into equal parts
  const out: typeof segs = [];
  for (const s of segs) {
    const parts = Math.ceil((s.end - s.start) / MAX_PHRASE);
    for (let p = 0; p < parts; p++) out.push({ start: s.start + ((s.end - s.start) * p) / parts, end: s.start + ((s.end - s.start) * (p + 1)) / parts });
  }
  return out;
}

/** Phones do not download a model (too big for their memory): the recitation is recognised online. */
export const PHONE = /iPhone|iPad|Android/.test(navigator.userAgent);
// address of the small online service that listens for us (see cloudflare/README.md)
const ONLINE = (import.meta.env.VITE_RECOGNIZE_URL as string | undefined) ?? '';

function wav16k(pcm: Float32Array): Blob {
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (o: number, t: string) => [...t].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); out.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVEfmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, SR, true); out.setUint32(28, SR * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  str(36, 'data'); out.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return new Blob([out], { type: 'audio/wav' });
}

/** One request: the online service returns every word with its own start and end time. */
async function transcribeOnline(pcm: Float32Array, onProgress: (text: string, frac?: number) => void): Promise<Word[]> {
  if (!ONLINE) throw new Error('Online recognition is not set up yet. Choose the surah and ayahs yourself, then press Quick sync.');
  onProgress('Listening to the recitation…');
  let r: Response;
  try {
    r = await fetch(ONLINE, { method: 'POST', headers: { 'Content-Type': 'audio/wav' }, body: wav16k(pcm) });
  } catch {
    throw new Error('No internet connection. Choose the surah and ayahs yourself, then press Quick sync.');
  }
  if (!r.ok) throw new Error(r.status === 429 ? 'Recognition is busy right now. Try again in a minute, or press Quick sync.' : `Recognition failed (${r.status}). Press Quick sync instead.`);
  const j = (await r.json()) as { words?: { word: string; start: number; end: number }[] };
  return (j.words ?? []).filter((w) => w.word?.trim()).map((w) => ({ word: w.word.trim(), start: w.start, end: w.end }));
}

let worker: Worker | null = null;

function recognise(pcm: Float32Array, onProgress: (text: string, frac?: number) => void): Promise<string> {
  worker ??= new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' });
  const w = worker;
  return new Promise((res, rej) => {
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'progress') onProgress(m.text, m.frac);
      else if (m.type === 'done') res(m.text);
      else rej(new Error(m.message));
    };
    w.onerror = (e) => rej(new Error(e.message));
    w.postMessage({ pcm });
  });
}

/**
 * Words with approximate times. The model gives text per phrase; each phrase's words are spread over
 * its span by letter count. Verses end on pauses, so verse starts stay accurate to the pause.
 */
export async function transcribe(pcm: Float32Array, onProgress: (text: string, frac?: number) => void): Promise<Word[]> {
  if (PHONE) return transcribeOnline(pcm, onProgress);
  const phrases = splitPhrases(pcm);
  const words: Word[] = [];
  for (let i = 0; i < phrases.length; i++) {
    const { start, end } = phrases[i];
    const pad = 0.1;
    const clip = pcm.slice(Math.max(0, Math.floor((start - pad) * SR)), Math.min(pcm.length, Math.ceil((end + pad) * SR)));
    const text = await recognise(clip, (t, f) => onProgress(t, f));
    onProgress(`Listening to the recitation… ${i + 1}/${phrases.length}`, (i + 1) / phrases.length);
    const ws = text.split(/\s+/).filter(Boolean);
    const total = ws.reduce((a, x) => a + x.length, 0) || 1;
    let acc = 0;
    for (const word of ws) {
      const s = start + ((end - start) * acc) / total;
      acc += word.length;
      words.push({ word, start: s, end: start + ((end - start) * acc) / total });
    }
  }
  return words;
}
