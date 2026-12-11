import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPE, type ReactNode, type RefObject } from 'react';
import Timeline from './Timeline';
import { FONTS, type Scene, type Style } from './lib/render';
import type { Chapter, Verse } from './lib/quran';
import type { Reciter } from './lib/reciters';
import type { Candidate } from './lib/quranIndex';
import type { Clip } from './lib/clips';
import { verseWords, type Range } from './lib/cuts';
import type { Orientation, Quality } from './lib/exporter';
import type { Lang } from './lib/i18n';
import { isNative, nativeShare } from './lib/native';
import './phone.css';

type Sync = { starts: number[]; end: number; key: string; order?: number[] };
/** the Arabic letter, drawn and measured on one canvas so its ink sits exactly in the middle of the circle */
function ArG() {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const cv = ref.current!;
    const dpr = window.devicePixelRatio || 1, S = 36;
    cv.width = cv.height = S * dpr;
    const ctx = cv.getContext('2d')!;
    ctx.scale(dpr, dpr);
    ctx.fillStyle = getComputedStyle(cv).color;
    ctx.font = '500 21px system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'alphabetic';
    const m = ctx.measureText('ع');
    const x = S / 2 - (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2;
    const y = S / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2 - 1.3;
    ctx.fillText('ع', x, y);
  }, []);
  return <canvas ref={ref} className="ar-g" aria-hidden />;
}

export type PhoneCtx = {
  lang: Lang; pickLang: (l: Lang) => void; t: (k: string) => string;
  chapters: Chapter[]; reciters: Reciter[]; chapterName: (n: number) => string;
  mode: 'reciter' | 'upload'; switchMode: (m: 'reciter' | 'upload') => void;
  reciter: number; setReciter: (n: number) => void;
  surah: number; pickSurah: (n: number) => void; from: number; pickFrom: (n: number) => void; count: number; setCount: (n: number) => void; maxCount: number; versesCount: number;
  audio: AudioBuffer | null; wave: Float32Array | null; file: File | null; onAudio: (f: File) => void;
  runDetect: () => void; candidates: Candidate[] | null; confirm: (c: Candidate) => void; runSync: () => void; quickSync: () => void; syncNote: string;
  versesReady: boolean; busy: { text: string; frac?: number } | null; status: string; setStatus: (s: string) => void; tr: (s: string) => string;
  style: Style; set: <K extends keyof Style>(k: K, v: Style[K]) => void;
  clips: Clip[]; setClips: (f: (c: Clip[]) => Clip[]) => void; addClips: (f: File[]) => Promise<void> | void; clipVol: number; setClipVol: (v: number) => void;
  orientation: Orientation; setOrientation: (o: Orientation) => void; quality: Quality; setQuality: (q: Quality) => void; ew: number; eh: number;
  progress: number | null; cancelExport: () => void; makeVideo: () => Promise<Blob | null>; videoName: string; credits: [string, string][]; shareText: string; savePngs: () => void; saveBlob: (b: Blob, name: string) => void;
  activeSync: Sync | null; scene: Scene; time: number; playing: boolean; play: () => void; pause: () => void; seek: (t: number) => void;
  onMarkers: (starts: number[], end: number) => void; addMarker: (t: number) => number | null; deleteMarker: (i: number) => void; setMarkerAyah: (i: number, k: number) => void; segOrder: number[];
  surahKey: (n: number) => string; raw: Verse[]; verses: Verse[]; ranges: (Range | null)[]; setCut: (k: string, r: Range | null) => void; trEdits: Record<string, string>; setTrEdit: (k: string, s: string | null) => void;
  canvas: RefObject<HTMLCanvasElement | null>; pw: number; ph: number;
  onCanvasDown: (e: RPE<HTMLCanvasElement>) => void; onCanvasMove: (e: RPE<HTMLCanvasElement>) => void; onCanvasUp: () => void;
  audioEl: RefObject<HTMLAudioElement | null>; audioUrl: string;
};

type Menu = 'background' | 'recitation' | 'trim' | 'text' | 'export';
const TABS: Menu[] = ['background', 'recitation', 'text', 'export'];
const COLOURS = ['#ffffff', '#f3e6c8', '#f2c86a', '#c4561a', '#1f2a25'];
const ANIMS: [Style['anim'], string][] = [['word-blur', 'Word by word · slow blur reveal'], ['ayah-blur', 'Ayah by ayah · slow blur reveal'], ['word', 'Word by word · quick fade'], ['ayah', 'Whole ayah · plain']];

