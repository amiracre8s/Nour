import type { Bg } from './render';

/** One background clip (video or still). They play one after another and the list repeats. */
export type Clip = { id: string; el: NonNullable<Bg>; url: string; dur: number; thumb: string; file: File; sound?: AudioBuffer | null }; // sound: read only when it is needed (undefined = not read yet, null = none)

const STILL = 6; // seconds a still image stays on screen when it sits in a list with other clips

export async function makeClip(f: File): Promise<Clip> {
  const url = URL.createObjectURL(f);
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  if (!f.type.startsWith('video')) {
    const im = new Image();
    im.src = url;
    await im.decode();
    return { id, el: im, url, dur: STILL, thumb: url, file: f, sound: null };
  }
  const v = document.createElement('video');
  v.src = url;
  v.muted = true;
  v.playsInline = true;
  v.preload = 'auto';
  await new Promise<void>((res, rej) => { v.onloadeddata = () => res(); v.onerror = () => rej(new Error('This video cannot be opened.')); });
  // a small picture of the clip for the list
  await new Promise<void>((res) => { v.onseeked = () => res(); v.currentTime = Math.min(0.2, v.duration / 2); });
  const c = document.createElement('canvas');
  c.width = 120;
  c.height = Math.round((120 * v.videoHeight) / Math.max(1, v.videoWidth));
  c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
  v.currentTime = 0;
  return { id, el: v, url, dur: v.duration || STILL, thumb: c.toDataURL('image/jpeg', 0.7), file: f };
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
