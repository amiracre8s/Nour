import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Timeline from './Timeline';
import { fetchChapters, fetchVerses, type Chapter, type Verse } from './lib/quran';
import { decodeAudio, peaks as calcPeaks, to16k, toWav } from './lib/audio';
import { silenceSplit } from './lib/silence';
import { alignVerses, type Word } from './lib/align';
import { detect, loadIndex, type Candidate } from './lib/quranIndex';
import { transcribe } from './lib/recognize';
import { fetchReciters, loadReciterAudio, type Reciter } from './lib/reciters';
import Design from './Design';
import { AR, type Lang, trMsg } from './lib/i18n';
import { FONTS, activeAt, drawBackground, drawVerse, type Bg, type Scene, type Style } from './lib/render';
import { dims, exportPngs, exportRange, exportVideo, type Orientation, type Quality } from './lib/exporter';
import { cutTimes, cutVerse, verseWords, type Range } from './lib/cuts';
import { clipAt, makeClip, mixClipSound, type Clip } from './lib/clips';
import Phone, { Credits } from './Phone';
import { isNative, nativeSave } from './lib/native';

// phone layout: phone-size screens in a browser or a phone app; the Mac / Windows app keeps its own layout (?phone=1 forces it for testing)
const IS_ELECTRON = /Electron/.test(navigator.userAgent);
// the Android / iPhone app always uses the phone layout, even on a tablet
const PHONE_Q = '(max-width: 700px)';
const FORCED = new URLSearchParams(location.search).get('phone');

const save = (blob: Blob, name: string) => {
  if (isNative()) return void nativeSave(blob, name).catch((e) => alert(`Could not save: ${(e as Error).message ?? e}`)); // phone app: gallery / share menu
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
};

type Mode = 'reciter' | 'upload';
type Sync = { starts: number[]; end: number; key: string; words?: ([number, number][] | null)[]; order?: number[] }; // order: which verse each start shows (repeats)
type Busy = { text: string; frac?: number } | null;