const I = {
  x: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>,
  chev: <svg className="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="m9 6 6 6-6 6" /></svg>,
  back: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="m15 6-6 6 6 6" /></svg>,
  tick: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 5 5 9-10" /></svg>,
  plus: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>,
  play: <svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l13-7.5z" /></svg>,
  pause: <svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>,
  wave: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2" /></svg>,
  save: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 20h14" /></svg>,
  share: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M12 15V4m0 0L8 8m4-4 4 4M6 12v7h12v-7" /></svg>,
  tabs: [
    <svg key="b" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"><rect x="3.5" y="4.5" width="17" height="15" rx="3" /><path d="m4 16 4.5-4.5 4 4 2.5-2.5 5 5" /><circle cx="15.5" cy="9" r="1.6" /></svg>,
    <svg key="r" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"><path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2" /></svg>,
    <svg key="t" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 19 9 5l5 14M5.8 14h6.4M15 19v-6.5a2.5 2.5 0 0 1 5 0V19m0-3.5c-1.6 0-5 0-5 2" /></svg>,
    <svg key="e" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M12 15V4m0 0L8 8m4-4 4 4M6 12v7h12v-7" /></svg>,
  ],
};

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Whole-row slider: label on one side, value on the other, drag anywhere. */
function Fill({ label, v, shown, onChange }: { label: string; v: number; shown: string; onChange: (v: number) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const lab = useRef<HTMLSpanElement>(null);
  const [w, setW] = useState(340);
  useEffect(() => { const r = new ResizeObserver(() => el.current && setW(el.current.clientWidth)); r.observe(el.current!); return () => r.disconnect(); }, []);
  const rtl = el.current ? getComputedStyle(el.current).direction === 'rtl' : false;
  const at = (e: RPE) => { const r = el.current!.getBoundingClientRect(); const f = (e.clientX - r.left) / r.width; onChange(Math.max(0, Math.min(1, rtl ? 1 - f : f))); };
  const bx = Math.max(26, (w * v)) - 11;
  const low = bx > 12 && bx < 18 + (lab.current?.offsetWidth ?? 90) + 8; // the white bar would cross the label
  return (
    <div ref={el} className={`fs${low ? ' low' : ''}`} style={{ ['--v' as string]: v * 100 }}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); at(e); }}
      onPointerMove={(e) => e.buttons && at(e)}>
      <div className="f" /><span ref={lab}>{label}</span><span className="val">{shown}</span>
    </div>
  );
}

/** A row that opens the phone's own list picker. */
function Pick({ k, value, cur, children, onChange, wide }: { k: string; value: string; cur: string | number; children: ReactNode; onChange: (v: string) => void; wide?: boolean }) {
  return (
    <label className={`rowp${wide ? '' : ' half'}`}>
      <span className="k">{k}</span><span className="v">{value}</span>{I.chev}
      <select className="native" value={String(cur)} onChange={(e) => onChange(e.target.value)}>{children}</select>
    </label>
  );
}

/** Quran Foundation credit line. Each item is isolated and names sit in <bdi>, so Latin names keep their order inside Arabic. */
export function Credits({ items, className, rtl }: { items: [string, string][]; className: string; rtl: boolean }) {
  return (
    <p className={className} dir={rtl ? 'rtl' : 'ltr'}>
      {items.map(([k, v], i) => (
        <span key={i}>{i > 0 && ' · '}<span className="cr">{k} <bdi>{v}</bdi></span></span>
      ))}
    </p>
  );
}

