import {installStyleWorker} from './styleWorker.ts';
import {finishDirection,estimatedSpeech} from './creative.ts';
import {alignScript,directSpeech} from './speechDirector.ts';
import {usableWords, fitCaptions} from './mediaTiming.ts';
import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  APP_CONFIG,
  prepareTimeline,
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
  computeAutoTtsSpeed,
  generateScenePlanWithOpenAI,
  finalizeSubtitles,
  synthesizeSpeechWithOpenAI,
  transcribeAudioWithOpenAI,
  verifyOpenAIConnection,
} from './adapters/openai.ts';
import {
  createCloudinaryUploadSignature,
  createFirstVideoUploadSignature,
  isAllowedCloudinaryVideoUrl,
  isCloudinaryConfigured,
  verifyFirebaseAdminBearer,
  verifyFirebaseUserBearer,
} from './adapters/cloudinary.ts';
import {
  createCashfreeOrder,
  createPayUCheckoutParams,
  createRazorpayOrder,
  extractCountryCodeFromHeaders,
  getEffectiveGeoPricing,
  getEffectivePaymentConfig,
  setRuntimeGeoPricing,
  setRuntimePaymentConfig,
  verifyCashfreeOrder,
  verifyRazorpayPayment,
} from './adapters/payments.ts';
import { resolveCountryPrice } from '../src/shared/geoPricing.ts';
import {
  ackBufferedInboundEmails,
  DEFAULT_APP_URL,
  fetchResendReceivedEmails,
  getEffectiveEmailConfig,
  getPublicEmailStatus,
  listBufferedInboundEmails,
  pushInboundEmail,
  sendCreditsAddedEmailViaResend,
  sendEmailViaResend,
  sendFirstVideoClaimAdminAlertViaResend,
  sendInboundForwardAlertToAdmin,
  sendPlanPurchaseEmailViaResend,
  sendSaleDoneAdminAlertViaResend,
  sendSupportAdminAlertEmailViaResend,
  sendSupportAutoReplyEmailViaResend,
  sendTrialCreditCongratsEmailViaResend,
  sendVideoReadyEmailViaResend,
  setRuntimeEmailConfig,
  SUPPORT_EMAIL,
  verifyResendDomainsAndKey,
  verifyResendWebhookSignature,
} from './adapters/resend.ts';
import {
  fetchProxiedAsset,
  getMediaAssetsStatus,
  resolvePlanMediaAssets,
  setRuntimePixabayKey,
} from './adapters/mediaAssets.ts';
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

const supportHitsByIp = new Map<string, number[]>();
const SUPPORT_WINDOW_MS = 60_000;
const SUPPORT_MAX_PER_WINDOW = 6;

const videoReadyHitsByUser = new Map<string, number[]>();
const VIDEO_READY_WINDOW_MS = 60_000;
const VIDEO_READY_MAX_PER_WINDOW = 10;

const firstVideoHitsByUser = new Map<string, number[]>();
const FIRST_VIDEO_WINDOW_MS = 60 * 60_000;
const FIRST_VIDEO_MAX_PER_WINDOW = 3;

// Ephemeral fallback signing secret used only when ADMIN_PANEL_PIN is unset.
// When ADMIN_PANEL_PIN is set, derive a stable key so Vercel serverless instances verify tokens consistently.
const EPHEMERAL_PIN_TOKEN_SECRET = crypto.randomBytes(32);

function getPinSigningSecret(): Buffer {
  const envPin = getEnvAdminPin();
  if (envPin) {
    return crypto.createHash('sha256').update(`motionfly-arman-pin:${envPin}`).digest();
  }
  return EPHEMERAL_PIN_TOKEN_SECRET;
}

function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const ADMIN_PIN_COOKIE_NAME = 'mf_arman_pin';
const ADMIN_PIN_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

function parseCookieValue(req: express.Request, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return part.slice(eq + 1).trim();
      }
    }
  }
  return null;
}

function setAdminPinCookie(res: express.Response, token: string): void {
  res.append(
    'Set-Cookie',
    `${ADMIN_PIN_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=${ADMIN_PIN_TTL_SECONDS}`
  );
}

function clearAdminPinCookie(res: express.Response): void {
  res.append(
    'Set-Cookie',
    `${ADMIN_PIN_COOKIE_NAME}=; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=0`
  );
}