export default function App() {
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [reciters, setReciters] = useState<Reciter[]>([]);
  const [mode, setMode] = useState<Mode>('reciter');
  const [reciter, setReciter] = useState(8);
  const [surah, setSurah] = useState(112);
  const [from, setFrom] = useState(1);
  const [count, setCount] = useState(4);
  const [trim, setTrim] = useState<{ startWord: number; firstLen: number } | null>(null); // recitation begins inside the first ayah
  const [trimOn, setTrimOn] = useState(true);
  const [raw, setRaw] = useState<Verse[]>([]); // the ayahs as they are; what shows is worked out below
  const [cuts, setCuts] = useState<Record<string, Range>>({}); // words kept per ayah ("surah:ayah")
  const [trEdits, setTrEdits] = useState<Record<string, string>>({}); // English written for a shortened ayah
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState<Busy>(null);

  const [file, setFile] = useState<File | null>(null);
  const [audio, setAudio] = useState<AudioBuffer | null>(null);
  const [autoDetect, setAutoDetect] = useState(false);
  const [audioUrl, setAudioUrl] = useState('');
  const [wave, setWave] = useState<Float32Array | null>(null);
  const [sync, setSync] = useState<Sync | null>(null);
  const [syncNote, setSyncNote] = useState('');
  const [transcript, setTranscript] = useState<Word[] | null>(null);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [pendingSync, setPendingSync] = useState(false);

  const [clips, setClips] = useState<Clip[]>([]);
  const [clipVol, setClipVol] = useState(0); // the clips' own sound under the recitation, 0 = off
  const [phone, setPhone] = useState(() => (FORCED ? FORCED === '1' : isNative() || (!IS_ELECTRON && matchMedia(PHONE_Q).matches)));
  useEffect(() => {
    if (FORCED || IS_ELECTRON || isNative()) return;
    const m = matchMedia(PHONE_Q);
    const f = () => setPhone(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  const [lang, setLang] = useState<Lang>(() => {
    try { return localStorage.getItem('ayahsync-lang') === 'ar' ? 'ar' : 'en'; } catch { return 'en'; }
  });
  const [tlZoom, setTlZoom] = useState(1);
  const [tab, setTab] = useState(0);
  const t = (k: string) => (lang === 'ar' ? AR[k] ?? k : k);
  const nn = (x: string | number) => String(x); // Western digits everywhere, Arabic included
  const pickLang = (l: Lang) => {
    setLang(l);
    try { localStorage.setItem('ayahsync-lang', l); } catch { /* ignore */ }
  };
  const [style, setStyle] = useState<Style>({ textColor: '#ffffff', fontScale: 1, trScale: 1, showTranslation: true, showNumber: true, dim: 0, hPos: 0.5, vPos: 0.5, tajweed: false, wordHighlight: true, anim: 'ayah-blur', font: 'noto-sans' });

  const [orientation, setOrientation] = useState<Orientation>('vertical');
  const [quality, setQuality] = useState<Quality>('hd');
  const [progress, setProgress] = useState<number | null>(null);
  const abort = useRef<AbortController | null>(null);

  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const audioEl = useRef<HTMLAudioElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  // the ayahs as shown: words cut at either end, and the recognised start inside the first ayah
  const { verses, ranges } = useMemo(() => {
    const rs: (Range | null)[] = [];
    const vs = raw.map((v, i) => {
      const k = `${surah}:${v.n}`;
      let r: Range | null = cuts[k] ?? null;
      if (!r && i === 0 && trim && trimOn) {
        const n = verseWords(v).length;
        if (n === trim.firstLen && trim.startWord < n) r = [trim.startWord, n - 1]; // text does not line up: show the whole ayah
      }
      rs.push(r);
      const cv = cutVerse(v, r);
      return k in trEdits ? { ...cv, translation: trEdits[k] } : cv;
    });
    return { verses: vs, ranges: rs };
  }, [raw, cuts, trEdits, trim, trimOn, surah]);

  const key = `${surah}:${from}:${count}`;
  const activeSync = sync && sync.key === key ? sync : null;
  const versesReady = verses.length === count && verses[0]?.n === from;

  useEffect(() => {
    fetchChapters().then(setChapters).catch((e) => setStatus(String(e)));
    fetchReciters().then(setReciters).catch(() => {});
  }, []);

  const chapter = chapters.find((c) => c.id === surah);
  const maxCount = chapter ? chapter.verses_count - from + 1 : 1;

  // load verse text for the selection
  useEffect(() => {
    if (!chapter) return;
    const f = Math.min(from, chapter.verses_count);
    const c = Math.max(1, Math.min(count, chapter.verses_count - f + 1));
    if (f !== from) return setFrom(f);
    if (c !== count) return setCount(c);
    let live = true;
    fetchVerses(surah, f, c)
      .then((v) => live && (setRaw(v), setStatus('')))
      .catch((e) => live && setStatus(String(e)));
    return () => void (live = false);
  }, [surah, from, count, chapter]);

  const useAudio = (buf: AudioBuffer, url: string) => {
    setAudio(buf);
    setWave(calcPeaks(buf, 4000));
    setAudioUrl((old) => (old && URL.revokeObjectURL(old), url));
    setTime(0);
  };

  // reciter mode: fetch the reciter's verses; timing is exact
  useEffect(() => {
    if (mode !== 'reciter' || !chapter || count < 1 || from > chapter.verses_count) return;
    let live = true;
    const k = `${surah}:${from}:${count}`;
    const t = setTimeout(async () => {
      try {
        setBusy({ text: 'Loading recitation…', frac: 0 });
        const r = await loadReciterAudio(reciter, surah, from, count, (d, n) => live && setBusy({ text: 'Loading recitation…', frac: d / n }));
        if (!live) return;
        useAudio(r.buffer, URL.createObjectURL(toWav(r.buffer)));
        setSync({ starts: r.starts, end: r.end, key: k, words: r.words });
        setSyncNote('');
      } catch (e) {
        live && setStatus(String((e as Error).message ?? e));
      }
      live && setBusy(null);
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, reciter, surah, from, count, chapter]);

  const switchMode = (m: Mode) => {
    if (m === mode) return;
    pause();
    setMode(m);
    setAudio(null);
    setWave(null);
    setSync(null);
    setFile(null);
    setTranscript(null);
    setCandidates(null);
    setSyncNote('');
    setAudioUrl((old) => (old && URL.revokeObjectURL(old), ''));
  };

  const onAudio = async (f: File) => {
    setFile(f);
    setTrim(null); // a new recording starts with no cut from the last one
    setSync(null);
    setTranscript(null);
    setCandidates(null);
    setSyncNote('');
    setStatus('Decoding audio…');
    try {
      const buf = await decodeAudio(f);
      // a saved reel is a video: play its sound as plain audio, which every phone can play
      useAudio(buf, URL.createObjectURL(f.type.startsWith('video/') ? toWav(buf) : f));
      setStatus('');
      setAutoDetect(true);
    } catch (e) {
      setStatus(`Could not decode that audio file: ${e}`);
    }
  };

  const onBg = async (f: File) => {
    try {
      const c = await makeClip(f);
      setClips((old) => (old.forEach((o) => URL.revokeObjectURL(o.url)), [c]));
    } catch (e) {
      setStatus(String((e as Error).message ?? e));
    }
  };
  const addClips = async (fs: File[]) => {
    for (const f of fs) {
      try {
        const c = await makeClip(f);
        setClips((old) => [...old, c]);
      } catch (e) {
        setStatus(String((e as Error).message ?? e));
      }
    }
  };

  const ensureTranscript = async (): Promise<Word[]> => {
    if (transcript) return transcript;
    const pcm = await to16k(audio!);
    const words = await transcribe(pcm, (text, frac) => setBusy({ text, frac }));
    setTranscript(words);
    return words;
  };

  const runDetect = async (auto = false) => {
    if (!audio) return;
    setStatus('');
    setCandidates(null);
    try {
      setBusy({ text: 'Preparing…' });
      const [idx, words] = await Promise.all([loadIndex(), ensureTranscript()]);
      const found = detect(idx, words);
      if (auto && found.length) {
        confirm(found[0]);
        setBusy(null);
        return;
      }
      setCandidates(found);
      if (!found.length) setStatus('Could not recognise which surah this is. Pick it yourself below, then press Sync.');
    } catch (e) {
      setStatus(`Recognition failed: ${(e as Error).message ?? e}`);
    }
    setBusy(null);
  };

  useEffect(() => {
    if (autoDetect && audio) {
      setAutoDetect(false);
      void runDetect(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoDetect, audio]);

  const confirm = (c: Candidate) => {
    setSurah(c.surah);
    setFrom(c.from);
    setTrim(c.startWord >= 2 ? { startWord: c.startWord, firstLen: c.firstLen } : null);
    setTrimOn(true);
    setCount(c.to - c.from + 1);
    setCandidates(null);
    setPendingSync(true);
  };

  const quickSync = () => {
    if (!audio || !versesReady) return;
    setStatus('');
    const r = silenceSplit(audio, verses.map((v) => v.text.length));
    setSync({ starts: r.starts, end: r.end, key });
    setSyncNote(['Method: pauses in the audio.', r.note].filter(Boolean).join(' '));
    seek(Math.max(0, r.starts[0]));
  };

  const runSync = async () => {
    if (!audio || !versesReady) return;
    setStatus('');
    try {
      setBusy({ text: 'Preparing…' });
      const words = await ensureTranscript();
      const r = alignVerses(verses.map((v) => v.text), words);
      setSync({ starts: r.starts, end: r.end, key, order: r.order });
      const pct = Math.round(r.ratio * 100);
      setSyncNote(`Method: Quran recognition, ${pct}% of words matched.${pct < 60 ? ' Low match, check the timeline.' : ''}`);
      seek(Math.max(0, r.starts[0]));
    } catch (e) {
      setStatus(`Recognition failed (${(e as Error).message ?? e}); used pauses in the audio instead.`);
      quickSync();
    }
    setBusy(null);
  };

  // after the user confirms a detected range, sync as soon as its verses are loaded
  useEffect(() => {
    if (pendingSync && versesReady && audio) {
      setPendingSync(false);
      void runSync();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSync, versesReady, audio]);

  // each marker shows one ayah (order); word timings belong to the ayah, cut the same way as its text
  const segOrder = useMemo(() => (activeSync ? activeSync.order ?? activeSync.starts.map((_, i) => i) : []), [activeSync]);
  const scene: Scene = useMemo(() => {
    const ws = activeSync?.words;
    return {
      verses: activeSync?.order ? activeSync.order.map((k) => verses[k]).filter(Boolean) : verses,
      starts: activeSync?.starts ?? [],
      end: activeSync?.end ?? 0,
      style,
      words: ws ? segOrder.map((k) => cutTimes(ws[k], ranges[k], raw[k] ? verseWords(raw[k]).length : 0) ?? null) : undefined,
    };
  }, [verses, activeSync, style, segOrder, ranges, raw]);
  const vStart = activeSync && audio ? exportRange(scene, audio.duration)[0] : 0; // the video starts here on the recitation's clock

  // markers: adding or deleting one never changes which ayah any other marker shows
  const addMarker = (t: number): number | null => {
    if (!activeSync || t >= activeSync.end - 0.1 || activeSync.starts.some((s) => Math.abs(s - t) < 0.15)) return null;
    const starts = [...activeSync.starts], order = [...segOrder];
    let k = starts.length - 1;
    while (k >= 0 && starts[k] > t) k--;
    starts.splice(k + 1, 0, t);
    order.splice(k + 1, 0, order[Math.max(0, k)]);
    setSync({ ...activeSync, starts, order });
    return k + 1;
  };
  const deleteMarker = (i: number) => {
    if (!activeSync || activeSync.starts.length <= 1 || i < 0 || i >= activeSync.starts.length) return;
    const starts = activeSync.starts.filter((_, j) => j !== i), order = segOrder.filter((_, j) => j !== i);
    setSync({ ...activeSync, starts, order });
  };
  const setMarkerAyah = (i: number, k: number) => {
    if (!activeSync || i < 0 || i >= activeSync.starts.length) return;
    const order = [...segOrder];
    order[i] = Math.max(0, Math.min(verses.length - 1, k));
    setSync({ ...activeSync, order });
  };

  const [pw, ph] = orientation === 'vertical' ? [540, 960] : [960, 540];

  const guides = useRef({ x: false, y: false });
  const dragPos = useRef<{ px: number; py: number; h: number; v: number } | null>(null);
  const onCanvasDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragPos.current = { px: e.clientX, py: e.clientY, h: style.hPos, v: style.vPos };
  };
  const onCanvasMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragPos.current;
    if (!d) return;
    const r = e.currentTarget.getBoundingClientRect();
    const snap = (v: number) => (Math.abs(v - 0.5) < 0.025 ? 0.5 : Math.min(0.95, Math.max(0.05, v)));
    const h = snap(d.h + (e.clientX - d.px) / r.width);
    const v = snap(d.v + (e.clientY - d.py) / r.height);
    guides.current = { x: h === 0.5, y: v === 0.5 };
    setStyle((st) => ({ ...st, hPos: h, vPos: v }));
  };
  const onCanvasUp = () => {
    dragPos.current = null;
    guides.current = { x: false, y: false };
    setStyle((st) => ({ ...st }));
  };

  useEffect(() => {
    for (const c of clips) if (c.el instanceof HTMLVideoElement) {
      c.el.loop = clips.length === 1;
      c.el.muted = clipVol === 0;
      c.el.volume = Math.min(1, clipVol);
    }
    // videos of removed clips leave the hidden holder
    const keep = new Set(clips.map((c) => c.el));
    document.querySelectorAll('#nour-clips video').forEach((v) => { if (!keep.has(v as HTMLVideoElement)) (v.remove(), (v as HTMLVideoElement).removeAttribute('src')); });
  }, [clips, clipVol]);
  // a clip whose picture arrives late (phones) redraws the preview when it does
  useEffect(() => {
    const vids = clips.map((c) => c.el).filter((e): e is HTMLVideoElement => e instanceof HTMLVideoElement);
    const redraw = () => { if (!playing) drawRef.current?.(audioEl.current?.currentTime ?? 0); };
    vids.forEach((v) => (v.addEventListener('loadeddata', redraw), v.addEventListener('seeked', redraw)));
    return () => vids.forEach((v) => (v.removeEventListener('loadeddata', redraw), v.removeEventListener('seeked', redraw)));
  }, [clips, playing]);

  const draw = useCallback(
    (t: number) => {
      const c = canvas.current;
      if (!c) return;
      const ctx = c.getContext('2d')!;
      const at = clipAt(clips, t - vStart);
      const pic = at?.clip.el ?? null;
      if (pic instanceof HTMLVideoElement && !playing && Math.abs(pic.currentTime - at!.local) > 0.05) {
        pic.onseeked = () => ((pic.onseeked = null), draw(t));
        pic.currentTime = at!.local;
      }
      drawBackground(ctx, c.width, c.height, pic, style.dim);
      const a = (activeSync ? activeAt(scene, t) : null) ?? (versesReady && !playing && (mode === 'reciter' || activeSync) && (!activeSync || t < activeSync.starts[0] + 0.3) ? { i: 0, alpha: 1 } : null);
      if (a && scene.verses[a.i]) drawVerse(ctx, c.width, c.height, scene.verses[a.i], style, a.alpha, 't' in a ? { p: a.p, t: a.t, times: scene.words?.[a.i] } : undefined);
      const gd = guides.current;
      if (gd.x || gd.y) {
        ctx.save();
        ctx.strokeStyle = '#ff3b6b';
        ctx.lineWidth = Math.max(2, c.width / 400);
        ctx.setLineDash([c.width / 60, c.width / 90]);
        ctx.beginPath();
        if (gd.x) (ctx.moveTo(c.width / 2, 0), ctx.lineTo(c.width / 2, c.height));
        if (gd.y) (ctx.moveTo(0, c.height / 2), ctx.lineTo(c.width, c.height / 2));
        ctx.stroke();
        ctx.restore();
      }
    },
    [clips, vStart, style, scene, activeSync, verses, versesReady, playing, mode],
  );
  const drawRef = useRef(draw);
  drawRef.current = draw;

  useEffect(() => {
    document.fonts.load(`48px "${FONTS[style.font].load}"`).then(() => draw(audioEl.current?.currentTime ?? 0));
  }, [draw, pw, ph]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const loop = () => {
      const t = audioEl.current?.currentTime ?? 0;
      setTime(t);
      syncClips(t);
      draw(t);
      if (audioEl.current && activeSync && t > activeSync.end + 0.8) return pause();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, draw]);

  const play = () => {
    const el = audioEl.current;
    if (el && (el.ended || (activeSync && el.currentTime >= activeSync.end - 0.05))) {
      const t0 = activeSync ? Math.max(0, activeSync.starts[0] - 0.2) : 0;
      el.currentTime = t0;
      setTime(t0);
    }
    if (mode === 'upload' && !activeSync) setStatus('Your text will appear once the surah is recognised. If it does not, press Detect surah & ayah on the Recitation tab.');
    syncClips(audioEl.current?.currentTime ?? 0);
    void audioEl.current?.play();
    setPlaying(true);
  };
  // while playing: only the clip on screen plays, kept in step with the recitation
  function syncClips(t: number) {
    const at = clipAt(clips, t - vStart);
    for (const c of clips) {
      if (!(c.el instanceof HTMLVideoElement)) continue;
      if (at && c === at.clip) {
        if (Math.abs(c.el.currentTime - at.local) > 0.3) c.el.currentTime = at.local;
        if (c.el.paused) void c.el.play().catch(() => {});
      } else if (!c.el.paused) c.el.pause();
    }
  }
  function pause() {
    for (const c of clips) if (c.el instanceof HTMLVideoElement) c.el.pause();
    audioEl.current?.pause();
    setPlaying(false);
  }
  const seek = (t: number) => {
    if (audioEl.current) audioEl.current.currentTime = t;
    setTime(t);
    requestAnimationFrame(() => draw(t));
  };

  // Credit required by Quran Foundation's terms: in the app, and with every shared video
  const reciterName = mode === 'reciter' ? reciters.find((r) => r.id === reciter)?.name : undefined;
  type Credit = [string, string];
  const credits = ([
    ['Quran data provided by', 'Quran Foundation (quran.foundation)'],
    reciterName && ['Recitation:', reciterName],
    style.showTranslation && ['Translation:', 'Saheeh International'],
  ].filter(Boolean) as Credit[]);
  const creditsAr = ([
    ['بيانات القرآن مقدّمة من', 'Quran Foundation'],
    reciterName && ['التلاوة:', reciterName],
    style.showTranslation && ['الترجمة:', 'Saheeh International'],
  ].filter(Boolean) as Credit[]);
  const shareText = `${chapters.find((c) => c.id === surah)?.name_simple ?? `Surah ${surah}`} ${from}–${from + count - 1}\n${credits.map((c) => c.join(' ')).join('\n')}`;
  const videoName = `surah-${surah}-${from}-${from + count - 1}-${orientation}-${quality}.mp4`;
  const makeVideo = async (): Promise<Blob | null> => {
    if (!audio || !activeSync) return null;
    pause();
    abort.current = new AbortController();
    setProgress(0);
    try {
      const sound = await mixClipSound(audio, clips, clipVol, vStart);
      const bgAt = (tt: number) => { const a = clipAt(clips, tt); return a ? { el: a.clip.el, local: a.local } : null; };
      const blob = await exportVideo({ scene, audio: sound, bg: null, bgAt, orientation, quality, fps: 30, onProgress: setProgress, signal: abort.current.signal });
      setStatus('');
      return blob;
    } catch (e) {
      setStatus((e as Error).name === 'AbortError' ? 'Export cancelled.' : `Export failed: ${e}`);
      return null;
    } finally {
      setProgress(null);
    }
  };
  const doExport = async () => {
    const blob = await makeVideo();
    if (blob) save(blob, videoName);
  };

  const doPngs = async () => {
    setStatus('Rendering PNGs…');
    save(await exportPngs(scene, surah, orientation, quality), `surah-${surah}-${from}-${from + count - 1}-png.zip`);
    setStatus('');
  };

  const [ew, eh] = dims(orientation, quality);
  const set = <K extends keyof Style>(k: K, v: Style[K]) => setStyle((s) => ({ ...s, [k]: v }));
  const chapterName = (n: number) => chapters.find((c) => c.id === n)?.name_simple ?? `Surah ${n}`;

  const versePicker = (
    <>
      <label>
        {t('Surah')}
        <select
          value={surah}
          onChange={(e) => {
            setSurah(+e.target.value);
            setFrom(1);
            setTrim(null);
          }}
        >
          {chapters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.id}. {c.name_simple} — {c.name_arabic}
            </option>
          ))}
        </select>
      </label>
      <div className="row">
        <label>
          {t('From ayah')}
          <select value={from} onChange={(e) => (setFrom(+e.target.value), setTrim(null))}>
            {Array.from({ length: chapter?.verses_count ?? 1 }, (_, i) => (
              <option key={i} value={i + 1}>{nn(i + 1)}</option>
            ))}
          </select>
        </label>
        <label>
          {t('How many')}
          <input type="number" min={1} max={maxCount} value={count} onChange={(e) => setCount(Math.max(1, +e.target.value || 1))} />
        </label>
      </div>
    </>
  );

  if (phone)
    return (
      <Phone
        c={{
          lang, pickLang, t, chapters, reciters, chapterName, mode, switchMode, reciter, setReciter,
          surah, pickSurah: (n) => (setSurah(n), setFrom(1), setTrim(null)), from, pickFrom: (n) => (setFrom(n), setTrim(null)), count, setCount, maxCount, versesCount: chapter?.verses_count ?? 1,
          audio, wave, file, onAudio, runDetect: () => void runDetect(), candidates, confirm, runSync: () => void runSync(), quickSync, syncNote,
          versesReady, busy, status, setStatus, tr: (s) => trMsg(s, lang), style, set,
          clips, setClips, addClips: (f) => addClips(f), clipVol, setClipVol,
          orientation, setOrientation, quality, setQuality, ew, eh,
          progress, cancelExport: () => abort.current?.abort(), makeVideo, videoName, credits: lang === 'ar' ? creditsAr : credits, shareText, savePngs: () => void doPngs(), saveBlob: save,
          activeSync, scene, time, playing, play, pause, seek,
          onMarkers: (starts, end) => activeSync && (setSync({ ...activeSync, starts, end, key }), draw(time)),
          addMarker, deleteMarker, setMarkerAyah, segOrder,
          surahKey: (n) => `${surah}:${n}`, raw, verses, ranges,
          setCut: (k, r) => setCuts((o) => { const n = { ...o }; if (r) n[k] = r; else delete n[k]; return n; }),
          trEdits, setTrEdit: (k, s) => setTrEdits((o) => { const n = { ...o }; if (s === null) delete n[k]; else n[k] = s; return n; }),
          canvas, pw, ph, onCanvasDown, onCanvasMove, onCanvasUp, audioEl, audioUrl,
        }}
      />
    );

  return (
    <div className="app" lang={lang}>
      <aside dir={lang === 'ar' ? 'rtl' : 'ltr'}>
        <div className="head">
          <h1><img className="logo" src={`${import.meta.env.BASE_URL}nour-logo.png`} alt="Nour نور" /></h1>
          <div className="row" style={{ gap: 8 }}>
            <Design lang={lang} />
            <button className="lang" onClick={() => pickLang(lang === 'ar' ? 'en' : 'ar')}>{lang === 'ar' ? 'English' : 'العربية'}</button>
          </div>
        </div>
        <div className="tabs4" role="tablist">
          {[0, 1, 2, 3].map((i) => (
            <button key={i} role="tab" aria-selected={tab === i} className={tab === i ? 'on' : ''} onClick={() => setTab(i)}>
              {t(['1 · Background', '2 · Recitation', '3 · Text', '4 · Export'][i]).replace(/^[^·]*·\s*/, '')}
            </button>
          ))}
        </div>

        <section className={tab === 0 ? 'on' : ''}>
          <h2>{t('1 · Background')}</h2>
          <input type="file" accept="image/*,video/*" onChange={(e) => e.target.files?.[0] && onBg(e.target.files[0])} />
          <label>
            {t('Darken')}{lang === 'ar' ? '' : ' (optional)'} {nn(Math.round(style.dim * 100))}%
            <input type="range" min={0} max={0.85} step={0.05} value={style.dim} onChange={(e) => set('dim', +e.target.value)} />
          </label>
        </section>

        <section className={tab === 1 ? 'on' : ''}>
          <h2>{t('2 · Recitation')}</h2>
          <div className="tabs">
            <button className={mode === 'reciter' ? 'on' : ''} onClick={() => switchMode('reciter')}>
              {t('Choose a reciter')}
            </button>
            <button className={mode === 'upload' ? 'on' : ''} onClick={() => switchMode('upload')}>
              {t('Upload my voice')}
            </button>
          </div>

          {mode === 'reciter' ? (
            <>
              <label>
                {t('Reciter')}
                <select value={reciter} onChange={(e) => setReciter(+e.target.value)}>
                  {reciters.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
              {versePicker}
            </>
          ) : (
            <>
              <input type="file" accept="audio/*,video/*" onChange={(e) => e.target.files?.[0] && onAudio(e.target.files[0])} />
              <p className="hint">Audio or video. From Instagram: Share, Save the reel, then choose it here.</p>
              <button className="primary" disabled={!audio || !!busy} onClick={() => runDetect()}>
                {t('Detect surah & ayah')}
              </button>
              <p className="hint">{t('First time downloads a Quran recognition model (about 150 MB), then it works from the browser cache.')}</p>
              {candidates && candidates.length > 0 && (
                <div className="cands">
                  <p className="hint">{t('Is this it? Tap to confirm and sync.')}</p>
                  {candidates.map((c) => (
                    <button key={`${c.surah}:${c.from}-${c.to}`} onClick={() => confirm(c)}>
                      <b>{chapterName(c.surah)}</b> · {t('ayah')} {nn(c.from)}
                      {c.to > c.from ? `–${nn(c.to)}` : ''}
                      <span>{nn(Math.round(c.score * 100))}%</span>
                    </button>
                  ))}
                </div>
              )}
              <h2 className="sub">{t('Or set it yourself')}</h2>
              {versePicker}
              <div className="row">
                <button disabled={!audio || !versesReady || !!busy} onClick={runSync}>
                  {t('Sync')}
                </button>
                <button disabled={!audio || !versesReady || !!busy} onClick={quickSync}>
                  {t('Quick sync (no AI)')}
                </button>
              </div>
            </>
          )}
          {mode === 'upload' && trim && (
            <label className="chk">
              <input
                type="checkbox"
                checked={trimOn}
                onChange={(e) => (setTrimOn(e.target.checked), setPendingSync(true))}
              />
              {t('Start the first ayah where the recitation begins')}
            </label>
          )}
          {syncNote && <p className="hint">{syncNote}</p>}
        </section>

        <section className={tab === 2 ? 'on' : ''}>
          <h2>{t('3 · Text')}</h2>
          <div className="row">
            <label>
              {t('Colour')}
              <input type="color" value={style.textColor} onChange={(e) => set('textColor', e.target.value)} />
            </label>
            <label>
              {t('Arabic size')} {nn(style.fontScale.toFixed(2))}×
              <input type="range" min={0.4} max={1.6} step={0.05} value={style.fontScale} onChange={(e) => set('fontScale', +e.target.value)} />
            </label>
            <label>
              {t('English size')} {nn(style.trScale.toFixed(2))}×
              <input type="range" min={0.5} max={2.5} step={0.05} value={style.trScale} onChange={(e) => set('trScale', +e.target.value)} />
            </label>
          </div>
          <div className="row">
            <span className="hint">{t('Drag the text on the preview to place it. Guide lines show when it is centred.')}</span>
            <button onClick={() => setStyle((st) => ({ ...st, hPos: 0.5, vPos: 0.5 }))}>{t('Centre text')}</button>
          </div>
          <label>
            {t('Text animation')}
            <select value={style.anim} onChange={(e) => set('anim', e.target.value as Style['anim'])}>
              <option value="word-blur">{t('Word by word · slow blur reveal')}</option>
              <option value="ayah-blur">{t('Ayah by ayah · slow blur reveal')}</option>
              <option value="word">{t('Word by word · quick fade')}</option>
              <option value="ayah">{t('Whole ayah · plain')}</option>
            </select>
          </label>
          <label>
            {t('Font')}
            <select value={style.font} onChange={(e) => set('font', e.target.value as Style['font'])}>
              {(Object.keys(FONTS) as (keyof typeof FONTS)[]).map((k) => (
                <option key={k} value={k}>{FONTS[k].label}</option>
              ))}
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={style.showTranslation} onChange={(e) => set('showTranslation', e.target.checked)} /> {t('English translation')}
          </label>
          <label className="check">
            <input type="checkbox" checked={style.tajweed} onChange={(e) => set('tajweed', e.target.checked)} /> {t('Tajweed colours')}
          </label>
          <label className="check">
            <input type="checkbox" checked={style.wordHighlight} onChange={(e) => set('wordHighlight', e.target.checked)} /> {t('Word-by-word highlight')}
          </label>
          <label className="check">
            <input type="checkbox" checked={style.showNumber} onChange={(e) => set('showNumber', e.target.checked)} /> {t('Verse number')}
          </label>
        </section>

        <section className={tab === 3 ? 'on' : ''}>
          <h2>{t('4 · Export')}</h2>
          <div className="row">
            <label>
              {t('Format')}
              <select value={orientation} onChange={(e) => setOrientation(e.target.value as Orientation)}>
                <option value="vertical">{t('Vertical 9:16')}</option>
                <option value="landscape">{t('Landscape 16:9')}</option>
              </select>
            </label>
            <label>
              {t('Quality')}
              <select value={quality} onChange={(e) => setQuality(e.target.value as Quality)}>
                <option value="hd">HD 1080p</option>
                <option value="2k">2K 1440p</option>
              </select>
            </label>
          </div>
          <p className="hint">
            {t('Output')} {nn(ew)}×{nn(eh)}
          </p>
          {progress === null ? (
            <>
              <button className="primary" disabled={!activeSync || !audio || !!busy} onClick={doExport}>
                {t('Export MP4')}
              </button>
              <button disabled={!versesReady} onClick={doPngs}>
                {t('Export transparent PNGs (zip)')}
              </button>
            </>
          ) : (
            <>
              <progress value={progress} max={1} />
              <button onClick={() => abort.current?.abort()}>{t('Cancel')}</button>
            </>
          )}
        </section>
        {busy && (
          <div className="busy">
            <p>{trMsg(busy.text, lang)}</p>
            {busy.frac !== undefined && <progress value={busy.frac} max={1} />}
          </div>
        )}
        {status && <p className="status">{trMsg(status, lang)}</p>}
        <div className="bar">
          <div className="barhead">
            <label>
              {t('Zoom')}
              <input type="range" min={1} max={20} step={0.5} value={tlZoom} onChange={(e) => setTlZoom(+e.target.value)} />
            </label>
            <span className="hint">
              {audio && wave && activeSync
                ? t('Drag yellow markers to fix a verse start; red marks the end. Click to seek.')
                : t(mode === 'reciter' ? 'Pick a reciter and verses; the timeline appears here.' : audio ? 'Your recitation is loaded. Detect the surah or press Sync to place the verses.' : 'Upload a recitation and detect or set the verses to see the timeline.')}
            </span>
          </div>
          <div className="tlrow">
            <div className="pctl">
              <button disabled={!audio} onClick={playing ? pause : play}>
                {playing ? t('Pause') : t('Play')}
              </button>
              <span className="hint">{time.toFixed(1)}s</span>
            </div>
        {audio && wave ? (
          <Timeline
            peaks={wave}
            duration={audio.duration}
            starts={activeSync?.starts ?? []}
            end={activeSync?.end ?? audio.duration}
            plain={!activeSync}
            labels={scene.verses.map((v) => v.n)}
            time={time}
            onSeek={seek}
            lang={lang}
            zoom={tlZoom}
            onChange={(starts, end) => activeSync && (setSync({ ...activeSync, starts, end, key }), draw(time))}
          />
        ) : <div className="tl-wrap" />}
          </div>
          <footer className="dua">صدقة عن أمواتنا وأموات المسلمين أجمعين</footer>
          <Credits items={lang === 'ar' ? creditsAr : credits} className="credits" rtl={lang === 'ar'} />
        </div>
      </aside>

      <main>
        <div className="pv">
          <canvas ref={canvas} width={pw} height={ph} className={orientation} style={{ cursor: 'move', touchAction: 'none' }} onPointerDown={onCanvasDown} onPointerMove={onCanvasMove} onPointerUp={onCanvasUp} onPointerCancel={onCanvasUp} />
        </div>
        <audio ref={audioEl} src={audioUrl || undefined} onEnded={pause} />
      </main>
    </div>
  );
}
