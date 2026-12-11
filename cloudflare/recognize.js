// Nour: online recognition for phones. Holds the Groq key so it is never inside the app.
// Deploy steps: cloudflare/README.md
const ALLOWED = ['capacitor://localhost', 'ionic://localhost', 'http://localhost', 'https://localhost', 'https://amiracre8s.github.io'];
const MAX_BYTES = 8 * 1024 * 1024; // about four minutes of 16 kHz audio

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const okOrigin = ALLOWED.some((o) => origin === o || origin.startsWith(o + ':'));
    const cors = {
      'Access-Control-Allow-Origin': okOrigin ? origin : ALLOWED[0],
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      Vary: 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST' || !okOrigin) return new Response('Not allowed', { status: 403, headers: cors });

    const audio = await request.arrayBuffer();
    if (audio.byteLength < 2000 || audio.byteLength > MAX_BYTES) return new Response('Bad audio size', { status: 413, headers: cors });

    const form = new FormData();
    form.append('file', new File([audio], 'recitation.wav', { type: 'audio/wav' }));
    form.append('model', 'whisper-large-v3');
    form.append('language', 'ar');
    form.append('temperature', '0');
    form.append('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'word');

    const g = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.GROQ_API_KEY}` },
      body: form,
    });
    if (!g.ok) return new Response('Recognition service error ' + g.status + ' ' + (await g.text()).slice(0, 200), { status: g.status === 429 ? 429 : 502, headers: cors });
    const j = await g.json();
    const words = (j.words || []).map((w) => ({ word: w.word, start: w.start, end: w.end }));
    return new Response(JSON.stringify({ words }), { headers: { ...cors, 'Content-Type': 'application/json' } });
  },
};
