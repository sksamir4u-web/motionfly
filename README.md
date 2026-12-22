# MotionFly AI

Turn a short spoken recording or script (Hindi, Hinglish, or English, up to 30 seconds) into a motion-designed **1080×1920 (9:16)** vertical video with captions, 3D visuals, and sound design.

## Architecture (OpenAI-only Runtime)

Only **one** external credential is required on the server:

```env
OPENAI_API_KEY=sk-...
```

No additional environment variables are needed for model names, app names, pricing, credit limits, or dev token secrets (internal defaults and `crypto.randomBytes(32)` are used automatically).

- **Speech Recognition (`/server/adapters/openai.ts`)**: `whisper-1` for `verbose_json` word & segment timestamps (with automatic fallback to `gpt-transcribe` JSON only if `whisper-1` returns `404`). Preserves the original uploaded voice without any manual transcript field.
- **Voice Narration**: `gpt-4o-mini-tts` returning WAV audio for Hindi, Hinglish, and English with auto language detection.
- **Creative Direction & Storyboarding**: `gpt-4o` Chat Completions with strict JSON Schema validation (`src/shared/sceneSchema.ts`). Never executes AI-generated code. Falls back to the local deterministic planner when `OPENAI_API_KEY` is unset or unreachable.
- **Local Motion Graphics Engine**:
  - **Three.js** (`src/engine/threeBackdrop.ts`): multi-part 3D hero objects (`clock_3d`, `bars_3d`, `orbit_rings`, `crystal_prism`, `coin_stack`, `globe_nodes`, `pulse_core`), particle systems, and camera moves.
  - **HTML5 Canvas 2D** (`src/shared/sceneRenderer.ts`): kinetic typography, charts, SVG-style vector icons, transitions, and real-time word-highlighted captions with Devanagari grapheme-safe wrapping.
  - **Web Audio API** (`src/engine/audioMix.ts`): procedural SFX (`tick`, `click`, `pop`, `whoosh`, `bass_impact`, `rise`, `chime`), speech-ducked instrumental loops, peak limiting, and automatic 16 kHz mono WAV compression for large uploads (> 4 MB).
- **Shared Express App & Vercel Functions**:
  - `server/app.ts` exports the pure Express API app (no Vite import, no `listen()`).
  - `server.ts` runs it locally / in standalone Node with Vite dev middleware or static `dist/`.
  - `api/index.ts` exposes the exact same Express API on Vercel Functions (`maxDuration: 60`, `bodyParser: false`).
- **Local FFmpeg Worker (`worker/`)**: Optional headless renderer (`renderLocalMp4` and `probeMp4`) for H.264/AAC MP4 output with `ffprobe` verification.

## API Endpoints

- `GET /api/status` — Real, cached non-generative OpenAI auth check (`GET /v1/models`). Never reports connected merely because `OPENAI_API_KEY` is set.
- `POST /api/diagnostics/openai` — Protected live auth diagnostic (requires same-origin, `X-MotionFly-Diagnostic: 1` header, and per-IP rate limit of 5/min).
- `POST /api/audio/process` — Magic-byte, duration, silence validation + automatic OpenAI transcription.
- `POST /api/tts` — OpenAI TTS narration returning WAV audio.
- `POST /api/plan` — OpenAI structured scene planning (deterministic fallback if unconfigured/unavailable).

## Vercel Deployment

1. Push this repo (including `vercel.json`, `api/index.ts`, and `server/app.ts`) to your Git repository connected to **motionfly-ten.vercel.app**.
2. In Vercel **Project Settings → Environment Variables**, add:
   - `OPENAI_API_KEY` = your active OpenAI API key (no surrounding quotes or extra spaces), enabled for **Production** (and Preview if desired).
3. In Vercel **Project Settings → Build & Deployment**, leave defaults (overridden automatically by `vercel.json`):
   - Build Command: `vite build`
   - Output Directory: `dist`
4. Redeploy from Vercel (**Deployments → Redeploy** without build cache).
5. Verify in production:
   - `GET https://motionfly-ten.vercel.app/api/status` should return JSON with `"connected": true` (and `"code": "OK"`).
   - Run a forced check (same-origin from browser DevTools console on your site):
     ```js
     fetch('/api/diagnostics/openai', { method: 'POST', headers: { 'X-MotionFly-Diagnostic': '1' } }).then(r => r.json()).then(console.log);
     ```
6. Note on Vercel limits: Serverless requests are capped at **4.5 MB**; the browser automatically keeps your original audio for final video export while sending a compact 16 kHz mono WAV (~960 KB for 30s) when a recording exceeds 4 MB.

## Commands

```bash
npm run dev    # Start Express + Vite dev server on port 3000
npm test       # Run automated test suite
npm run lint   # Type-check with TypeScript
npm run build  # Build client bundle and standalone server.js
```

## Export Notes

- **Browser export**: Encodes **1080×1920 @ 30 FPS** locally. Produces native **MP4** when `MediaRecorder` supports it; otherwise exports and honestly labels **WebM** (never renamed to MP4). Guaranteed H.264/AAC MP4 output is available through the optional local FFmpeg worker in `worker/`.

## Deferred Business Model (Future Phase)

Authentication, subscriptions, and payments are deferred from the current MVP flow (`Upload Audio` / `Type Script` → `Generate Video` → `Preview & Download`). Planned model: **1 free lifetime video** per verified user account, then **Pro subscription** for additional videos.
