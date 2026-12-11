import type { Seg, Verse } from './quran';
import { normalize } from './arabic';

export type Anim = 'word' | 'word-blur' | 'ayah-blur' | 'ayah';
export type FontKey = 'amiri' | 'scheherazade' | 'noto-sans' | 'plex' | 'naskh';
export const FONTS: Record<FontKey, { label: string; css: string; load: string }> = {
  scheherazade: { label: 'Scheherazade New (Naskh)', css: '"Scheherazade New", serif', load: 'Scheherazade New' },
  amiri: { label: 'Amiri Quran (classic)', css: '"Amiri Quran", serif', load: 'Amiri Quran' },
  'noto-sans': { label: 'Noto Sans Arabic (modern)', css: '"Noto Sans Arabic", sans-serif', load: 'Noto Sans Arabic' },
  plex: { label: 'IBM Plex Sans Arabic (modern)', css: '"IBM Plex Sans Arabic", sans-serif', load: 'IBM Plex Sans Arabic' },
  naskh: { label: 'Noto Naskh Arabic (soft)', css: '"Noto Naskh Arabic", serif', load: 'Noto Naskh Arabic' },
};
export type Style = {
  textColor: string;
  fontScale: number;
  trScale: number; // English translation size, on its own
  showTranslation: boolean;
  showNumber: boolean;
  dim: number; // 0..1 black overlay over the background
  hPos: number; // 0..1, horizontal centre of the text block
  vPos: number; // 0..1, vertical centre of the text block
  tajweed: boolean; // colour letters by tajweed rule
  wordHighlight: boolean; // highlight the word being recited
  anim: Anim; // how the text appears
  font: FontKey; // Arabic typeface
};

const RULE_COLOURS: Record<string, string> = {
  ham_wasl: '#AAAAAA', slnt: '#AAAAAA', laam_shamsiyah: '#AAAAAA',
  madda_normal: '#5B8CFF', madda_permissible: '#7E85FF', madda_necessary: '#8F9BFF', madda_obligatory: '#8F9BFF',
  qalaqah: '#FF4D55', ikhfa_shafawi: '#E34FD0', ikhfa: '#E34FD0', iqlab: '#26BFFD',
  idgham_ghunnah: '#3DD13D', idgham_wo_ghunnah: '#3DD13D', idgham_shafawi: '#3DD13D',
  idgham_mutajanisayn: '#A1A1A1', idgham_mutaqaribayn: '#A1A1A1', ghunnah: '#FF9A3C',
};

export type Scene = { verses: Verse[]; starts: number[]; end: number; style: Style; words?: ([number, number][] | null)[] };
export type Highlight = { p: number; t: number; times?: [number, number][] | null };
export type Bg = HTMLImageElement | HTMLVideoElement | null;

export const FADE = 0.25;

export function activeAt(scene: Scene, t: number): { i: number; alpha: number; p: number; t: number } | null {
  const { starts, end } = scene;
  if (!starts.length || t < starts[0] || t >= end) return null;
  let i = starts.length - 1;
  while (starts[i] > t) i--;
  const s = starts[i];
  const e = i + 1 < starts.length ? starts[i + 1] : end;
  const alpha = Math.max(0, Math.min(1, (t - s) / FADE, (e - t) / FADE));
  return { i, alpha, t, p: Math.max(0, Math.min(1, (t - s) / Math.max(0.01, e - s))) };
}

function mediaSize(bg: NonNullable<Bg>): [number, number] {
  return bg instanceof HTMLVideoElement ? [bg.videoWidth, bg.videoHeight] : [bg.naturalWidth, bg.naturalHeight];
}

