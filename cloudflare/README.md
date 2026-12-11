# Online recognition for phones

Phones do not download a model. The recitation is sent to Groq (free tier, Whisper large-v3) through this small
Cloudflare Worker, which keeps the Groq key out of the app. Words come back with their own times.

1. Make a free key at console.groq.com (API Keys).
2. Make a free Cloudflare account.
3. In Terminal:
   cd ~/quran\ verses\ app/cloudflare
   npx wrangler login
   npx wrangler deploy
   npx wrangler secret put GROQ_API_KEY      (paste the key at the prompt, not in chat)
4. Wrangler prints an address like https://nour-recognize.<name>.workers.dev
   Put it in ~/quran verses app/.env.local as:  VITE_RECOGNIZE_URL=https://nour-recognize.<name>.workers.dev
5. Rebuild: npm run build && npx cap sync ios, then install on the phone.

Only these places may call it: the iPhone/Android app, localhost and the GitHub Pages site (list at the top of recognize.js).
