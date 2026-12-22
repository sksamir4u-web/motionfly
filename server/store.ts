import crypto from 'node:crypto';
import { APP_CONFIG, type ScenePlan } from '../src/shared/sceneSchema.ts';

export interface VideoJobRecord {
  id: string;
  idempotencyKey: string;
  title: string;
  inputType: 'script' | 'audio';
  status: 'preparing_voice' | 'designing_scenes' | 'rendering' | 'checking_video' | 'ready' | 'failed';
  durationMs: number;
  style: 'auto' | 'clean' | 'bold' | 'infographic';
  musicEnabled: boolean;
  voiceId?: string;
  width: number;
  height: number;
  outputFormat: 'mp4' | 'webm_browser' | 'none';
  plan?: ScenePlan;
  errorMessage?: string;
  createdAt: string;
  updatedAt: string;
}

// Auto-generated in-memory signing secret (no manual env var required during dev phase)
const INTERNAL_TOKEN_SECRET = crypto.randomBytes(32).toString('hex');

export function signMediaToken(jobId: string, ttlSeconds = 900): string {
  const payload = Buffer.from(JSON.stringify({ jobId, exp: Date.now() + ttlSeconds * 1000 })).toString('base64url');
  const sig = crypto.createHmac('sha256', INTERNAL_TOKEN_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyMediaToken(token: string, expectedJobId: string): boolean {
  if (!token || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const expected = crypto.createHmac('sha256', INTERNAL_TOKEN_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { jobId?: string; exp?: number };
    return parsed.jobId === expectedJobId && typeof parsed.exp === 'number' && Date.now() <= parsed.exp;
  } catch {
    return false;
  }
}

/**
 * Lightweight local job store for development phase (no login/billing required yet).
 * Future phase: swap in verified user accounts + 1 free lifetime video + Pro subscription ledger.
 */
export class MotionFlyLocalStore {
  private jobs = new Map<string, VideoJobRecord>();
  private idempotencyIndex = new Map<string, string>();

  createJob(params: {
    idempotencyKey: string;
    title: string;
    inputType: 'script' | 'audio';
    durationMs: number;
    style: 'auto' | 'clean' | 'bold' | 'infographic';
    musicEnabled: boolean;
    voiceId?: string;
    plan: ScenePlan;
  }): { reused: boolean; job: VideoJobRecord } {
    const existingId = this.idempotencyIndex.get(params.idempotencyKey);
    if (existingId) {
      const existing = this.jobs.get(existingId);
      if (existing) return { reused: true, job: existing };
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const job: VideoJobRecord = {
      id,
      idempotencyKey: params.idempotencyKey,
      title: params.title.slice(0, 64),
      inputType: params.inputType,
      status: 'rendering',
      durationMs: Math.min(APP_CONFIG.maxDurationMs, Math.max(APP_CONFIG.minDurationMs, Math.round(params.durationMs))),
      style: params.style,
      musicEnabled: params.musicEnabled,
      voiceId: params.voiceId,
      width: APP_CONFIG.defaultWidth,
      height: APP_CONFIG.defaultHeight,
      outputFormat: 'none',
      plan: params.plan,
      createdAt: now,
      updatedAt: now,
    };

    this.jobs.set(id, job);
    this.idempotencyIndex.set(params.idempotencyKey, id);
    return { reused: false, job };
  }

  getJob(id: string): VideoJobRecord | undefined {
    return this.jobs.get(id);
  }

  markReady(id: string, durationMs: number): VideoJobRecord | undefined {
    const job = this.jobs.get(id);
    if (!job) return undefined;
    job.status = 'ready';
    job.outputFormat = 'webm_browser';
    job.durationMs = Math.round(durationMs);
    job.updatedAt = new Date().toISOString();
    return job;
  }

  markFailed(id: string, errorMessage: string): VideoJobRecord | undefined {
    const job = this.jobs.get(id);
    if (!job) return undefined;
    job.status = 'failed';
    job.errorMessage = errorMessage.slice(0, 240);
    job.updatedAt = new Date().toISOString();
    return job;
  }

  deleteJob(id: string): boolean {
    return this.jobs.delete(id);
  }
}

export const store = new MotionFlyLocalStore();
