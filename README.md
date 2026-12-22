# Ai Motion Fly

Turn one spoken recording (MP3, WAV, or M4A up to 20 MB, **max 40 seconds**) or a short Hindi, Hinglish, or English script into a downloadable **1080×1920** watermark-free vertical video.

## Architecture
- **Frontend:** React + Vite + Tailwind CSS + PWA (`vite-plugin-pwa`), responsive sidebar, embedded studio composer at the top on mobile with landing page below.
- **Runtime AI (OpenAI-only):** `server/adapters/openai.ts` powers speech transcription (`whisper-1` with `gpt-transcribe` fallback), TTS narration (`gpt-4o-mini-tts`), and structured scene direction.
- **Accounts & Data:** Firebase Google Auth + Cloud Firestore (`users`, `videos`, `plans`, `subscriptions`, `samples`, `contactMessages`, `admins`).
- **Admin Sample Video Uploads:** Direct browser-to-Cloudinary video upload signed server-side by `POST /api/cloudinary/sign` (verified RS256 Firebase admin ID token; bypasses Vercel's 4.5 MB limit).

## Environment Variables
Configure these on your server / Vercel Project Settings (never commit secrets):

```env
OPENAI_API_KEY=sk-...
CLOUDINARY_CLOUD_NAME=your_cloud_name
CLOUDINARY_API_KEY=your_api_key
CLOUDINARY_API_SECRET=your_api_secret
```

## Pricing Plans
| Plan | Price | Videos |
| --- | --- | --- |
| Free | ₹0 | 1 lifetime (no watermark) |
| Starter | ₹199 | 10 |
| Pro | ₹499 | 30 |
| Business | ₹999 | 60 |

## Commands
- `npm test` — Runs unit and API integration tests (including 35.5s WAV acceptance, 41s rejection, OpenAI error handling, and Cloudinary signing).
- `npm run build` — Builds the Vite PWA frontend and Express server bundle.
- `vercel.json` + `api/index.ts` — Ready for single-project Vercel deployment (`https://motionfly-ten.vercel.app`).
