import { createAvatar } from '@dicebear/core';
import {
  adventurer,
  avataaars,
  bigSmile,
  bottts,
  lorelei,
  micah,
  notionists,
  openPeeps,
  personas,
} from '@dicebear/collection';
import type { CharacterId, Pose } from './actors.ts';

// Local commercial-friendly DiceBear styles (MIT / CC0 / CC BY 4.0)
// Generated 100% in-browser/in-process with zero external API calls.
const STYLE_MAP = {
  avataaars,
  adventurer,
  openPeeps,
  notionists,
  lorelei,
  personas,
  micah,
  bigSmile,
  bottts,
} as const;

type DiceBearStyleKey = keyof typeof STYLE_MAP;

// Map each domain role to curated distinct cartoon styles so scenes look rich and varied
const CHARACTER_STYLE_POOL: Record<CharacterId, DiceBearStyleKey[]> = {
  host: ['avataaars', 'personas', 'micah'],
  creator: ['micah', 'notionists', 'lorelei'],
  technician: ['adventurer', 'avataaars', 'openPeeps'],
  cleaner: ['bigSmile', 'openPeeps', 'avataaars'],
  business: ['notionists', 'personas', 'avataaars'],
  student: ['lorelei', 'adventurer', 'micah'],
  doctor: ['personas', 'notionists', 'openPeeps'],
  chef: ['bigSmile', 'adventurer', 'avataaars'],
  athlete: ['adventurer', 'micah', 'bigSmile'],
  shopper: ['openPeeps', 'lorelei', 'avataaars'],
};

// Subtle mood-aware soft radial background tint behind each avatar
const POSE_BG: Record<Pose, string[]> = {
  present: ['dbeafe', 'e0e7ff'],
  think: ['fef3c7', 'ede9fe'],
  type: ['cffafe', 'e0e7ff'],
  celebrate: ['dcfce7', 'fef9c3'],
  explain: ['e0e7ff', 'f3e8ff'],
  warn: ['fee2e2', 'ffedd5'],
  fix: ['fef3c7', 'e0f2fe'],
  clean: ['ccfbf1', 'e0f2fe'],
  point: ['e0e7ff', 'fce7f3'],
  shock: ['fee2e2', 'fce7f3'],
};

const uriCache = new Map<string, string>();
const MAX_URI_CACHE = 120;

export function avatarKeyForBeat(
  character: CharacterId | undefined,
  pose: Pose,
  sceneSeed: number
): string {
  const charId: CharacterId = character || 'host';
  return `dicebear:${charId}:${pose}:${sceneSeed}`;
}

/**
 * Generates a unique, commercial-safe cartoon avatar SVG data URI locally via @dicebear/core.
 * Every scene seed + character role + pose yields a distinct illustrated character.
 */
export function generateDiceBearAvatarDataUri(
  character: CharacterId | undefined,
  pose: Pose,
  sceneSeed: number
): string {
  const key = avatarKeyForBeat(character, pose, sceneSeed);
  const existing = uriCache.get(key);
  if (existing) return existing;

  const charId: CharacterId = character || 'host';
  const pool = CHARACTER_STYLE_POOL[charId] || CHARACTER_STYLE_POOL.host;
  const styleKey = pool[Math.abs(sceneSeed) % pool.length];
  const style = STYLE_MAP[styleKey];
  const seedStr = `motionfly-${charId}-${pose}-${sceneSeed}`;
  const bgColors = POSE_BG[pose] || POSE_BG.present;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const dataUri = createAvatar(style as any, {
    seed: seedStr,
    size: 320,
    radius: 50,
    backgroundColor: bgColors,
    backgroundType: ['gradientLinear'],
  }).toDataUri();

  if (uriCache.size >= MAX_URI_CACHE) {
    const oldest = uriCache.keys().next().value;
    if (oldest !== undefined) uriCache.delete(oldest);
  }
  uriCache.set(key, dataUri);
  return dataUri;
}
