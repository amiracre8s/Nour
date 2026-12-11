import type { Bg } from './render';

/** One background clip (video or still). They play one after another and the list repeats. */
export type Clip = { id: string; el: NonNullable<Bg>; url: string; dur: number; thumb: string; file: File; sound?: AudioBuffer | null }; // sound: read only when it is needed (undefined = not read yet, null = none)

const STILL = 6; // seconds a still image stays on screen when it sits in a list with other clips

/** Wait for one media event; resolves false on timeout instead of hanging (iPhone Safari skips some events). */
function once(el: HTMLMediaElement | HTMLImageElement, ev: string, ms: number, failOnError = false): Promise<boolean> {
  return new Promise((res, rej) => {
    const done = (ok: boolean) => { clearTimeout(t); el.removeEventListener(ev, yes); el.removeEventListener('error', bad); res(ok); };
    const yes = () => done(true);
    const bad = () => { if (failOnError) { clearTimeout(t); el.removeEventListener(ev, yes); el.removeEventListener('error', bad); rej(new Error('This file cannot be opened.')); } };
    const t = setTimeout(() => done(false), ms);
    el.addEventListener(ev, yes);
    el.addEventListener('error', bad);
  });
}

// iPhone Safari only decodes video that sits in the page, so clips live in a hidden holder
const holder = () => {
  let h = document.getElementById('nour-clips');
  if (!h) {
    h = document.createElement('div');
    h.id = 'nour-clips';
    h.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;overflow:hidden;opacity:0;pointer-events:none;z-index:-1';
    document.body.appendChild(h);
  }
  return h;
};

export async function makeClip(f: File): Promise<Clip> {
  const url = URL.createObjectURL(f);
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  if (!f.type.startsWith('video')) {
    const im = new Image();
    im.src = url;
    try { await im.decode(); } catch { if (!im.complete || !im.naturalWidth) await once(im, 'load', 8000, true); }
    if (!im.naturalWidth) throw new Error('This picture cannot be opened.');
    return { id, el: im, url, dur: STILL, thumb: url, file: f, sound: null };
  }
  const v = document.createElement('video');
  v.muted = true;
  v.defaultMuted = true;
  v.playsInline = true;
  v.setAttribute('playsinline', '');
  v.setAttribute('muted', '');
  v.preload = 'auto';
  v.src = url;
  holder().appendChild(v);
  v.load();
  if (v.readyState < 1 && !(await once(v, 'loadedmetadata', 10000, true))) throw new Error('This video cannot be opened.');
  // iPhone decodes the first picture only after playing; a muted, inline play is allowed
  if (v.readyState < 2) {
    try { await v.play(); } catch { /* some phones refuse; the seek below still tries */ }
    v.pause();
    if (v.readyState < 2) await once(v, 'loadeddata', 3000);
  }
  // a small picture of the clip for the list
  v.currentTime = Math.min(0.2, (v.duration || 1) / 2);
  await once(v, 'seeked', 3000);
  const c = document.createElement('canvas');
  c.width = 120;
  c.height = Math.round((120 * (v.videoHeight || 16)) / Math.max(1, v.videoWidth || 9));
  const g = c.getContext('2d')!;
  g.fillStyle = '#222';
  g.fillRect(0, 0, c.width, c.height);
  try { g.drawImage(v, 0, 0, c.width, c.height); } catch { /* keep the plain tile */ }
  // back to the start, and wait until that picture is ready so the preview can show it at once
  v.currentTime = 0;
  await once(v, 'seeked', 3000);
  const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : STILL;
  return { id, el: v, url, dur, thumb: c.toDataURL('image/jpeg', 0.7), file: f };
}

/** Which clip shows at time t (seconds from the start of the video), and where inside it. One rule for preview, export and sound. */
export function clipAt(clips: Clip[], t: number): { clip: Clip; local: number; index: number } | null {
  if (!clips.length) return null;
  if (clips.length === 1) {
    const c = clips[0];
    return { clip: c, local: c.el instanceof HTMLVideoElement ? ((t % c.dur) + c.dur) % c.dur : 0, index: 0 };
  }
  const total = clips.reduce((a, c) => a + c.dur, 0);
  let x = ((t % total) + total) % total;
  for (let i = 0; i < clips.length; i++) {
    if (x < clips[i].dur || i === clips.length - 1) return { clip: clips[i], local: Math.min(x, clips[i].dur - 0.001), index: i };
    x -= clips[i].dur;
  }
  return null;
}

/** Recitation plus the clips' own sound at the chosen volume, laid out the same way the pictures are. Same length and rate as the recitation. */
export async function mixClipSound(rec: AudioBuffer, clips: Clip[], vol: number, t0: number): Promise<AudioBuffer> {
  if (vol <= 0) return rec;
  // the clip's own sound, if it has any (a clip with no sound is simply silent)
  for (const c of clips) {
    if (c.sound !== undefined) continue;
    try { c.sound = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await c.file.arrayBuffer()); } catch { c.sound = null; }
  }
  if (!clips.some((c) => c.sound)) return rec;
  const sr = rec.sampleRate;
  const ch = Math.min(2, rec.numberOfChannels);
  const ctx = new OfflineAudioContext(ch, rec.length, sr);
  const src = ctx.createBufferSource();
  src.buffer = rec;
  src.connect(ctx.destination);
  src.start(0);
  const gain = ctx.createGain();
  gain.gain.value = vol;
  gain.connect(ctx.destination);
  // place every clip slot from t0 (where the video starts) to the end of the recitation
  const total = clips.length === 1 ? clips[0].dur : clips.reduce((a, c) => a + c.dur, 0);
  for (let base = t0; base < rec.duration; base += total) {
    let at = base;
    for (const c of clips) {
      if (at >= rec.duration) break;
      if (c.sound) {
        const s = ctx.createBufferSource();
        s.buffer = c.sound;
        s.connect(gain);
        s.start(at, 0, Math.min(c.dur, rec.duration - at));
      }
      at += c.dur;
    }
  }
  return ctx.startRendering();
}
