# Ayah Sync handoff 1 (2026-11-26)

App: Vite + React + TS, Electron Mac shell, in `~/quran verses app`. Verse-to-recitation sync into video (12 reciters, upload with Whisper, tajweed colours, word highlight, MP4 or PNG zip). Rules: short plain English, test without sound (never press Play), no text in generated art, never overwrite her files.

## Done
- Frosted-glass look. Backdrop `public/ui-bg.jpg` = the daytime-moon pastel hills (Magnific, Nano Banana 2.1, 4:5, 1K). Mac app rebuilt with it and opened: backdrop, reciter list, waveform and verse preview all work.
- Three backdrops in `backdrops/` prompts A (floating stone), B (cloud), C (moon); her downloads are on the Desktop (`magnific_camera-at-knee-height…png`).
- Job 4 (flower hills, 2K, red and purple flowers in the style of her Ironclad footer picture, reference saved as `backdrops/ref_gradient_hills.jpg`): prompt in `magnific_job.json`; she generated it by hand. When she has the file: save as `public/ui-bg.jpg` (keep the moon as `ui-bg_moon.jpg` first), hard reload, check card readability, `npm run pack`, open and check.

## Open
- Blank preview frame at exactly 0.0 s (fine after any seek). Not yet fixed.
- Not tested: Safari/Edge export, opening the .app from Finder, other Macs, other reciters' highlight on frames. Store release needs the Quran.com audio licence check.
- Magnific automation problems are listed in `~/Documents/My Helper/My Helper handoff 19.md`.
