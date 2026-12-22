# MotionFly AI

Turn a short spoken recording or script (Hindi, Hinglish, or English, up to 30 seconds) into a motion-designed **1080×1920 (9:16)** vertical video with captions, 3D visuals, and sound design.

## Architecture (OpenAI-only Runtime)

Only **one** external credential is required on the server:

```env
OPENAI_API_KEY=sk-...
```

No additional environment variables are needed for model names, app names, pricing, credit limits, or dev token secrets (internal defaults and `crypto.randomBytes(32)` are used automatically).

- **Speech Recognition (`/server/adapters/openai.ts`)**: `gpt-transcribe` (automatic fallback to `whisper-1`) with word and segment timestamps. Preserves the original uploaded voice without any manual transcript field.
- **Voice Narration**: `gpt-4o-mini-tts` returning WAV audio for Hindi, Hinglish, and English with auto language detection.
- **Creative Direction & Storyboarding**: `gpt-4o` Chat Completions with strict JSON Schema validation (`src/shared/sceneSchema.ts`). Never executes AI-generated code. Falls back to the local deterministic planner when `OPENAI_API_KEY` is unset or unreachable.
- **Local Motion Graphics Engine**:
  - **Three.js** (`src/engine/threeBackdrop.ts`): multi-part 3D hero objects (`clock_3d`, `bars_3d`, `orbit_rings`, `crystal_prism`, `coin_stack`, `globe_nodes`, `pulse_core`), particle systems, and camera moves.
  - **HTML5 Canvas 2D** (`src/shared/sceneRenderer.ts`): kinetic typography, charts, SVG-style vector icons, transitions, and real-time word-highlighted captions with Devanagari grapheme-safe wrapping.
  - **Web Audio API** (`src/engine/audioMix.ts`): procedural SFX (`tick`, `click`, `pop`, `whoosh`, `bass_impact`, `rise`, `chime`), speech-ducked instrumental loops, and peak limiting.
- **Local FFmpeg Worker (`worker/`)**: Optional headless renderer (`renderLocalMp4` and `probeMp4`) for H.264/AAC MP4 output with `ffprobe` verification.

## Commands

```bash
npm run dev    # Start Express + Vite dev server on port 3000
npm test       # Run automated test suite
npm run lint   # Type-check with TypeScript
npm run build  # Build client bundle and server.js
```

## Export & Live API Notes

- **Browser export**: Encodes **1080×1920 @ 30 FPS** locally. Produces native **MP4** when the browser's `MediaRecorder` supports it; otherwise exports and honestly labels **WebM** (never renamed to MP4). For guaranteed H.264/AAC MP4 output, run the optional local FFmpeg worker in `worker/`.
- **Live OpenAI testing**: Transcription, TTS narration, and GPT-4o creative direction require a valid `OPENAI_API_KEY` configured on the server. Without a key, the app uses the local deterministic motion planner and reports transcription/TTS as unconfigured rather than fabricating results.

## Deferred Business Model (Future Phase)

Authentication, subscriptions, and payments are intentionally deferred from the current MVP flow (`Upload Audio` / `Type Script` → `Generate Video` → `Preview & Download`). Planned model:

- **1 free lifetime video** per verified user account.
- **Pro subscription** for additional videos.
