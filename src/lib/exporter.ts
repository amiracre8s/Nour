import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import JSZip from 'jszip';
import { activeAt, drawBackground, drawLogo, drawVerse, type Bg, type Scene } from './render';

export type Orientation = 'vertical' | 'landscape';
export type Quality = 'hd' | '2k';

export function dims(o: Orientation, q: Quality): [number, number] {
  const [long, short] = q === 'hd' ? [1920, 1080] : [2560, 1440];
  return o === 'vertical' ? [short, long] : [long, short];
}

export type VideoJob = {
  scene: Scene;
  audio: AudioBuffer;
  bg: Bg;
  /** several clips: which picture shows at a time measured from the start of the video */
  bgAt?: (t: number) => { el: Bg; local: number } | null;
  orientation: Orientation;
  quality: Quality;
  fps: number;
  onProgress: (p: number) => void;
  signal: AbortSignal;
};

export const exportRange = (scene: Scene, duration: number): [number, number] => [
  Math.max(0, scene.starts[0] - 0.6),
  Math.min(duration, scene.end + 0.8),
];

/** Move a video to time t. Never waits forever: iPhone sometimes skips the 'seeked' signal. */
function seek(v: HTMLVideoElement, t: number): Promise<void> {
  return new Promise((res) => {
    if (Math.abs(v.currentTime - t) < 0.001) return res();
    let done = false;
    const fin = () => { if (done) return; done = true; clearTimeout(timer); v.removeEventListener('seeked', fin); res(); };
    const timer = setTimeout(() => { console.warn('[nour] seek timed out', t.toFixed(2), 'readyState', v.readyState); fin(); }, 1000);
    v.addEventListener('seeked', fin);
    v.currentTime = t;
  });
}

const isWebKit = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg/.test(navigator.userAgent);

const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000];

/** Safari gives the whole MP4 audio descriptor instead of the 2-byte AAC header, and the muxer wraps it
 * again, so the sound will not play. Replace it with the plain AAC-LC header. Chrome's header is left as is. */
function fixAacHeader(m: EncodedAudioChunkMetadata | undefined, sr: number, ch: number) {
  const d = m?.decoderConfig;
  if (!d) return m;
  const desc = d.description;
  const first = !desc ? undefined : ArrayBuffer.isView(desc) ? new Uint8Array(desc.buffer, desc.byteOffset, 1)[0] : new Uint8Array(desc, 0, 1)[0];
  const fi = AAC_RATES.indexOf(sr);
  if ((desc && first !== 0x03) || fi < 0) return m;
  const asc = new Uint8Array([(2 << 3) | (fi >> 1), ((fi & 1) << 7) | (ch << 3)]);
  return { ...m, decoderConfig: { ...d, description: asc } };
}