function signAdminPinToken(): string {
  const exp = Math.floor(Date.now() / 1000) + ADMIN_PIN_TTL_SECONDS;
  const payload = Buffer.from(JSON.stringify({ scope: 'arman_admin_pin', exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', getPinSigningSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminPinToken(token: string | null | undefined): boolean {
  if (!token) return false;
  const clean = token.trim();
  const dot = clean.indexOf('.');
  if (dot <= 0 || dot >= clean.length - 1) return false;
  const payloadB64 = clean.slice(0, dot);
  const sigB64 = clean.slice(dot + 1);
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

function verifyAdminPinBearer(authHeader: string | undefined): boolean {
  if (!authHeader?.startsWith('Bearer ')) return false;
  return verifyAdminPinToken(authHeader.slice(7));
}

function verifyAdminPinRequest(req: express.Request): boolean {
  if (verifyAdminPinBearer(req.headers.authorization)) return true;
  return verifyAdminPinToken(parseCookieValue(req, ADMIN_PIN_COOKIE_NAME));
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
  app.use(
    express.json({
      limit: IS_VERCEL ? '4mb' : '2mb',
      verify: (req, _res, buf) => {
        const target = `${(req as express.Request).originalUrl || ''} ${(req as express.Request).url || ''}`;
        if (target.includes('/webhooks/resend')) {
          (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
        }
      },
    })
  );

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

      const measured = validation.durationMs ?? transcription.durationMs ?? APP_CONFIG.maxDurationMs;
      const safeWords = usableWords(transcription.words, measured);
      res.json({
        ok: true,
        durationMs: measured,
        mimeType: validation.mimeType,
        transcript: transcription.transcript,
        language: transcription.language,
        words: safeWords,
        timingSource: safeWords ? 'word' : 'phrase',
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
        scripted: z.boolean().optional(),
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
        musicEnabled: z.boolean().optional(),
        videoSources: z
          .object({
            subtitleLanguage: z.enum(['auto', 'hi', 'hinglish', 'en']).optional(),
            voiceGender: z.enum(['female', 'male']).optional(),
            brandName: z.string().trim().max(40).optional(),
            hasBrandLogo: z.boolean().optional(),
            hasProductImage: z.boolean().optional(),
            dominantBrandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
            logoPreviewDataUrl: z.string().max(260_000).optional(),
            productPreviewDataUrl: z.string().max(260_000).optional(),
          })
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

    const measured = usableWords(parsed.data.words,estDurationMs);
    const planWords = measured && parsed.data.scripted ? alignScript(parsed.data.transcript,measured) : measured ?? estimatedSpeech(parsed.data.transcript,Math.min(APP_CONFIG.maxDurationMs,Math.round(estDurationMs)));
    const result = await generateScenePlanWithOpenAI(
      parsed.data.transcript,
      estDurationMs,
      parsed.data.style,
      !planWords && parsed.data.timingSource==='word' ? 'phrase' : parsed.data.timingSource,
      planWords,
      parsed.data.videoSources
    );

    result.plan.scenes = result.plan.scenes.map(prepareTimeline);
    if (!await finalizeSubtitles(result, parsed.data.transcript, parsed.data.videoSources?.subtitleLanguage, planWords)) {
      res.status(502).json({code:'SUBTITLE_FAILED', message:'Could not prepare the selected subtitle language. Please retry or change language.'});
      return;
    }

    result.plan.captions = fitCaptions(result.plan.captions, result.plan.durationMs);
    if(planWords?.length) result.plan=finishDirection(directSpeech(result.plan,planWords,result.directions),parsed.data.transcript,result.brief,!!measured,parsed.data.videoSources?.dominantBrandColor);
    // Enrich beats with free Iconify color graphics and (if configured) Pixabay visuals
    result.plan = await resolvePlanMediaAssets(result.plan);
    const title = parsed.data.transcript.split(/[.!?।\n]/)[0].trim().slice(0, 48) || 'MotionFly AI video';
    const { job } = store.createJob({
      idempotencyKey: `plan_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      title,
      inputType: parsed.data.scripted || !parsed.data.words ? 'script' : 'audio',
      durationMs: result.plan.durationMs,
      style: parsed.data.style,
      musicEnabled: parsed.data.musicEnabled ?? true,
      plan: result.plan,
    });

    res.json({
      jobId: job.id,
      plan: result.plan,
      usedFallback: result.usedFallback,
      reason: result.reason,
    });
  });

  // OpenAI TTS narration (Hindi, Hinglish, English auto-detected; auto-speeds 30s–45s+ scripts to fit <= 40s)
  app.post('/api/tts', async (req, res) => {
    const parsed = z
      .object({
        script: z.string().trim().min(1).max(APP_CONFIG.maxScriptChars),
        voice: VoiceIdSchema.default('coral'),
        voiceGender: z.enum(['female', 'male']).optional(),
        subtitleLanguage: z.enum(['auto', 'hi', 'hinglish', 'en']).optional(),
        estimatedDurationMs: z.number().finite().positive().max(120_000).optional(),
        speed: z.number().finite().min(0.85).max(1.5).optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid script or voice selection.' });
      return;
    }

    const language = detectLanguage(parsed.data.script);
    const serverEstimateMs = estimateSpeakingDurationMs(parsed.data.script);
    const effectiveEstimateMs = Math.max(serverEstimateMs, parsed.data.estimatedDurationMs || 0);
    const initialSpeed = parsed.data.speed ?? computeAutoTtsSpeed(effectiveEstimateMs, 38_500);

    let tts = await synthesizeSpeechWithOpenAI(
      parsed.data.script,
      parsed.data.voice,
      language,
      initialSpeed,
      parsed.data.voiceGender
    );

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

    // If narration still ran slightly past 40s (e.g. 41s–55s), automatically re-synthesize once faster so it fits cleanly inside 40s
    if (tts.durationMs && tts.durationMs > APP_CONFIG.maxDurationMs + 200 && tts.durationMs <= 58_000) {
      const usedSpeed = tts.appliedSpeed || initialSpeed || 1.0;
      const retrySpeed = Math.min(
        1.5,
        Math.max(Number((usedSpeed + 0.08).toFixed(2)), Number(((usedSpeed * tts.durationMs) / 38_000).toFixed(2)))
      );
      if (retrySpeed > usedSpeed + 0.02) {
        const retried = await synthesizeSpeechWithOpenAI(
          parsed.data.script,
          parsed.data.voice,
          language,
          retrySpeed,
          parsed.data.voiceGender
        );
        if (retried.ok) {
          tts = retried;
        }
      }
    }

    // Only reject if genuinely too long even after auto-speed retry (client smoothly fits 40.0–44.0s edge cases)
    if (tts.durationMs && tts.durationMs > APP_CONFIG.maxDurationMs + 4_500) {
      res.status(422).json({
        ok: false,
        code: 'NARRATION_TOO_LONG',
        durationMs: tts.durationMs,
        message: `Generated narration is ${(tts.durationMs / 1000).toFixed(1)} seconds even after auto-pacing (max 40 seconds).`,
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

  installStyleWorker(app);
  // Admin-only signed Cloudinary upload credentials (CLOUDINARY_API_SECRET never leaves the server)
  // Accepts either verified Firebase Admin Bearer (motionflyai@gmail.com) OR verified same-origin /arman PIN token.
  app.post('/api/cloudinary/sign', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const pinAuthorized = isSameOrigin(req) && verifyAdminPinRequest(req);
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

  // Authenticated user signed Cloudinary upload credentials for their first claimed video review clip
  app.post('/api/cloudinary/sign-first-video', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOrigin(req)) {
      res.status(403).json({ ok: false, message: 'Same-origin request required.' });
      return;
    }
    const userCheck = await verifyFirebaseUserBearer(req.headers.authorization);
    if (!userCheck.ok || !userCheck.uid) {
      res.status(401).json({ ok: false, message: userCheck.reason || 'Please sign in first.' });
      return;
    }
    if (!isCloudinaryConfigured()) {
      res.json({ ok: false, configured: false });
      return;
    }
    const signed = createFirstVideoUploadSignature();
    if (!signed) {
      res.json({ ok: false, configured: false });
      return;
    }
    res.json({ ok: true, configured: true, ...signed });
  });

  // Server-verified Admin Panel PIN gate for /arman (strictly backed by process.env.ADMIN_PANEL_PIN)
  app.get('/api/admin/pin-status', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ configured: Boolean(getEnvAdminPin()) });
  });

  app.get('/api/admin/pin-session', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const envConfigured = Boolean(getEnvAdminPin());
    const unlocked = envConfigured && verifyAdminPinRequest(req);
    res.json({ ok: true, unlocked, configured: envConfigured });
  });

  app.post('/api/admin/pin-logout', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOrigin(req)) {
      res.status(403).json({ ok: false, message: 'Same-origin request required.' });
      return;
    }
    clearAdminPinCookie(res);
    res.json({ ok: true });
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
    const envPin = getEnvAdminPin();
    if (!envPin) {
      res.status(503).json({
        ok: false,
        message: 'ADMIN_PANEL_PIN is not set on the server yet. Add ADMIN_PANEL_PIN in Settings -> Secrets or Vercel Environment Variables.',
      });
      return;
    }
    const parsed = z
      .object({ pin: z.string().trim().min(1).max(32) })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Please enter your Admin PIN.' });
      return;
    }
    if (!timingSafeMatch(parsed.data.pin, envPin)) {
      res.status(401).json({ ok: false, message: 'Incorrect Admin PIN.' });
      return;
    }
    const token = signAdminPinToken();
    setAdminPinCookie(res, token);
    res.json({ ok: true, token });
  });

  // ---- Resend Email & Branded Signature Endpoints (Admin-only) ----
  const isAdminAuthorized = async (req: express.Request): Promise<boolean> => {
    if (isSameOrigin(req) && verifyAdminPinRequest(req)) return true;
    const check = await verifyFirebaseAdminBearer(req.headers.authorization);
    return check.ok;
  };

  app.get('/api/admin/email/status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await isAdminAuthorized(req))) {
      res.status(403).json({ ok: false, message: 'Admin authorization required.' });
      return;
    }
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const webhookUrl = rawHost ? `${proto}://${rawHost}/api/webhooks/resend` : '/api/webhooks/resend';
    res.json({ ok: true, ...getPublicEmailStatus(), webhookUrl });
  });

  app.post('/api/admin/email/config', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await isAdminAuthorized(req))) {
      res.status(403).json({ ok: false, message: 'Admin authorization required.' });
      return;
    }
    const parsed = z
      .object({
        apiKey: z.string().max(200).optional(),
        webhookSecret: z.string().max(200).optional(),
        fromName: z.string().max(80).optional(),
        fromEmail: z.string().max(120).optional(),
        updatesFromName: z.string().max(80).optional(),
        updatesFromEmail: z.string().max(120).optional(),
        replyTo: z.string().max(120).optional(),
        inboundEnabled: z.boolean().optional(),
        outboundEnabled: z.boolean().optional(),
        signature: z
          .object({
            enabled: z.boolean(),
            layout: z.enum(['side-by-side', 'stacked', 'minimal']),
            color: z.string().max(16),
            logoUrl: z.string().max(220_000).optional(),
            businessName: z.string().max(100),
            tagline: z.string().max(120),
            phone: z.string().max(40),
            email: z.string().max(120),
            website: z.string().max(120),
            address: z.string().max(260),
          })
          .optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Invalid email settings payload.' });
      return;
    }

    setRuntimeEmailConfig(parsed.data);
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const webhookUrl = rawHost ? `${proto}://${rawHost}/api/webhooks/resend` : '/api/webhooks/resend';
    res.json({ ok: true, ...getPublicEmailStatus(), webhookUrl });
  });

  app.post('/api/admin/email/verify', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await isAdminAuthorized(req))) {
      res.status(403).json({ ok: false, message: 'Admin authorization required.' });
      return;
    }
    const parsed = z
      .object({
        apiKey: z.string().trim().max(200).optional(),
      })
      .safeParse(req.body || {});
    const overrideKey = parsed.success && parsed.data.apiKey ? parsed.data.apiKey : undefined;
    const result = await verifyResendDomainsAndKey(overrideKey);
    res.status(result.ok ? 200 : 502).json({
      ...result,
      ...getPublicEmailStatus(),
    });
  });

  app.post('/api/admin/email/send', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await isAdminAuthorized(req))) {
      res.status(403).json({ ok: false, message: 'Admin authorization required.' });
      return;
    }
    const parsed = z
      .object({
        to: z.string().trim().email().max(160),
        subject: z.string().trim().min(1).max(220),
        bodyText: z.string().trim().min(1).max(20_000),
        attachSignature: z.boolean().optional(),
        isAutomated: z.boolean().optional(),
        replyTo: z.string().trim().max(120).optional(),
        overrideApiKey: z.string().trim().max(200).optional(),
        overrideFrom: z.string().trim().max(120).optional(),
        overrideFromName: z.string().trim().max(80).optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Enter a valid recipient email, subject, and message.' });
      return;
    }

    const sent = await sendEmailViaResend({
      to: parsed.data.to,
      subject: parsed.data.subject,
      bodyText: parsed.data.bodyText,
      attachSignature: parsed.data.attachSignature,
      isAutomated: Boolean(parsed.data.isAutomated),
      replyTo: parsed.data.replyTo,
      overrideApiKey: parsed.data.overrideApiKey || undefined,
      overrideFrom: parsed.data.overrideFrom || undefined,
      overrideFromName: parsed.data.overrideFromName || undefined,
    });

    if (!sent.ok) {
      res.status(sent.notConfigured ? 503 : 502).json({
        ok: false,
        notConfigured: sent.notConfigured,
        message: sent.error || 'Could not send email via Resend.',
      });
      return;
    }

    res.json({ ok: true, id: sent.id });
  });

  app.post('/api/admin/email/trial-congrats', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await isAdminAuthorized(req))) {
      res.status(403).json({ ok: false, message: 'Admin authorization required.' });
      return;
    }
    const parsed = z
      .object({
        toEmail: z.string().trim().email().max(160),
        toName: z.string().trim().max(100).default('Creator'),
        creditsAdded: z.number().int().min(1).max(10000).default(1),
        newBalance: z.number().int().min(1).max(100000).default(1),
        appUrl: z.string().trim().max(200).optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Invalid congratulation email payload.' });
      return;
    }

    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const resolvedAppUrl =
      parsed.data.appUrl || (rawHost ? `${proto}://${rawHost}` : DEFAULT_APP_URL);

    const sent = await sendTrialCreditCongratsEmailViaResend({
      to: parsed.data.toEmail,
      userName: parsed.data.toName,
      creditsAdded: parsed.data.creditsAdded,
      newBalance: parsed.data.newBalance,
      appUrl: resolvedAppUrl,
    });

    if (!sent.ok) {
      res.status(sent.notConfigured ? 503 : 502).json({
        ok: false,
        emailed: false,
        notConfigured: sent.notConfigured,
        message: sent.error || 'Could not send congratulation email via Resend.',
      });
      return;
    }

    res.json({ ok: true, emailed: true, id: sent.id });
  });

  // Unified branded automation endpoint for admin credit additions, bonus trials & manual plan activations
  app.post('/api/admin/email/credits-added', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await isAdminAuthorized(req))) {
      res.status(403).json({ ok: false, message: 'Admin authorization required.' });
      return;
    }
    const parsed = z
      .object({
        kind: z.enum(['credits', 'trial', 'plan']).default('credits'),
        toEmail: z.string().trim().email().max(160),
        toName: z.string().trim().max(100).default('Creator'),
        creditsAdded: z.number().int().min(1).max(10000).default(1),
        newBalance: z.number().int().min(0).max(100000).optional(),
        planName: z.string().trim().max(80).optional(),
        amountInr: z.number().min(0).max(10_000_000).optional(),
        orderId: z.string().trim().max(120).optional(),
        paymentId: z.string().trim().max(120).optional(),
        gateway: z.string().trim().max(40).optional(),
        appUrl: z.string().trim().max(200).optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Invalid automated email payload.' });
      return;
    }

    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const resolvedAppUrl =
      parsed.data.appUrl || (rawHost ? `${proto}://${rawHost}` : DEFAULT_APP_URL);

    const sent =
      parsed.data.kind === 'plan'
        ? await sendPlanPurchaseEmailViaResend({
            to: parsed.data.toEmail,
            userName: parsed.data.toName,
            planName: parsed.data.planName || 'Pro Plan',
            creditsAdded: parsed.data.creditsAdded,
            newBalance: parsed.data.newBalance,
            amountInr: parsed.data.amountInr ?? 0,
            orderId: parsed.data.orderId,
            paymentId: parsed.data.paymentId,
            appUrl: resolvedAppUrl,
          })
        : await sendCreditsAddedEmailViaResend({
            to: parsed.data.toEmail,
            userName: parsed.data.toName,
            creditsAdded: parsed.data.creditsAdded,
            newBalance: parsed.data.newBalance ?? parsed.data.creditsAdded,
            planName: parsed.data.planName,
            isBonusTrial: parsed.data.kind === 'trial',
            appUrl: resolvedAppUrl,
          });

    if (parsed.data.kind === 'plan' && (parsed.data.amountInr ?? 0) > 0) {
      await sendSaleDoneAdminAlertViaResend({
        userName: parsed.data.toName,
        userEmail: parsed.data.toEmail,
        planName: parsed.data.planName || 'Pro Plan',
        creditsGranted: parsed.data.creditsAdded,
        amountInr: parsed.data.amountInr ?? 0,
        gateway: parsed.data.gateway || 'Manual / UPI Approved',
        paymentId: parsed.data.paymentId,
        orderId: parsed.data.orderId,
        appUrl: resolvedAppUrl,
      }).catch(() => {});
    }

    if (!sent.ok) {
      res.status(sent.notConfigured ? 503 : 502).json({
        ok: false,
        emailed: false,
        notConfigured: sent.notConfigured,
        message: sent.error || 'Could not send automated email via Resend.',
      });
      return;
    }

    res.json({ ok: true, emailed: true, id: sent.id });
  });

  const handleSyncInbound = async (
    req: express.Request,
    res: express.Response,
    overrideApiKey?: string,
    knownIds?: string[]
  ) => {
    const buffered = listBufferedInboundEmails();
    const skipSet = knownIds && knownIds.length > 0 ? new Set(knownIds) : undefined;
    const receiving = await fetchResendReceivedEmails(overrideApiKey, 25, skipSet);

    const seen = new Set<string>();
    const merged = [...buffered];
    for (const m of buffered) {
      if (m.resendId) seen.add(m.resendId);
    }
    if (receiving.ok) {
      for (const m of receiving.messages) {
        if (m.resendId && seen.has(m.resendId)) continue;
        if (m.resendId) seen.add(m.resendId);
        merged.push(m);
      }
    }

    res.json({
      ok: true,
      messages: merged,
      hasMore: Boolean(receiving.hasMore),
      webhookBufferedCount: buffered.length,
      receivingCount: receiving.ok ? receiving.messages.length : 0,
      receivingError: receiving.ok ? undefined : receiving.error,
    });
  };

  app.get('/api/admin/email/inbound', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await isAdminAuthorized(req))) {
      res.status(403).json({ ok: false, message: 'Admin authorization required.' });
      return;
    }
    await handleSyncInbound(req, res);
  });

  app.post('/api/admin/email/inbound/sync', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await isAdminAuthorized(req))) {
      res.status(403).json({ ok: false, message: 'Admin authorization required.' });
      return;
    }
    const parsed = z
      .object({
        apiKey: z.string().trim().max(200).optional(),
        knownIds: z.array(z.string().max(140)).max(300).optional(),
      })
      .safeParse(req.body || {});
    const overrideKey = parsed.success && parsed.data.apiKey ? parsed.data.apiKey : undefined;
    const knownIds = parsed.success ? parsed.data.knownIds : undefined;
    await handleSyncInbound(req, res, overrideKey, knownIds);
  });

  app.post('/api/admin/email/inbound/ack', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await isAdminAuthorized(req))) {
      res.status(403).json({ ok: false, message: 'Admin authorization required.' });
      return;
    }
    const parsed = z.object({ ids: z.array(z.string().max(140)).max(200) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Invalid ids list.' });
      return;
    }
    ackBufferedInboundEmails(parsed.data.ids);
    res.json({ ok: true });
  });

  // Resend inbound webhook (Svix HMAC-SHA256 verified)
  app.post('/api/webhooks/resend', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const cfg = getEffectiveEmailConfig();
    const rawBody = (req as express.Request & { rawBody?: string }).rawBody || JSON.stringify(req.body || {});

    if (cfg.webhookSecret) {
      const svixId =
        typeof req.headers['svix-id'] === 'string'
          ? req.headers['svix-id']
          : typeof req.headers['webhook-id'] === 'string'
          ? req.headers['webhook-id']
          : undefined;
      const svixTimestamp =
        typeof req.headers['svix-timestamp'] === 'string'
          ? req.headers['svix-timestamp']
          : typeof req.headers['webhook-timestamp'] === 'string'
          ? req.headers['webhook-timestamp']
          : undefined;
      const svixSignature =
        typeof req.headers['svix-signature'] === 'string'
          ? req.headers['svix-signature']
          : typeof req.headers['webhook-signature'] === 'string'
          ? req.headers['webhook-signature']
          : undefined;

      const valid = verifyResendWebhookSignature({
        rawBody,
        svixId,
        svixTimestamp,
        svixSignature,
        secret: cfg.webhookSecret,
      });
      if (!valid) {
        res.status(401).json({
          ok: false,
          message: 'Invalid webhook signature. Verify RESEND_WEBHOOK_SECRET in Vercel matches this webhook endpoint signing secret.',
        });
        return;
      }
    } else {
      res.status(503).json({
        ok: false,
        message: 'RESEND_WEBHOOK_SECRET is not configured in server environment variables.',
      });
      return;
    }

    const evt = (req.body || {}) as {
      type?: string;
      created_at?: string;
      data?: {
        email_id?: string;
        id?: string;
        from?: string;
        to?: string[] | string;
        subject?: string;
        text?: string;
        html?: string;
      };
    };

    if (evt.type === 'email.received' && evt.data) {
      const emailId = String(evt.data.email_id || evt.data.id || `wh_${Date.now()}`);
      const stripHtml = (s: string) =>
        s
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<br\s*\/?>/gi, '\n')
          .replace(/<\/p>/gi, '\n\n')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&nbsp;/gi, ' ')
          .replace(/&amp;/gi, '&')
          .replace(/[ \t]+\n/g, '\n')
          .trim();
      let bodyText =
        String(evt.data.text || '').trim() ||
        (evt.data.html ? stripHtml(String(evt.data.html)) : '');
      const normalizeFrom = (f: unknown): string => {
        if (!f) return 'unknown@sender';
        if (typeof f === 'string') return f;
        if (typeof f === 'object' && f !== null && 'email' in f) {
          const obj = f as { email?: string; name?: string };
          return obj.email ? `${obj.name || ''} <${obj.email}>`.trim() : 'unknown@sender';
        }
        return String(f);
      };
      let fromRaw = normalizeFrom(evt.data.from);
      let toRaw = Array.isArray(evt.data.to) ? String(evt.data.to[0] || '') : String(evt.data.to || '');
      let subject = String(evt.data.subject || '(No subject)');

      // Fetch full inbound body from Resend Receiving API when only metadata arrived in webhook
      if (!bodyText && cfg.apiKey && evt.data.email_id) {
        try {
          const r = await fetch(
            `https://api.resend.com/emails/receiving/${encodeURIComponent(evt.data.email_id)}`,
            { headers: { Authorization: `Bearer ${cfg.apiKey}` } }
          );
          if (r.ok) {
            const full = (await r.json().catch(() => ({}))) as {
              text?: string;
              html?: string;
              from?: string | { email?: string; name?: string };
              to?: string[] | string;
              subject?: string;
            };
            bodyText =
              String(full.text || '').trim() ||
              (full.html ? stripHtml(String(full.html)) : '');
            if (full.from) fromRaw = normalizeFrom(full.from);
            if (full.to) toRaw = Array.isArray(full.to) ? String(full.to[0] || '') : String(full.to);
            if (full.subject) subject = String(full.subject);
          }
        } catch {
          // Keep webhook metadata gracefully
        }
      }

      const nameMatch = fromRaw.match(/^(.*?)<([^>]+)>/);
      const fromName = nameMatch ? nameMatch[1].trim().replace(/^"|"$/g, '') : fromRaw.split('@')[0];
      const fromEmail = nameMatch ? nameMatch[2].trim() : fromRaw.trim();
      const finalTo = (toRaw || cfg.fromEmail || SUPPORT_EMAIL).slice(0, 160);
      const finalBody = (bodyText || '(Empty message body)').slice(0, 20_000);

      pushInboundEmail({
        id: `in_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        resendId: emailId.slice(0, 120),
        fromEmail: fromEmail.slice(0, 160),
        fromName: fromName.slice(0, 120),
        toEmail: finalTo,
        subject: subject.slice(0, 220),
        bodyText: finalBody,
        receivedAtIso: evt.created_at || new Date().toISOString(),
      });

      // Immediately alert admin's real Gmail (loop-safe) so admin is notified even when /arman tab is closed
      await sendInboundForwardAlertToAdmin({
        fromEmail,
        fromName,
        toEmail: finalTo,
        subject,
        bodyText: finalBody,
      }).catch(() => {});
    }

    res.json({ ok: true });
  });

  // Rate-limited email-only support submission (auto-replies professionally to user + alerts support@motionflyai.com)
  app.post('/api/support/send', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOrigin(req)) {
      res.status(403).json({ ok: false, message: 'Same-origin request required.' });
      return;
    }
    const ip = getClientIp(req);
    const now = Date.now();
    const recent = (supportHitsByIp.get(ip) || []).filter((ts) => now - ts < SUPPORT_WINDOW_MS);
    if (recent.length >= SUPPORT_MAX_PER_WINDOW) {
      res.status(429).json({ ok: false, message: 'Too many requests. Please wait a minute before sending again.' });
      return;
    }
    recent.push(now);
    supportHitsByIp.set(ip, recent);

    const parsed = z
      .object({
        ticketId: z.string().trim().max(128).optional(),
        userName: z.string().trim().min(1).max(100),
        userEmail: z.string().trim().email().max(160),
        subject: z.string().trim().min(2).max(160),
        message: z.string().trim().min(5).max(4000),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Please enter your name, a valid email, subject, and message.' });
      return;
    }

    const ticketId = parsed.data.ticketId?.trim() || `tkt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const ticketRef = ticketId.slice(-6).toUpperCase();
    const cfg = getEffectiveEmailConfig();

    if (!cfg.apiKey) {
      res.json({
        ok: true,
        emailed: false,
        adminAlerted: false,
        notConfigured: true,
        ticketId,
        ticketRef,
        message: 'Support request recorded. Automated confirmation emails activate once Resend API key is configured.',
      });
      return;
    }

    const userMail = await sendSupportAutoReplyEmailViaResend({
      to: parsed.data.userEmail,
      userName: parsed.data.userName,
      ticketRef,
      subject: parsed.data.subject,
      message: parsed.data.message,
    });
    await new Promise((resolve) => setTimeout(resolve, 600));
    const adminMail = await sendSupportAdminAlertEmailViaResend({
      ticketRef,
      userName: parsed.data.userName,
      userEmail: parsed.data.userEmail,
      subject: parsed.data.subject,
      message: parsed.data.message,
    });

    res.json({
      ok: true,
      emailed: userMail.ok,
      adminAlerted: adminMail.ok,
      ticketId,
      ticketRef,
      emailError: !userMail.ok ? userMail.error : undefined,
      adminEmailError: !adminMail.ok ? adminMail.error : undefined,
    });
  });

  // Backwards-compatible support ticket confirmation (fixed branded template)
  app.post('/api/support/notify', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOrigin(req)) {
      res.status(403).json({ ok: false, message: 'Same-origin request required.' });
      return;
    }
    const ip = getClientIp(req);
    const now = Date.now();
    const recent = (supportHitsByIp.get(ip) || []).filter((ts) => now - ts < SUPPORT_WINDOW_MS);
    if (recent.length >= SUPPORT_MAX_PER_WINDOW) {
      res.status(429).json({ ok: false, message: 'Too many requests. Please wait a minute.' });
      return;
    }
    recent.push(now);
    supportHitsByIp.set(ip, recent);

    const parsed = z
      .object({
        ticketId: z.string().trim().min(1).max(128),
        userEmail: z.string().trim().email().max(120),
        userName: z.string().trim().min(1).max(100),
        category: z.string().trim().max(60).optional(),
        subject: z.string().trim().min(2).max(160),
        message: z.string().trim().max(4000).optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Invalid ticket payload.' });
      return;
    }

    const cfg = getEffectiveEmailConfig();
    if (!cfg.apiKey) {
      res.json({ ok: true, emailed: false, reason: 'Resend API key not configured yet' });
      return;
    }

    const ticketRef = parsed.data.ticketId.slice(-6).toUpperCase();
    const userMail = await sendSupportAutoReplyEmailViaResend({
      to: parsed.data.userEmail,
      userName: parsed.data.userName,
      ticketRef,
      subject: parsed.data.subject,
      message:
        parsed.data.message ||
        `We have received your support request under "${parsed.data.category || 'Support'}".`,
    });

    res.json({ ok: true, emailed: userMail.ok });
  });

  // Automated "Video Ready" email notification with Download / Open App button (sent from no-reply@motionflyai.com)
  app.post('/api/email/video-ready', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOrigin(req)) {
      res.status(403).json({ ok: false, message: 'Same-origin request required.' });
      return;
    }
    const userCheck = await verifyFirebaseUserBearer(req.headers.authorization);
    if (!userCheck.ok || !userCheck.uid || !userCheck.email) {
      res.status(401).json({ ok: false, message: userCheck.reason || 'Please sign in first.' });
      return;
    }

    const now = Date.now();
    const recent = (videoReadyHitsByUser.get(userCheck.uid) || []).filter(
      (ts) => now - ts < VIDEO_READY_WINDOW_MS
    );
    if (recent.length >= VIDEO_READY_MAX_PER_WINDOW) {
      res.status(429).json({ ok: false, message: 'Too many notifications sent recently.' });
      return;
    }
    recent.push(now);
    videoReadyHitsByUser.set(userCheck.uid, recent);

    const parsed = z
      .object({
        title: z.string().trim().min(1).max(120),
        durationMs: z.number().min(500).max(60_000).default(15_000),
        format: z.enum(['mp4', 'webm']).default('mp4'),
        isRawVideo: z.boolean().default(false),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Invalid video notification payload.' });
      return;
    }

    const cfg = getEffectiveEmailConfig();
    if (!cfg.apiKey) {
      res.json({ ok: true, emailed: false, notConfigured: true });
      return;
    }

    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const safeProto = proto === 'http' || proto === 'https' ? proto : 'https';
    const resolvedAppUrl =
      rawHost && /^[a-z0-9.-]+(?::\d+)?$/i.test(rawHost) ? `${safeProto}://${rawHost}` : DEFAULT_APP_URL;

    const sent = await sendVideoReadyEmailViaResend({
      to: userCheck.email,
      userName: userCheck.name || 'Creator',
      videoTitle: parsed.data.title,
      durationMs: parsed.data.durationMs,
      format: parsed.data.format,
      isRawVideo: parsed.data.isRawVideo,
      appUrl: resolvedAppUrl,
    });

    if (!sent.ok) {
      res.status(sent.notConfigured ? 503 : 502).json({
        ok: false,
        emailed: false,
        message: sent.error || 'Could not send video ready email.',
      });
      return;
    }

    res.json({ ok: true, emailed: true, id: sent.id });
  });

  // Automated Admin Alert when a user claims/creates their very first free video
  // Sent FROM no-reply@motionflyai.com TO motionflyai@gmail.com with a direct Cloudinary video review link
  app.post('/api/email/first-video-claim', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOrigin(req)) {
      res.status(403).json({ ok: false, message: 'Same-origin request required.' });
      return;
    }
    const userCheck = await verifyFirebaseUserBearer(req.headers.authorization);
    if (!userCheck.ok || !userCheck.uid || !userCheck.email) {
      res.status(401).json({ ok: false, message: userCheck.reason || 'Please sign in first.' });
      return;
    }

    const now = Date.now();
    const recent = (firstVideoHitsByUser.get(userCheck.uid) || []).filter(
      (ts) => now - ts < FIRST_VIDEO_WINDOW_MS
    );
    if (recent.length >= FIRST_VIDEO_MAX_PER_WINDOW) {
      res.status(429).json({ ok: false, message: 'First-video alert already sent recently.' });
      return;
    }
    recent.push(now);
    firstVideoHitsByUser.set(userCheck.uid, recent);

    const parsed = z
      .object({
        title: z.string().trim().min(1).max(120),
        modeLabel: z.string().trim().min(1).max(50).default('AI Video'),
        style: z.string().trim().min(1).max(30).default('auto'),
        language: z.string().trim().min(1).max(20).default('auto'),
        durationMs: z.number().min(500).max(60_000).default(15_000),
        format: z.enum(['mp4', 'webm']).default('mp4'),
        musicEnabled: z.boolean().default(true),
        scriptPreview: z.string().max(600).optional(),
        videoUrl: z.string().max(600).optional(),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Invalid first-video alert payload.' });
      return;
    }

    const safeVideoUrl =
      parsed.data.videoUrl && isAllowedCloudinaryVideoUrl(parsed.data.videoUrl)
        ? parsed.data.videoUrl.trim()
        : undefined;

    const cfg = getEffectiveEmailConfig();
    if (!cfg.apiKey) {
      res.json({ ok: true, emailed: false, notConfigured: true });
      return;
    }

    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const safeProto = proto === 'http' || proto === 'https' ? proto : 'https';
    const resolvedAppUrl =
      rawHost && /^[a-z0-9.-]+(?::\d+)?$/i.test(rawHost) ? `${safeProto}://${rawHost}` : DEFAULT_APP_URL;

    const sent = await sendFirstVideoClaimAdminAlertViaResend({
      userName: userCheck.name || userCheck.email.split('@')[0] || 'Creator',
      userEmail: userCheck.email,
      videoTitle: parsed.data.title,
      modeLabel: parsed.data.modeLabel,
      style: parsed.data.style,
      language: parsed.data.language,
      durationMs: parsed.data.durationMs,
      format: parsed.data.format,
      musicEnabled: parsed.data.musicEnabled,
      scriptPreview: parsed.data.scriptPreview,
      videoUrl: safeVideoUrl,
      appUrl: resolvedAppUrl,
    });

    if (!sent.ok) {
      res.status(sent.notConfigured ? 503 : 502).json({
        ok: false,
        emailed: false,
        message: sent.error || 'Could not send first-video admin email.',
      });
      return;
    }

    res.json({ ok: true, emailed: true, id: sent.id, hasVideoLink: Boolean(safeVideoUrl) });
  });

  // ---- Direct Payment Gateway Routes (Server-verified Razorpay & PayU) ----
  app.post('/api/admin/payments/config', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await isAdminAuthorized(req))) {
      res.status(403).json({ ok: false, message: 'Admin authorization required.' });
      return;
    }
    const parsed = z
      .object({
        razorpayKeyId: z.string().max(120).optional(),
        razorpayKeySecret: z.string().max(160).optional(),
        payuMerchantKey: z.string().max(120).optional(),
        payuMerchantSalt: z.string().max(160).optional(),
        payuMode: z.enum(['test', 'live']).optional(),
        cashfreeAppId: z.string().max(120).optional(),
        cashfreeSecretKey: z.string().max(160).optional(),
        cashfreeMode: z.enum(['sandbox', 'production']).optional(),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Invalid payment config payload.' });
      return;
    }
    setRuntimePaymentConfig(parsed.data);
    const effective = getEffectivePaymentConfig();
    res.json({
      ok: true,
      razorpayReady: Boolean(effective.razorpayKeyId && effective.razorpayKeySecret),
      payuReady: Boolean(effective.payuMerchantKey && effective.payuMerchantSalt),
      cashfreeReady: Boolean(effective.cashfreeAppId && effective.cashfreeSecretKey),
    });
  });

  // Public Geo-Location & Localized Pricing Endpoint (uses trusted Vercel/Cloudflare headers)
  app.get('/api/geo', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const detectedCountry = extractCountryCodeFromHeaders(req.headers);
    const geoConfig = await getEffectiveGeoPricing();
    const pricing = resolveCountryPrice(geoConfig, detectedCountry);
    res.json({
      ok: true,
      countryCode: detectedCountry,
      pricing,
      geoPricing: geoConfig,
    });
  });

  // Admin runtime sync for Global Pricing (updates server cache immediately after Firestore save)
  app.post('/api/admin/geo-pricing', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await isAdminAuthorized(req))) {
      res.status(403).json({ ok: false, message: 'Admin authorization required.' });
      return;
    }
    const clean = setRuntimeGeoPricing(req.body);
    res.json({ ok: true, geoPricing: clean });
  });

  app.post('/api/payments/razorpay/create-order', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOrigin(req)) {
      res.status(403).json({ ok: false, message: 'Same-origin request required.' });
      return;
    }
    const userCheck = await verifyFirebaseUserBearer(req.headers.authorization);
    if (!userCheck.ok || !userCheck.uid) {
      res.status(401).json({ ok: false, message: userCheck.reason || 'Please sign in with Google first.' });
      return;
    }
    const parsed = z.object({ planId: z.string().trim().min(1).max(40) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Please select a valid plan.' });
      return;
    }
    const order = await createRazorpayOrder({
      userId: userCheck.uid,
      planId: parsed.data.planId,
    });
    if (!order.ok) {
      res.status(order.httpStatus).json(order);
      return;
    }
    res.json(order);
  });

  app.post('/api/payments/razorpay/verify', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOrigin(req)) {
      res.status(403).json({ ok: false, message: 'Same-origin request required.' });
      return;
    }
    const userCheck = await verifyFirebaseUserBearer(req.headers.authorization);
    if (!userCheck.ok || !userCheck.uid) {
      res.status(401).json({ ok: false, message: userCheck.reason || 'Please sign in with Google first.' });
      return;
    }
    const parsed = z
      .object({
        razorpay_order_id: z.string().trim().min(4).max(120),
        razorpay_payment_id: z.string().trim().min(4).max(120),
        razorpay_signature: z.string().trim().min(16).max(200),
        planId: z.string().trim().min(1).max(40),
      })
      .safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Incomplete payment verification payload.' });
      return;
    }

    const verified = await verifyRazorpayPayment({
      userId: userCheck.uid,
      orderId: parsed.data.razorpay_order_id,
      paymentId: parsed.data.razorpay_payment_id,
      signature: parsed.data.razorpay_signature,
      planId: parsed.data.planId,
    });

    if (!verified.ok) {
      res.status(verified.httpStatus).json(verified);
      return;
    }

    // Best-effort buyer confirmation + admin "Congratulations! Sale Done" email via Resend
    // Awaited with allSettled so Vercel serverless doesn't freeze before Resend receives the request.
    const emailCfg = getEffectiveEmailConfig();
    if (emailCfg.apiKey) {
      const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
      const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
      const safeProto = proto === 'http' || proto === 'https' ? proto : 'https';
      const appUrl =
        rawHost && /^[a-z0-9.-]+(?::\d+)?$/i.test(rawHost) ? `${safeProto}://${rawHost}` : DEFAULT_APP_URL;
      const mailTasks: Promise<unknown>[] = [
        sendSaleDoneAdminAlertViaResend({
          userName: userCheck.name || userCheck.email?.split('@')[0] || 'Creator',
          userEmail: userCheck.email || '',
          planName: verified.plan.name,
          creditsGranted: verified.plan.videoCredits,
          amountInr: verified.plan.priceInr,
          gateway: 'Razorpay',
          paymentId: verified.paymentId,
          orderId: verified.orderId,
          appUrl,
        }),
      ];
      if (userCheck.email) {
        mailTasks.push(
          sendPlanPurchaseEmailViaResend({
            to: userCheck.email,
            userName: userCheck.name || 'Creator',
            planName: verified.plan.name,
            creditsAdded: verified.plan.videoCredits,
            amountInr: verified.plan.priceInr,
            paymentId: verified.paymentId,
            orderId: verified.orderId,
            appUrl,
          })
        );
      }
      await Promise.allSettled(mailTasks);
    }

    res.json({
      ok: true,
      verified: true,
      orderId: verified.orderId,
      paymentId: verified.paymentId,
      planId: verified.plan.id,
      planName: verified.plan.name,
      priceInr: verified.plan.priceInr,
      creditsGranted: verified.plan.videoCredits,
      verifiedAt: verified.verifiedAt,
    });
  });

  app.post('/api/payments/payu/init', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOrigin(req)) {
      res.status(403).json({ ok: false, message: 'Same-origin request required.' });
      return;
    }
    const userCheck = await verifyFirebaseUserBearer(req.headers.authorization);
    if (!userCheck.ok || !userCheck.uid || !userCheck.email) {
      res.status(401).json({ ok: false, message: userCheck.reason || 'Please sign in with Google first.' });
      return;
    }
    const parsed = z.object({ planId: z.string().trim().min(1).max(40) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Please select a valid plan.' });
      return;
    }
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const returnUrl = `${proto}://${rawHost}/profile`;

    const init = createPayUCheckoutParams({
      userId: userCheck.uid,
      userName: userCheck.name || 'Creator',
      userEmail: userCheck.email,
      planId: parsed.data.planId,
      returnUrl,
    });
    if (!init.ok) {
      res.status(init.httpStatus).json(init);
      return;
    }
    res.json(init);
  });

  app.post('/api/payments/cashfree/create-order', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOrigin(req)) {
      res.status(403).json({ ok: false, message: 'Same-origin request required.' });
      return;
    }
    const userCheck = await verifyFirebaseUserBearer(req.headers.authorization);
    if (!userCheck.ok || !userCheck.uid || !userCheck.email) {
      res.status(401).json({ ok: false, message: userCheck.reason || 'Please sign in with Google first.' });
      return;
    }
    const parsed = z.object({ planId: z.string().trim().min(1).max(40) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Please select a valid plan.' });
      return;
    }
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const returnUrl = `${proto}://${rawHost}/profile`;

    const detectedCountry = extractCountryCodeFromHeaders(req.headers);
    const order = await createCashfreeOrder({
      userId: userCheck.uid,
      userName: userCheck.name || 'Creator',
      userEmail: userCheck.email,
      planId: parsed.data.planId,
      returnUrl,
      countryCode: detectedCountry,
    });
    if (!order.ok) {
      res.status(order.httpStatus).json(order);
      return;
    }
    res.json(order);
  });

  app.post('/api/payments/cashfree/verify', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isSameOrigin(req)) {
      res.status(403).json({ ok: false, message: 'Same-origin request required.' });
      return;
    }
    const userCheck = await verifyFirebaseUserBearer(req.headers.authorization);
    if (!userCheck.ok || !userCheck.uid) {
      res.status(401).json({ ok: false, message: userCheck.reason || 'Please sign in with Google first.' });
      return;
    }
    const parsed = z
      .object({
        orderId: z.string().trim().min(4).max(120),
        planId: z.string().trim().min(1).max(40),
      })
      .safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Incomplete Cashfree verification payload.' });
      return;
    }

    const verified = await verifyCashfreeOrder({
      userId: userCheck.uid,
      orderId: parsed.data.orderId,
      planId: parsed.data.planId,
    });
    if (!verified.ok) {
      res.status(verified.httpStatus).json(verified);
      return;
    }

    // Best-effort buyer confirmation + admin "Congratulations! Sale Done" email via Resend
    const emailCfg = getEffectiveEmailConfig();
    if (emailCfg.apiKey) {
      const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
      const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
      const safeProto = proto === 'http' || proto === 'https' ? proto : 'https';
      const appUrl =
        rawHost && /^[a-z0-9.-]+(?::\d+)?$/i.test(rawHost) ? `${safeProto}://${rawHost}` : DEFAULT_APP_URL;
      const mailTasks: Promise<unknown>[] = [
        sendSaleDoneAdminAlertViaResend({
          userName: userCheck.name || userCheck.email?.split('@')[0] || 'Creator',
          userEmail: userCheck.email || '',
          planName: verified.plan.name,
          creditsGranted: verified.plan.videoCredits,
          amountInr: verified.amountCharged,
          currency: verified.currency,
          countryName: verified.countryName,
          gateway: 'Cashfree',
          paymentId: verified.paymentId,
          orderId: verified.orderId,
          appUrl,
        }),
      ];
      if (userCheck.email) {
        mailTasks.push(
          sendPlanPurchaseEmailViaResend({
            to: userCheck.email,
            userName: userCheck.name || 'Creator',
            planName: verified.plan.name,
            creditsAdded: verified.plan.videoCredits,
            amountInr: verified.currency === 'INR' ? verified.amountCharged : 0,
            paymentId: verified.paymentId,
            orderId: verified.orderId,
            appUrl,
          })
        );
      }
      await Promise.allSettled(mailTasks);
    }

    res.json({
      ok: true,
      verified: true,
      orderId: verified.orderId,
      paymentId: verified.paymentId,
      planId: verified.plan.id,
      planName: verified.plan.name,
      priceInr: verified.plan.priceInr,
      currency: verified.currency,
      amountCharged: verified.amountCharged,
      countryCode: verified.countryCode,
      countryName: verified.countryName,
      creditsGranted: verified.plan.videoCredits,
      verifiedAt: verified.verifiedAt,
    });
  });

  // ---- Free External Graphics Proxy (Iconify + Pixabay — strict allowlist, zero SSRF) ----
  app.get('/api/assets/proxy', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!rawUrl || rawUrl.length > 1000) {
      res.status(400).json({ ok: false, error: 'Missing or invalid image URL.' });
      return;
    }
    const fetched = await fetchProxiedAsset(rawUrl);
    if (!fetched.ok) {
      res.status(fetched.status).json({ ok: false, error: fetched.error });
      return;
    }
    res.setHeader('Content-Type', fetched.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(fetched.buffer);
  });

  app.get('/api/admin/media/status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await isAdminAuthorized(req))) {
      res.status(403).json({ ok: false, message: 'Admin authorization required.' });
      return;
    }
    res.json({ ok: true, ...getMediaAssetsStatus() });
  });

  app.post('/api/admin/media/config', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!(await isAdminAuthorized(req))) {
      res.status(403).json({ ok: false, message: 'Admin authorization required.' });
      return;
    }
    const parsed = z.object({ pixabayApiKey: z.string().max(160) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, message: 'Invalid media configuration.' });
      return;
    }
    setRuntimePixabayKey(parsed.data.pixabayApiKey);
    res.json({ ok: true, ...getMediaAssetsStatus() });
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
