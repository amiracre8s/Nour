import { useEffect, useRef, useState } from 'react';
import { toArabicDigits } from './lib/render';
import { AR, type Lang } from './lib/i18n';

type Props = {
  peaks: Float32Array;
  duration: number;
  starts: number[];
  end: number;
  labels: number[];
  time: number;
  onSeek: (t: number) => void;
  onChange: (starts: number[], end: number) => void;
  plain?: boolean; // no verses yet: wave only, no markers
  lang?: Lang;
  zoom: number;
  selected?: number; // phone: the marker chosen for editing (index in starts; starts.length = the end mark)
  onSelect?: (i: number) => void;
  western?: boolean; // phone: marker numbers in Western digits
  height?: number;
};

const H0 = 104;
const MIN_GAP = 0.05;

export default function Timeline({ peaks, duration, starts, end, labels, time, onSeek, onChange, lang = 'en', zoom, plain, selected, onSelect, western, height }: Props) {
  const H = height ?? H0;
  const t = (k: string) => (lang === 'ar' ? AR[k] ?? k : k);
  const wrap = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(800);
  const [tick, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); window.addEventListener('nour-design', f); return () => window.removeEventListener('nour-design', f); }, []);
  const drag = useRef<number | null>(null); // index in [...starts, end]

  useEffect(() => {
    const el = wrap.current!;
    const ro = new ResizeObserver(() => setWidth(Math.max(300, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const W = Math.round(width * zoom);
  const x = (t: number) => (t / duration) * W;
  const tAt = (px: number) => Math.max(0, Math.min(duration, (px / W) * duration));

  useEffect(() => {
    const c = cv.current!;
    c.width = W;
    c.height = H;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, W, H);
    // thin vertical bars: 2px wide, 4px step, rounded, played part solid, rest soft
    const wave = getComputedStyle(document.documentElement).getPropertyValue('--wave').trim() || '#ffffff';
    const step = 4, nb = Math.max(1, Math.floor(W / step)), px = x(time);
    
    for (let i = 0; i < nb; i++) {
      const a0 = Math.floor((i / nb) * peaks.length), a1 = Math.max(a0 + 1, Math.floor(((i + 1) / nb) * peaks.length));
      let m = 0;
      for (let k = a0; k < a1 && k < peaks.length; k++) m = Math.max(m, peaks[k]);
      const hh = Math.max(3, m * (H - 24));
      g.fillStyle = wave; g.globalAlpha = i * step < px ? 0.97 : 0.4;
      g.beginPath();
      g.roundRect(i * step, (H - hh) / 2, 2, hh, 1);
      g.fill();
    }
    g.globalAlpha = 1;
    const all = plain ? [] : [...starts, end];
    all.forEach((t, i) => {
      const last = i === all.length - 1;
      const mx = Math.round(x(t));
      const sel = selected === i;
      const col = sel ? '#ffffff' : last ? '#e05a4f' : '#e0b84f';
      g.fillStyle = col;
      g.globalAlpha = 0.55;
      g.fillRect(mx, 0, 1, H);
      g.globalAlpha = 1;
      // grab handle at the top: only this part moves a marker
      g.beginPath();
      g.arc(mx, 13, 10, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#1c1e1d';
      g.font = '600 11px system-ui';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(last ? '■' : western ? String(labels[i]) : toArabicDigits(labels[i]), mx, 13.5);
    });
    g.textAlign = 'start';
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#ff8a3d';
    g.fillRect(x(time) - 1, 0, 2, H);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peaks, starts, end, time, W, duration, labels, tick, plain, selected, H]);

  useEffect(() => {
    const el = wrap.current!;
    const px = x(time);
    if (px < el.scrollLeft || px > el.scrollLeft + el.clientWidth - 20) el.scrollLeft = px - 40;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [time]);

  const pos = (e: React.PointerEvent) => e.clientX - cv.current!.getBoundingClientRect().left;

  const hit = (e: React.PointerEvent) => {
    const r = cv.current!.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    if (py > 26 || plain) return -1;
    const all = [...starts, end];
    let best = -1, bd = 13;
    all.forEach((t, i) => { const d = Math.abs(x(t) - px); if (d < bd) (bd = d), (best = i); });
    return best;
  };
  const down = (e: React.PointerEvent) => {
    const h = hit(e);
    if (h >= 0) {
      onSelect?.(h);
      drag.current = h;
      (e.target as Element).setPointerCapture(e.pointerId);
    } else onSeek(tAt(pos(e)));
  };
  const move = (e: React.PointerEvent) => {
    const i = drag.current;
    if (i === null) {
      cv.current!.style.cursor = hit(e) >= 0 ? 'grab' : 'pointer';
      return;
    }
    const all = [...starts, end];
    const lo = i > 0 ? all[i - 1] + MIN_GAP : 0;
    const hi = i < all.length - 1 ? all[i + 1] - MIN_GAP : duration;
    all[i] = Math.max(lo, Math.min(hi, tAt(pos(e))));
    onChange(all.slice(0, -1), all[all.length - 1]);
  };
  const up = (e: React.PointerEvent) => { drag.current = null; try { (e.target as Element).releasePointerCapture(e.pointerId); } catch { /* ignore */ } };

  return (
    <div className="tl-wrap">
      <div ref={wrap} className="tl-scroll">
        <canvas ref={cv} style={{ width: W, height: H }} onPointerDown={down} onPointerMove={move} onPointerUp={up} />
      </div>
    </div>
  );
}
