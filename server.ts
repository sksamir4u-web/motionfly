import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  APP_CONFIG,
  StylePresetSchema,
  VoiceIdSchema,
} from './src/shared/sceneSchema.ts';
import {
  buildShorterDraft,
  detectLanguage,
  estimateSpeakingDurationMs,
} from './src/shared/deterministicPlanner.ts';
import { validateAudioUpload } from './server/audioValidator.ts';
import {
  generateScenePlanWithOpenAI,
  isOpenAIConfigured,
  synthesizeSpeechWithOpenAI,
  transcribeAudioWithOpenAI,
} from './server/adapters/openai.ts';
import { store } from './server/store.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: APP_CONFIG.maxAudioBytes },
});

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

// Minimal server status endpoint — never exposes secrets or internal config
app.get('/api/status', (_req, res) => {
  res.json({
    openaiConnected: isOpenAIConfigured(),
  });
});

// Upload audio -> server magic-byte & duration/silence validation + automatic OpenAI transcription
app.post(
  '/api/audio/process',
  (req, res, next) => {
    upload.single('audio')(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        res.status(413).json({
          ok: false,
          code: 'FILE_TOO_LARGE',
          message: 'Audio file is larger than 20 MB.',
          fix: 'Trim to 30 seconds or save as a smaller MP3 or M4A file.',
        });
        return;
      }
      if (err) {
        res.status(400).json({ ok: false, message: 'Could not read uploaded file.' });
        return;
      }
      next();
    });
  },
  async (req, res) => {
    const file = req.file;
    if (!file) {
      res.status(400).json({
        ok: false,
        code: 'INVALID_TYPE',
        message: 'Please attach an MP3, WAV, or M4A recording.',
      });
      return;
    }

    const clientDurationMs = req.body?.clientDurationMs ? Number(req.body.clientDurationMs) : undefined;
    const clientRms = req.body?.clientRms !== undefined ? Number(req.body.clientRms) : undefined;
    const validation = validateAudioUpload(file.buffer, clientDurationMs, clientRms);

    if (!validation.ok) {
      res.status(400).json(validation);
      return;
    }

    const transcription = await transcribeAudioWithOpenAI(
      file.buffer,
      validation.mimeType!,
      validation.extension!
    );

    if (!transcription.ok) {
      const status = transcription.httpStatus || (transcription.disconnected ? 503 : 502);
      res.status(status).json({
        ok: false,
        durationMs: validation.durationMs,
        mimeType: validation.mimeType,
        code: transcription.errorCode || (transcription.disconnected ? 'OPENAI_DISCONNECTED' : 'TRANSCRIPTION_FAILED'),
        message: transcription.error || 'Could not transcribe audio automatically.',
        fix: transcription.fix,
      });
      return;
    }

    res.json({
      ok: true,
      durationMs: validation.durationMs ?? transcription.durationMs,
      mimeType: validation.mimeType,
      transcript: transcription.transcript,
      language: transcription.language,
      words: transcription.words,
      timingSource: transcription.timingSource || 'estimated',
    });
  }
);

// OpenAI creative direction & structured scene planning (deterministic fallback if key is unset)
app.post('/api/plan', async (req, res) => {
  const parsed = z
    .object({
      transcript: z.string().trim().min(1).max(APP_CONFIG.maxScriptChars),
      durationMs: z.number().finite().min(1000).max(60000).optional(),
      style: StylePresetSchema.default('auto'),
      timingSource: z.enum(['word', 'phrase', 'estimated']).default('estimated'),
      words: z
        .array(
          z.object({
            word: z.string().min(1).max(48),
            startMs: z.number().int().min(0).max(APP_CONFIG.maxDurationMs),
            endMs: z.number().int().min(1).max(APP_CONFIG.maxDurationMs + 500),
          })
        )
        .max(200)
        .optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid script (up to 1,200 characters).' });
    return;
  }

  const estDurationMs = parsed.data.durationMs ?? estimateSpeakingDurationMs(parsed.data.transcript);
  if (estDurationMs > APP_CONFIG.maxDurationMs + 500) {
    res.status(422).json({
      code: 'SCRIPT_TOO_LONG',
      estimatedDurationMs: estDurationMs,
      message: `This script is about ${(estDurationMs / 1000).toFixed(1)} seconds long (max 30 seconds).`,
      suggestedDraft: buildShorterDraft(parsed.data.transcript),
    });
    return;
  }

  const result = await generateScenePlanWithOpenAI(
    parsed.data.transcript,
    estDurationMs,
    parsed.data.style,
    parsed.data.timingSource,
    parsed.data.words
  );

  // Record idempotently in local store
  const title = parsed.data.transcript.split(/[.!?।\n]/)[0].trim().slice(0, 48) || 'MotionFly video';
  const { job } = store.createJob({
    idempotencyKey: `plan_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    title,
    inputType: parsed.data.words ? 'audio' : 'script',
    durationMs: result.plan.durationMs,
    style: parsed.data.style,
    musicEnabled: true,
    plan: result.plan,
  });

  res.json({
    jobId: job.id,
    plan: result.plan,
    usedFallback: result.usedFallback,
  });
});

// OpenAI TTS narration (Hindi, Hinglish, English auto-detected)
app.post('/api/tts', async (req, res) => {
  const parsed = z
    .object({
      script: z.string().trim().min(1).max(APP_CONFIG.maxScriptChars),
      voice: VoiceIdSchema.default('coral'),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid script or voice selection.' });
    return;
  }

  const language = detectLanguage(parsed.data.script);
  const tts = await synthesizeSpeechWithOpenAI(parsed.data.script, parsed.data.voice, language);

  if (!tts.ok) {
    const status = tts.httpStatus || (tts.disconnected ? 503 : 502);
    res.status(status).json({
      ok: false,
      disconnected: tts.disconnected,
      code: tts.errorCode || (tts.disconnected ? 'OPENAI_DISCONNECTED' : 'TTS_FAILED'),
      message: tts.error,
      error: tts.error,
      fix: tts.fix,
    });
    return;
  }

  if (tts.durationMs && tts.durationMs > APP_CONFIG.maxDurationMs + 500) {
    res.status(422).json({
      ok: false,
      code: 'NARRATION_TOO_LONG',
      durationMs: tts.durationMs,
      message: `Generated narration is ${(tts.durationMs / 1000).toFixed(1)} seconds (max 30 seconds).`,
      suggestedDraft: buildShorterDraft(parsed.data.script),
    });
    return;
  }

  res.json(tts);
});

app.post('/api/jobs/:jobId/complete', (req, res) => {
  const durationMs = Number(req.body?.durationMs) || 5000;
  const updated = store.markReady(req.params.jobId, durationMs);
  if (!updated) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }
  res.json({ ok: true, job: updated });
});

// Return JSON 404 for unknown API paths instead of falling through to SPA HTML
app.use('/api', (_req, res) => {
  res.status(404).json({
    ok: false,
    code: 'API_NOT_FOUND',
    message: 'API endpoint not found on this server.',
    fix: 'Verify the backend server is running the latest version of MotionFly AI.',
  });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MotionFly AI running at http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err instanceof Error ? err.message : 'unknown error');
  process.exit(1);
});
