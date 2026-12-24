import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const ADMIN_EMAIL = 'motionflyai@gmail.com';
const SAMPLE_FOLDER = 'aimotionfly/samples';
const FIRST_VIDEO_FOLDER = 'aimotionfly/first-videos';
const GOOGLE_CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let certCache: { expiresAt: number; certs: Record<string, string> } | null = null;
let cachedProjectId: string | null | undefined;

function getFirebaseProjectId(): string | null {
  if (cachedProjectId !== undefined) return cachedProjectId;
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) {
      cachedProjectId = null;
      return null;
    }
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
    cachedProjectId = parsed.projectId || null;
    return cachedProjectId;
  } catch {
    cachedProjectId = null;
    return null;
  }
}

export function isCloudinaryConfigured(): boolean {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME?.trim() &&
      process.env.CLOUDINARY_API_KEY?.trim() &&
      process.env.CLOUDINARY_API_SECRET?.trim()
  );
}

async function getGoogleCerts(): Promise<Record<string, string>> {
  if (certCache && Date.now() < certCache.expiresAt) return certCache.certs;
  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) throw new Error('Could not fetch Google token certificates');
  const certs = (await res.json()) as Record<string, string>;
  certCache = { expiresAt: Date.now() + 6 * 60 * 60 * 1000, certs };
  return certs;
}

export async function verifyFirebaseUserBearer(
  authHeader: string | undefined
): Promise<{ ok: boolean; uid?: string; email?: string; name?: string; reason?: string }> {
  if (!authHeader?.startsWith('Bearer ')) {
    return { ok: false, reason: 'Missing Firebase sign-in token.' };
  }
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    return { ok: false, reason: 'Malformed authentication token.' };
  }
  const projectId = getFirebaseProjectId();
  if (!projectId) {
    return { ok: false, reason: 'Firebase project configuration not found on server.' };
  }

  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as { alg?: string; kid?: string };
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      iss?: string;
      aud?: string;
      exp?: number;
      sub?: string;
      user_id?: string;
      name?: string;
      email?: string;
      email_verified?: boolean;
    };

    if (header.alg !== 'RS256' || !header.kid) {
      return { ok: false, reason: 'Unsupported token algorithm.' };
    }
    const certs = await getGoogleCerts();
    const cert = certs[header.kid];
    if (!cert) {
      return { ok: false, reason: 'Unrecognized signing certificate.' };
    }

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    verifier.end();
    const validSig = verifier.verify(cert, Buffer.from(parts[2], 'base64url'));
    if (!validSig) {
      return { ok: false, reason: 'Invalid token signature.' };
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (
      payload.iss !== `https://securetoken.google.com/${projectId}` ||
      payload.aud !== projectId ||
      typeof payload.exp !== 'number' ||
      payload.exp <= nowSec
    ) {
      return { ok: false, reason: 'Token expired or project mismatch.' };
    }

    const uid = payload.user_id || payload.sub;
    if (!payload.email_verified || !uid) {
      return { ok: false, reason: 'A verified Google account is required.' };
    }

    return { ok: true, uid, email: payload.email || '', name: payload.name || '' };
  } catch {
    return { ok: false, reason: 'Could not verify authentication token.' };
  }
}

export async function verifyFirebaseAdminBearer(
  authHeader: string | undefined
): Promise<{ ok: boolean; email?: string; reason?: string }> {
  const userCheck = await verifyFirebaseUserBearer(authHeader);
  if (!userCheck.ok) return { ok: false, reason: userCheck.reason };
  if (String(userCheck.email || '').toLowerCase() !== ADMIN_EMAIL) {
    return { ok: false, reason: 'Admin access is required to upload sample videos.' };
  }
  return { ok: true, email: userCheck.email };
}

export interface CloudinarySignPayload {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  folder: string;
  signature: string;
}

function createSignedUploadForFolder(folder: string): CloudinarySignPayload | null {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  if (!cloudName || !apiKey || !apiSecret) return null;

  const timestamp = Math.floor(Date.now() / 1000);
  const toSign = `folder=${folder}&timestamp=${timestamp}${apiSecret}`;
  const signature = crypto.createHash('sha1').update(toSign).digest('hex');

  return {
    cloudName,
    apiKey,
    timestamp,
    folder,
    signature,
  };
}

export function createCloudinaryUploadSignature(): CloudinarySignPayload | null {
  return createSignedUploadForFolder(SAMPLE_FOLDER);
}

export function createFirstVideoUploadSignature(): CloudinarySignPayload | null {
  return createSignedUploadForFolder(FIRST_VIDEO_FOLDER);
}

export function isAllowedCloudinaryVideoUrl(rawUrl: string | undefined | null): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (trimmed.length > 600) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'res.cloudinary.com' &&
      parsed.pathname.includes('/video/upload/')
    );
  } catch {
    return false;
  }
}
