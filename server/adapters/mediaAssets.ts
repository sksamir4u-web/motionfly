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

// Fallback English visual queries mapped to exact, clean full-color Iconify/Openverse terms
const MOTIF_TO_QUERY: Record<string, string> = {
  warning: 'warning',
  clean: 'sparkles',
  repair: 'wrench',
  shield: 'shield',
  water: 'droplet',
  fire: 'fire',
  car: 'automobile',
  delivery: 'package',
  battery: 'battery',
  quality: 'trophy',
  compare: 'balance scale',
  result: 'check mark',
  money: 'money bag',
  shop: 'shopping cart',
  fitness: 'dumbbell',
  food: 'cooking',
  travel: 'airplane',
  route: 'compass',
  house: 'house',
  tech: 'robot',
  code: 'laptop',
  idea: 'light bulb',
  goal: 'bullseye',
  clock: 'stopwatch',
  chart: 'chart increasing',
  dashboard: 'bar chart',
  banking: 'credit card',
  education: 'graduation cap',
  book: 'open book',
  health: 'stethoscope',
  heart: 'red heart',
  camera: 'camera',
  voice: 'microphone',
  edit: 'clapper board',
  upload: 'inbox tray',
  download: 'arrow down',
  devices: 'mobile phone',
  offer: 'wrapped gift',
  reel: 'film frames',
  speed: 'rocket',
  resolution: 'television',
  planet: 'globe',
  climb: 'mountain',
  action: 'pointing',
  script: 'memo',
};

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'your', 'our', 'are', 'was',
  'not', 'all', 'can', 'will', 'new', 'get', 'how', 'use', 'more', 'very', 'out',
  'into', 'about', 'alert', 'icon', 'symbol', 'graphic', 'vector', 'illustration',
  'image', 'photo', 'picture', 'style', 'flat', 'color', 'metal', 'thing', 'item',
]);

// Block off-topic fantasy/weapon/unrelated icon names from ever leaking into SaaS/product videos
const BLOCKED_ICON_WORDS = /(sword|weapon|dagger|axe|bow|gun|rifle|pistol|skull|bone|zombie|dragon|ghost|demon|monster|pirate|castle|magic|wand|spell|potion|vampire|blood|coffin|grave|tomb|knife|blade|spear|arrow-bow|knight|goblin)/i;

