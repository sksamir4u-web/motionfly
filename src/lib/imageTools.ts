const ALLOWED_IMAGE_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
]);

export const MAX_IMAGE_FILE_BYTES = 8 * 1024 * 1024; // 8 MB raw before client resize

export interface ProcessedImageResult {
  dataUrl: string;
  width: number;
  height: number;
  dominantColor: string | null;
}

export interface LogoBgRemovalResult {
  dataUrl: string;
  width: number;
  height: number;
  removedBackground: boolean;
  hadTransparency: boolean;
  dominantColor: string | null;
}

export function validateImageFile(file: File): { ok: true } | { ok: false; error: string } {
  const mime = (file.type || '').toLowerCase();
  const extOk = /\.(png|jpe?g|webp)$/i.test(file.name || '');
  if (!ALLOWED_IMAGE_MIME.has(mime) && !extOk) {
    return { ok: false, error: 'Please upload a PNG, JPG, or WebP image.' };
  }
  if (file.size === 0) {
    return { ok: false, error: 'This image file is empty.' };
  }
  if (file.size > MAX_IMAGE_FILE_BYTES) {
    return { ok: false, error: 'Image must be 8 MB or smaller.' };
  }
  return { ok: true };
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image file.'));
    img.src = src;
  });
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read image file.'));
    };
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${[clamp(r), clamp(g), clamp(b)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function colorDistance(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

/**
 * Extracts a vivid non-neutral dominant accent hex color from image pixels.
 */
function extractDominantColorFromData(data: Uint8ClampedArray): string | null {
  let bestScore = 0;
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;

  // Bucket saturated colors into coarse 16-level RGB bins
  const bins = new Map<number, { r: number; g: number; b: number; w: number }>();
  const step = Math.max(4, Math.floor(data.length / (4 * 3200)) * 4);

  for (let i = 0; i < data.length; i += step) {
    const a = data[i + 3];
    if (a < 180) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max === 0 ? 0 : (max - min) / max;
    const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;

    // Skip near-white, near-black, and washed-out gray
    if (lum > 0.92 || lum < 0.1 || sat < 0.22) continue;

    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const weight = 0.5 + sat * 2;
    const existing = bins.get(key);
    if (existing) {
      existing.r += r * weight;
      existing.g += g * weight;
      existing.b += b * weight;
      existing.w += weight;
    } else {
      bins.set(key, { r: r * weight, g: g * weight, b: b * weight, w: weight });
    }
  }

  for (const bin of bins.values()) {
    if (bin.w > bestScore) {
      bestScore = bin.w;
      rSum = bin.r;
      gSum = bin.g;
      bSum = bin.b;
      count = bin.w;
    }
  }

  if (count <= 0) return null;
  return rgbToHex(rSum / count, gSum / count, bSum / count);
}

/**
 * Resizes an uploaded image cleanly in-browser while keeping transparency for PNG/WebP.
 */
export async function loadAndResizeImage(
  file: File,
  maxDim = 640,
  format: 'png' | 'jpeg' = 'png',
  quality = 0.9
): Promise<ProcessedImageResult> {
  const rawUrl = await fileToDataUrl(file);
  const img = await loadImageElement(rawUrl);

  const scale = Math.min(1, maxDim / Math.max(1, img.naturalWidth, img.naturalHeight));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize image canvas.');

  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  let dominantColor: string | null = null;
  try {
    const imgData = ctx.getImageData(0, 0, width, height);
    dominantColor = extractDominantColorFromData(imgData.data);
  } catch {
    dominantColor = null;
  }

  const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
  return {
    dataUrl: canvas.toDataURL(mime, quality),
    width,
    height,
    dominantColor,
  };
}

/**
 * Smart client-side Logo Background Removal (zero API cost, instant):
 * 1. Detects if image already has transparent edges — if so, preserves alpha and trims margins.
 * 2. Otherwise samples the dominant border color (white, black, off-white, or solid brand BG).
 * 3. Runs BFS edge-connected flood fill so matching interior shapes/letters stay 100% protected!
 * 4. Applies smooth anti-aliased alpha feathering along cutout borders.
 * 5. Auto-trims empty transparent padding around the logo.
 */
export async function removeLogoBackground(
  sourceDataUrl: string,
  options?: { tolerance?: number; feather?: number; maxDim?: number }
): Promise<LogoBgRemovalResult> {
  const tolerance = options?.tolerance ?? 42;
  const feather = options?.feather ?? 24;
  const maxDim = options?.maxDim ?? 640;

  const img = await loadImageElement(sourceDataUrl);
  const scale = Math.min(1, maxDim / Math.max(1, img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Could not initialize logo canvas.');

  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  // Check border pixels for existing transparency
  let transparentBorder = 0;
  let totalBorder = 0;
  const borderSamples: Array<[number, number, number]> = [];
  const stepX = Math.max(1, Math.floor(w / 24));
  const stepY = Math.max(1, Math.floor(h / 24));

  const samplePx = (x: number, y: number) => {
    const idx = (y * w + x) * 4;
    totalBorder++;
    if (data[idx + 3] < 40) {
      transparentBorder++;
    } else {
      borderSamples.push([data[idx], data[idx + 1], data[idx + 2]]);
    }
  };

  for (let x = 0; x < w; x += stepX) {
    samplePx(x, 0);
    samplePx(x, h - 1);
  }
  for (let y = 0; y < h; y += stepY) {
    samplePx(0, y);
    samplePx(w - 1, y);
  }

  const hadTransparency = totalBorder > 0 && transparentBorder / totalBorder > 0.35;
  let removedBackground = false;

  if (!hadTransparency && borderSamples.length > 0) {
    // Pick median corner/border color (most robust against tiny logo elements touching an edge)
    const rs = borderSamples.map((p) => p[0]).sort((a, b) => a - b);
    const gs = borderSamples.map((p) => p[1]).sort((a, b) => a - b);
    const bs = borderSamples.map((p) => p[2]).sort((a, b) => a - b);
    const mid = Math.floor(borderSamples.length / 2);
    const bgR = rs[mid];
    const bgG = gs[mid];
    const bgB = bs[mid];

    // Verify the border is reasonably uniform (solid background) before removing
    let matchingBorder = 0;
    for (const [r, g, b] of borderSamples) {
      if (colorDistance(r, g, b, bgR, bgG, bgB) <= tolerance + feather * 0.5) {
        matchingBorder++;
      }
    }

    if (matchingBorder / borderSamples.length >= 0.62) {
      // BFS edge flood-fill
      const visited = new Uint8Array(w * h);
      const queue = new Int32Array(w * h);
      let head = 0;
      let tail = 0;

      const tryPush = (x: number, y: number) => {
        if (x < 0 || x >= w || y < 0 || y >= h) return;
        const pos = y * w + x;
        if (visited[pos]) return;
        const idx = pos * 4;
        const a = data[idx + 3];
        if (a < 10) {
          visited[pos] = 1;
          queue[tail++] = pos;
          return;
        }
        const dist = colorDistance(data[idx], data[idx + 1], data[idx + 2], bgR, bgG, bgB);
        if (dist <= tolerance + feather) {
          visited[pos] = 1;
          if (dist <= tolerance) {
            data[idx + 3] = 0;
            queue[tail++] = pos;
          } else {
            // Anti-aliased feather edge
            const alphaFactor = (dist - tolerance) / Math.max(1, feather);
            data[idx + 3] = Math.round(a * Math.pow(alphaFactor, 1.35));
          }
          removedBackground = true;
        }
      };

      for (let x = 0; x < w; x++) {
        tryPush(x, 0);
        tryPush(x, h - 1);
      }
      for (let y = 1; y < h - 1; y++) {
        tryPush(0, y);
        tryPush(w - 1, y);
      }

      while (head < tail) {
        const pos = queue[head++];
        const x = pos % w;
        const y = (pos - x) / w;
        tryPush(x + 1, y);
        tryPush(x - 1, y);
        tryPush(x, y + 1);
        tryPush(x, y - 1);
      }

      ctx.putImageData(imgData, 0, 0);
    }
  }

  // Extract dominant color AFTER background removal so BG doesn't bias brand color
  const finalData = ctx.getImageData(0, 0, w, h).data;
  const dominantColor = extractDominantColorFromData(finalData);

  // Auto-crop transparent padding tightly around logo artwork
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (finalData[(y * w + x) * 4 + 3] > 24) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX >= minX && maxY >= minY) {
    const pad = Math.max(2, Math.round(Math.max(maxX - minX, maxY - minY) * 0.03));
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const cw = Math.min(w - sx, maxX - minX + 1 + pad * 2);
    const ch = Math.min(h - sy, maxY - minY + 1 + pad * 2);
    const outCanvas = document.createElement('canvas');
    outCanvas.width = cw;
    outCanvas.height = ch;
    const outCtx = outCanvas.getContext('2d');
    if (outCtx) {
      outCtx.drawImage(canvas, sx, sy, cw, ch, 0, 0, cw, ch);
      return {
        dataUrl: outCanvas.toDataURL('image/png'),
        width: cw,
        height: ch,
        removedBackground,
        hadTransparency,
        dominantColor,
      };
    }
  }

  return {
    dataUrl: canvas.toDataURL('image/png'),
    width: w,
    height: h,
    removedBackground,
    hadTransparency,
    dominantColor,
  };
}

/**
 * Generates a compact thumbnail safe for OpenAI gpt-4o vision analysis on Vercel (<45 KB).
 */
export async function makeCompactVisionThumbnail(
  dataUrl: string,
  maxDim = 256,
  preserveAlpha = false
): Promise<string> {
  const img = await loadImageElement(dataUrl);
  const scale = Math.min(1, maxDim / Math.max(1, img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return dataUrl;

  if (!preserveAlpha) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
  } else {
    ctx.clearRect(0, 0, w, h);
  }
  ctx.drawImage(img, 0, 0, w, h);

  if (preserveAlpha) {
    return canvas.toDataURL('image/webp', 0.78);
  }
  return canvas.toDataURL('image/jpeg', 0.72);
}

/**
 * Helper to load a data URL into an HTMLImageElement for instant Canvas 2D compositing.
 */
export function preloadImage(src: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return loadImageElement(src).catch(() => { throw new Error('Could not load your logo or product photo. Please upload it again.'); });
}
