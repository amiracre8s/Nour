import { useEffect, useRef, useState } from 'react';
import type { Lang } from './lib/i18n';

// Live design controls: colours, text size, box shapes, app background. Saved on this computer.
type D = {
  ink: string; accent: string; btn: string;
  panel: string; panelA: number; bar: string; barA: number; wave: string;
  m1: string; m2: string; m3: string; m4: string; mb: string;
  fs: number; rPanel: number; rBox: number; gap: number;
};
export const DEFAULT: D = {
  ink: '#1f2a25', accent: '#c4561a', btn: '#1c1e1d',
  panel: '#ffffff', panelA: 0.55, bar: '#0e0e0e', barA: 0.82, wave: '#ffffff',
  m1: '#ffc58a', m2: '#f5aec6', m3: '#b9ddf4', m4: '#cde6bd', mb: '#f8f5ef',
  fs: 1, rPanel: 32, rBox: 16, gap: 16,
};
const KEY = 'nour-design-v1';
const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};
export function applyDesign(d: D) {
  const s = document.documentElement.style;
  s.setProperty('--ink', d.ink);
  s.setProperty('--accent', d.accent);
  s.setProperty('--dark', d.btn);
  s.setProperty('--glass', rgba(d.panel, d.panelA));
  s.setProperty('--glass-strong', rgba(d.panel, Math.min(1, d.panelA + 0.15)));
  s.setProperty('--bar', rgba(d.bar, d.barA));
  s.setProperty('--wave', d.wave);
  s.setProperty('--m1', d.m1); s.setProperty('--m2', d.m2); s.setProperty('--m3', d.m3); s.setProperty('--m4', d.m4); s.setProperty('--mb', d.mb);
  s.setProperty('--fs', String(d.fs));
  s.setProperty('--r-panel', d.rPanel + 'px');
  s.setProperty('--r-input', d.rBox + 'px');
  s.setProperty('--gap', d.gap + 'px');
  window.dispatchEvent(new Event('nour-design'));
}
export function loadDesign(): D {
  try { return { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return DEFAULT; }
}

// app background image kept in IndexedDB (too big for localStorage)
const idb = (): Promise<IDBDatabase> => new Promise((res, rej) => {
  const r = indexedDB.open('nour', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const kv = async (mode: 'get' | 'put' | 'delete', v?: Blob) => {
  const db = await idb();
  return new Promise<Blob | undefined>((res, rej) => {
    const st = db.transaction('kv', mode === 'get' ? 'readonly' : 'readwrite').objectStore('kv');
    const q = mode === 'get' ? st.get('bg') : mode === 'put' ? st.put(v, 'bg') : st.delete('bg');
    q.onsuccess = () => res(q.result as Blob | undefined);
    q.onerror = () => rej(q.error);
  });
};
let bgUrl = '';
const setBg = (b?: Blob) => {
  if (bgUrl) URL.revokeObjectURL(bgUrl);
  bgUrl = b ? URL.createObjectURL(b) : '';
  if (bgUrl) document.documentElement.style.setProperty('--app-bg', `url(${bgUrl})`);
  else document.documentElement.style.removeProperty('--app-bg');
};
export async function loadBg() { try { setBg(await kv('get')); } catch { /* ignore */ } }

const AR: Record<string, string> = {
  Design: 'التصميم', Colours: 'الألوان', Sizes: 'الأحجام', Text: 'النص', Accent: 'اللون المميز', Buttons: 'الأزرار',
  Panels: 'اللوحات', 'Panel see-through': 'شفافية اللوحات', 'Player bar': 'شريط المشغل', 'Bar see-through': 'شفافية الشريط',
  Waves: 'الموجات', 'Text size': 'حجم النص', 'Panel roundness': 'استدارة اللوحات', 'Box roundness': 'استدارة الصناديق',
  Spacing: 'المسافات', 'App background': 'خلفية التطبيق', 'Choose image': 'اختر صورة', 'Use original': 'الأصلية','Mesh 1': 'لون ١','Mesh 2': 'لون ٢','Mesh 3': 'لون ٣','Mesh 4': 'لون ٤',Base: 'الأساس', 'Reset all': 'إعادة الضبط', Close: 'إغلاق',
};

export default function Design({ lang }: { lang: Lang }) {
  const t = (k: string) => (lang === 'ar' ? AR[k] ?? k : k);
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<D>(loadDesign);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => {
    applyDesign(d);
    try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* ignore */ }
  }, [d]);
  useEffect(() => { loadBg(); }, []);
  const set = <K extends keyof D>(k: K, v: D[K]) => setD((p) => ({ ...p, [k]: v }));
  const col = (k: keyof D, label: string) => (
    <label className="dz">{t(label)}<input type="color" value={d[k] as string} onChange={(e) => set(k, e.target.value as never)} /></label>
  );
  const rng = (k: keyof D, label: string, min: number, max: number, step: number) => (
    <label className="dz">{t(label)} {d[k] as number}<input type="range" min={min} max={max} step={step} value={d[k] as number} onChange={(e) => set(k, +e.target.value as never)} /></label>
  );
  return (
    <>
      <button className="lang" onClick={() => setOpen(!open)} aria-label="Design">{t('Design')}</button>
      {open && (
        <div className="design" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
          <h2>{t('Colours')}</h2>
          <div className="dgrid">
            {col('ink', 'Text')}{col('accent', 'Accent')}{col('btn', 'Buttons')}
            {col('panel', 'Panels')}{col('bar', 'Player bar')}{col('wave', 'Waves')}
          </div>
          {rng('panelA', 'Panel see-through', 0, 1, 0.05)}
          {rng('barA', 'Bar see-through', 0, 1, 0.05)}
          <h2>{t('Sizes')}</h2>
          {rng('fs', 'Text size', 0.8, 1.5, 0.05)}
          {rng('rPanel', 'Panel roundness', 0, 48, 2)}
          {rng('rBox', 'Box roundness', 0, 28, 1)}
          {rng('gap', 'Spacing', 0, 32, 2)}
          <h2>{t('App background')}</h2>
          <div className="row">
            <button onClick={() => file.current?.click()}>{t('Choose image')}</button>
            <button onClick={async () => { try { await kv('delete'); } catch { /* ignore */ } setBg(); }}>{t('Use original')}</button>
          </div>
          <input ref={file} type="file" accept="image/*" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            if (f) { try { await kv('put', f); } catch { /* ignore */ } setBg(f); }
          }} />
          <div className="row">
            <button onClick={() => setD(DEFAULT)}>{t('Reset all')}</button>
            <button className="primary" onClick={() => setOpen(false)}>{t('Close')}</button>
          </div>
        </div>
      )}
    </>
  );
}
