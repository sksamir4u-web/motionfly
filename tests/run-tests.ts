import assert from 'node:assert/strict';
import {
  buildCaptionsFromWords,
  buildDeterministicPlan,
  buildShorterDraft,
  detectLanguage,
  estimateSpeakingDurationMs,
  EXAMPLE_SCRIPT,
  HINDI_EXAMPLE_SCRIPT,
  splitGraphemes,
} from '../src/shared/deterministicPlanner.ts';
import { APP_CONFIG, validateScenePlan } from '../src/shared/sceneSchema.ts';
import { validateAudioUpload } from '../server/audioValidator.ts';
import { MotionFlyLocalStore, signMediaToken, verifyMediaToken } from '../server/store.ts';
import {
  classifyOpenAIError,
  generateScenePlanWithOpenAI,
  isOpenAIConfigured,
  resetOpenAIConnectionCache,
  synthesizeSpeechWithOpenAI,
  transcribeAudioWithOpenAI,
  verifyOpenAIConnection,
} from '../server/adapters/openai.ts';
import {
  createCloudinaryUploadSignature,
  isCloudinaryConfigured,
} from '../server/adapters/cloudinary.ts';
import { createApiApp } from '../server/app.ts';

function makeWav(durationSec: number, amplitude = 0.25, sampleRate = 16000): Buffer {
  const numSamples = Math.round(durationSec * sampleRate);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * amplitude;
    buf.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
  }
  return buf;
}

