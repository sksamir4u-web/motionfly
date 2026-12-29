import type { ScenePlan } from '../../src/shared/sceneSchema.ts';

// 24-hour cache (respects Pixabay caching terms and keeps /api/plan snappy)
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 400;
const FETCH_TIMEOUT_MS = 3500;
const MAX_SVG_BYTES = 64 * 1024;
const MAX_PROXY_BYTES = 4 * 1024 * 1024;

// Full-color expressive SVG sticker sets from Iconify (no API key required)
const ICONIFY_COLOR_PREFIXES = 'fluent-emoji-flat,noto,flat-color-icons,twemoji,openmoji';
const ICONIFY_SET_PRIORITY = new Map<string, number>([
  ['fluent-emoji-flat', 5],
  ['flat-color-icons', 4],
  ['noto', 3],
  ['twemoji', 2],
  ['openmoji', 1],
]);

// Strict allowlist for same-origin image proxy (prevents SSRF)
const ALLOWED_PROXY_HOSTS = new Set([
  'pixabay.com',
  'cdn.pixabay.com',
  'api.iconify.design',
  'api.openverse.org',
]);

// Fallback English visual queries mapped from built-in motif names
const MOTIF_TO_QUERY: Record<string, string> = {
  warning: 'warning triangle alert',
  clean: 'sparkle spray bottle',
  repair: 'wrench tool repair',
  shield: 'shield protection check',
  water: 'water droplet splash',
  fire: 'fire flame hot',
  car: 'car vehicle auto',
  delivery: 'package box delivery',
  battery: 'battery charging lightning',
  quality: 'trophy gold medal',
  compare: 'balance scale compare',
  result: 'green check mark',
  money: 'money coins rupee',
  shop: 'shopping bag cart',
  fitness: 'dumbbell workout gym',
  food: 'cooking food bowl',
  travel: 'airplane mountain travel',
  route: 'map route pin',
  house: 'house home building',
  tech: 'robot technology laptop',
  code: 'laptop coding software',
  idea: 'light bulb idea',
  goal: 'target bullseye arrow',
  clock: 'stopwatch timer clock',
  chart: 'chart increasing growth',
  dashboard: 'analytics chart screen',
  banking: 'bank credit card',
  education: 'graduation books study',
  book: 'open book reading',
  health: 'stethoscope health medical',
  heart: 'red heart care',
  camera: 'camera photography lens',
  voice: 'studio microphone audio',
  edit: 'video editing clapperboard',
  upload: 'cloud upload arrow',
  download: 'cloud download arrow',
  devices: 'smartphone laptop devices',
  offer: 'gift discount tag',
  reel: 'clapper board video',
  speed: 'rocket fast speed',
  resolution: 'hd television screen',
  planet: 'globe earth world',
  climb: 'mountain peak flag',
  action: 'pointer click hand',
  script: 'writing pencil notebook',
};

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const iconifyCache = new Map<string, CacheEntry<ResolvedMediaAsset | null>>();
const pixabayCache = new Map<string, CacheEntry<ResolvedMediaAsset | null>>();
const openverseCache = new Map<string, CacheEntry<ResolvedMediaAsset | null>>();

export interface ResolvedMediaAsset {
  mediaUrl: string;
  mediaKind: 'sticker' | 'illustration' | 'photo';
  mediaCredit: string;
}

let runtimePixabayKey = '';

export function setRuntimePixabayKey(key: string): void {
  runtimePixabayKey = key.trim();
  // Clear cached Pixabay lookups whenever the admin updates the key
  pixabayCache.clear();
}

export function getEffectivePixabayKey(): string {
  return runtimePixabayKey || String(process.env.PIXABAY_API_KEY || '').trim();
}

export function getMediaAssetsStatus() {
  return {
    iconifyEnabled: true,
    dicebearEnabled: true,
    openverseEnabled: true,
    pixabayConfigured: Boolean(getEffectivePixabayKey()),
    pixabaySource: runtimePixabayKey
      ? 'admin'
      : process.env.PIXABAY_API_KEY?.trim()
      ? 'env'
      : 'none',
  };
}

function getCached<T>(map: Map<string, CacheEntry<T>>, key: string): { hit: true; value: T } | { hit: false } {
  const entry = map.get(key);
  if (!entry) return { hit: false };
  if (entry.expiresAt < Date.now()) {
    map.delete(key);
    return { hit: false };
  }
  return { hit: true, value: entry.value };
}

function setCached<T>(map: Map<string, CacheEntry<T>>, key: string, value: T): void {
  if (map.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS });
}

