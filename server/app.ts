import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  APP_CONFIG,
  StylePresetSchema,
  VoiceIdSchema,
} from '../src/shared/sceneSchema.ts';
import {
  buildShorterDraft,
  detectLanguage,
  estimateSpeakingDurationMs,
} from '../src/shared/deterministicPlanner.ts';
import { validateAudioUpload } from './audioValidator.ts';
import {
  generateScenePlanWithOpenAI,
  synthesizeSpeechWithOpenAI,
  transcribeAudioWithOpenAI,
  verifyOpenAIConnection,
} from './adapters/openai.ts';
import {
  createCloudinaryUploadSignature,
  isCloudinaryConfigured,
  verifyFirebaseAdminBearer,
} from './adapters/cloudinary.ts';
import { store } from './store.ts';

const IS_VERCEL = Boolean(process.env.VERCEL);
// Vercel Serverless Functions enforce a hard 4.5 MB request/response payload limit.
// Larger recordings are automatically downsampled to compact 16 kHz mono WAV in the browser
// before upload, while the original audio buffer is preserved locally for video export.
const MAX_SERVER_UPLOAD_BYTES = IS_VERCEL ? Math.floor(4.2 * 1024 * 1024) : APP_CONFIG.maxAudioBytes;
const MAX_VERCEL_RESPONSE_BYTES = Math.floor(4.2 * 1024 * 1024);

// In-memory sliding-window rate limiter for forced live diagnostics & admin PIN attempts
const diagHitsByIp = new Map<string, number[]>();
const DIAG_WINDOW_MS = 60_000;
const DIAG_MAX_PER_WINDOW = 5;

const pinHitsByIp = new Map<string, number[]>();
const PIN_WINDOW_MS = 60_000;
const PIN_MAX_PER_WINDOW = 8;

// Ephemeral fallback secret for local/first-run claimed PIN; when ADMIN_PANEL_PIN is set
// derive a stable key so Vercel serverless instances verify tokens consistently.
const EPHEMERAL_PIN_TOKEN_SECRET = crypto.randomBytes(32);
let claimedAdminPinHash: { salt: string; hashHex: string } | null = null;

function getPinSigningSecret(): Buffer {
  const envPin = getEnvAdminPin();
  if (envPin) {
    return crypto.createHash('sha256').update(`motionfly-arman-pin:${envPin}`).digest();
  }
  return EPHEMERAL_PIN_TOKEN_SECRET;
}

function hashPin(pin: string, saltHex?: string): { salt: string; hashHex: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 32).toString('hex');
  return { salt, hashHex: derived };
}