export async function exportVideo(job: VideoJob): Promise<Blob> {
  const { scene, audio, bg, fps, signal } = job;
  const [w, h] = dims(job.orientation, job.quality);
  const [t0, t1] = exportRange(scene, audio.duration);
  const frames = Math.ceil((t1 - t0) * fps);
  const channels = Math.min(2, audio.numberOfChannels);
  const sr = audio.sampleRate;

  // H.264 High first; some phones (and Android test phones) only have Main or Baseline, which look nearly the same
  const level = job.quality === '2k' ? '33' : '28';
  const vcfg: VideoEncoderConfig = { codec: `avc1.6400${level}`, width: w, height: h, bitrate: job.quality === '2k' ? 16_000_000 : 8_000_000, framerate: fps };
  // Safari / iPhone: in the default mode the encoder holds frames back, so the queue wait below never ends.
  if (isWebKit) vcfg.latencyMode = 'realtime';
  let ok = false;
  for (const profile of ['6400', '4d00', '4200']) {
    vcfg.codec = `avc1.${profile}${level}`;
    if ((await VideoEncoder.isConfigSupported(vcfg)).supported) { ok = true; break; }
  }
  if (!ok) throw new Error(`This browser cannot encode H.264 at ${w}×${h}. Try HD, or use Chrome.`);

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: { codec: 'avc', width: w, height: h },
    audio: { codec: 'aac', numberOfChannels: channels, sampleRate: sr },
    fastStart: 'in-memory',
  });
  let encErr: unknown = null;
  const venc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: (e) => (encErr = e) });
  venc.configure(vcfg);
  const aenc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, fixAacHeader(m, sr, channels)), error: (e) => (encErr = e) });
  aenc.configure({ codec: 'mp4a.40.2', sampleRate: sr, numberOfChannels: channels, bitrate: 192_000 });

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const video = !job.bgAt && bg instanceof HTMLVideoElement ? bg : null;
  const wasPaused = video?.paused;
  video?.pause();
  document.querySelectorAll('video').forEach((v) => v.pause());

  try {
    for (let f = 0; f < frames; f++) {
      if (signal.aborted) throw new DOMException('Export cancelled', 'AbortError');
      if (encErr) throw encErr;
      const t = t0 + f / fps;
      let pic: Bg = bg;
      if (job.bgAt) {
        const at = job.bgAt(t - t0);
        pic = at?.el ?? null;
        if (pic instanceof HTMLVideoElement) await seek(pic, at!.local);
      } else if (video) await seek(video, (t - t0) % video.duration);
      drawBackground(ctx, w, h, pic, scene.style.dim);
      const a = activeAt(scene, t);
      if (a) drawVerse(ctx, w, h, scene.verses[a.i], scene.style, a.alpha, { p: a.p, t: a.t, times: scene.words?.[a.i] });
      drawLogo(ctx, w, h);
      const frame = new VideoFrame(canvas, { timestamp: Math.round((f * 1e6) / fps), duration: Math.round(1e6 / fps) });
      venc.encode(frame, { keyFrame: f % (fps * 2) === 0 });
      frame.close();
      // wait for the encoder to catch up; if it stops answering, fail with a message instead of hanging forever
      for (const since = performance.now(); venc.encodeQueueSize > 6; ) {
        if (performance.now() - since > 15_000) throw new Error('The video encoder stopped responding. Close Nour, open it again and try once more.');
        if (encErr) throw encErr;
        await new Promise((r) => setTimeout(r, 4));
      }
      if (f % 5 === 0) job.onProgress((f / frames) * 0.95);
    }

    const s0 = Math.floor(t0 * sr);
    const s1 = Math.min(audio.length, Math.ceil(t1 * sr));
    const chunk = 4800;
    for (let s = s0; s < s1; s += chunk) {
      const n = Math.min(chunk, s1 - s);
      const data = new Float32Array(n * channels);
      for (let c = 0; c < channels; c++) data.set(audio.getChannelData(c).subarray(s, s + n), c * n);
      const ad = new AudioData({ format: 'f32-planar', sampleRate: sr, numberOfFrames: n, numberOfChannels: channels, timestamp: Math.round(((s - s0) / sr) * 1e6), data });
      aenc.encode(ad);
      ad.close();
      while (aenc.encodeQueueSize > 20) await new Promise((r) => setTimeout(r, 4));
    }
    await venc.flush();
    await aenc.flush();
    if (encErr) throw encErr;
    muxer.finalize();
    job.onProgress(1);
    return new Blob([target.buffer], { type: 'video/mp4' });
  } finally {
    if (venc.state !== 'closed') venc.close();
    if (aenc.state !== 'closed') aenc.close();
    if (video && !wasPaused) void video.play();
  }
}

/** One transparent PNG per verse, zipped. */
export async function exportPngs(scene: Scene, surah: number, o: Orientation, q: Quality): Promise<Blob> {
  const [w, h] = dims(o, q);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const zip = new JSZip();
  for (const v of scene.verses) {
    ctx.clearRect(0, 0, w, h);
    drawVerse(ctx, w, h, v, scene.style, 1);
    drawLogo(ctx, w, h);
    const blob: Blob = await new Promise((res) => canvas.toBlob((b) => res(b!), 'image/png'));
    zip.file(`surah-${surah}-ayah-${v.n}.png`, blob);
  }
  return zip.generateAsync({ type: 'blob' });
}