function cleanQuery(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

/**
 * Strips scripts, embedded HTML, event handlers, and external references from fetched SVGs
 * before converting them into safe inline data URIs for canvas drawImage().
 */
export function sanitizeSvg(rawSvg: string): string | null {
  if (!rawSvg || rawSvg.length > MAX_SVG_BYTES) return null;
  if (!/<svg[\s>]/i.test(rawSvg)) return null;

  let cleaned = rawSvg
    // Strip XML declarations/doctype/comments that could contain entity expansions
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<!ENTITY[^>]*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    // Strip dangerous container elements completely
    .replace(/<(script|foreignObject|iframe|object|embed|link|meta|audio|video)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|foreignObject|iframe|object|embed|link|meta|audio|video)\b[^>]*\/?>/gi, '')
    // Strip @import or javascript: inside style blocks/attributes
    .replace(/@import[^;]*;?/gi, '')
    .replace(/javascript\s*:/gi, '')
    // Strip inline event handlers (onclick, onload, etc.)
    .replace(/\s+on[a-z0-9_-]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    // Strip external href / xlink:href / src references (allow internal #id refs only)
    .replace(/\s+(?:xlink:)?(?:href|src)\s*=\s*(["'])(?!#)[^"']*\1/gi, '');

  if (!/<svg[\s>]/i.test(cleaned)) return null;
  // Ensure xmlns exists so standalone SVG data URIs render reliably on Chrome, Safari & Firefox canvas
  if (!/xmlns\s*=/i.test(cleaned)) {
    cleaned = cleaned.replace(/<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  return cleaned;
}

async function fetchWithTimeout(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal, redirect: 'manual' });
  } finally {
    clearTimeout(timer);
  }
}

export function isAllowedProxyUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '443') return null;
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_PROXY_HOSTS.has(host)) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Fetches a verified external image from allowlisted hosts (Pixabay / Iconify)
 * for same-origin canvas rendering without tainting WebCodecs/MP4 exports.
 */
export async function fetchProxiedAsset(rawUrl: string): Promise<{
  ok: true;
  buffer: Buffer;
  contentType: string;
} | { ok: false; status: number; error: string }> {
  const parsed = isAllowedProxyUrl(rawUrl);
  if (!parsed) {
    return { ok: false, status: 400, error: 'Image host is not allowed.' };
  }

  try {
    const res = await fetchWithTimeout(parsed.toString(), 6000);
    if (!res.ok) {
      return { ok: false, status: res.status === 404 ? 404 : 502, error: 'Could not load image.' };
    }
    const rawType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const allowedRasterTypes = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']);
    if (!allowedRasterTypes.has(rawType)) {
      return { ok: false, status: 415, error: 'Unsupported image type.' };
    }
    const contentLen = Number(res.headers.get('content-length') || '0');
    if (contentLen > MAX_PROXY_BYTES) {
      return { ok: false, status: 413, error: 'Image is too large.' };
    }
    const arr = await res.arrayBuffer();
    if (arr.byteLength === 0 || arr.byteLength > MAX_PROXY_BYTES) {
      return { ok: false, status: 413, error: 'Image size out of range.' };
    }
    return {
      ok: true,
      buffer: Buffer.from(arr),
      contentType: rawType === 'image/jpg' ? 'image/jpeg' : rawType,
    };
  } catch {
    return { ok: false, status: 504, error: 'Image fetch timed out.' };
  }
}

export async function searchIconifyGraphic(
  rawQuery: string,
  excludeIds?: Set<string>
): Promise<(ResolvedMediaAsset & { iconId: string }) | null> {
  const q = cleanQuery(rawQuery);
  if (!q || q.length < 2) return null;

  const cacheKey = `${q}`;
  const cached = getCached(iconifyCache, cacheKey);
  if (cached.hit && cached.value) {
    return { ...cached.value, iconId: q };
  }
  if (cached.hit && !cached.value) return null;

  const words = q.split(' ').filter((w) => w.length >= 3);
  const attempts: Array<{ query: string; prefixes?: string }> = [
    { query: q, prefixes: ICONIFY_COLOR_PREFIXES },
    ...words.slice(0, 3).map((w) => ({ query: w, prefixes: ICONIFY_COLOR_PREFIXES })),
    { query: q },
    ...(words[0] ? [{ query: words[0] }] : []),
  ];

  try {
    let ranked: string[] = [];
    for (const attempt of attempts) {
      const searchUrl =
        `https://api.iconify.design/search?query=${encodeURIComponent(attempt.query)}&limit=10` +
        (attempt.prefixes ? `&prefixes=${encodeURIComponent(attempt.prefixes)}` : '');
      const res = await fetchWithTimeout(searchUrl);
      if (!res.ok) continue;
      const data = (await res.json()) as { icons?: string[] };
      const icons = Array.isArray(data.icons) ? data.icons : [];
      if (icons.length > 0) {
        ranked = [...icons]
          .filter((id) => typeof id === 'string' && id.includes(':'))
          .sort((a, b) => {
            const pa = ICONIFY_SET_PRIORITY.get(a.split(':')[0]) || 0;
            const pb = ICONIFY_SET_PRIORITY.get(b.split(':')[0]) || 0;
            return pb - pa;
          });
        break;
      }
    }

    if (ranked.length === 0) {
      setCached(iconifyCache, cacheKey, null);
      return null;
    }

    const chosen = ranked.find((id) => !excludeIds?.has(id)) || ranked[0];
    if (!chosen) return null;

    const [prefix, name] = chosen.split(':');
    if (!/^[a-z0-9-]+$/i.test(prefix) || !/^[a-z0-9_-]+$/i.test(name)) return null;

    const svgRes = await fetchWithTimeout(`https://api.iconify.design/${prefix}/${name}.svg?height=256`);
    if (!svgRes.ok) {
      setCached(iconifyCache, cacheKey, null);
      return null;
    }
    const rawSvg = await svgRes.text();
    const safeSvg = sanitizeSvg(rawSvg);
    if (!safeSvg) {
      setCached(iconifyCache, cacheKey, null);
      return null;
    }

    const asset: ResolvedMediaAsset = {
      mediaUrl: `data:image/svg+xml;base64,${Buffer.from(safeSvg, 'utf8').toString('base64')}`,
      mediaKind: 'sticker',
      mediaCredit: 'Iconify',
    };
    setCached(iconifyCache, cacheKey, asset);
    return { ...asset, iconId: chosen };
  } catch {
    return null;
  }
}

export async function searchPixabayVisual(
  rawQuery: string,
  preferredType: 'illustration' | 'vector' | 'photo' = 'illustration'
): Promise<ResolvedMediaAsset | null> {
  const apiKey = getEffectivePixabayKey();
  if (!apiKey) return null;

  const q = cleanQuery(rawQuery);
  if (!q || q.length < 2) return null;

  const cacheKey = `${preferredType}:${q}`;
  const cached = getCached(pixabayCache, cacheKey);
  if (cached.hit) return cached.value;

  const types: Array<'illustration' | 'vector' | 'photo'> =
    preferredType === 'photo'
      ? ['photo', 'illustration']
      : preferredType === 'vector'
      ? ['vector', 'illustration', 'photo']
      : ['illustration', 'vector', 'photo'];

  for (const imageType of types) {
    try {
      const apiUrl =
        `https://pixabay.com/api/?key=${encodeURIComponent(apiKey)}` +
        `&q=${encodeURIComponent(q)}&image_type=${imageType}` +
        `&safesearch=true&per_page=5&min_width=400`;
      const res = await fetchWithTimeout(apiUrl);
      if (!res.ok) continue;

      const data = (await res.json()) as {
        hits?: Array<{ webformatURL?: string; previewURL?: string; user?: string }>;
      };
      const hit = Array.isArray(data.hits)
        ? data.hits.find((h) => h.webformatURL && isAllowedProxyUrl(h.webformatURL))
        : undefined;
      if (!hit?.webformatURL) continue;

      const asset: ResolvedMediaAsset = {
        // Serve through our strict allowlisted proxy to keep canvas export CORS-clean
        mediaUrl: `/api/assets/proxy?url=${encodeURIComponent(hit.webformatURL)}`,
        mediaKind: imageType === 'photo' ? 'photo' : 'illustration',
        mediaCredit: 'Pixabay',
      };
      setCached(pixabayCache, cacheKey, asset);
      return asset;
    } catch {
      continue;
    }
  }

  setCached(pixabayCache, cacheKey, null);
  return null;
}

export async function searchOpenverseVisual(
  rawQuery: string,
  preferIllustration = true
): Promise<ResolvedMediaAsset | null> {
  const q = cleanQuery(rawQuery);
  if (!q || q.length < 2) return null;

  const cacheKey = `${preferIllustration ? 'illu' : 'any'}:${q}`;
  const cached = getCached(openverseCache, cacheKey);
  if (cached.hit) return cached.value;

  const attempts = preferIllustration
    ? ['&category=illustration', '']
    : [''];

  for (const extra of attempts) {
    try {
      const apiUrl =
        `https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}` +
        `&license_type=commercial&page_size=5${extra}`;
      const res = await fetchWithTimeout(apiUrl, 4500);
      if (!res.ok) continue;

      const data = (await res.json()) as {
        results?: Array<{ id?: string; thumbnail?: string; source?: string }>;
      };
      const hit = Array.isArray(data.results)
        ? data.results.find(
            (r) =>
              typeof r.thumbnail === 'string' &&
              r.thumbnail.startsWith('https://api.openverse.org/v1/images/') &&
              isAllowedProxyUrl(r.thumbnail)
          )
        : undefined;
      if (!hit?.thumbnail) continue;

      const asset: ResolvedMediaAsset = {
        mediaUrl: `/api/assets/proxy?url=${encodeURIComponent(hit.thumbnail)}`,
        mediaKind: extra.includes('illustration') ? 'illustration' : 'photo',
        mediaCredit: 'Openverse',
      };
      setCached(openverseCache, cacheKey, asset);
      return asset;
    } catch {
      continue;
    }
  }

  setCached(openverseCache, cacheKey, null);
  return null;
}

/**
 * Enriches every beat in a generated ScenePlan with free Iconify color graphics,
 * zero-key Openverse illustrations/photos, and (when configured) Pixabay visuals.
 */
export async function resolvePlanMediaAssets(plan: ScenePlan): Promise<ScenePlan> {
  const hasPixabay = Boolean(getEffectivePixabayKey());
  const usedIcons = new Set<string>();
  const jobs: Array<Promise<void>> = [];

  const scenes = plan.scenes.map((scene) => {
    if (!scene.beats?.length || scene.showProduct || scene.kind === 'closing') {
      return scene;
    }
    const beats = scene.beats.map((beat) => ({ ...beat }));
    for (const beat of beats) {
      if (beat.mediaUrl) continue;
      if (beat.visualSource === 'none' || beat.visualSource === 'dicebear') continue;
      // Keep custom animated canvas diagrams when OpenAI explicitly chose 'builtin' and no query overrides it
      if (beat.visualSource === 'builtin' && beat.illustration && !beat.visualQuery) continue;

      const query = cleanQuery(
        beat.visualQuery || (beat.illustration ? MOTIF_TO_QUERY[beat.illustration] || beat.illustration : '')
      );
      if (!query) continue;

      // Avoid blowing up request time on very long reels (cap at 12 unique lookups)
      if (jobs.length >= 12) break;

      const job = (async () => {
        let resolved: ResolvedMediaAsset | null = null;

        if (beat.visualSource === 'pixabay') {
          if (hasPixabay) {
            resolved = await searchPixabayVisual(query, 'illustration');
          }
          // Automatically fall back to zero-key Openverse when Pixabay isn't configured or misses
          if (!resolved) {
            resolved = await searchOpenverseVisual(query, true);
          }
        }
        if (!resolved && beat.visualSource !== 'builtin') {
          const iconHit = await searchIconifyGraphic(query, usedIcons);
          if (iconHit) {
            usedIcons.add(iconHit.iconId);
            resolved = {
              mediaUrl: iconHit.mediaUrl,
              mediaKind: iconHit.mediaKind,
              mediaCredit: iconHit.mediaCredit,
            };
          }
        }
        if (!resolved && beat.visualSource !== 'builtin') {
          if (hasPixabay) resolved = await searchPixabayVisual(query, 'illustration');
          if (!resolved) resolved = await searchOpenverseVisual(query, true);
        }
        // Fallback: if OpenAI marked 'builtin' with a query, enrich only when no built-in illustration exists
        if (!resolved && !beat.illustration) {
          const iconHit = await searchIconifyGraphic(query, usedIcons);
          if (iconHit) {
            usedIcons.add(iconHit.iconId);
            resolved = {
              mediaUrl: iconHit.mediaUrl,
              mediaKind: iconHit.mediaKind,
              mediaCredit: iconHit.mediaCredit,
            };
          }
        }

        if (resolved) {
          beat.mediaUrl = resolved.mediaUrl;
          beat.mediaKind = resolved.mediaKind;
          beat.mediaCredit = resolved.mediaCredit;
        }
      })();
      jobs.push(job);
    }
    return { ...scene, beats };
  });

  if (jobs.length > 0) {
    await Promise.allSettled(jobs);
  }
  return { ...plan, scenes };
}
