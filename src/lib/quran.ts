export type Chapter = { id: number; name_arabic: string; name_simple: string; verses_count: number };
export type Seg = { t: string; c?: string };
export type Verse = { n: number; text: string; translation?: string; tajweed?: Seg[][]; noNumber?: boolean }; // noNumber: the end of the ayah is hidden, so no ayah mark

const API = 'https://api.quran.com/api/v4';
const TRANSLATION_ID = 20; // Saheeh International
const PER_PAGE = 50;

export async function fetchChapters(): Promise<Chapter[]> {
  const r = await fetch(`${API}/chapters?language=en`);
  if (!r.ok) throw new Error(`Chapters request failed (${r.status})`);
  return (await r.json()).chapters;
}

const stripTags = (s: string) => s.replace(/<sup[^>]*>.*?<\/sup>/g, '').replace(/<[^>]+>/g, '').trim();

const isMark = (c: string) => /[\p{Mn}ـ‌‍ۖ-ۭ]/u.test(c);
const baseKey = (c: string) => (/[آأإاٱٲٳ]/.test(c) ? 'ا' : c === 'ى' ? 'ي' : c === 'ة' ? 'ه' : c);

/** Letter clusters (a letter plus its marks) with the tajweed rule that colours them, if any. */
function clusters(chars: { ch: string; c?: string }[]) {
  const out: { key: string; c?: string; at: number[] }[] = [];
  chars.forEach(({ ch, c }, i) => {
    if (ch === ' ') return;
    const last = out[out.length - 1];
    if (isMark(ch) && last) {
      last.at.push(i);
      if (!last.c && c) last.c = c;
    } else out.push({ key: baseKey(ch), c, at: [i] });
  });
  return out;
}

/**
 * quran.com's tajweed edition spells a few letters differently from the plain text, so rules are
 * carried over by matching letters (longest common run), not by comparing whole words.
 * Returns, for each plain word, its pieces with a rule class.
 */
export function parseTajweed(html: string, plain: string): Seg[][] {
  const body = html.replace(/<span class=end>.*?<\/span>/g, '');
  const tChars: { ch: string; c?: string }[] = [];
  const re = /<tajweed class=([a-z_]+)>(.*?)<\/tajweed>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) for (const ch of m[1] ? m[2] : m[3]) tChars.push({ ch, c: m[1] || undefined });
  const pChars = [...plain].map((ch) => ({ ch }));
  const A = clusters(pChars);
  const B = clusters(tChars);
  const n = A.length;
  const k = B.length;
  const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(k + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = k - 1; j >= 0; j--) dp[i][j] = A[i].key === B[j].key ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ruleOf: (string | undefined)[] = new Array(pChars.length);
  for (let i = 0, j = 0; i < n && j < k; ) {
    if (A[i].key === B[j].key) {
      for (const at of A[i].at) ruleOf[at] = B[j].c;
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  const words: Seg[][] = [[]];
  pChars.forEach(({ ch }, i) => {
    if (ch === ' ') {
      words.push([]);
      return;
    }
    const w = words[words.length - 1];
    const last = w[w.length - 1];
    if (last && last.c === ruleOf[i]) last.t += ch;
    else w.push({ t: ch, c: ruleOf[i] });
  });
  return words.filter((w) => w.length);
}

export async function fetchVerses(chapter: number, from: number, count: number): Promise<Verse[]> {
  const out: Verse[] = [];
  const last = from + count - 1;
  let page = Math.floor((from - 1) / PER_PAGE) + 1;
  while (out.length < count) {
    const r = await fetch(
      `${API}/verses/by_chapter/${chapter}?fields=text_uthmani,text_uthmani_tajweed&translations=${TRANSLATION_ID}&per_page=${PER_PAGE}&page=${page}`,
    );
    if (!r.ok) throw new Error(`Verses request failed (${r.status})`);
    const j = await r.json();
    for (const v of j.verses) {
      if (v.verse_number < from || v.verse_number > last) continue;
      const text: string = v.text_uthmani.trim();
      const tajweed = v.text_uthmani_tajweed ? parseTajweed(v.text_uthmani_tajweed, text) : undefined;
      out.push({
        n: v.verse_number,
        text,
        tajweed,
        translation: v.translations?.[0] ? stripTags(v.translations[0].text) : undefined,
      });
    }
    if (!j.pagination?.next_page) break;
    page = j.pagination.next_page;
  }
  return out;
}