function meaningfulTokens(raw: string): string[] {
  return cleanQuery(raw)
    .split(' ')
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

function isIconRelevant(iconId: string, query: string): boolean {
  const iconName = (iconId.split(':')[1] || iconId).toLowerCase().replace(/[-_]/g, ' ');
  if (BLOCKED_ICON_WORDS.test(iconName) && !BLOCKED_ICON_WORDS.test(query)) return false;
  const qTokens = meaningfulTokens(query);
  if (qTokens.length === 0) return false;
  return qTokens.some((tok) => iconName.includes(tok) || (tok.length >= 5 && iconName.includes(tok.slice(0, 4))));
}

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
 * Fetches a verified external image from allowlisted hosts (Pixabay / Openverse / Iconify)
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

  const cacheKey = `color:${q}`;
  const cached = getCached(iconifyCache, cacheKey);
  if (cached.hit && cached.value) {
    return { ...cached.value, iconId: q };
  }
  if (cached.hit && !cached.value) return null;

  // Search ONLY clean, vibrant full-color vector/emoji sets (never unfiltered game-icons weapons/fantasy!)
  const tokens = meaningfulTokens(q);
  const attempts: string[] = [
    q,
    ...tokens.slice(0, 3),
  ];

  try {
    let ranked: string[] = [];
    for (const term of attempts) {
      const searchUrl =
        `https://api.iconify.design/search?query=${encodeURIComponent(term)}&limit=12` +
        `&prefixes=${encodeURIComponent(ICONIFY_COLOR_PREFIXES)}`;
      const res = await fetchWithTimeout(searchUrl);
      if (!res.ok) continue;
      const data = (await res.json()) as { icons?: string[] };
      const icons = Array.isArray(data.icons) ? data.icons : [];
      const filtered = icons
        .filter((id) => typeof id === 'string' && id.includes(':') && isIconRelevant(id, term))
        .sort((a, b) => {
          const pa = ICONIFY_SET_PRIORITY.get(a.split(':')[0]) || 0;
          const pb = ICONIFY_SET_PRIORITY.get(b.split(':')[0]) || 0;
          // Prefer exact token match in icon name + higher-quality color set
          const aName = (a.split(':')[1] || '').toLowerCase();
          const bName = (b.split(':')[1] || '').toLowerCase();
          const exactA = aName === term.replace(/\s+/g, '-') ? 6 : 0;
          const exactB = bName === term.replace(/\s+/g, '-') ? 6 : 0;
          return pb + exactB - (pa + exactA);
        });
      if (filtered.length > 0) {
        ranked = filtered;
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

  const qTokens = meaningfulTokens(q);
  for (const imageType of types) {
    try {
      const apiUrl =
        `https://pixabay.com/api/?key=${encodeURIComponent(apiKey)}` +
        `&q=${encodeURIComponent(q)}&image_type=${imageType}` +
        `&safesearch=true&per_page=8&min_width=400`;
      const res = await fetchWithTimeout(apiUrl);
      if (!res.ok) continue;

      const data = (await res.json()) as {
        hits?: Array<{ webformatURL?: string; tags?: string }>;
      };
      const hit = Array.isArray(data.hits)
        ? data.hits.find((h) => {
            if (!h.webformatURL || !isAllowedProxyUrl(h.webformatURL)) return false;
            if (qTokens.length === 0) return true;
            const tagText = String(h.tags || '').toLowerCase();
            return qTokens.some((tok) => tagText.includes(tok));
          })
        : undefined;
      if (!hit?.webformatURL) continue;

      const asset: ResolvedMediaAsset = {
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
  const qTokens = meaningfulTokens(q);
  if (!q || qTokens.length === 0) return null;

  const cacheKey = `${preferIllustration ? 'illu' : 'any'}:${q}`;
  const cached = getCached(openverseCache, cacheKey);
  if (cached.hit) return cached.value;

  // Prefer crisp illustrations first; only accept hits whose title actually matches the spoken concept
  const attempts = preferIllustration ? ['&category=illustration'] : ['&category=illustration', ''];

  for (const extra of attempts) {
    try {
      const apiUrl =
        `https://api.openverse.org/v1/images/?q=${encodeURIComponent(qTokens.slice(0, 2).join(' '))}` +
        `&license_type=commercial&page_size=8${extra}`;
      const res = await fetchWithTimeout(apiUrl, 4500);
      if (!res.ok) continue;

      const data = (await res.json()) as {
        results?: Array<{ id?: string; title?: string; thumbnail?: string; source?: string }>;
      };
      const hit = Array.isArray(data.results)
        ? data.results.find((r) => {
            if (typeof r.thumbnail !== 'string' || !r.thumbnail.startsWith('https://api.openverse.org/v1/images/') || !isAllowedProxyUrl(r.thumbnail)) {
              return false;
            }
            const title = String(r.title || '').toLowerCase();
            return qTokens.some((tok) => title.includes(tok));
          })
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
 * Enriches every beat in a generated ScenePlan with strictly relevant,
 * full-color Iconify graphics, verified Openverse illustrations, or Pixabay visuals.
 * If no external asset matches accurately, our hand-crafted animated canvas diagram takes over.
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
      // Preserve crisp custom animated canvas diagrams when explicitly selected
      if (beat.visualSource === 'builtin' && beat.illustration) continue;

      const motifFallback = beat.illustration ? MOTIF_TO_QUERY[beat.illustration] || beat.illustration : '';
      const rawQuery = beat.visualQuery?.trim() || motifFallback;
      const query = cleanQuery(rawQuery);
      if (!query) continue;

      // Support rich fast-cut reels up to 18 beats
      if (jobs.length >= 18) break;

      const job = (async () => {
        let resolved: ResolvedMediaAsset | null = null;

        if (beat.visualSource === 'pixabay') {
          if (hasPixabay) resolved = await searchPixabayVisual(query, 'illustration');
          if (!resolved) resolved = await searchOpenverseVisual(query, true);
        }
        if (!resolved && beat.visualSource === 'iconify') {
          const iconHit = await searchIconifyGraphic(query, usedIcons);
          if (iconHit) {
            usedIcons.add(iconHit.iconId);
            resolved = { mediaUrl: iconHit.mediaUrl, mediaKind: iconHit.mediaKind, mediaCredit: iconHit.mediaCredit };
          }
          // Try the exact clean motif name if OpenAI's phrase was too specific
          if (!resolved && motifFallback && motifFallback !== query) {
            const fallbackIcon = await searchIconifyGraphic(motifFallback, usedIcons);
            if (fallbackIcon) {
              usedIcons.add(fallbackIcon.iconId);
              resolved = { mediaUrl: fallbackIcon.mediaUrl, mediaKind: fallbackIcon.mediaKind, mediaCredit: fallbackIcon.mediaCredit };
            }
          }
        }
        // Only try external fallback when no strong built-in animated diagram exists
        if (!resolved && !beat.illustration) {
          const iconHit = await searchIconifyGraphic(query, usedIcons);
          if (iconHit) {
            usedIcons.add(iconHit.iconId);
            resolved = { mediaUrl: iconHit.mediaUrl, mediaKind: iconHit.mediaKind, mediaCredit: iconHit.mediaCredit };
          } else {
            resolved = await searchOpenverseVisual(query, true);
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