export default function Phone({ c }: { c: PhoneCtx }) {
  const { t } = c;
  const [menu, setMenu] = useState<Menu | null>(null);
  const [switching, setSwitching] = useState(false);
  const [trimTab, setTrimTab] = useState<'words' | 'marks'>('words');
  const [sel, setSel] = useState(0); // chosen marker
  const [tv, setTv] = useState(0); // which ayah is being trimmed
  const [adding, setAdding] = useState(0); // files picked that are still opening: shown as loading tiles at once
  const [splash, setSplash] = useState(true);
  const [selClip, setSelClip] = useState<string | null>(null);
  const [editEn, setEditEn] = useState(false);
  const panelsRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLElement>(null);
  const panelEls = useRef<Record<string, HTMLElement | null>>({});
  const audioInput = useRef<HTMLInputElement>(null);

  useEffect(() => { const k = setTimeout(() => setSplash(false), 2900); return () => clearTimeout(k); }, []);

  // preview: the whole frame fits the screen; with a card open it shrinks to the space above the card
  const root = useRef<HTMLDivElement>(null);
  const topBar = useRef<HTMLDivElement>(null);
  const [vp, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); addEventListener('resize', f); return () => removeEventListener('resize', f); }, []);
  useLayoutEffect(() => {
    const cv = c.canvas.current, box = root.current;
    if (!cv || !box) return;
    const W = box.clientWidth, H = box.clientHeight;
    const cw = Math.min(W, (H * c.pw) / c.ph), ch = (cw * c.ph) / c.pw;
    const top = (H - ch) / 2;
    Object.assign(cv.style, { width: `${cw}px`, height: `${ch}px`, left: `${(W - cw) / 2}px`, top: `${top}px` });
    let tf = 'none';
    const p = menu && panelEls.current[menu], pb = panelsRef.current;
    if (p && pb) {
      const a = (topBar.current?.getBoundingClientRect().bottom ?? 60) + 10;
      const b = pb.getBoundingClientRect().bottom - p.offsetHeight - 12;
      const k = Math.max(0.2, Math.min(1, (b - a) / ch));
      tf = `translateY(${a - top + (b - a - ch * k) / 2}px) scale(${k})`;
    }
    cv.style.transform = tf;
  });

  const tabOf = (m: Menu | null) => (m === 'trim' ? 'recitation' : m);
  // the card grows out of the button that opened it, and shrinks back into it
  const fromTab = (m: Menu) => {
    const b = tabsRef.current?.querySelector<HTMLElement>(`[data-t="${tabOf(m)}"]`), box = panelsRef.current;
    if (!b || !box) return 'inset(0 round 30px)';
    const pr = box.getBoundingClientRect(), br = b.getBoundingClientRect();
    return `inset(calc(100% - 54px) ${Math.max(0, pr.right - br.right)}px 0 ${Math.max(0, br.left - pr.left)}px round 26px)`;
  };
  const open = (name: Menu | null) => {
    const was = menu;
    if (name === was) name = null;
    const nEl = name && panelEls.current[name], wEl = was && panelEls.current[was];
    if (nEl) {
      nEl.style.transition = 'none';
      nEl.style.setProperty('--cf', was ? 'inset(0 round 30px)' : fromTab(name!));
      void nEl.offsetWidth;
      nEl.style.transition = '';
    }
    if (wEl) wEl.style.setProperty('--cf', name ? 'inset(0 round 30px)' : fromTab(was!));
    setSwitching(!!(was && name));
    setMenu(name);
    if (name === 'trim') {
      // start on the ayah being heard
      const seg = c.activeSync ? Math.max(0, c.activeSync.starts.reduce((a, s, i) => (s <= c.time ? i : a), 0)) : 0;
      setTv(c.segOrder[seg] ?? 0);
      setSel(seg);
    }
  };
  const tab = tabOf(menu);
  const ti = tab ? TABS.indexOf(tab) : -1;

  // ---------- mini waveform in the play bar ----------
  const mini = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = mini.current;
    if (!cv) return;
    const W = cv.clientWidth * 2, H = cv.clientHeight * 2;
    cv.width = W; cv.height = H;
    const g = cv.getContext('2d')!;
    g.clearRect(0, 0, W, H);
    if (!c.wave || !c.audio) return;
    const d = c.audio.duration, nb = Math.floor(W / 6), px = (c.time / d) * W;
    for (let i = 0; i < nb; i++) {
      const a0 = Math.floor((i / nb) * c.wave.length), a1 = Math.floor(((i + 1) / nb) * c.wave.length);
      let m = 0;
      for (let k = a0; k < a1; k++) m = Math.max(m, c.wave[k]);
      const hh = Math.max(4, m * H * 0.8);
      g.fillStyle = i * 6 < px ? 'rgba(255,255,255,.92)' : 'rgba(255,255,255,.3)';
      g.beginPath(); g.roundRect(i * 6, (H - hh) / 2, 3, hh, 1.5); g.fill();
    }
    if (c.activeSync) c.activeSync.starts.forEach((s) => { g.fillStyle = '#c4561a'; g.fillRect((s / d) * W - 1, 0, 3, H); });
    g.fillStyle = '#fff'; g.fillRect(px - 2, 0, 4, H);
  }, [c.wave, c.audio, c.time, c.activeSync]);

  // ---------- clips: tap to choose, hold and drag to reorder ----------
  const drag = useRef<{ id: string; timer: number; on: boolean } | null>(null);
  const clipRow = useRef<HTMLDivElement>(null);
  const clipDown = (id: string, e: RPE) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const d = { id, on: false, timer: 0 };
    d.timer = window.setTimeout(() => { d.on = true; setSelClip(id); }, 320);
    drag.current = d;
  };
  const clipMove = (e: RPE) => {
    const d = drag.current;
    if (!d?.on || !clipRow.current) return;
    const items = [...clipRow.current.querySelectorAll<HTMLElement>('[data-clip]')];
    let to = items.findIndex((it) => { const r = it.getBoundingClientRect(); return e.clientX < r.left + r.width / 2; });
    if (getComputedStyle(clipRow.current).direction === 'rtl') to = items.findIndex((it) => { const r = it.getBoundingClientRect(); return e.clientX > r.left + r.width / 2; });
    if (to < 0) to = items.length - 1;
    c.setClips((list) => { const from = list.findIndex((x) => x.id === d.id); if (from === to || from < 0) return list; const n = [...list]; const [m] = n.splice(from, 1); n.splice(to, 0, m); return n; });
  };
  const clipUp = (id: string) => {
    const d = drag.current;
    if (d) clearTimeout(d.timer);
    if (d && !d.on) setSelClip((s) => (s === id ? null : id));
    drag.current = null;
  };

  // ---------- trim: drag the two ends over the ayah's words ----------
  const v = c.raw[tv];
  const words = v ? verseWords(v) : [];
  const vk = v ? c.surahKey(v.n) : '';
  const r: Range = c.ranges[tv] ?? [0, Math.max(0, words.length - 1)];
  const whole = r[0] === 0 && r[1] === words.length - 1;
  const end = useRef<0 | 1 | null>(null);
  const setRange = (a: number, b: number) => {
    const lo = Math.max(0, Math.min(a, b)), hi = Math.min(words.length - 1, Math.max(a, b));
    c.setCut(vk, [lo, hi]); // kept even when whole, so it overrides the recognised start
  };
  const wordAt = (e: RPE) => (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('.ayah .w');
  const tap = useRef<number | null>(null);
  const ayahBox = useRef<HTMLDivElement>(null);
  const onEnd = (i: number) => i === r[0] || i === r[1];
  const ayahDown = (e: RPE) => {
    const w = wordAt(e);
    if (!w) return;
    const i = +w.dataset.i!;
    if (onEnd(i)) {
      end.current = i === r[0] ? 0 : 1;
      e.currentTarget.setPointerCapture(e.pointerId);
    } else tap.current = i;
  };
  const ayahUp = (e: RPE) => {
    const w = wordAt(e);
    if (tap.current !== null && w && +w.dataset.i! === tap.current) {
      const i = tap.current, n: Range = [...r];
      n[Math.abs(i - r[0]) <= Math.abs(i - r[1]) ? 0 : 1] = i;
      setRange(n[0], n[1]);
    }
    tap.current = null;
    end.current = null;
  };
  // a finger on an end drags it instead of scrolling the ayah
  useEffect(() => {
    const el = ayahBox.current;
    if (!el) return;
    const f = (e: TouchEvent) => {
      const w = (e.target as HTMLElement).closest<HTMLElement>('.w');
      if (w && (w.classList.contains('first') || w.classList.contains('last'))) e.preventDefault();
    };
    el.addEventListener('touchstart', f, { passive: false });
    return () => el.removeEventListener('touchstart', f);
  });
  const tlBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = tlBox.current;
    if (!el) return;
    const f = (e: TouchEvent) => {
      const cv = el.querySelector('canvas');
      if (cv && e.touches[0].clientY - cv.getBoundingClientRect().top <= 26) e.preventDefault(); // the marker handles live in the top band
    };
    el.addEventListener('touchstart', f, { passive: false });
    return () => el.removeEventListener('touchstart', f);
  });
  const ayahMove = (e: RPE) => {
    tap.current = null;
    if (end.current === null) return;
    const w = wordAt(e);
    if (!w) return;
    const n: Range = [...r];
    n[end.current] = +w.dataset.i!;
    if (n[0] > n[1]) end.current = end.current ? 0 : 1;
    setRange(n[0], n[1]);
  };

  // ---------- export ----------
  // the video is made once; Share then opens straight away (phones only allow it right after a tap)
  const [ready, setReady] = useState<File | null>(null);
  useEffect(() => setReady(null), [c.scene, c.clips, c.clipVol, c.orientation, c.quality]);
  const canShare = isNative() || (typeof navigator.canShare === 'function' && navigator.canShare({ files: [new File([''], 'x.mp4', { type: 'video/mp4' })] }));
  // iPhone Safari saves downloads to Files; the only way into Photos is the share sheet's "Save Video"
  const iosWeb = !isNative() && canShare && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
  const doSave = async () => {
    const blob = await c.makeVideo();
    if (!blob) return;
    const f = new File([blob], c.videoName, { type: 'video/mp4' });
    setReady(f);
    if (!iosWeb) c.saveBlob(blob, c.videoName);
  };
  // the video alone (no caption), so the sheet offers "Save Video"
  const toPhotos = () => { if (ready) void navigator.share({ files: [ready] }).catch(() => {}); };
  const doShare = () => {
    if (!ready) return;
    if (isNative()) void nativeShare(ready, ready.name, c.shareText).catch(() => {});
    else void navigator.share({ files: [ready], text: c.shareText }).catch(() => {});
  };

  const ar = c.lang === 'ar';
  const segs = c.activeSync?.starts.length ?? 0;
  const selAyah = c.scene.verses[sel]?.n;
  const head = (title: string, back?: Menu) => (
    <div className="mh it">
      {back && <button className="back" onClick={() => open(back)} aria-label={t('Back')}>{I.back}</button>}
      <h3>{title}</h3>
      <button className="x" onClick={() => open(null)} aria-label={t('Close')}>{I.x}</button>
    </div>
  );
  const panel = (m: Menu, kids: ReactNode) => (
    <section ref={(el) => void (panelEls.current[m] = el)} className={`panel glass${menu === m ? ' on' : ''}`} data-m={m}>
      {kids}
    </section>
  );
  const cur = c.clips.find((x) => x.id === selClip);
  const backdrop = c.clips[0]?.thumb;

  return (
    <div ref={root} className={`ph${menu ? (menu === 'trim' ? ' trim-open' : ' menu-open') : ''}${switching ? ' switching' : ''}${splash ? ' intro' : ''}`} dir={ar ? 'rtl' : 'ltr'} lang={c.lang}>
      <div className="backdrop" style={backdrop ? { backgroundImage: `url(${backdrop})` } : undefined} onClick={() => menu && open(null)} />
      <canvas ref={c.canvas} width={c.pw} height={c.ph} className={`pv ${c.orientation}`} style={{ touchAction: 'none' }}
        onPointerDown={c.onCanvasDown} onPointerMove={c.onCanvasMove} onPointerUp={c.onCanvasUp} onPointerCancel={c.onCanvasUp} />

      <div className="top" ref={topBar}>
        <img className="logo" src={`${import.meta.env.BASE_URL}nour-logo.png`} alt="Nour نور" />
        <button className="chip glass" onClick={() => c.pickLang(ar ? 'en' : 'ar')} aria-label={ar ? 'English' : 'العربية'}>{ar ? 'En' : <ArG />}</button>
      </div>

      {(c.busy || c.status) && (
        <div className="toast glass" onClick={() => c.status && c.setStatus('')}>
          <p>{c.tr(c.busy?.text ?? c.status)}</p>
          {c.busy?.frac !== undefined && <i style={{ ['--p' as string]: c.busy.frac }} />}
        </div>
      )}

      <div className="bottom">
        <div className="panels" ref={panelsRef}>
          {panel('background', <>
            {head(t('Background'))}
            <div className="stack">
              <div className="clips it" ref={clipRow} onPointerMove={clipMove}>
                {c.clips.map((x, i) => (
                  <div key={x.id} data-clip className={`clip${i === 0 ? ' first' : ''}${selClip === x.id ? ' on' : ''}`} style={{ backgroundImage: `url(${x.thumb})` }}
                    onPointerDown={(e) => clipDown(x.id, e)} onPointerUp={() => clipUp(x.id)} onPointerCancel={() => clipUp(x.id)}>
                    <span>{i + 1}</span>{x.el instanceof HTMLVideoElement && <em>{fmt(x.dur)}</em>}
                    {selClip === x.id && <button className="rm" onPointerDown={(e) => e.stopPropagation()} onClick={() => { c.setClips((l) => l.filter((y) => y.id !== x.id)); setSelClip(null); }} aria-label={t('Remove')}>{I.x}</button>}
                  </div>
                ))}
                {Array.from({ length: adding }, (_, i) => <div key={`adding-${i}`} className="clip adding" aria-label={t('Adding…')}><i /></div>)}
                <label className="clip add" aria-label={t('Add video')}>{I.plus}
                  <input type="file" accept="video/*,image/*" multiple hidden onChange={(e) => { const fs = [...(e.target.files ?? [])]; e.target.value = ''; if (!fs.length) return; setAdding((n) => n + fs.length); void Promise.resolve(c.addClips(fs)).finally(() => setAdding((n) => Math.max(0, n - fs.length))); }} />
                </label>
              </div>
              <div className="hint it">{c.clips.length > 1 ? t('Clips play one after another. Hold one and drag to change the order.') : t('Add videos or pictures. More than one plays one after another.')}</div>
              {cur && <div className="hint it">{t('Tap ✕ to remove the chosen clip.')}</div>}
              <div className="gap" />
              <div className="it"><Fill label={t("Video's own sound")} v={c.clipVol} shown={c.clipVol === 0 ? t('Off') : `${Math.round(c.clipVol * 100)}%`} onChange={(x) => c.setClipVol(Math.round(x * 20) / 20)} /></div>
              <div className="it"><Fill label={t('Darken')} v={c.style.dim / 0.85} shown={`${Math.round(c.style.dim * 100)}%`} onChange={(x) => c.set('dim', Math.round(x * 0.85 * 100) / 100)} /></div>
            </div>
          </>)}

          {panel('recitation', <>
            {head(t('Recitation'))}
            <div className="stack">
              <div className="seg it">
                <button className={c.mode === 'reciter' ? 'on' : ''} onClick={() => c.switchMode('reciter')}>{t('Reciter')}</button>
                <button className={c.mode === 'upload' ? 'on' : ''} onClick={() => c.switchMode('upload')}>{t('My own voice')}</button>
              </div>
              {c.mode === 'reciter' ? (
                <div className="it">
                  <Pick wide k={t('Reciter')} cur={c.reciter} value={c.reciters.find((x) => x.id === c.reciter)?.name ?? '…'} onChange={(x) => c.setReciter(+x)}>
                    {c.reciters.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </Pick>
                </div>
              ) : (
                <div className="it two">
                  <button className="rowp" onClick={() => audioInput.current?.click()}><span className="k">{t('Recording')}</span><span className="v">{c.file ? c.file.name : t('Choose')}</span>{I.chev}</button>
                  <button className={`mini${c.audio ? ' solid' : ''}`} disabled={!c.audio || !!c.busy} onClick={c.runDetect}>{t('Find surah & ayah')}</button>
                  <input ref={audioInput} type="file" accept="audio/*,video/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) c.onAudio(f); }} />
                </div>
              )}
              {c.mode === 'upload' && c.candidates && c.candidates.length > 0 && (
                <div className="pcands it">
                  {c.candidates.slice(0, 3).map((x) => (
                    <button key={`${x.surah}:${x.from}-${x.to}`} className="rowp" onClick={() => c.confirm(x)}>
                      <span className="v">{c.chapterName(x.surah)} · {x.from}{x.to > x.from ? `–${x.to}` : ''}</span><span className="k">{Math.round(x.score * 100)}%</span>{I.chev}
                    </button>
                  ))}
                </div>
              )}
              <div className="it">
                <Pick wide k={t('Surah')} cur={c.surah} value={`${c.surah} · ${c.chapterName(c.surah)}`} onChange={(x) => c.pickSurah(+x)}>
                  {c.chapters.map((x) => <option key={x.id} value={x.id}>{x.id}. {x.name_simple} — {x.name_arabic}</option>)}
                </Pick>
              </div>
              <div className="two it">
                <Pick k={t('From')} cur={c.from} value={String(c.from)} onChange={(x) => c.pickFrom(+x)}>
                  {Array.from({ length: c.versesCount }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                </Pick>
                <Pick k={t('Ayahs')} cur={c.count} value={String(c.count)} onChange={(x) => c.setCount(+x)}>
                  {Array.from({ length: Math.max(1, c.maxCount) }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
                </Pick>
              </div>
              {c.mode === 'upload' && (
                <div className="two it">
                  <button className="mini" disabled={!c.audio || !c.versesReady || !!c.busy} onClick={c.runSync}>{t('Sync')}</button>
                  <button className="mini" disabled={!c.audio || !c.versesReady || !!c.busy} onClick={c.quickSync}>{t('Quick sync')}</button>
                </div>
              )}
              <button className="rowp go it" disabled={!c.activeSync} onClick={() => open('trim')}><span className="v start">{t('Timing & trim')}</span><span className="k sm">{t('markers, hide words')}</span>{I.chev}</button>
              {c.syncNote && <div className="hint it">{c.tr(c.syncNote)}</div>}
            </div>
          </>)}

          {panel('trim', <>
            {head(t('Timing & trim'), 'recitation')}
            <div className="stack">
              <div className="seg it">
                <button className={trimTab === 'words' ? 'on' : ''} onClick={() => setTrimTab('words')}>{t('Words shown')}</button>
                <button className={trimTab === 'marks' ? 'on' : ''} onClick={() => setTrimTab('marks')}>{t('Ayah markers')}</button>
              </div>
              {trimTab === 'words' ? (
                <div className="it">
                  <div className="step">
                    <button disabled={tv <= 0} onClick={() => (setTv(tv - 1), setEditEn(false))} aria-label={t('Previous ayah')}>{I.back}</button>
                    <span>{t('Ayah')} {v?.n ?? ''}</span>
                    <button disabled={tv >= c.raw.length - 1} onClick={() => (setTv(tv + 1), setEditEn(false))} aria-label={t('Next ayah')}>{I.chev}</button>
                  </div>
                  <div className="ayah" dir="rtl" ref={ayahBox} onPointerDown={ayahDown} onPointerMove={ayahMove} onPointerUp={ayahUp} onPointerCancel={() => ((tap.current = null), (end.current = null))}>
                    {words.map((w, i) => (
                      <span key={i} data-i={i} className={`w${i >= r[0] && i <= r[1] ? ' in' : ''}${i === r[0] ? ' first' : ''}${i === r[1] ? ' last' : ''}`}>{w}{' '}</span>
                    ))}
                  </div>
                  <div className="hint" style={{ margin: '8px 0' }}>{t('Drag the white ends to keep only what is recited.')}</div>
                  <div className="two">
                    <button className={`mini${whole ? ' solid' : ''}`} onClick={() => (setRange(0, words.length - 1), c.setTrEdit(vk, null), setEditEn(false))}>{t('Whole ayah')}</button>
                    <button className={`mini${editEn ? ' solid' : ''}`} disabled={whole && !(vk in c.trEdits)} onClick={() => setEditEn(!editEn)}>{t('English for this part')}</button>
                  </div>
                  {editEn && (
                    <textarea className="en" dir="ltr" value={c.trEdits[vk] ?? v?.translation ?? ''} placeholder={t('Leave empty to hide the English for this ayah')}
                      onChange={(e) => c.setTrEdit(vk, e.target.value)} />
                  )}
                </div>
              ) : (
                <div className="it">
                  {c.audio && c.wave && c.activeSync && (
                    <div className="tlbox" ref={tlBox}>
                      <Timeline peaks={c.wave} duration={c.audio.duration} starts={c.activeSync.starts} end={c.activeSync.end} labels={c.scene.verses.map((x) => x.n)}
                        time={c.time} onSeek={c.seek} lang={c.lang} zoom={Math.max(2, c.audio.duration / 12)} onChange={c.onMarkers} selected={sel} onSelect={setSel} western height={92} />
                    </div>
                  )}
                  <div className="step">
                    <button disabled={sel >= segs || (c.segOrder[sel] ?? 0) <= 0} onClick={() => c.setMarkerAyah(sel, c.segOrder[sel] - 1)} aria-label={t('Previous ayah')}>{I.back}</button>
                    <span>{sel >= segs ? t('End of the video') : `${t('Marker')} ${sel + 1} · ${t('Ayah')} ${selAyah ?? ''}`}</span>
                    <button disabled={sel >= segs || (c.segOrder[sel] ?? 0) >= c.verses.length - 1} onClick={() => c.setMarkerAyah(sel, c.segOrder[sel] + 1)} aria-label={t('Next ayah')}>{I.chev}</button>
                  </div>
                  <div className="hint" style={{ margin: '0 0 8px' }}>{t('Drag a marker to where its ayah starts. Arrows change which ayah it shows.')}</div>
                  <div className="two">
                    <button className="mini solid" onClick={() => { const i = c.addMarker(c.time); if (i !== null) setSel(i); }}>{I.plus}{t('Add at play line')}</button>
                    <button className="mini" disabled={sel >= segs || segs <= 1} onClick={() => { c.deleteMarker(sel); setSel(Math.max(0, sel - 1)); }}>{t('Delete marker')}</button>
                  </div>
                </div>
              )}
            </div>
          </>)}

          {panel('text', <>
            {head(t('Text'))}
            <div className="stack">
              <div className="dots it">
                {COLOURS.map((x) => <button key={x} className={c.style.textColor.toLowerCase() === x ? 'on' : ''} style={{ background: x }} onClick={() => c.set('textColor', x)} aria-label={x} />)}
                <label className={`any${COLOURS.includes(c.style.textColor.toLowerCase()) ? '' : ' on'}`} aria-label={t('Any colour')}>
                  <input type="color" value={c.style.textColor} onChange={(e) => c.set('textColor', e.target.value)} />
                </label>
              </div>
              <div className="it"><Fill label={t('Arabic size')} v={(c.style.fontScale - 0.4) / 1.2} shown={`${Math.round(c.style.fontScale * 100)}%`} onChange={(x) => c.set('fontScale', Math.round((0.4 + x * 1.2) * 20) / 20)} /></div>
              <div className="it"><Fill label={t('English size')} v={(c.style.trScale - 0.5) / 2} shown={`${Math.round(c.style.trScale * 100)}%`} onChange={(x) => c.set('trScale', Math.round((0.5 + x * 2) * 20) / 20)} /></div>
              <div className="it">
                <Pick wide k={t('Font')} cur={c.style.font} value={FONTS[c.style.font].label.split(' (')[0]} onChange={(x) => c.set('font', x as Style['font'])}>
                  {(Object.keys(FONTS) as (keyof typeof FONTS)[]).map((k) => <option key={k} value={k}>{FONTS[k].label}</option>)}
                </Pick>
              </div>
              <div className="it">
                <Pick wide k={t('Motion')} cur={c.style.anim} value={t(ANIMS.find((a) => a[0] === c.style.anim)![1])} onChange={(x) => c.set('anim', x as Style['anim'])}>
                  {ANIMS.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}
                </Pick>
              </div>
              <div className="chips it">
                {([['showTranslation', 'Translation'], ['wordHighlight', 'Highlight'], ['showNumber', 'Ayah number'], ['tajweed', 'Tajweed']] as [keyof Style, string][]).map(([k, l]) => (
                  <button key={k} className={`ct${c.style[k] ? ' on' : ''}`} onClick={() => c.set(k, !c.style[k] as never)}>{I.tick}{t(l)}</button>
                ))}
              </div>
              <div className="hint it prow">{t('Drag the text on the preview to move it.')}
                {(c.style.hPos !== 0.5 || c.style.vPos !== 0.5) && <button className="link" onClick={() => (c.set('hPos', 0.5), c.set('vPos', 0.5))}>{t('Centre')}</button>}
              </div>
            </div>
          </>)}

          {panel('export', <>
            {head(t('Export'))}
            <div className="stack">
              <div className="seg it">
                <button className={c.orientation === 'vertical' ? 'on' : ''} onClick={() => c.setOrientation('vertical')}>{t('Vertical')} 9:16</button>
                <button className={c.orientation === 'landscape' ? 'on' : ''} onClick={() => c.setOrientation('landscape')}>{t('Wide')} 16:9</button>
              </div>
              <div className="seg it">
                <button className={c.quality === 'hd' ? 'on' : ''} onClick={() => c.setQuality('hd')}>HD 1080p</button>
                <button className={c.quality === '2k' ? 'on' : ''} onClick={() => c.setQuality('2k')}>2K 1440p</button>
              </div>
              <div className="hint it">{c.ew} × {c.eh}{c.activeSync ? ` · ${c.scene.verses.length} ${t(c.scene.verses.length === 1 ? 'ayah' : 'ayahs')} · ${fmt(c.activeSync.end - c.activeSync.starts[0] + 1.4)}` : ''}</div>
              {c.progress === null ? (<>
                {iosWeb && ready ? (<>
                  <button className="big primary it" onClick={toPhotos}>{I.save}{t('Save to Photos')}</button>
                  <div className="hint it">{t('Then choose “Save Video”.')} <button className="link" onClick={() => c.saveBlob(ready, ready.name)}>{t('Save to Files instead')}</button></div>
                </>) : (
                  <button className="big primary it" disabled={!c.activeSync || !c.audio || !!c.busy} onClick={doSave}>{I.save}{t(iosWeb ? 'Make video' : 'Save video')}</button>
                )}
                {canShare && <button className="big ghost it" disabled={!ready} onClick={doShare}>{I.share}{ready ? t('Share') : t(iosWeb ? 'Share (after making)' : 'Share (after saving)')}</button>}
                <button className="link it" disabled={!c.versesReady} onClick={c.savePngs}>{t('Text only, as see-through PNGs (zip)')}</button>
              </>) : (<>
                <div className="pbar it"><i style={{ ['--p' as string]: c.progress }} /><span>{Math.round(c.progress * 100)}%</span></div>
                <button className="big ghost it" onClick={c.cancelExport}>{t('Cancel')}</button>
              </>)}
              <p className="pdua it" dir="rtl">صدقة عن أمواتنا وأموات المسلمين أجمعين</p>
              <Credits items={c.credits} className="pcredits it" rtl={ar} />
            </div>
          </>)}
        </div>

        <div className="timeline glass">
          <button className="play" disabled={!c.audio} onClick={c.playing ? c.pause : c.play} aria-label={c.playing ? t('Pause') : t('Play')}>{c.playing ? I.pause : I.play}</button>
          <canvas ref={mini} className="mini-wave" onClick={() => { if (c.activeSync) { setTrimTab('marks'); open('trim'); } }} />
          <span className="time">{fmt(c.time)} / {fmt(c.audio?.duration ?? 0)}</span>
        </div>

        <nav className={`ptabs glass${ti >= 0 ? ' has' : ''}`} ref={tabsRef} style={{ ['--ti' as string]: Math.max(0, ti) }}>
          <div className="lit" />
          {TABS.map((m, i) => (
            <button key={m} data-t={m} className={tab === m ? 'on' : ''} onClick={() => open(m)}>{I.tabs[i]}{t(['Background', 'Recitation', 'Text', 'Export'][i])}</button>
          ))}
        </nav>
      </div>

      {splash && <div className="splash"><img className="star" src={`${import.meta.env.BASE_URL}phone/symbol-white.png`} alt="" /><img className="word" src={`${import.meta.env.BASE_URL}phone/logo-black.png`} alt="Nour" /></div>}
      <audio ref={c.audioEl} src={c.audioUrl || undefined} onEnded={c.pause} />
    </div>
  );
}
