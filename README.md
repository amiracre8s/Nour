# Nour (نور)

Add an image or video, choose Quran verses, add a recitation, and export a synced video (HD/2K, vertical/landscape) or transparent PNGs.

## Download
Get the app from the [Releases page](../../releases/latest):
- **Mac (Apple Silicon):** `Nour-mac.dmg`. Open it and drag Nour to Applications.
- **Windows:** `Nour-windows.zip`. Unzip it and open `Nour.exe` inside the folder.

### If your computer shows a warning
The app is free and not signed with a paid developer certificate, so the first time you may see a warning. It is safe to open.
- **Mac, "Nour is damaged" or "cannot be opened":** open Terminal and run `xattr -cr /Applications/Nour.app`, then open Nour again. Or: System Settings > Privacy & Security > scroll down > "Open Anyway".
- **Windows, "Windows protected your PC":** click "More info", then "Run anyway".


## Run
```bash
npm install
npm run dev     # http://localhost:5173
npm run build   # static site in dist/
```

## Two ways to add the recitation
- **Choose a reciter** — 12 reciters from the quran.com API. Verse audio is joined, so verse timing is exact.
- **Upload my voice** — "Detect surah & ayah" recognises the recitation in the browser (Tarteel Quran Whisper, Apache-2.0, ~150 MB first download, then cached), matches it against the full Quran text, and the user confirms. Sync then places each verse. "Quick sync (no AI)" uses pauses only.

## Notes
- Everything runs in the browser, no server. Verse text, translation (Saheeh International) and reciter audio come from the quran.com API.
- Recognition times each phrase (split at pauses), not each word: the model export has no word timestamps. Verse starts land on pauses; fix any by dragging on the timeline.
- Export uses WebCodecs (H.264 + AAC): Chrome, Edge, Safari 17+.
- Arabic is Uthmani in Amiri Quran. Verse numbers use Eastern Arabic numerals.
- The recognition runtime (WebAssembly) is bundled in `public/ort`, so only the 150 MB model is downloaded (first use, then cached).

## Look
Soft glass interface (Outfit + Playfair Display). Put your own backdrop at `public/ui-bg.jpg` (a wide surreal landscape, about 2400x1350) and it shows behind the cards; without it a soft sage and peach gradient is used.

## Mac app
```bash
npm run app    # build and open in a desktop window (Electron)
npm run pack   # makes release/Nour-darwin-arm64/Nour.app (Apple Silicon, about 280 MB)
```
- The app is not signed or notarised: on another Mac, right-click > Open the first time. Signing needs an Apple Developer account.
- It still needs internet for verses, reciter audio and the first model download.
- Intel Macs: change `--arch=arm64` to `x64` in the `pack` script.
- Android / App Store later: reciter audio licence from quran.com must be checked first.
