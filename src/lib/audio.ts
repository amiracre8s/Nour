/** Decode to 48 kHz so export needs no resampling. */
export async function decodeAudio(file: File): Promise<AudioBuffer> {
  const ctx = new AudioContext({ sampleRate: 48000 });
  try {
    return await ctx.decodeAudioData(await file.arrayBuffer());
  } finally {
    void ctx.close();
  }
}

export function mono(buf: AudioBuffer): Float32Array {
  const n = buf.length;
  const out = new Float32Array(n);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < n; i++) out[i] += d[i] / buf.numberOfChannels;
  }
  return out;
}

/** Max-abs per bin, for drawing the waveform. */
export function peaks(buf: AudioBuffer, bins: number): Float32Array {
  const d = mono(buf);
  const out = new Float32Array(bins);
  const step = d.length / bins;
  for (let b = 0; b < bins; b++) {
    let m = 0;
    const s = Math.floor(b * step);
    const e = Math.min(d.length, Math.floor((b + 1) * step));
    for (let i = s; i < e; i++) {
      const v = Math.abs(d[i]);
      if (v > m) m = v;
    }
    out[b] = m;
  }
  return out;
}

/** 16 kHz mono, what the recognition model expects. */
export async function to16k(buf: AudioBuffer): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, Math.ceil(buf.duration * 16000), 16000);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start();
  return (await ctx.startRendering()).getChannelData(0);
}

/** 16-bit WAV so a generated AudioBuffer can play in an <audio> element. */
export function toWav(buf: AudioBuffer): Blob {
  const ch = Math.min(2, buf.numberOfChannels);
  const n = buf.length;
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2));
  const str = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  out.setUint32(4, 36 + n * ch * 2, true);
  str(8, 'WAVEfmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, ch, true);
  out.setUint32(24, buf.sampleRate, true);
  out.setUint32(28, buf.sampleRate * ch * 2, true);
  out.setUint16(32, ch * 2, true);
  out.setUint16(34, 16, true);
  str(36, 'data');
  out.setUint32(40, n * ch * 2, true);
  const data = Array.from({ length: ch }, (_, c) => buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < n; i++)
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, data[c][i]));
      out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      o += 2;
    }
  return new Blob([out], { type: 'audio/wav' });
}
