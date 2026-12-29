import { avatarKeyForBeat, generateDiceBearAvatarDataUri } from '../shared/avatarArt.ts';
import type { ScenePlan } from '../shared/sceneSchema.ts';
import { characters, type CharacterId, type Pose } from '../shared/actors.ts';

const decodedImageCache = new Map<string, HTMLImageElement>();
const MAX_DECODED_CACHE = 100;

function loadImg(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function setDecoded(key: string, img: HTMLImageElement): void {
  if (decodedImageCache.size >= MAX_DECODED_CACHE) {
    const oldest = decodedImageCache.keys().next().value;
    if (oldest !== undefined) decodedImageCache.delete(oldest);
  }
  decodedImageCache.set(key, img);
}

/**
 * Preloads all external graphics (Iconify inline SVGs & Pixabay proxied images)
 * plus local DiceBear cartoon characters so preview and offline MP4 export render
 * identical crisp frames with zero canvas taint.
 */
export async function preloadSceneAssets(plan: ScenePlan): Promise<Map<string, HTMLImageElement>> {
  const result = new Map<string, HTMLImageElement>();
  const pending: Array<Promise<void>> = [];
  const queued = new Set<string>();
  const seed = plan.creative?.seed ?? 0;

  const enqueue = (key: string, src: string) => {
    if (!src || queued.has(key)) return;
    queued.add(key);

    const cached = decodedImageCache.get(key);
    if (cached && cached.complete && cached.naturalWidth > 0) {
      result.set(key, cached);
      return;
    }

    pending.push(
      loadImg(src).then((img) => {
        if (img && img.naturalWidth > 0) {
          setDecoded(key, img);
          result.set(key, img);
        }
      })
    );
  };

  plan.scenes.forEach((scene, activeIdx) => {
    const sceneSeed = seed + activeIdx * 3 + activeIdx;
    scene.beats?.forEach((beat, beatIdx) => {
      // 1. Preload fetched Iconify / Pixabay graphic
      if (beat.mediaUrl) {
        enqueue(beat.mediaUrl, beat.mediaUrl);
      }

      // 2. Preload local DiceBear cartoon character matched to this beat's character & pose
      const charId: CharacterId =
        beat.character && characters.includes(beat.character)
          ? beat.character
          : characters[(activeIdx + beatIdx + seed) % characters.length];
      const pose: Pose = beat.pose || 'present';
      const avatarKey = avatarKeyForBeat(charId, pose, sceneSeed);
      try {
        const dataUri = generateDiceBearAvatarDataUri(charId, pose, sceneSeed);
        enqueue(avatarKey, dataUri);
      } catch {
        // Fallback to built-in canvas performer if avatar generation fails
      }
    });
  });

  if (pending.length > 0) {
    await Promise.allSettled(pending);
  }
  return result;
}
