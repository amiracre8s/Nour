import { pipeline, env } from '@huggingface/transformers';

env.allowLocalModels = false;
// In the desktop app the model is fetched through a small local server that keeps one copy on disk (see electron/main.cjs)
const desktop = self.location.protocol === 'app:';
if (desktop) env.useBrowserCache = false;
// load the recognition runtime from our own files (public/ort), not a CDN, so the packaged app works offline
const ort = new URL(`${import.meta.env.BASE_URL}ort/ort-wasm-simd-threaded.asyncify`, self.location.origin).href;
env.backends.onnx.wasm!.wasmPaths = { mjs: `${ort}.mjs`, wasm: `${ort}.wasm` };

const MODEL = 'eventhorizon0/tarteel-ai-onnx-whisper-base-ar-quran'; // Tarteel Quran fine-tune, Apache-2.0
let asr: any = null;

const files = new Map<string, { loaded: number; total: number }>();

async function load() {
  if (asr) return asr;
  if (desktop) env.remoteHost = `http://127.0.0.1:${await (await fetch('/model-port')).text()}/`;
  asr = await pipeline('automatic-speech-recognition', MODEL, {
    dtype: { encoder_model: 'q8', decoder_model_merged: 'q4' },
    device: 'wasm',
    progress_callback: (p: any) => {
      if (p.status === 'progress' && p.total) {
        files.set(p.file, { loaded: p.loaded, total: p.total });
        let l = 0;
        let t = 0;
        files.forEach((f) => ((l += f.loaded), (t += f.total)));
        self.postMessage({ type: 'progress', text: `Downloading recognition model (first time only) ${Math.round(l / 1e6)} / ${Math.round(t / 1e6)} MB`, frac: l / t });
      }
    },
  });
  // The converted repo ships a stripped generation config; restore what Whisper-base needs
  // for Arabic decoding (values from openai/whisper-base).
  Object.assign(asr.model.generation_config, {
    is_multilingual: true,
    lang_to_id: { '<|ar|>': 50272 },
    task_to_id: { transcribe: 50359, translate: 50358 },
    no_timestamps_token_id: 50363,
  });
  return asr;
}

self.onmessage = async (e: MessageEvent<{ pcm: Float32Array }>) => {
  try {
    const model = await load();
    const out = await model(e.data.pcm, { language: 'arabic', task: 'transcribe', return_timestamps: false });
    self.postMessage({ type: 'done', text: String(out.text ?? '') });
  } catch (err) {
    self.postMessage({ type: 'error', message: String((err as Error)?.message ?? err) });
  }
};