async function runTests() {
  let passed = 0;
  const test = async (name: string, fn: () => void | Promise<void>) => {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  };

  await test('Hinglish example builds 4-scene 3D storyboard with SFX and continuous timeline', () => {
    assert.equal(detectLanguage(EXAMPLE_SCRIPT), 'hinglish');
    const plan = buildDeterministicPlan(EXAMPLE_SCRIPT, 7800, 'auto', 'estimated');
    const validation = validateScenePlan(plan, 7800);
    assert.equal(validation.ok, true, validation.errors.join('; '));
    assert.equal(plan.plannerSource, 'deterministic');
    assert.equal(plan.scenes.length, 4);
    assert.equal(plan.scenes[0].kind, 'clock');
    assert.equal(plan.scenes[0].object3d, 'clock_3d');
    assert.equal(plan.scenes[0].sfx, 'tick');
    assert.equal(plan.scenes[1].kind, 'timeline');
    assert.equal(plan.scenes[1].object3d, 'bars_3d');
    assert.equal(plan.scenes[1].sfx, 'whoosh');
    assert.equal(plan.scenes[2].kind, 'counter');
    assert.equal(plan.scenes[2].object3d, 'orbit_rings');
    assert.equal(plan.scenes[2].value, 70);
    assert.equal(plan.scenes[2].sfx, 'bass_impact');
    assert.equal(plan.scenes[3].kind, 'closing');
    assert.equal(plan.scenes[3].object3d, 'pulse_core');
    assert.equal(plan.scenes[3].sfx, 'chime');
    assert.equal(plan.scenes[0].startMs, 0);
    assert.equal(plan.scenes[3].endMs, 7800);
    assert.ok(plan.palette && /^#[0-9a-fA-F]{6}$/.test(plan.palette.accent));
    assert.equal(APP_CONFIG.defaultWidth, 1080);
    assert.equal(APP_CONFIG.defaultHeight, 1920);
  });

  await test('Hindi Devanagari script is preserved and grapheme-safe', () => {
    assert.equal(detectLanguage(HINDI_EXAMPLE_SCRIPT), 'hi');
    const plan = buildDeterministicPlan(HINDI_EXAMPLE_SCRIPT, 8000, 'auto', 'estimated');
    assert.equal(plan.language, 'hi');
    assert.match(plan.scenes[0].headline, /मिनट/);
    assert.match(plan.scenes[3].headline, /आज से शुरू करो/);
    const clusters = splitGraphemes('पढ़ोगे');
    assert.ok(clusters.length > 0 && clusters.join('') === 'पढ़ोगे');
  });

  await test('Word-timestamp captions group words cleanly within duration', () => {
    const words = [
      { word: 'Har', startMs: 0, endMs: 300 },
      { word: 'din', startMs: 320, endMs: 600 },
      { word: 'sirf', startMs: 620, endMs: 900 },
      { word: '10', startMs: 920, endMs: 1200 },
      { word: 'minute', startMs: 1220, endMs: 1600 },
      { word: 'padho.', startMs: 1650, endMs: 2100 },
      { word: 'Aaj', startMs: 2200, endMs: 2500 },
      { word: 'shuru', startMs: 2520, endMs: 2900 },
      { word: 'karo.', startMs: 2920, endMs: 3400 },
    ];
    const cues = buildCaptionsFromWords(words, 3500);
    assert.ok(cues.length >= 2);
    assert.equal(cues[0].startMs, 0);
    assert.ok(cues[cues.length - 1].endMs <= 3500);
    for (let i = 1; i < cues.length; i++) {
      assert.ok(cues[i].startMs >= cues[i - 1].startMs);
    }
  });

  await test('Long script over 40s triggers shorter draft under 40s', () => {
    const longScript = Array(15)
      .fill('Har din 10 minute padhoge toh ek mahine mein bahut bada badlav dekhoge.')
      .join(' ');
    const est = estimateSpeakingDurationMs(longScript);
    assert.ok(est > 40000, `Expected >40000ms, got ${est}`);
    const shorter = buildShorterDraft(longScript);
    const shorterEst = estimateSpeakingDurationMs(shorter);
    assert.ok(shorter.length < longScript.length);
    assert.ok(shorterEst <= 40000, `Expected shorter draft <=40000ms, got ${shorterEst}`);
  });

  await test('validateScenePlan rejects invalid enum, hex color, and out-of-range duration', () => {
    const base = buildDeterministicPlan(EXAMPLE_SCRIPT, 7000, 'auto', 'estimated');
    const badKind = {
      ...base,
      scenes: [{ ...base.scenes[0], kind: 'execute_arbitrary_js' }],
    };
    assert.equal(validateScenePlan(badKind, 7000).ok, false);

    const badHex = {
      ...base,
      palette: { ...base.palette!, accent: 'not-a-hex' },
    };
    assert.equal(validateScenePlan(badHex, 7000).ok, false);

    const badDuration = { ...base, durationMs: 99999 };
    assert.equal(validateScenePlan(badDuration, 7000).ok, false);
  });

  await test('validateAudioUpload validates magic bytes, WAV corruption, silence, and 40s limit', () => {
    const valid = validateAudioUpload(makeWav(4, 0.25));
    assert.equal(valid.ok, true);
    assert.equal(valid.extension, 'wav');
    assert.ok(Math.abs((valid.durationMs || 0) - 4000) < 50);

    const fakeMp3 = validateAudioUpload(Buffer.from('not an audio file at all'));
    assert.equal(fakeMp3.ok, false);
    assert.equal(fakeMp3.code, 'INVALID_TYPE');

    const corruptWav = validateAudioUpload(Buffer.from('RIFFxxxxWAVEbadchunk'));
    assert.equal(corruptWav.ok, false);
    assert.equal(corruptWav.code, 'CORRUPT_AUDIO');

    const silent = validateAudioUpload(makeWav(3, 0.0));
    assert.equal(silent.ok, false);
    assert.equal(silent.code, 'SILENT_AUDIO');

    const tooLong = validateAudioUpload(makeWav(41, 0.2));
    assert.equal(tooLong.ok, false);
    assert.equal(tooLong.code, 'TOO_LONG');

    // Exact 35.5s recording matching user screenshot (now accepted under 40s limit)
    const wav35 = makeWav(35.5, 0.2, 16000);
    const valid35 = validateAudioUpload(wav35, 35500, 0.15);
    assert.equal(valid35.ok, true);
    assert.equal(valid35.extension, 'wav');
    assert.ok(Math.abs((valid35.durationMs || 0) - 35500) < 50);

    // Exact 24.4s 24kHz mono 16-bit PCM WAV (~1.12 MB) matching user report
    const wav24 = makeWav(24.4, 0.22, 24000);
    assert.ok(wav24.length > 1_100_000 && wav24.length < 1_250_000);
    const valid24 = validateAudioUpload(wav24, 24400, 0.15);
    assert.equal(valid24.ok, true);
    assert.equal(valid24.extension, 'wav');
    assert.ok(Math.abs((valid24.durationMs || 0) - 24400) < 50);

    // Valid MP3 (ID3v2) and M4A (ftypM4A ) headers
    const fakeValidMp3 = Buffer.concat([Buffer.from('ID3\x03\x00\x00\x00\x00\x00\x10'), Buffer.alloc(64)]);
    const mp3Check = validateAudioUpload(fakeValidMp3, 5000, 0.15);
    assert.equal(mp3Check.ok, true);
    assert.equal(mp3Check.extension, 'mp3');

    const fakeValidM4a = Buffer.concat([Buffer.from('\x00\x00\x00\x18ftypM4A '), Buffer.alloc(64)]);
    const m4aCheck = validateAudioUpload(fakeValidM4a, 5000, 0.15);
    assert.equal(m4aCheck.ok, true);
    assert.equal(m4aCheck.extension, 'm4a');
  });

  await test('classifyOpenAIError maps auth, quota, rate-limit, and model errors with secret redaction', async () => {
    const authErr = await classifyOpenAIError(
      new Response(
        JSON.stringify({
          error: {
            code: 'invalid_api_key',
            type: 'invalid_request_error',
            message: 'Incorrect API key provided: sk-proj-1234567890abcdef',
          },
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      ),
      'speech transcription'
    );
    assert.equal(authErr.code, 'OPENAI_AUTH_ERROR');
    assert.equal(authErr.httpStatus, 401);
    assert.ok(!authErr.message.includes('sk-proj-1234567890abcdef'));

    const quotaErr = await classifyOpenAIError(
      new Response(
        JSON.stringify({ error: { code: 'insufficient_quota', type: 'insufficient_quota', message: 'Quota exceeded' } }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      ),
      'speech transcription'
    );
    assert.equal(quotaErr.code, 'OPENAI_QUOTA_EXCEEDED');
    assert.equal(quotaErr.httpStatus, 429);

    const rateErr = await classifyOpenAIError(
      new Response(
        JSON.stringify({ error: { code: 'rate_limit_exceeded', message: 'Too many requests' } }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      ),
      'voice narration'
    );
    assert.equal(rateErr.code, 'OPENAI_RATE_LIMIT');
    assert.equal(rateErr.httpStatus, 429);

    const modelErr = await classifyOpenAIError(
      new Response(
        JSON.stringify({ error: { code: 'model_not_found', message: 'Model unavailable' } }),
        { status: 404, headers: { 'Content-Type': 'application/json' } }
      ),
      'speech transcription'
    );
    assert.equal(modelErr.code, 'OPENAI_MODEL_ERROR');
  });

  await test('MotionFlyLocalStore handles idempotent create, status transitions, delete, and signed tokens', () => {
    const localStore = new MotionFlyLocalStore();
    const plan = buildDeterministicPlan(EXAMPLE_SCRIPT, 7000, 'auto', 'estimated');

    const first = localStore.createJob({
      idempotencyKey: 'idem-1',
      title: 'Test video',
      inputType: 'script',
      durationMs: 7000,
      style: 'auto',
      musicEnabled: true,
      voiceId: 'coral',
      plan,
    });
    const second = localStore.createJob({
      idempotencyKey: 'idem-1',
      title: 'Duplicate retry',
      inputType: 'script',
      durationMs: 7000,
      style: 'auto',
      musicEnabled: true,
      voiceId: 'coral',
      plan,
    });
    assert.equal(first.reused, false);
    assert.equal(second.reused, true);
    assert.equal(second.job.id, first.job.id);

    const ready = localStore.markReady(first.job.id, 6950);
    assert.equal(ready?.status, 'ready');
    assert.equal(ready?.outputFormat, 'webm_browser');

    const failed = localStore.markFailed(first.job.id, 'Export canceled');
    assert.equal(failed?.status, 'failed');

    const token = signMediaToken(first.job.id, 60);
    assert.equal(verifyMediaToken(token, first.job.id), true);
    assert.equal(verifyMediaToken(token, 'other-job-id'), false);
    assert.equal(verifyMediaToken(`${token}x`, first.job.id), false);
    const expired = signMediaToken(first.job.id, -1);
    assert.equal(verifyMediaToken(expired, first.job.id), false);

    assert.equal(localStore.deleteJob(first.job.id), true);
    assert.equal(localStore.getJob(first.job.id), undefined);
  });

  await test('OpenAI adapter reports unconfigured honestly without fabricating API success', async () => {
    const prevKey = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    try {
      assert.equal(isOpenAIConfigured(), false);

      const transcribeRes = await transcribeAudioWithOpenAI(makeWav(2, 0.2), 'audio/wav', 'wav');
      assert.equal(transcribeRes.ok, false);
      assert.equal(transcribeRes.disconnected, true);

      const ttsRes = await synthesizeSpeechWithOpenAI(EXAMPLE_SCRIPT, 'coral', 'hinglish');
      assert.equal(ttsRes.ok, false);
      assert.equal(ttsRes.disconnected, true);

      const planRes = await generateScenePlanWithOpenAI(EXAMPLE_SCRIPT, 7800, 'auto', 'estimated');
      assert.equal(planRes.usedFallback, true);
      assert.equal(planRes.reason, 'openai_not_configured');
      assert.equal(planRes.plan.plannerSource, 'deterministic');
      assert.equal(validateScenePlan(planRes.plan, 7800).ok, true);

      resetOpenAIConnectionCache();
      const connRes = await verifyOpenAIConnection({ forceRefresh: true });
      assert.equal(connRes.configured, false);
      assert.equal(connRes.connected, false);
      assert.equal(connRes.code, 'OPENAI_DISCONNECTED');
    } finally {
      if (prevKey !== undefined) process.env.OPENAI_API_KEY = prevKey;
    }
  });

  await test('Express API app exposes Vercel routes and protects /api/diagnostics/openai', async () => {
    const app = createApiApp();
    const server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const base = `http://127.0.0.1:${port}`;

    try {
      // Missing header -> 403
      const noHeader = await fetch(`${base}/api/diagnostics/openai`, { method: 'POST' });
      assert.equal(noHeader.status, 403);

      // Cross-origin with header -> 403
      const crossOrigin = await fetch(`${base}/api/diagnostics/openai`, {
        method: 'POST',
        headers: {
          'X-MotionFly-Diagnostic': '1',
          Origin: 'https://evil.example.com',
        },
      });
      assert.equal(crossOrigin.status, 403);

      // Unknown /api/* -> JSON 404
      const unknown = await fetch(`${base}/api/does-not-exist`);
      assert.equal(unknown.status, 404);
      const unknownJson = (await unknown.json()) as { code?: string };
      assert.equal(unknownJson.code, 'API_NOT_FOUND');

      // Admin-only Cloudinary signing route rejects missing Bearer token
      const cloudNoAuth = await fetch(`${base}/api/cloudinary/sign`, { method: 'POST' });
      assert.equal(cloudNoAuth.status, 403);

      // /api/plan works with deterministic fallback
      const planRes = await fetch(`${base}/api/plan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript: EXAMPLE_SCRIPT, durationMs: 7800, style: 'auto' }),
      });
      assert.equal(planRes.status, 200);
      const planJson = (await planRes.json()) as { jobId?: string; plan?: { scenes?: unknown[] } };
      assert.ok(planJson.jobId);
      assert.ok(Array.isArray(planJson.plan?.scenes) && planJson.plan!.scenes!.length >= 1);
    } finally {
      server.close();
    }
  });

  await test('Cloudinary upload signer handles missing and configured credentials safely', () => {
    const prevName = process.env.CLOUDINARY_CLOUD_NAME;
    const prevKey = process.env.CLOUDINARY_API_KEY;
    const prevSecret = process.env.CLOUDINARY_API_SECRET;
    try {
      delete process.env.CLOUDINARY_CLOUD_NAME;
      delete process.env.CLOUDINARY_API_KEY;
      delete process.env.CLOUDINARY_API_SECRET;
      assert.equal(isCloudinaryConfigured(), false);
      assert.equal(createCloudinaryUploadSignature(), null);

      process.env.CLOUDINARY_CLOUD_NAME = 'demo-cloud';
      process.env.CLOUDINARY_API_KEY = '123456789';
      process.env.CLOUDINARY_API_SECRET = 'test-secret-only';
      assert.equal(isCloudinaryConfigured(), true);
      const signed = createCloudinaryUploadSignature();
      assert.ok(signed);
      assert.equal(signed.cloudName, 'demo-cloud');
      assert.equal(signed.apiKey, '123456789');
      assert.equal(signed.folder, 'aimotionfly/samples');
      assert.match(signed.signature, /^[a-f0-9]{40}$/);
      assert.ok(!JSON.stringify(signed).includes('test-secret-only'));
    } finally {
      if (prevName !== undefined) process.env.CLOUDINARY_CLOUD_NAME = prevName;
      else delete process.env.CLOUDINARY_CLOUD_NAME;
      if (prevKey !== undefined) process.env.CLOUDINARY_API_KEY = prevKey;
      else delete process.env.CLOUDINARY_API_KEY;
      if (prevSecret !== undefined) process.env.CLOUDINARY_API_SECRET = prevSecret;
      else delete process.env.CLOUDINARY_API_SECRET;
    }
  });

  console.log(`\nAll ${passed} tests passed.`);
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
