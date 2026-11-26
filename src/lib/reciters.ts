export type Reciter = { id: number; name: string };

const API = 'https://api.quran.com/api/v4';
const CDN = 'https://verses.quran.foundation/';
const PAD = 0.5; // seconds of silence before the first and after the last verse

export async function fetchReciters(): Promise<Reciter[]> {
  const r = await fetch(`${API}/resources/recitations?language=en`);
  if (!r.ok) throw new Error(`Reciters request failed (${r.status})`);
  return (await r.json()).recitations.map((x: any) => ({
    id: x.id,
    name: x.style ? `${x.reciter_name} (${x.style})` : x.reciter_name,
  }));
}

export type WordTimes = [number, number][]; // [start, end] seconds per word

/** Quran.com's per-word timing inside each verse file (milliseconds); {} when the reciter has none. */
async function fetchSegments(reciter: number, chapter: number, from: number, count: number): Promise<Record<number, WordTimes>> {
  const out: Record<number, WordTimes> = {};
  try {
    let page = Math.floor((from - 1) / 50) + 1;
    while (page) {
      const r = await fetch(`${API}/verses/by_chapter/${chapter}?audio=${reciter}&per_page=50&page=${page}`);
      if (!r.ok) break;
      const j = await r.json();
      for (const v of j.verses) {
        if (v.verse_number < from || v.verse_number >= from + count) continue;
        const seg: number[][] | undefined = v.audio?.segments;
        if (!seg?.length) continue;
        const t: WordTimes = [];
        for (const [, pos, a, b] of seg) t[+pos - 1] = [+a / 1000, +b / 1000];
        out[v.verse_number] = t;
      }
      page = j.pagination?.next_page && j.verses[j.verses.length - 1].verse_number < from + count - 1 ? j.pagination.next_page : 0;
    }
  } catch {
    /* no word timing: the app falls back to an estimate */
  }
  return out;
}

/** Download each verse's recording and join them; verse starts are exact, no guessing. */
export async function loadReciterAudio(
  reciter: number,
  chapter: number,
  from: number,
  count: number,
  onProgress: (done: number, total: number) => void,
): Promise<{ buffer: AudioBuffer; starts: number[]; end: number; words: (WordTimes | null)[] }> {
  const r = await fetch(`${API}/recitations/${reciter}/by_chapter/${chapter}?per_page=300`);
  if (!r.ok) throw new Error(`Recitation request failed (${r.status})`);
  const files: { verse_key: string; url: string }[] = (await r.json()).audio_files;
  const wanted = files.filter((f) => {
    const n = +f.verse_key.split(':')[1];
    return n >= from && n < from + count;
  });
  if (wanted.length !== count) throw new Error('This reciter has no audio for that range.');

  const segsP = fetchSegments(reciter, chapter, from, count);
  const ctx = new AudioContext({ sampleRate: 48000 });
  let done = 0;
  const bufs: AudioBuffer[] = new Array(wanted.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (next < wanted.length) {
        const i = next++;
        const u = wanted[i].url;
        const res = await fetch(u.startsWith('http') ? u : u.startsWith('//') ? `https:${u}` : CDN + u);
        if (!res.ok) throw new Error(`Audio download failed (${res.status})`);
        bufs[i] = await ctx.decodeAudioData(await res.arrayBuffer());
        onProgress(++done, wanted.length);
      }
    }),
  );

  const sr = ctx.sampleRate;
  const ch = Math.min(2, Math.max(...bufs.map((b) => b.numberOfChannels)));
  const total = Math.round(PAD * sr) * 2 + bufs.reduce((a, b) => a + b.length, 0);
  const out = ctx.createBuffer(ch, total, sr);
  const starts: number[] = [];
  let pos = Math.round(PAD * sr);
  for (const b of bufs) {
    starts.push(pos / sr);
    for (let c = 0; c < ch; c++) out.getChannelData(c).set(b.getChannelData(Math.min(c, b.numberOfChannels - 1)), pos);
    pos += b.length;
  }
  void ctx.close();
  const segs = await segsP;
  const words = wanted.map((f, i) => {
    const t = segs[+f.verse_key.split(':')[1]];
    if (!t || !t.length || Array.from(t).some((x) => !x)) return null; // incomplete: estimate instead
    return t.map(([a, b]) => [starts[i] + a, starts[i] + b] as [number, number]);
  });
  return { buffer: out, starts, end: pos / sr, words };
}