function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function signAdminPinToken(): string {
  const exp = Math.floor(Date.now() / 1000) + 4 * 60 * 60; // 4 hours
  const payload = Buffer.from(JSON.stringify({ scope: 'arman_admin_pin', exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', getPinSigningSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminPinBearer(authHeader: string | undefined): boolean {
  if (!authHeader?.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  const dot = token.indexOf('.');
  if (dot <= 0 || dot >= token.length - 1) return false;
  const payloadB64 = token.slice(0, dot);
  const sigB64 = token.slice(dot + 1);
  if (sigB64.includes('.')) return false; // 2-part HMAC token only
  const expectedSig = crypto.createHmac('sha256', getPinSigningSecret()).update(payloadB64).digest('base64url');
  if (!timingSafeMatch(sigB64, expectedSig)) return false;
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      scope?: string;
      exp?: number;
    };
    return payload.scope === 'arman_admin_pin' && typeof payload.exp === 'number' && payload.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

function checkPinRateLimit(ip: string): boolean {
  const now = Date.now();
  const recent = (pinHitsByIp.get(ip) || []).filter((ts) => now - ts < PIN_WINDOW_MS);
  if (recent.length >= PIN_MAX_PER_WINDOW) {
    pinHitsByIp.set(ip, recent);
    return false;
  }
  recent.push(now);
  pinHitsByIp.set(ip, recent);
  return true;
}

function getEnvAdminPin(): string {
  return String(process.env.ADMIN_PANEL_PIN || '').trim();
}

function getClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function isSameOrigin(req: express.Request): boolean {
  const origin = req.headers.origin;
  if (!origin) {
    // Allow direct same-host server checks without an Origin header only when fetch-site isn't cross-site
    const fetchSite = req.headers['sec-fetch-site'];
    return !fetchSite || fetchSite === 'same-origin' || fetchSite === 'none';
  }
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
    return Boolean(rawHost && originHost === rawHost);
  } catch {
    return false;
  }
}

export function createApiApp(): express.Express {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: IS_VERCEL ? '4mb' : '2mb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_SERVER_UPLOAD_BYTES },
  });

  // Real non-generative OpenAI auth status (cached 60s on ok/auth errors, 15s on transient errors).
  // Never reports connected simply because OPENAI_API_KEY exists in process.env.
  app.get('/api/status', async (_req, res) => {
    const result = await verifyOpenAIConnection();
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      configured: result.configured,
      connected: result.connected,
      openaiConfigured: result.configured,
      openaiConnected: result.connected,
      status: result.connected ? 'connected' : result.configured ? 'error' : 'not_configured',
      code: result.code,
      message: result.message,
      fix: result.fix,
      checkedAt: result.checkedAt,
    });
  });

  // Protected server-side OpenAI connection diagnostic:
  // requires same-origin + custom header + per-IP rate limit (zero extra env vars required).
  app.post('/api/diagnostics/openai', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');

    if (req.headers['x-motionfly-diagnostic'] !== '1' || !isSameOrigin(req)) {
      res.status(403).json({
        ok: false,
        code: 'FORBIDDEN_DIAGNOSTIC',
        message: 'Diagnostic check requires a same-origin request with the X-MotionFly-Diagnostic header.',
      });
      return;
    }

    const ip = getClientIp(req);
    const now = Date.now();
    const recent = (diagHitsByIp.get(ip) || []).filter((ts) => now - ts < DIAG_WINDOW_MS);
    if (recent.length >= DIAG_MAX_PER_WINDOW) {
      res.setHeader('Retry-After', '60');
      res.status(429).json({
        ok: false,
        code: 'DIAGNOSTIC_RATE_LIMIT',
        message: 'Too many diagnostic checks. Wait a minute before retrying.',
      });
      return;
    }
    recent.push(now);
    diagHitsByIp.set(ip, recent);

    const result = await verifyOpenAIConnection({ forceRefresh: true });
    res.status(result.httpStatus).json({
      ok: result.connected,
      configured: result.configured,
      connected: result.connected,
      code: result.code,
      message: result.message,
      fix: result.fix,
      checkedAt: result.checkedAt,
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
            message: IS_VERCEL
              ? 'Uploaded audio exceeds Vercel’s 4.2 MB serverless upload limit.'
              : 'Audio file is larger than 20 MB.',
            fix: IS_VERCEL
              ? 'Upload as MP3/M4A or let the browser compress the clip before retrying.'
              : 'Trim to 40 seconds or save as a smaller MP3 or M4A file.',
          });
          return;
        }
        if (err) {
          res.status(400).json({ ok: false, message: 'Could not read uploaded audio payload.' });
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

      const rawDur = req.body?.clientDurationMs;
      const rawRms = req.body?.clientRms;
      const clientDurationMs = rawDur !== undefined && rawDur !== '' ? Number(rawDur) : undefined;
      const clientRms = rawRms !== undefined && rawRms !== '' ? Number(rawRms) : undefined;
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

  // OpenAI creative direction & structured scene planning (deterministic fallback if key is unset/unavailable)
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
              startMs: z.number().int().min(0).max(APP_CONFIG.maxDurationMs + 500),
              endMs: z.number().int().min(1).max(APP_CONFIG.maxDurationMs + 500),
            })
          )
          .max(200)
          .optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid script (up to 1,600 characters).' });
      return;
    }

    const estDurationMs = parsed.data.durationMs ?? estimateSpeakingDurationMs(parsed.data.transcript);
    if (estDurationMs > APP_CONFIG.maxDurationMs + 500) {
      res.status(422).json({
        code: 'SCRIPT_TOO_LONG',
        estimatedDurationMs: estDurationMs,
        message: `This script is about ${(estDurationMs / 1000).toFixed(1)} seconds long (max 40 seconds).`,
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

    const title = parsed.data.transcript.split(/[.!?।\n]/)[0].trim().slice(0, 48) || 'MotionFly AI video';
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
      reason: result.reason,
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
        message: `Generated narration is ${(tts.durationMs / 1000).toFixed(1)} seconds (max 40 seconds).`,
        suggestedDraft: buildShorterDraft(parsed.data.script),
      });
      return;
    }

    if (IS_VERCEL && tts.wavBase64 && tts.wavBase64.length > MAX_VERCEL_RESPONSE_BYTES) {
      res.status(413).json({
        ok: false,
        code: 'NARRATION_PAYLOAD_TOO_LARGE',
        message: 'Generated audio exceeded Vercel’s serverless response size limit.',
        fix: 'Shorten the script slightly and try again.',
      });
      return;
    }

    res.json(tts);
  });

  // Admin-only signed Cloudinary upload credentials (CLOUDINARY_API_SECRET never leaves the server)
  // Accepts either verified Firebase Admin Bearer (motionflyai@gmail.com) OR verified same-origin /arman PIN token.
  app.post('/api/cloudinary/sign', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const pinAuthorized = isSameOrigin(req) && verifyAdminPinBearer(req.headers.authorization);
    const authCheck = pinAuthorized
      ? { ok: true }
      : await verifyFirebaseAdminBearer(req.headers.authorization);
    if (!authCheck.ok) {
      res.status(403).json({
        ok: false,
        code: 'ADMIN_REQUIRED',
        message: authCheck.reason || 'Admin authorization required.',
      });
      return;
    }

    if (!isCloudinaryConfigured()) {
      res.status(503).json({
        ok: false,
        configured: false,
        code: 'CLOUDINARY_NOT_CONFIGURED',
        message: 'Cloudinary is not configured on the server yet.',
        fix: 'Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET to your server or Vercel Environment Variables.',
      });
      return;
    }

    const signed = createCloudinaryUploadSignature();
    if (!signed) {
      res.status(503).json({
        ok: false,
        configured: false,
        code: 'CLOUDINARY_NOT_CONFIGURED',
        message: 'Cloudinary credentials are incomplete.',
      });
      return;
    }

    res.json({ ok: true, configured: true, ...signed });
  });

  // Server-verified Admin Panel PIN gate for /arman (no hardcoded PIN; env var overrides first-run setup)
  app.get('/api/admin/pin-status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const envConfigured = Boolean(getEnvAdminPin());
    res.json({
      configured: envConfigured || Boolean(claimedAdminPinHash),
      source: envConfigured ? 'env' : claimedAdminPinHash ? 'claimed' : 'unset',
    });
  });

  app.post('/api/admin/pin-setup', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOrigin(req)) {
      res.status(403).json({ ok: false, message: 'Same-origin request required.' });
      return;
    }
    if (!checkPinRateLimit(getClientIp(req))) {
      res.setHeader('Retry-After', '60');
      res.status(429).json({ ok: false, message: 'Too many attempts. Wait a minute and try again.' });
      return;
    }
    if (getEnvAdminPin() || claimedAdminPinHash) {
      res.status(409).json({ ok: false, message: 'Admin PIN is already configured. Please enter it to unlock.' });
      return;
    }
    const parsed = z
      .object({ pin: z.string().trim().min(4).max(32) })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Please choose a PIN between 4 and 32 characters.' });
      return;
    }
    claimedAdminPinHash = hashPin(parsed.data.pin);
    res.json({ ok: true, token: signAdminPinToken(), source: 'claimed' });
  });

  app.post('/api/admin/pin-verify', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOrigin(req)) {
      res.status(403).json({ ok: false, message: 'Same-origin request required.' });
      return;
    }
    if (!checkPinRateLimit(getClientIp(req))) {
      res.setHeader('Retry-After', '60');
      res.status(429).json({ ok: false, message: 'Too many wrong attempts. Wait a minute and try again.' });
      return;
    }
    const parsed = z
      .object({ pin: z.string().trim().min(1).max(32) })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Please enter your Admin PIN.' });
      return;
    }
    const envPin = getEnvAdminPin();
    if (envPin) {
      if (!timingSafeMatch(parsed.data.pin, envPin)) {
        res.status(401).json({ ok: false, message: 'Incorrect Admin PIN.' });
        return;
      }
      res.json({ ok: true, token: signAdminPinToken() });
      return;
    }
    if (!claimedAdminPinHash) {
      res.status(412).json({ ok: false, message: 'Admin PIN has not been set yet. Create one first.' });
      return;
    }
    const check = hashPin(parsed.data.pin, claimedAdminPinHash.salt);
    if (!timingSafeMatch(check.hashHex, claimedAdminPinHash.hashHex)) {
      res.status(401).json({ ok: false, message: 'Incorrect Admin PIN.' });
      return;
    }
    res.json({ ok: true, token: signAdminPinToken() });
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

  return app;
}

const app = createApiApp();
export default app;