// small Nour mark, bottom centre, kept clear of the borders so it never fights the verses
const logo = typeof Image !== 'undefined' ? Object.assign(new Image(), { src: `${import.meta.env.BASE_URL}nour-logo.png` }) : null;
export function drawLogo(ctx: CanvasRenderingContext2D, w: number, h: number) {
  if (!logo || !logo.complete || !logo.naturalWidth) return;
  const lw = Math.min(w, h) * 0.12, lh = (lw * logo.naturalHeight) / logo.naturalWidth;
  ctx.save();
  ctx.globalAlpha = 0.75;
  ctx.drawImage(logo, (w - lw) / 2, h - lh - h * 0.05, lw, lh);
  ctx.restore();
}

export function drawBackground(ctx: CanvasRenderingContext2D, w: number, h: number, bg: Bg, dim: number) {
  const ok = bg && mediaSize(bg)[0] > 0;
  if (ok) {
    const [iw, ih] = mediaSize(bg!);
    const s = Math.max(w / iw, h / ih);
    ctx.drawImage(bg!, (w - iw * s) / 2, (h - ih * s) / 2, iw * s, ih * s);
  } else {
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
  }
  if (dim > 0) {
    ctx.fillStyle = `rgba(0,0,0,${dim})`;
    ctx.fillRect(0, 0, w, h);
  }
}

type Unit = { text: string; segs: Seg[]; weight: number; num: boolean };

function wrap(ctx: CanvasRenderingContext2D, units: Unit[], maxW: number): Unit[][] {
  const sp = ctx.measureText(' ').width;
  const lines: Unit[][] = [];
  let cur: Unit[] = [];
  let curW = 0;
  for (const u of units) {
    const wd = ctx.measureText(u.text).width;
    if (cur.length && curW + sp + wd > maxW) {
      lines.push(cur);
      cur = [];
      curW = 0;
    }
    curW += (cur.length ? sp : 0) + wd;
    cur.push(u);
  }
  if (cur.length) lines.push(cur);
  return lines;
}

function wrapPlain(ctx: CanvasRenderingContext2D, words: string[], maxW: number): string[] {
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const test = cur ? `${cur} ${word}` : word;
    if (cur && ctx.measureText(test).width > maxW) {
      lines.push(cur);
      cur = word;
    } else cur = test;
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Fill style for one word: a hard-stop gradient when its pieces carry different tajweed rules. */
function wordFill(ctx: CanvasRenderingContext2D, u: Unit, xRight: number, width: number, base: string, tajweed: boolean): string | CanvasGradient {
  if (!tajweed || !u.segs.some((g) => g.c)) return base;
  const g = ctx.createLinearGradient(xRight, 0, xRight - width, 0);
  let acc = '';
  let prev = 0;
  for (const seg of u.segs) {
    acc += seg.t;
    const end = seg === u.segs[u.segs.length - 1] ? 1 : Math.min(1, Math.max(prev, ctx.measureText(acc + '‍').width / width));
    const col = (seg.c && RULE_COLOURS[seg.c]) || base;
    g.addColorStop(prev, col);
    g.addColorStop(end, col);
    prev = end;
  }
  return g;
}

/** progress: 0..1 through this verse's time when known (enables the word highlight). */
// same number of lines, but evenly filled instead of one long line and a short one
function balanced<T>(fn: (m: number) => T[], first: T[], maxW: number): T[] {
  let lo = maxW * 0.35;
  let hi = maxW;
  for (let i = 0; i < 9; i++) {
    const mid = (lo + hi) / 2;
    if (fn(mid).length <= first.length) hi = mid;
    else lo = mid;
  }
  return fn(hi);
}

export function drawVerse(ctx: CanvasRenderingContext2D, w: number, h: number, verse: Verse, style: Style, alpha: number, hl?: Highlight) {
  if (alpha <= 0) return;
  const maxW = w * (w < h ? 0.66 : 0.58); // generous margins
  const maxH = h * (w < h ? 0.4 : 0.5);
  const plain = verse.text.split(/\s+/).filter(Boolean);
  const units: Unit[] = plain.map((t, i) => ({
    text: t,
    segs: verse.tajweed?.[i] ?? [{ t }],
    weight: Math.max(1, normalize(t).length) + 0.5,
    num: false,
  }));
  // stop signs (ۚ ۖ …) are separate tokens in the text but not words: fold each into the word before it
  for (let i = units.length - 1; i > 0; i--) {
    if (/^[\u06d6-\u06ed\u0615-\u061a]+$/.test(units[i].text)) {
      const [prev, sign] = [units[i - 1], units[i]];
      prev.text += ` ${sign.text}`;
      prev.segs = [...prev.segs, { t: ' ' }, ...sign.segs];
      units.splice(i, 1);
    }
  }
  if (style.showNumber && !verse.noNumber) {
    const t = `﴿${verse.n}﴾`;
    units.push({ text: t, segs: [{ t }], weight: 0, num: true });
  }
  const trWords = style.showTranslation && verse.translation ? verse.translation.split(/\s+/) : [];

  // which word is being recited
  let cur = -1;
  if (((style.wordHighlight && style.anim !== 'ayah-blur') || style.anim === 'word' || style.anim === 'word-blur') && hl) {
    const nWords = units.filter((u) => !u.num).length;
    if (hl.times && hl.times.length === nWords) {
      // exact: the last word that has started stays lit until the next one starts
      cur = 0;
      hl.times.forEach(([a], i) => {
        if (hl.t >= a) cur = i;
      });
    } else {
      const total = units.reduce((a, u) => a + u.weight, 0);
      let acc = 0;
      cur = nWords - 1;
      for (let i = 0; i < units.length; i++) {
        acc += units[i].weight;
        if (!units[i].num && acc / total > hl.p) {
          cur = i;
          break;
        }
      }
    }
  }

  const AF = FONTS[style.font]?.css ?? FONTS.amiri.css;
  const slow = style.anim === 'word-blur' || style.anim === 'ayah-blur';
  if (style.anim === 'word' || style.anim === 'word-blur') {
    // one word at a time, centred, plain colour: each word eases in as it is recited
    const words = units.filter((u) => !u.num);
    const wi = Math.max(0, Math.min(cur, words.length - 1));
    const word = words[wi];
    const base = Math.min(w, h) * 0.085;
    let size = base * style.fontScale;
    ctx.direction = 'rtl';
    ctx.font = `${size}px ${AF}`;
    const ww = ctx.measureText(word.text).width;
    if (ww > w * 0.84) size *= (w * 0.84) / ww;
    const start = hl?.times && hl.times.length === words.length ? hl.times[wi][0] : null;
    const e = start == null || !hl ? 1 : Math.min(1, Math.max(0, (hl.t - start) / (slow ? 0.7 : 0.22)));
    const ease = 1 - Math.pow(1 - e, 3);
    ctx.save();
    ctx.globalAlpha = alpha * ease;
    if (slow) ctx.filter = `blur(${((1 - Math.min(ease, alpha)) * size * 0.35).toFixed(2)}px)`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.direction = 'rtl';
    ctx.font = `${size}px ${AF}`;
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = size * 0.2;
    ctx.fillStyle = style.textColor;
    const cy = h * style.vPos + (1 - ease) * size * 0.18;
    ctx.translate(w * style.hPos, cy);
    ctx.scale(0.94 + 0.06 * ease, 0.94 + 0.06 * ease);
    ctx.fillText(word.text, 0, 0);
    ctx.restore();
    if (trWords.length) {
      const tSize = base * 0.3 * style.trScale; // English size never follows the Arabic size
      ctx.save();
      ctx.globalAlpha = alpha * 0.9;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.direction = 'ltr';
      ctx.font = `${tSize}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
      ctx.shadowColor = 'rgba(0,0,0,0.5)';
      ctx.shadowBlur = tSize * 0.3;
      ctx.fillStyle = style.textColor;
      const lines = wrapPlain(ctx, trWords, w * 0.8);
      const lh = tSize * 1.45;
      let ty = h * style.vPos + size * 1.2;
      for (const l of lines) {
        ctx.fillText(l, w * style.hPos, ty);
        ty += lh;
      }
      ctx.restore();
    }
    return;
  }

  // Fit factor comes from the verse at the default sizes, so the two sliders
  // stay independent: moving one never changes the other.
  const base0 = Math.min(w, h) * 0.07;
  const layout = (aSize: number, tS: number) => {
    ctx.direction = 'rtl';
    ctx.font = `${aSize}px ${AF}`;
    const al = balanced((m) => wrap(ctx, units, m), wrap(ctx, units, maxW), maxW);
    ctx.direction = 'ltr';
    ctx.font = `${tS}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
    const tl = trWords.length ? balanced((m) => wrapPlain(ctx, trWords, m), wrapPlain(ctx, trWords, maxW), maxW) : [];
    const tot = al.length * aSize * 1.9 + (tl.length ? aSize * 0.5 + tl.length * tS * 1.45 : 0);
    return { al, tl, tot };
  };
  let fit = 1;
  for (let k = 0; k < 40; k++) {
    if (layout(base0 * fit, base0 * fit * 0.36).tot <= maxH) break;
    fit *= 0.93;
  }
  const size = base0 * fit * style.fontScale;
  const tSize = base0 * fit * 0.36 * style.trScale;
  const L = layout(size, tSize);
  const aLines: Unit[][] = L.al;
  const tLines: string[] = L.tl;
  const aLH = size * 1.9;
  const tLH = tSize * 1.45;
  const total = L.tot;

  ctx.save();
  if (style.anim === 'ayah-blur') {
    // slow reveal of the whole ayah: opacity and blur ease together
    const first = hl?.times?.[0]?.[0];
    const e = first == null || !hl ? 1 : Math.min(1, Math.max(0, (hl.t - first + 0.1) / 1.2));
    const ease = 1 - Math.pow(1 - e, 3);
    ctx.filter = `blur(${((1 - Math.min(ease, alpha)) * size * 0.3).toFixed(2)}px)`;
    alpha *= ease;
  }
  ctx.globalAlpha = alpha;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  let y = h * style.vPos - total / 2;
  ctx.direction = 'rtl';
  ctx.font = `${size}px ${AF}`;
  const sp = ctx.measureText(' ').width;
  let idx = 0;
  for (const line of aLines) {
    const widths = line.map((u) => ctx.measureText(u.text).width);
    const lineW = widths.reduce((a, b) => a + b, 0) + sp * (line.length - 1);
    let xr = w * style.hPos + lineW / 2; // first word sits at the right edge
    line.forEach((u, j) => {
      const x = xr - widths[j];
      const isCur = idx === cur;
      if (isCur) {
        ctx.save();
        ctx.shadowColor = 'transparent';
        ctx.fillStyle = 'rgba(255,255,255,0.24)';
        ctx.beginPath();
        ctx.roundRect(x - size * 0.12, y + aLH / 2 - size * 0.62, widths[j] + size * 0.24, size * 1.24, size * 0.2);
        ctx.fill();
        ctx.restore();
      }
      const spoken = cur < 0 || idx <= cur || u.num;
      ctx.globalAlpha = alpha * (spoken ? 1 : 0.45);
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = size * 0.16;
      ctx.shadowOffsetY = size * 0.04;
      ctx.fillStyle = wordFill(ctx, u, xr, widths[j], style.textColor, style.tajweed && !u.num);
      ctx.fillText(u.text, x, y + aLH / 2);
      xr = x - sp;
      idx++;
    });
    y += aLH;
  }
  ctx.globalAlpha = alpha;
  ctx.fillStyle = style.textColor;
  ctx.textAlign = 'center';
  if (tLines.length) {
    y += size * 0.5;
    ctx.direction = 'ltr';
    ctx.font = `${tSize}px "Helvetica Neue", Helvetica, Arial, sans-serif`;
    for (const l of tLines) {
      ctx.fillText(l, w * style.hPos, y + tLH / 2);
      y += tLH;
    }
  }
  ctx.restore();
}
