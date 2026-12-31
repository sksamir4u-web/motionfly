import {tiltStage} from './perspective.ts';
import {paintStyle} from './stylePaint.ts';
import {shot,arrive,decorate,references} from './director.ts';
import {propAt,paintProp} from './props.ts';
import {performer,setDesign,characters,type CharacterId} from './actors.ts';
import {avatarKeyForBeat} from './avatarArt.ts';
import { cueAt, motionCues, sceneIndex } from './motionCues.ts';
import { illustrate } from './illustrations.ts';
import {
  APP_CONFIG,
  type ColorPalette,
  type ResolvedStyle,
  type SceneItem,
  type ScenePlan,
  type VisualId,
  type WordTimestamp,
} from './sceneSchema.ts';
import { DEFAULT_PALETTES, splitGraphemes } from './deterministicPlanner.ts';

export interface RenderOptions {
  directorArt?:HTMLImageElement|null;
  width: number;
  height: number;
  showCaptions?: boolean;
  fontFamily?: string;
  threeCanvas?: HTMLCanvasElement | null;
  logoImage?: HTMLImageElement | null;
  productImage?: HTMLImageElement | null;
  brandName?: string;
  voiceEnergy?: number; // Normalized 0..1 amplitude from spoken waveform
  sceneAssets?: Map<string, HTMLImageElement>;
}

export const STYLE_PALETTES: Record<ResolvedStyle, ColorPalette> = DEFAULT_PALETTES;

function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

function easeOutQuart(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 4);
}

function easeOutExpo(t: number): number {
  const x = clamp01(t);
  return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

function easeOutBack(t: number): number {
  const x = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = (hex || '#3730A3').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (!Number.isFinite(num)) return [55, 48, 163];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function isDarkHex(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex);
  return r * 0.299 + g * 0.587 + b * 0.114 < 138;
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const safeW = Math.max(0, w);
  const safeH = Math.max(0, h);
  const radius = Math.min(r, safeW / 2, safeH / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + safeW - radius, y);
  ctx.quadraticCurveTo(x + safeW, y, x + safeW, y + radius);
  ctx.lineTo(x + safeW, y + safeH - radius);
  ctx.quadraticCurveTo(x + safeW, y + safeH, x + safeW - radius, y + safeH);
  ctx.lineTo(x + radius, y + safeH);
  ctx.quadraticCurveTo(x, y + safeH, x, y + safeH - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function truncateWithEllipsis(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const graphemes = splitGraphemes(text);
  while (graphemes.length > 0 && ctx.measureText(graphemes.join('') + '…').width > maxWidth) {
    graphemes.pop();
  }
  return graphemes.length ? graphemes.join('') + '…' : '';
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) {
      lines.push(current);
      if (lines.length === maxLines) {
        lines[maxLines - 1] = truncateWithEllipsis(ctx, [...lines.slice(maxLines - 1), candidate.slice(lines[maxLines - 1].length)].join('').trim() || lines[maxLines - 1], maxWidth);
        return lines;
      }
      current = '';
    }
    if (ctx.measureText(word).width > maxWidth) {
      let chunk = '';
      for (const g of splitGraphemes(word)) {
        if (ctx.measureText(chunk + g).width > maxWidth && chunk) {
          lines.push(chunk);
          if (lines.length === maxLines) {
            lines[maxLines - 1] = truncateWithEllipsis(ctx, lines[maxLines - 1], maxWidth);
            return lines;
          }
          chunk = g;
        } else chunk += g;
      }
      current = chunk;
    } else current = word;
  }
  if (current) lines.push(current);
  if (lines.length > maxLines) {
    const trimmed = lines.slice(0, maxLines);
    trimmed[maxLines - 1] = truncateWithEllipsis(ctx, trimmed[maxLines - 1], maxWidth);
    return trimmed;
  }
  return lines;
}

/**
 * STRICT ZERO-OVERFLOW TEXT FITTER:
 * Shrinks font size iteratively until wrapped text fits cleanly inside (maxWidth, maxLines).
 */
function fitTextToBox(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startSize: number,
  minSize: number,
  weight: number | string,
  font: string,
  maxLines: number
): { fontSize: number; lines: string[]; lineH: number } {
  const safeMin = Math.max(10, Math.round(minSize));
  let size = Math.max(safeMin, Math.round(startSize));

  while (size >= safeMin) {
    ctx.font = `${weight} ${size}px ${font}`;
    const rawWords = text.trim().split(/\s+/).filter(Boolean);
    const singleWordOverflow = rawWords.some((wd) => ctx.measureText(wd).width > maxWidth);
    const lines = wrapText(ctx, text, maxWidth, maxLines);
    const fitsAllLines = lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxWidth + 1);
    const fitsCount = (() => {
      // verify nothing got truncated when wrapping at this font size
      const rejoined = lines.join(' ').replace(/…$/, '');
      const orig = text.trim().replace(/\s+/g, ' ');
      return rejoined.length >= orig.length - 1;
    })();
    if (!singleWordOverflow && fitsAllLines && fitsCount) {
      return { fontSize: size, lines, lineH: size * 1.2 };
    }
    size -= Math.max(2, Math.round(size * 0.08));
  }

  ctx.font = `${weight} ${safeMin}px ${font}`;
  const lines = wrapText(ctx, text, maxWidth, maxLines).map((l) => truncateWithEllipsis(ctx, l, maxWidth));
  return { fontSize: safeMin, lines, lineH: safeMin * 1.2 };
}

function drawSafeSingleLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  startSize: number,
  minSize: number,
  weight: number | string,
  font: string,
  align: CanvasTextAlign = 'center'
) {
  const safeMin = Math.max(9, Math.round(minSize));
  let size = Math.max(safeMin, Math.round(startSize));
  while (size >= safeMin) {
    ctx.font = `${weight} ${size}px ${font}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= Math.max(1, Math.round(size * 0.08));
  }
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.fillText(truncateWithEllipsis(ctx, text, maxWidth), x, y);
}

/**
 * Draws a frosted glassmorphic card with rim light, soft depth shadow, and diagonal entry sheen sweep.
 */
function drawGlassCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  palette: ColorPalette,
  options?: { sheenProgress?: number; glowColor?: string; energy?: number; alpha?: number }
) {
  const dark = isDarkHex(palette.bg);
  const energy = options?.energy ?? 0;
  const alpha = options?.alpha ?? 1;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Soft outer depth + subtle glow
  ctx.shadowColor = options?.glowColor
    ? hexToRgba(options.glowColor, (dark ? 0.34 : 0.16) + energy * 0.14)
    : dark
    ? 'rgba(0,0,0,0.48)'
    : 'rgba(20,22,48,0.14)';
  ctx.shadowBlur = w * 0.065;
  ctx.shadowOffsetY = h * 0.04;

  roundRectPath(ctx, x, y, w, h, r);
  const fillGrad = ctx.createLinearGradient(x, y, x, y + h);
  if (dark) {
    fillGrad.addColorStop(0, 'rgba(255,255,255,0.11)');
    fillGrad.addColorStop(1, 'rgba(255,255,255,0.045)');
  } else {
    fillGrad.addColorStop(0, 'rgba(255,255,255,0.92)');
    fillGrad.addColorStop(1, 'rgba(248,250,255,0.78)');
  }
  ctx.fillStyle = fillGrad;
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // Subtle top specular highlight border
  roundRectPath(ctx, x, y, w, h, r);
  const borderGrad = ctx.createLinearGradient(x, y, x + w, y + h);
  if (dark) {
    borderGrad.addColorStop(0, 'rgba(255,255,255,0.34)');
    borderGrad.addColorStop(0.5, hexToRgba(palette.accent, 0.28));
    borderGrad.addColorStop(1, 'rgba(255,255,255,0.1)');
  } else {
    borderGrad.addColorStop(0, 'rgba(255,255,255,0.95)');
    borderGrad.addColorStop(0.5, hexToRgba(palette.accent, 0.22));
    borderGrad.addColorStop(1, hexToRgba(palette.ink, 0.08));
  }
  ctx.strokeStyle = borderGrad;
  ctx.lineWidth = Math.max(1.2, w * 0.003);
  ctx.stroke();

  // Animated diagonal light sweep on card entry
  const sp = options?.sheenProgress;
  if (sp !== undefined && sp > 0 && sp < 1) {
    ctx.save();
    roundRectPath(ctx, x, y, w, h, r);
    ctx.clip();
    const sx = x - w * 0.4 + sp * (w * 1.8);
    const sheen = ctx.createLinearGradient(sx, y, sx + w * 0.35, y + h);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.5, dark ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.65)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }

  ctx.restore();
}

function drawImageContain(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number
) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  const scale = Math.min(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function drawImageCoverRounded(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  zoom = 1
) {
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  if (!iw || !ih) return;
  ctx.save();
  roundRectPath(ctx, x, y, w, h, r);
  ctx.clip();
  const baseScale = Math.max(w / iw, h / ih) * zoom;
  const dw = iw * baseScale;
  const dh = ih * baseScale;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  ctx.restore();
}

function drawVectorIcon(
  ctx: CanvasRenderingContext2D,
  visual: VisualId,
  cx: number,
  cy: number,
  size: number,
  color: string,
  progress: number
) {
  const p = easeOutCubic(progress);
  const s = size * 0.42;
  ctx.save();
  ctx.translate(cx, cy);
  const pop = 0.8 + 0.2 * easeOutBack(progress);
  ctx.scale(pop, pop);
  ctx.globalAlpha = clamp01(progress * 1.4);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(2.5, size * 0.068);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (visual) {
    case 'clock':
      ctx.beginPath();
      ctx.arc(0, 0, s, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -s * 0.56 * p);
      ctx.moveTo(0, 0);
      ctx.lineTo(s * 0.4 * p, s * 0.18 * p);
      ctx.stroke();
      break;
    case 'calendar':
      roundRectPath(ctx, -s, -s * 0.85, s * 2, s * 1.8, s * 0.28);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-s, -s * 0.3);
      ctx.lineTo(s, -s * 0.3);
      ctx.moveTo(-s * 0.45, -s * 1.05);
      ctx.lineTo(-s * 0.45, -s * 0.65);
      ctx.moveTo(s * 0.45, -s * 1.05);
      ctx.lineTo(s * 0.45, -s * 0.65);
      ctx.stroke();
      break;
    case 'check':
      ctx.beginPath();
      ctx.arc(0, 0, s, 0, Math.PI * 2 * p);
      ctx.stroke();
      if (p > 0.25) {
        const cp = easeOutCubic((p - 0.25) / 0.75);
        ctx.beginPath();
        ctx.moveTo(-s * 0.42, s * 0.02);
        const mx = -s * 0.12;
        const my = s * 0.32;
        if (cp < 0.45) {
          const k = cp / 0.45;
          ctx.lineTo(-s * 0.42 + (mx + s * 0.42) * k, s * 0.02 + (my - s * 0.02) * k);
        } else {
          const k = (cp - 0.45) / 0.55;
          ctx.lineTo(mx, my);
          ctx.lineTo(mx + (s * 0.46 - mx) * k, my + (-s * 0.32 - my) * k);
        }
        ctx.stroke();
      }
      break;
    case 'trending':
      ctx.beginPath();
      ctx.moveTo(-s, s * 0.55);
      ctx.lineTo(-s * 0.3, -s * 0.1);
      ctx.lineTo(s * 0.15, s * 0.22);
      ctx.lineTo(s * 0.9, -s * 0.55);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(s * 0.38, -s * 0.55);
      ctx.lineTo(s * 0.9, -s * 0.55);
      ctx.lineTo(s * 0.9, -s * 0.05);
      ctx.stroke();
      break;
    case 'target':
      ctx.beginPath();
      ctx.arc(0, 0, s, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.58, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'book':
      roundRectPath(ctx, -s * 0.85, -s * 0.9, s * 1.7, s * 1.8, s * 0.2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.88);
      ctx.lineTo(0, s * 0.88);
      ctx.stroke();
      break;
    case 'rupee':
      ctx.font = `700 ${Math.round(size * 0.62)}px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('₹', 0, size * 0.04);
      break;
    case 'bolt':
      ctx.beginPath();
      ctx.moveTo(s * 0.18, -s);
      ctx.lineTo(-s * 0.62, s * 0.1);
      ctx.lineTo(0, s * 0.1);
      ctx.lineTo(-s * 0.18, s);
      ctx.lineTo(s * 0.62, -s * 0.1);
      ctx.lineTo(0, -s * 0.1);
      ctx.closePath();
      ctx.stroke();
      break;
    case 'heart':
      ctx.beginPath();
      ctx.moveTo(0, s * 0.78);
      ctx.bezierCurveTo(-s * 1.15, s * 0.1, -s * 1.0, -s * 0.85, 0, -s * 0.28);
      ctx.bezierCurveTo(s * 1.0, -s * 0.85, s * 1.15, s * 0.1, 0, s * 0.78);
      ctx.stroke();
      break;
    case 'mic':
      roundRectPath(ctx, -s * 0.34, -s * 0.9, s * 0.68, s * 1.1, s * 0.34);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -s * 0.1, s * 0.66, 0, Math.PI);
      ctx.moveTo(0, s * 0.56);
      ctx.lineTo(0, s * 0.95);
      ctx.moveTo(-s * 0.35, s * 0.95);
      ctx.lineTo(s * 0.35, s * 0.95);
      ctx.stroke();
      break;
    case 'arrow':
      ctx.beginPath();
      ctx.moveTo(-s * 0.8, 0);
      ctx.lineTo(s * 0.8, 0);
      ctx.moveTo(s * 0.25, -s * 0.55);
      ctx.lineTo(s * 0.8, 0);
      ctx.lineTo(s * 0.25, s * 0.55);
      ctx.stroke();
      break;
    default:
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const ang = (i * Math.PI) / 4;
        const r = i % 2 === 0 ? s : s * 0.38;
        const x = Math.cos(ang) * r;
        const y = Math.sin(ang) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
      break;
  }
  ctx.restore();
}

/**
 * Codex / Studio-grade Aurora Mesh + Dot-Matrix + Ambient Voice-Reactive Glow background.
 */
function drawDynamicBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  palette: ColorPalette,
  timeMs: number,
  style: ResolvedStyle,
  voiceEnergy: number
) {
  const dark = isDarkHex(palette.bg);
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, w, h);

  // Orb 1: Primary accent aurora drift (pulses gently with spoken voice)
  const orb1X = w * (0.28 + 0.16 * Math.sin(timeMs * 0.00045));
  const orb1Y = h * (0.26 + 0.08 * Math.cos(timeMs * 0.00038));
  const orb1R = w * (0.68 + voiceEnergy * 0.12);
  const g1 = ctx.createRadialGradient(orb1X, orb1Y, 0, orb1X, orb1Y, orb1R);
  g1.addColorStop(0, hexToRgba(palette.accent, (dark ? 0.34 : 0.17) + voiceEnergy * 0.08));
  g1.addColorStop(0.55, hexToRgba(palette.bgAccent, dark ? 0.16 : 0.08));
  g1.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, w, h);

  // Orb 2: Secondary accent counter-drift
  const orb2X = w * (0.76 - 0.14 * Math.cos(timeMs * 0.00036));
  const orb2Y = h * (0.62 + 0.1 * Math.sin(timeMs * 0.00041));
  const orb2R = w * (0.62 + voiceEnergy * 0.09);
  const g2 = ctx.createRadialGradient(orb2X, orb2Y, 0, orb2X, orb2Y, orb2R);
  g2.addColorStop(0, hexToRgba(palette.accentSecondary, (dark ? 0.28 : 0.14) + voiceEnergy * 0.06));
  g2.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, w, h);

  // Architectural dot-matrix grid for crisp agency motion feel
  const dotSpacing = Math.round(w / (style === 'infographic' ? 14 : 11));
  const dotRadius = Math.max(1, w * 0.0022);
  ctx.fillStyle = dark ? 'rgba(255,255,255,0.085)' : hexToRgba(palette.ink, 0.075);
  for (let x = Math.round(dotSpacing / 2); x < w; x += dotSpacing) {
    for (let y = Math.round(dotSpacing / 2); y < h; y += dotSpacing) {
      ctx.beginPath();
      ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Sweeping diagonal light beam
  ctx.save();
  const beamX = ((timeMs * 0.03) % (w * 1.9)) - w * 0.45;
  const beamGrad = ctx.createLinearGradient(beamX, 0, beamX + w * 0.35, h * 0.85);
  beamGrad.addColorStop(0, 'rgba(255,255,255,0)');
  beamGrad.addColorStop(0.5, dark ? 'rgba(255,255,255,0.045)' : 'rgba(255,255,255,0.28)');
  beamGrad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = beamGrad;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  // Concentric orbiting arc rings
  ctx.save();
  const arcCx = w * 0.5;
  const arcCy = h * 0.38;
  const rBase = w * 0.42 + voiceEnergy * w * 0.025;
  ctx.strokeStyle = hexToRgba(palette.accent, dark ? 0.16 : 0.11);
  ctx.lineWidth = Math.max(1.5, w * 0.0025);
  ctx.beginPath();
  ctx.arc(arcCx, arcCy, rBase, timeMs * 0.00032, timeMs * 0.00032 + Math.PI * 1.15);
  ctx.stroke();

  ctx.strokeStyle = hexToRgba(palette.accentSecondary, dark ? 0.14 : 0.09);
  ctx.beginPath();
  ctx.arc(arcCx, arcCy, rBase * 1.16, -timeMs * 0.00024, -timeMs * 0.00024 + Math.PI * 0.85);
  ctx.stroke();
  ctx.restore();

  // Soft depth vignette around edges
  const vig = ctx.createRadialGradient(w / 2, h * 0.46, w * 0.25, w / 2, h / 2, h * 0.72);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, dark ? 'rgba(0,0,0,0.44)' : hexToRgba(palette.ink, 0.08));
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);
}

/**
 * Kinetic word-by-word staggered headline renderer with:
 * - Guaranteed zero overflow (fitTextToBox)
 * - Spring rise choreography synced to localT
 * - Glowing accent highlight pill/underline on `emphasisWord`
 */
function drawKineticHeadline(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  centerY: number,
  maxWidth: number,
  startSize: number,
  minSize: number,
  palette: ColorPalette,
  localT: number,
  font: string,
  maxLines = 3,
  emphasisWord?: string,
  voiceEnergy = 0
) {
  const { fontSize, lines, lineH } = fitTextToBox(ctx, text, maxWidth, startSize, minSize, 800, font, maxLines);
  const startY = centerY - ((lines.length - 1) * lineH) / 2;
  const cleanEmph = (emphasisWord || '').toLowerCase().replace(/[.,!?।:;()]/g, '');
  const dark = isDarkHex(palette.bg);

  let globalWordIdx = 0;
  ctx.save();
  ctx.font = `800 ${fontSize}px ${font}`;
  ctx.textBaseline = 'middle';

  lines.forEach((line, lineIdx) => {
    const tokens = line.split(/\s+/).filter(Boolean);
    const spaceW = ctx.measureText(' ').width;
    const lineW = ctx.measureText(line).width;
    let cursorX = cx - lineW / 2;
    const ly = startY + lineIdx * lineH;

    tokens.forEach((tok, ti) => {
      const tw = ctx.measureText(tok).width;
      const delay = globalWordIdx * 0.055;
      const wp = clamp01((localT - delay) / 0.28);
      const springY = (1 - easeOutBack(wp)) * fontSize * 0.42;
      const normTok = tok.toLowerCase().replace(/[.,!?।:;()]/g, '');
      const isEmph = Boolean(cleanEmph && normTok === cleanEmph);

      ctx.save();
      ctx.globalAlpha = easeOutCubic(Math.min(1, wp * 1.4));
      const wordScale = isEmph ? 1 + (0.04 + voiceEnergy * 0.06) * easeOutCubic(wp) : 1;
      const wordCx = cursorX + tw / 2;
      ctx.translate(wordCx, ly + springY);
      ctx.scale(wordScale, wordScale);

      if (isEmph) {
        const pillPadX = fontSize * 0.16;
        const pillPadY = fontSize * 0.1;
        roundRectPath(
          ctx,
          -tw / 2 - pillPadX,
          -fontSize * 0.56 - pillPadY * 0.5,
          tw + pillPadX * 2,
          fontSize * 1.12 + pillPadY,
          fontSize * 0.22
        );
        const pillGrad = ctx.createLinearGradient(-tw / 2, 0, tw / 2, 0);
        pillGrad.addColorStop(0, palette.accent);
        pillGrad.addColorStop(1, palette.accentSecondary);
        ctx.fillStyle = pillGrad;
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
      } else {
        if (dark) {
          ctx.shadowColor = 'rgba(0,0,0,0.45)';
          ctx.shadowBlur = fontSize * 0.25;
        }
        ctx.fillStyle = palette.ink;
      }

      ctx.textAlign = 'center';
      ctx.fillText(tok, 0, 0);
      ctx.restore();

      cursorX += tw + (ti < tokens.length - 1 ? spaceW : 0);
      globalWordIdx++;
    });
  });

  // Animated accent underline bar beneath headline
  const ruleProg = easeOutExpo(Math.min(1, Math.max(0, (localT - 0.18) / 0.42)));
  const ruleW = Math.min(maxWidth * 0.34, wToRule(maxWidth) * ruleProg);
  const ruleY = startY + (lines.length - 1) * lineH + lineH * 0.62;
  const ruleGrad = ctx.createLinearGradient(cx - ruleW / 2, ruleY, cx + ruleW / 2, ruleY);
  ruleGrad.addColorStop(0, palette.accent);
  ruleGrad.addColorStop(1, palette.accentSecondary);
  ctx.fillStyle = ruleGrad;
  roundRectPath(ctx, cx - ruleW / 2, ruleY, ruleW, Math.max(4, fontSize * 0.1), 99);
  ctx.fill();

  ctx.restore();
}

function wToRule(maxWidth: number): number {
  return maxWidth * 0.32;
}

/**
 * Renders the user's uploaded Product Image inside a floating studio glass pedestal card
 * with halo glow, soft drop shadow, gentle Ken Burns float, and voice-reactive scale!
 */
const productBacking=new WeakMap<HTMLImageElement,string>();
function contrastBacking(img:HTMLImageElement){
  const cached=productBacking.get(img);
  if(cached)return cached;
  let color='#fafafd';
  if(typeof document!=='undefined'){
    try{
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=32;
      const sample=canvas.getContext('2d')!;
      sample.drawImage(img,0,0,32,32);
      const data=sample.getImageData(0,0,32,32).data;
      let sum=0,n=0;
      for(let i=0;i<data.length;i+=4)if(data[i+3]>100){
        sum+=data[i]*.2126+data[i+1]*.7152+data[i+2]*.0722;
        n++;
      }
      if(n && sum/n>155)color='#171930';
    }catch{/* Keep neutral backing for unreadable sources. */}
  }
  productBacking.set(img,color);
  return color;
}
function drawProductHeroCard(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  palette: ColorPalette,
  cx: number,
  cy: number,
  maxW: number,
  maxH: number,
  localT: number,
  timeMs: number,
  voiceEnergy: number
) {
  const enter = easeOutBack(Math.min(1, localT / 0.38));
  const floatY = Math.sin(timeMs * 0.0024) * maxH * 0.025;
  const breath = 1 + voiceEnergy * 0.032;

  const iw = img.naturalWidth || img.width || 1;
  const ih = img.naturalHeight || img.height || 1;
  const aspect = Math.max(0.68, Math.min(1.45, iw / ih));

  let cardW = maxW;
  let cardH = cardW / aspect;
  if (cardH > maxH) {
    cardH = maxH;
    cardW = cardH * aspect;
  }
  const pad = Math.max(8, Math.min(cardW, cardH) * 0.045);

  ctx.save();
  ctx.translate(cx, cy + floatY + (1 - easeOutCubic(Math.min(1, localT / 0.3))) * maxH * 0.16);
  ctx.scale((0.8 + 0.2 * enter) * breath, (0.8 + 0.2 * enter) * breath);
  ctx.globalAlpha = easeOutCubic(Math.min(1, localT / 0.22));

  // Voice-reactive radial studio glow behind product card
  const haloR = Math.max(cardW, cardH) * (0.76 + voiceEnergy * 0.16);
  const halo = ctx.createRadialGradient(0, 0, Math.min(cardW, cardH) * 0.15, 0, 0, haloR);
  halo.addColorStop(0, hexToRgba(palette.accent, 0.32 + voiceEnergy * 0.18));
  halo.addColorStop(0.6, hexToRgba(palette.accentSecondary, 0.14));
  halo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, haloR, 0, Math.PI * 2);
  ctx.fill();

  const x = -cardW / 2 - pad;
  const y = -cardH / 2 - pad;
  const totalW = cardW + pad * 2;
  const totalH = cardH + pad * 2;
  const radius = Math.min(36, totalW * 0.09);

  drawGlassCard(ctx, x, y, totalW, totalH, radius, palette, {
    sheenProgress: Math.max(0, Math.min(1, (localT - 0.12) / 0.55)),
    glowColor: palette.accent,
    energy: voiceEnergy,
  });

  ctx.fillStyle=contrastBacking(img);
  roundRectPath(ctx,x+4,y+4,totalW-8,totalH-8,radius);
  ctx.fill();
  drawImageContain(ctx, img, -cardW / 2, -cardH / 2, cardW, cardH);

  // Subtle corner featured sparkle dot
  ctx.fillStyle = palette.accentSecondary;
  ctx.beginPath();
  ctx.arc(totalW / 2 - pad * 0.6, -totalH / 2 + pad * 0.6, Math.max(5, pad * 0.55), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(totalW / 2 - pad * 0.6, -totalH / 2 + pad * 0.6, Math.max(2.5, pad * 0.25), 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawClockScene(
  ctx: CanvasRenderingContext2D,
  scene: SceneItem,
  palette: ColorPalette,
  w: number,
  h: number,
  localT: number,
  font: string,
  has3D: boolean,
  voiceEnergy: number
) {
  const cx = w / 2;
  const safeW = w * (1 - APP_CONFIG.safeMarginX * 2);
  const entry = easeOutCubic(Math.min(1, localT / 0.3));
  const sweep = easeOutQuart(Math.min(1, localT / 0.68));
  const targetVal = scene.value && scene.value > 0 ? scene.value : 10;

  if (!has3D) {
    const cy = h * 0.36;
    const radius = Math.min(w * 0.24, h * 0.155);
    const sweepAngle = (targetVal <= 60 ? targetVal / 60 : 1) * Math.PI * 2 * sweep;
    ctx.save();
    ctx.translate(cx, cy);
    const pulse = 1 + voiceEnergy * 0.035;
    ctx.scale(pulse, pulse);

    // Outer glow ring
    const g = ctx.createRadialGradient(0, 0, radius * 0.7, 0, 0, radius * 1.45);
    g.addColorStop(0, hexToRgba(palette.accent, 0.22 + voiceEnergy * 0.14));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, radius * 1.45, 0, Math.PI * 2);
    ctx.fill();

    // Frosted dial surface
    drawGlassCard(ctx, -radius * 1.12, -radius * 1.12, radius * 2.24, radius * 2.24, radius * 1.12, palette, {
      sheenProgress: localT * 1.2,
      energy: voiceEnergy,
    });

    // 12 crisp dial tick marks
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
      ctx.beginPath();
      ctx.strokeStyle = hexToRgba(palette.ink, i % 3 === 0 ? 0.5 : 0.2);
      ctx.lineWidth = Math.max(2, w * (i % 3 === 0 ? 0.006 : 0.003));
      ctx.moveTo(Math.cos(a) * radius * 0.74, Math.sin(a) * radius * 0.74);
      ctx.lineTo(Math.cos(a) * radius * 0.84, Math.sin(a) * radius * 0.84);
      ctx.stroke();
    }

    // Progress arc
    ctx.beginPath();
    const arcGrad = ctx.createLinearGradient(-radius, -radius, radius, radius);
    arcGrad.addColorStop(0, palette.accent);
    arcGrad.addColorStop(1, palette.accentSecondary);
    ctx.arc(0, 0, radius * 0.94, -Math.PI / 2, -Math.PI / 2 + sweepAngle);
    ctx.strokeStyle = arcGrad;
    ctx.lineWidth = Math.max(8, w * 0.02);
    ctx.lineCap = 'round';
    ctx.stroke();

    // Center value
    ctx.fillStyle = palette.ink;
    drawSafeSingleLine(ctx, String(Math.round(targetVal * sweep)), 0, radius * 0.04, radius * 1.35, radius * 0.62, radius * 0.34, 800, font, 'center');
    if (scene.unit) {
      ctx.fillStyle = palette.accent;
      drawSafeSingleLine(ctx, scene.unit, 0, radius * 0.38, radius * 1.2, radius * 0.24, radius * 0.14, 700, font, 'center');
    }
    ctx.restore();
  }

  if (scene.sublabel) {
    ctx.save();
    ctx.globalAlpha = entry;
    ctx.fillStyle = palette.accentSecondary;
    drawSafeSingleLine(ctx, scene.sublabel.toUpperCase(), cx, has3D ? h * 0.545 : h * 0.58, safeW, w * 0.036, w * 0.024, 700, font);
    ctx.restore();
  }

  drawKineticHeadline(
    ctx,
    scene.value ? `${Math.round(targetVal * sweep)} ${scene.unit || 'min'}` : scene.headline,
    cx,
    has3D ? h * 0.62 : h * 0.645,
    safeW,
    w * 0.11,
    w * 0.055,
    palette,
    localT,
    font,
    2,
    scene.emphasisWord,
    voiceEnergy
  );
}

export function timelineLabels(scene: Pick<SceneItem, 'points' | 'value'>): string[] {
  const labels = scene.points?.filter(label => typeof label === 'string' && label.trim()).slice(0, 7);
  if (labels?.length) return labels;
  const count = Math.min(7, Math.max(3, Math.trunc(scene.value || 5)));
  return Array.from({length: count}, (_, i) => 'D' + (i + 1));
}

function drawTimelineScene(
  ctx: CanvasRenderingContext2D,
  scene: SceneItem,
  palette: ColorPalette,
  w: number,
  h: number,
  localT: number,
  font: string,
  has3D: boolean,
  voiceEnergy: number
) {
  const cx = w / 2;
  const marginX = w * APP_CONFIG.safeMarginX;
  const safeW = w - marginX * 2;
  const labels = timelineLabels(scene);
  const count = labels.length;
  const entry = easeOutCubic(Math.min(1, localT / 0.28));

  if (scene.sublabel) {
    ctx.save();
    ctx.globalAlpha = entry;
    ctx.fillStyle = palette.accentSecondary;
    drawSafeSingleLine(ctx, scene.sublabel.toUpperCase(), cx, has3D ? h * 0.42 : h * 0.21, safeW, w * 0.034, w * 0.022, 700, font);
    ctx.restore();
  }

  drawKineticHeadline(ctx, scene.headline, cx, has3D ? h * 0.48 : h * 0.28, safeW, w * 0.084, w * 0.048, palette, localT, font, 2, scene.emphasisWord, voiceEnergy);

  const cardY = has3D ? h * 0.56 : h * 0.42;
  const cardH = h * 0.16;
  drawGlassCard(ctx, marginX, cardY, safeW, cardH, w * 0.04, palette, {
    sheenProgress: Math.max(0, Math.min(1, (localT - 0.1) / 0.6)),
    energy: voiceEnergy,
  });

  const padX = w * 0.065;
  const trackW = safeW - padX * 2;
  const startX = marginX + padX;
  const markerY = cardY + cardH * 0.42;
  const stepX = count > 1 ? trackW / (count - 1) : 0;

  ctx.save();
  ctx.strokeStyle = hexToRgba(palette.ink, 0.14);
  ctx.lineWidth = Math.max(5, w * 0.011);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(startX, markerY);
  ctx.lineTo(count === 1 ? startX : startX + trackW, markerY);
  ctx.stroke();

  const lineProg = easeOutExpo(Math.min(1, Math.max(0, (localT - 0.08) / 0.68)));
  const spineGrad = ctx.createLinearGradient(startX, markerY, startX + trackW, markerY);
  spineGrad.addColorStop(0, palette.accent);
  spineGrad.addColorStop(1, palette.accentSecondary);
  ctx.strokeStyle = spineGrad;
  ctx.beginPath();
  ctx.moveTo(startX, markerY);
  ctx.lineTo(count === 1 ? startX : startX + trackW * lineProg, markerY);
  ctx.stroke();

  const r = Math.min(w * 0.044, (trackW / count) * 0.36);
  const labelMaxW = count > 1 ? stepX * 0.92 : safeW * 0.7;

  for (let i = 0; i < count; i++) {
    const mx = count > 1 ? startX + i * stepX : cx;
    const threshold = 0.08 + (i / Math.max(1, count - 1)) * 0.62;
    const lit = clamp01((localT - threshold) / 0.18);
    const pop = lit > 0 ? 0.78 + 0.22 * easeOutBack(lit) : 0.78;

    ctx.save();
    ctx.translate(mx, markerY);
    ctx.scale(pop, pop);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = lit > 0.2 ? palette.accent : palette.surface;
    ctx.fill();
    ctx.strokeStyle = lit > 0.2 ? palette.accentSecondary : hexToRgba(palette.ink, 0.2);
    ctx.lineWidth = Math.max(2, w * 0.004);
    ctx.stroke();

    ctx.fillStyle = lit > 0.2 ? '#FFFFFF' : palette.muted;
    ctx.font = `800 ${Math.round(r * 0.88)}px ${font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), 0, 1);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = 0.45 + 0.55 * lit;
    ctx.fillStyle = palette.ink;
    const shortLbl = labels[i];
    drawSafeSingleLine(ctx, shortLbl, mx, markerY + r + cardH * 0.24, Math.max(w * 0.07, labelMaxW), w * 0.028, w * 0.018, 700, font);
    ctx.restore();
  }
  ctx.restore();
}

function drawCounterScene(
  ctx: CanvasRenderingContext2D,
  scene: SceneItem,
  palette: ColorPalette,
  w: number,
  h: number,
  localT: number,
  font: string,
  has3D: boolean,
  voiceEnergy: number
) {
  const cx = w / 2;
  const marginX = w * APP_CONFIG.safeMarginX;
  const safeW = w - marginX * 2;
  const targetVal = scene.value ?? 0;
  const countProg = easeOutExpo(Math.min(1, localT / 0.65));
  const currentVal = Number.isInteger(targetVal)
    ? Math.round(targetVal * countProg)
    : Number((targetVal * countProg).toFixed(1));
  const pop = 0.84 + 0.16 * easeOutBack(Math.min(1, localT / 0.36));

  const cardY = has3D ? h * 0.46 : h * 0.31;
  const cardH = h * 0.24;

  ctx.save();
  ctx.translate(cx, cardY + cardH / 2);
  ctx.scale(pop * (1 + voiceEnergy * 0.03), pop * (1 + voiceEnergy * 0.03));

  drawGlassCard(ctx, -safeW / 2, -cardH / 2, safeW, cardH, w * 0.055, palette, {
    sheenProgress: Math.max(0, Math.min(1, (localT - 0.12) / 0.55)),
    glowColor: palette.accent,
    energy: voiceEnergy,
  });

  if (scene.sublabel) {
    ctx.fillStyle = palette.accentSecondary;
    drawSafeSingleLine(ctx, scene.sublabel.toUpperCase(), 0, -cardH * 0.29, safeW * 0.86, w * 0.034, w * 0.022, 700, font);
  }

  const formattedNum = scene.unit === '₹' ? `₹${currentVal.toLocaleString('en-IN')}` : String(currentVal);
  ctx.textBaseline = 'middle';
  const numGrad = ctx.createLinearGradient(-safeW * 0.25, -cardH * 0.1, safeW * 0.25, cardH * 0.15);
  numGrad.addColorStop(0, palette.ink);
  numGrad.addColorStop(1, palette.accent);
  ctx.fillStyle = numGrad;
  drawSafeSingleLine(ctx, formattedNum, 0, scene.unit && scene.unit !== '₹' ? -cardH * 0.01 : cardH * 0.06, safeW * 0.84, w * 0.175, w * 0.075, 800, font);

  if (scene.unit && scene.unit !== '₹') {
    const unitW = Math.min(safeW * 0.48, Math.max(w * 0.18, scene.unit.length * w * 0.042 + w * 0.06));
    const unitY = cardH * 0.26;
    roundRectPath(ctx, -unitW / 2, unitY - w * 0.028, unitW, w * 0.056, 99);
    ctx.fillStyle = hexToRgba(palette.accent, 0.16);
    ctx.fill();
    ctx.fillStyle = palette.accent;
    drawSafeSingleLine(ctx, scene.unit.toUpperCase(), 0, unitY + 1, unitW * 0.86, w * 0.036, w * 0.02, 800, font);
  }
  ctx.restore();
}

function drawChartBarScene(
  ctx: CanvasRenderingContext2D,
  scene: SceneItem,
  palette: ColorPalette,
  w: number,
  h: number,
  localT: number,
  font: string,
  voiceEnergy: number
) {
  const cx = w / 2;
  const marginX = w * APP_CONFIG.safeMarginX;
  const safeW = w - marginX * 2;
  const bars = scene.bars?.length
    ? scene.bars.slice(0, 6)
    : [
        { label: 'D1', value: 20 },
        { label: 'D3', value: 45 },
        { label: 'D5', value: 70 },
        { label: 'D7', value: 100 },
      ];
  const maxVal = Math.max(1, ...bars.map((b) => b.value));

  drawKineticHeadline(ctx, scene.headline, cx, h * 0.24, safeW, w * 0.076, w * 0.044, palette, localT, font, 2, scene.emphasisWord, voiceEnergy);

  const cardY = h * 0.34;
  const cardH = h * 0.34;
  drawGlassCard(ctx, marginX, cardY, safeW, cardH, w * 0.048, palette, {
    sheenProgress: Math.max(0, Math.min(1, (localT - 0.08) / 0.55)),
    energy: voiceEnergy,
  });

  const padX = w * 0.06;
  const chartInnerW = safeW - padX * 2;
  const chartTop = cardY + cardH * 0.16;
  const chartBottom = cardY + cardH * 0.8;
  const chartH = chartBottom - chartTop;
  const gap = w * 0.032;
  const barW = Math.max(12, (chartInnerW - gap * (bars.length - 1)) / bars.length);

  ctx.save();
  // Subtle horizontal gridlines
  ctx.strokeStyle = hexToRgba(palette.ink, 0.09);
  ctx.lineWidth = Math.max(1, w * 0.002);
  for (let i = 0; i <= 3; i++) {
    const gy = chartTop + (chartH / 3) * i;
    ctx.beginPath();
    ctx.moveTo(marginX + padX, gy);
    ctx.lineTo(marginX + safeW - padX, gy);
    ctx.stroke();
  }

  bars.forEach((b, i) => {
    const p = easeOutExpo(Math.max(0, Math.min(1, (localT - i * 0.075) / 0.52)));
    const bh = Math.max(10, (b.value / maxVal) * chartH * p * (1 + (i === bars.length - 1 ? voiceEnergy * 0.04 : 0)));
    const bx = marginX + padX + i * (barW + gap);
    const by = chartBottom - bh;

    const grad = ctx.createLinearGradient(bx, by, bx, chartBottom);
    if (i === bars.length - 1) {
      grad.addColorStop(0, palette.accentSecondary);
      grad.addColorStop(1, palette.accent);
    } else {
      grad.addColorStop(0, palette.accent);
      grad.addColorStop(1, hexToRgba(palette.accent, 0.45));
    }

    roundRectPath(ctx, bx, by, barW, bh, Math.min(w * 0.022, barW / 2));
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.fillStyle = palette.ink;
    drawSafeSingleLine(ctx, String(Math.round(b.value * p)), bx + barW / 2, by - w * 0.022, barW * 1.15, w * 0.032, w * 0.018, 800, font);
    ctx.fillStyle = palette.muted;
    drawSafeSingleLine(ctx, b.label, bx + barW / 2, chartBottom + cardH * 0.1, barW * 1.15, w * 0.03, w * 0.018, 700, font);
  });
  ctx.restore();
}

function drawComparisonScene(
  ctx: CanvasRenderingContext2D,
  scene: SceneItem,
  palette: ColorPalette,
  w: number,
  h: number,
  localT: number,
  font: string,
  voiceEnergy: number
) {
  const cx = w / 2;
  const marginX = w * APP_CONFIG.safeMarginX;
  const safeW = w - marginX * 2;
  drawKineticHeadline(ctx, scene.headline, cx, h * 0.24, safeW, w * 0.076, w * 0.044, palette, localT, font, 2, scene.emphasisWord, voiceEnergy);

  const left = scene.compareLeft || { label: 'Before', value: '—', ratio: 0.32 };
  const right = scene.compareRight || { label: 'After', value: '—', ratio: 0.88 };
  const cardH = h * 0.13;
  const startY = h * 0.36;
  const gapY = h * 0.045;

  [
    { item: left, color: palette.muted, y: startY, isWinner: false },
    { item: right, color: palette.accent, y: startY + cardH + gapY, isWinner: true },
  ].forEach(({ item, color, y, isWinner }, idx) => {
    const p = easeOutExpo(Math.min(1, Math.max(0, (localT - idx * 0.14) / 0.5)));
    drawGlassCard(ctx, marginX, y, safeW, cardH, w * 0.04, palette, {
      sheenProgress: isWinner ? Math.max(0, Math.min(1, (localT - 0.22) / 0.5)) : undefined,
      glowColor: isWinner ? palette.accent : undefined,
      energy: isWinner ? voiceEnergy : 0,
    });

    const pad = w * 0.048;
    const innerW = safeW - pad * 2;
    ctx.fillStyle = palette.ink;
    drawSafeSingleLine(ctx, item.label, marginX + pad, y + cardH * 0.32, innerW * 0.62, w * 0.04, w * 0.024, 700, font, 'left');
    ctx.fillStyle = isWinner ? palette.accentSecondary : palette.muted;
    drawSafeSingleLine(ctx, item.value, marginX + safeW - pad, y + cardH * 0.32, innerW * 0.36, w * 0.042, w * 0.024, 800, font, 'right');

    const barY = y + cardH * 0.56;
    const barH = Math.max(12, cardH * 0.22);
    roundRectPath(ctx, marginX + pad, barY, innerW, barH, 99);
    ctx.fillStyle = hexToRgba(palette.ink, 0.1);
    ctx.fill();

    const fillW = Math.max(barH, innerW * clamp01(item.ratio) * p);
    roundRectPath(ctx, marginX + pad, barY, fillW, barH, 99);
    if (isWinner) {
      const grad = ctx.createLinearGradient(marginX + pad, barY, marginX + pad + fillW, barY);
      grad.addColorStop(0, palette.accent);
      grad.addColorStop(1, palette.accentSecondary);
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = color;
    }
    ctx.fill();
  });

  // Floating VS badge centered cleanly between the two cards
  const vsY = startY + cardH + gapY / 2;
  const vsR = w * 0.046;
  ctx.save();
  ctx.translate(cx, vsY);
  const vsPop = easeOutBack(Math.min(1, Math.max(0, (localT - 0.1) / 0.35)));
  ctx.scale(vsPop, vsPop);
  ctx.beginPath();
  ctx.arc(0, 0, vsR, 0, Math.PI * 2);
  ctx.fillStyle = palette.accent;
  ctx.fill();
  ctx.strokeStyle = palette.bg;
  ctx.lineWidth = Math.max(3, w * 0.006);
  ctx.stroke();
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 ${Math.round(vsR * 0.68)}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('VS', 0, 1);
  ctx.restore();
}

function drawConnectedPointsScene(
  ctx: CanvasRenderingContext2D,
  scene: SceneItem,
  palette: ColorPalette,
  w: number,
  h: number,
  localT: number,
  font: string,
  voiceEnergy: number
) {
  const cx = w / 2;
  const marginX = w * APP_CONFIG.safeMarginX;
  const safeW = w - marginX * 2;
  const points = scene.points?.length ? scene.points.slice(0, 4) : [scene.headline];
  const hasHeader = points.length <= 3 && scene.headline && scene.headline !== points[0];
  if (hasHeader) {
    drawKineticHeadline(ctx, scene.headline, cx, h * 0.22, safeW, w * 0.072, w * 0.042, palette, localT, font, 2, scene.emphasisWord, voiceEnergy);
  }

  const startY = hasHeader ? h * 0.35 : h * 0.3;
  const spacing = h * (points.length >= 4 ? 0.095 : 0.105);
  const cardH = h * 0.076;
  const nodeR = w * 0.032;
  const nodeX = marginX + w * 0.068;

  if (points.length > 1) {
    const spineProg = easeOutExpo(Math.min(1, localT / 0.65));
    ctx.save();
    const grad = ctx.createLinearGradient(nodeX, startY, nodeX, startY + spacing * (points.length - 1));
    grad.addColorStop(0, palette.accent);
    grad.addColorStop(1, palette.accentSecondary);
    ctx.strokeStyle = grad;
    ctx.lineWidth = Math.max(3, w * 0.008);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(nodeX, startY);
    ctx.lineTo(nodeX, startY + spacing * (points.length - 1) * spineProg);
    ctx.stroke();
    ctx.restore();
  }

  points.forEach((pt, i) => {
    const reveal = easeOutBack(Math.min(1, Math.max(0, (localT - i * 0.12) / 0.3)));
    const alpha = easeOutCubic(Math.min(1, Math.max(0, (localT - i * 0.12) / 0.22)));
    const py = startY + i * spacing;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate((1 - reveal) * w * 0.04, 0);

    drawGlassCard(ctx, marginX, py - cardH / 2, safeW, cardH, w * 0.034, palette, {
      sheenProgress: Math.max(0, Math.min(1, (localT - i * 0.12) / 0.45)),
      energy: voiceEnergy * 0.4,
    });

    ctx.beginPath();
    ctx.arc(nodeX, py, nodeR, 0, Math.PI * 2);
    ctx.fillStyle = i === points.length - 1 ? palette.accentSecondary : palette.accent;
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${Math.round(nodeR * 1.02)}px ${font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), nodeX, py + 1);

    const tx = nodeX + nodeR * 1.75;
    const textMaxW = marginX + safeW - tx - w * 0.04;
    ctx.fillStyle = palette.ink;
    ctx.textBaseline = 'middle';
    drawSafeSingleLine(ctx, pt, tx, py + 1, textMaxW, w * 0.042, w * 0.024, 700, font, 'left');
    ctx.restore();
  });
}

function drawKineticOrOrbitScene(
  ctx: CanvasRenderingContext2D,
  scene: SceneItem,
  palette: ColorPalette,
  w: number,
  h: number,
  localT: number,
  font: string,
  has3D: boolean,
  voiceEnergy: number
) {
  const cx = w / 2;
  const safeW = w * (1 - APP_CONFIG.safeMarginX * 2);
  const centerY = has3D ? h * 0.565 : h * 0.45;

  if (scene.sublabel) {
    ctx.save();
    const ep = easeOutCubic(Math.min(1, localT / 0.25));
    ctx.globalAlpha = ep;
    const pillText = scene.sublabel.toUpperCase();
    ctx.font = `700 ${Math.round(w * 0.032)}px ${font}`;
    const pillW = Math.min(safeW * 0.85, ctx.measureText(pillText).width + w * 0.075);
    const pillH = Math.max(24, w * 0.064);
    const pillY = centerY - h * 0.135;
    roundRectPath(ctx, cx - pillW / 2, pillY - pillH / 2, pillW, pillH, 99);
    ctx.fillStyle = hexToRgba(palette.accent, 0.14);
    ctx.fill();
    ctx.strokeStyle = hexToRgba(palette.accent, 0.36);
    ctx.lineWidth = Math.max(1, w * 0.0025);
    ctx.stroke();
    ctx.fillStyle = palette.accent;
    ctx.textBaseline = 'middle';
    drawSafeSingleLine(ctx, pillText, cx, pillY + 1, pillW * 0.86, w * 0.032, w * 0.02, 700, font);
    ctx.restore();
  }

  drawKineticHeadline(ctx, scene.headline, cx, centerY, safeW, w * 0.092, w * 0.048, palette, localT, font, 3, scene.emphasisWord, voiceEnergy);
}

function drawIconRevealScene(
  ctx: CanvasRenderingContext2D,
  scene: SceneItem,
  palette: ColorPalette,
  w: number,
  h: number,
  localT: number,
  font: string,
  has3D: boolean,
  voiceEnergy: number
) {
  const cx = w / 2;
  if (!has3D) {
    const iy = h * 0.31;
    const box = Math.min(w * 0.25, h * 0.15);
    ctx.save();
    const g = ctx.createRadialGradient(cx, iy, box * 0.1, cx, iy, box * (0.95 + voiceEnergy * 0.15));
    g.addColorStop(0, hexToRgba(palette.accent, 0.28 + voiceEnergy * 0.12));
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(cx, iy, box * (0.95 + voiceEnergy * 0.15), 0, Math.PI * 2);
    ctx.fill();
    drawGlassCard(ctx, cx - box * 0.65, iy - box * 0.65, box * 1.3, box * 1.3, box * 0.36, palette, {
      sheenProgress: Math.max(0, Math.min(1, localT / 0.55)),
      glowColor: palette.accent,
      energy: voiceEnergy,
    });
    ctx.restore();
    drawVectorIcon(ctx, scene.visual === 'none' ? 'spark' : scene.visual, cx, iy, box * 0.9, palette.accent, Math.min(1, localT / 0.45));
  }
  drawKineticOrOrbitScene(ctx, scene, palette, w, h, localT, font, has3D, voiceEnergy);
}

function drawClosingScene(
  ctx: CanvasRenderingContext2D,
  scene: SceneItem,
  palette: ColorPalette,
  w: number,
  h: number,
  localT: number,
  font: string,
  has3D: boolean,
  voiceEnergy: number,
  logoImage?: HTMLImageElement | null,
  brandName?: string
) {
  const cx = w / 2;
  const safeW = w * (1 - APP_CONFIG.safeMarginX * 2);
  const badgeY = h * 0.335;
  const pop = easeOutBack(Math.min(1, localT / 0.4));

  if (logoImage && (scene.showLogoHero !== false)) {
    const logoMaxW = w * 0.48;
    const logoMaxH = h * 0.12;
    ctx.save();
    ctx.translate(cx, badgeY);
    ctx.scale((0.8 + 0.2 * pop) * (1 + voiceEnergy * 0.03), (0.8 + 0.2 * pop) * (1 + voiceEnergy * 0.03));

    const halo = ctx.createRadialGradient(0, 0, logoMaxH * 0.2, 0, 0, logoMaxW * 0.72);
    halo.addColorStop(0, hexToRgba(palette.accent, 0.34 + voiceEnergy * 0.14));
    halo.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, 0, logoMaxW * 0.72, 0, Math.PI * 2);
    ctx.fill();

    drawGlassCard(ctx, -logoMaxW * 0.56, -logoMaxH * 0.62, logoMaxW * 1.12, logoMaxH * 1.24, w * 0.055, palette, {
      sheenProgress: Math.max(0, Math.min(1, (localT - 0.15) / 0.55)),
      glowColor: palette.accent,
      energy: voiceEnergy,
    });
    ctx.fillStyle = '#f8f8ff';
    roundRectPath(ctx, -logoMaxW * .52, -logoMaxH * .51, logoMaxW * 1.04, logoMaxH * 1.02, w * .03);
    ctx.fill();
    ctx.shadowColor = '#12192d';
    ctx.shadowBlur = w * .009;
    drawImageContain(ctx, logoImage, -logoMaxW * 0.46, -logoMaxH * 0.46, logoMaxW * 0.92, logoMaxH * 0.92);
    ctx.restore();
  } else {
    const badgeR = w * 0.075;
    ctx.save();
    ctx.translate(cx, badgeY);
    ctx.scale(0.8 + 0.2 * pop, 0.8 + 0.2 * pop);
    const badgeGrad = ctx.createLinearGradient(-badgeR, -badgeR, badgeR, badgeR);
    badgeGrad.addColorStop(0, palette.accent);
    badgeGrad.addColorStop(1, palette.accentSecondary);
    ctx.beginPath();
    ctx.arc(0, 0, badgeR, 0, Math.PI * 2);
    ctx.fillStyle = badgeGrad;
    ctx.fill();
    ctx.restore();
    drawVectorIcon(ctx, scene.visual === 'none' ? 'check' : scene.visual, cx, badgeY, badgeR * 1.15, '#FFFFFF', Math.min(1, localT / 0.45));
  }

  drawKineticHeadline(ctx, scene.headline, cx, badgeY + h * 0.15, safeW, w * 0.088, w * 0.048, palette, localT, font, 2, scene.emphasisWord, voiceEnergy);

  const sub = scene.sublabel;
  if (sub) {
    ctx.save();
    ctx.globalAlpha = easeOutCubic(Math.min(1, Math.max(0, (localT - 0.18) / 0.3)));
    ctx.fillStyle = palette.muted;
    drawSafeSingleLine(ctx, sub, cx, badgeY + h * 0.245, safeW, w * 0.038, w * 0.024, 600, font);
    ctx.restore();
  }
}

/**
 * Draws a sleek persistent brand logo watermark badge inside the top-left safe zone.
 */
export function drawBrandOverlay(
  ctx: CanvasRenderingContext2D, palette: ColorPalette, w: number, h: number,
  logo?: HTMLImageElement | null, name?: string, product?: HTMLImageElement | null
) {
  if (logo) drawCornerBrandBadge(ctx, logo, palette, w, h);
  ctx.save();
  if (name?.trim()) {
    const x = w * (APP_CONFIG.safeMarginX + (logo ? .28 : 0));
    ctx.font = 'bold ' + w * .032 + 'px "Noto Sans Devanagari", sans-serif';
    const width = Math.min(w * (logo ? .39 : .60), ctx.measureText(name.trim()).width + .04*w);
    ctx.fillStyle = 'rgba(12,16,32,.9)';
    roundRectPath(ctx,x,h*.074,width,h*.04,h*.012);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'white';
    ctx.fillText(name.trim(), x+width/2,h*.094,width-.034*w);
  }
  if (product) {
    const side = w*.23, x = w*(1-APP_CONFIG.safeMarginX)-side, y = h*.19;
    ctx.fillStyle = 'rgba(255,255,255,.96)';
    roundRectPath(ctx,x,y,side,side,w*.025);
    ctx.fill();
    drawImageContain(ctx,product,x+side*.06,y+side*.06,side*.88,side*.88);
  }
  ctx.restore();
}

function drawCornerBrandBadge(
  ctx: CanvasRenderingContext2D,
  logoImage: HTMLImageElement,
  palette: ColorPalette,
  w: number,
  h: number
) {
  const marginX = w * APP_CONFIG.safeMarginX;
  const topY = h * 0.068;
  const maxW = w * 0.22;
  const maxH = h * 0.042;
  const padX = w * 0.022;
  const padY = h * 0.008;

  const iw = logoImage.naturalWidth || logoImage.width || 1;
  const ih = logoImage.naturalHeight || logoImage.height || 1;
  const scale = Math.min(maxW / iw, maxH / ih);
  const drawW = iw * scale;
  const drawH = ih * scale;

  ctx.save();
  drawGlassCard(ctx, marginX, topY, drawW + padX * 2, drawH + padY * 2, Math.min(99, (drawH + padY * 2) * 0.36), palette, { alpha: 0.92 });
  ctx.fillStyle = '#f8f8ff';
  roundRectPath(ctx, marginX, topY, drawW + padX*2, drawH + padY*2, padY*2);
  ctx.fill();
  ctx.shadowColor = '#12192d';
  ctx.shadowBlur = w * .006;
  ctx.drawImage(logoImage, marginX + padX, topY + padY, drawW, drawH);
  ctx.restore();
}

/**
 * Draws minimal voice-reactive equalizer micro-bars beside the top-right progress zone.
 */
function drawVoiceEqualizer(
  ctx: CanvasRenderingContext2D,
  palette: ColorPalette,
  w: number,
  h: number,
  timeMs: number,
  voiceEnergy: number
) {
  const rightX = w * (1 - APP_CONFIG.safeMarginX);
  const cy = h * 0.09;
  const barW = Math.max(3, w * 0.0075);
  const gap = barW * 1.1;
  const maxH = Math.max(14, h * 0.026);
  const barCount = 4;

  ctx.save();
  for (let i = 0; i < barCount; i++) {
    const phase = Math.sin(timeMs * 0.014 + i * 1.35) * 0.5 + 0.5;
    const amp = 0.2 + voiceEnergy * (0.45 + 0.55 * phase);
    const bh = Math.max(barW * 1.2, maxH * Math.min(1, amp));
    const bx = rightX - (barCount - i) * (barW + gap) + gap;
    ctx.fillStyle = i % 2 === 0 ? palette.accent : palette.accentSecondary;
    roundRectPath(ctx, bx, cy - bh / 2, barW, bh, 99);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Draws synced high-retention creator captions with guaranteed zero-overflow sizing
 * and active-word spring pill highlighting (works both with Whisper word timestamps AND translated captions!).
 */
function drawHighlightedCaption(
  ctx: CanvasRenderingContext2D,
  cue: { startMs: number; endMs: number; text: string },
  activeWords: WordTimestamp[] | undefined,
  timeMs: number,
  palette: ColorPalette,
  w: number,
  h: number,
  font: string,
  voiceEnergy: number
) {
  const safeW = w * (1 - APP_CONFIG.safeMarginX * 2);
  const { fontSize, lines, lineH } = fitTextToBox(ctx, cue.text, safeW - w * 0.08, w * 0.044, w * 0.026, 800, font, 2);
  if (!lines.length) return;

  ctx.save();
  ctx.font = `800 ${fontSize}px ${font}`;
  const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width));
  const padX = w * 0.048;
  const padY = h * 0.014;
  const boxW = Math.min(safeW, maxLineW + padX * 2);
  const boxH = lines.length * lineH + padY * 1.9;
  const boxBottom = h * (1 - APP_CONFIG.safeMarginBottom - 0.01);
  const boxX = (w - boxW) / 2;
  const boxY = boxBottom - boxH;
  const dark = isDarkHex(palette.bg);

  // Subtle cue pop-in synced to vocal entrance
  const cueProg = easeOutBack(clamp01((timeMs - cue.startMs) / 180));
  ctx.translate(w / 2, boxY + boxH / 2);
  const scale = (0.94 + 0.06 * cueProg) * (1 + voiceEnergy * 0.018);
  ctx.scale(scale, scale);
  ctx.translate(-w / 2, -(boxY + boxH / 2));

  // Frosted high-contrast capsule
  ctx.shadowColor = dark ? 'rgba(0,0,0,0.45)' : 'rgba(20,22,42,0.2)';
  ctx.shadowBlur = w * 0.045;
  ctx.shadowOffsetY = h * 0.008;
  roundRectPath(ctx, boxX, boxY, boxW, boxH, Math.min(w * 0.036, boxH * 0.36));
  ctx.fillStyle = dark ? 'rgba(250, 249, 246, 0.96)' : 'rgba(18, 20, 32, 0.93)';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.65)' : hexToRgba(palette.accent, 0.38);
  ctx.lineWidth = Math.max(1.2, w * 0.0026);
  ctx.stroke();

  // Active word index (exact Whisper timestamps when available, else smooth proportional step)
  const timed = activeWords?.filter(w => w.startMs >= cue.startMs && w.startMs < cue.endMs);
  const exactIndex = timed?.findIndex(w => timeMs >= w.startMs && timeMs < w.endMs) ?? -1;
  const flatTokens = lines.flatMap((l) => l.split(/\s+/).filter(Boolean));
  const cueFrac = clamp01((timeMs - cue.startMs) / Math.max(120, cue.endMs - cue.startMs));
  const estimatedActiveIdx = Math.min(flatTokens.length - 1, Math.floor(cueFrac * flatTokens.length));

  const defaultTextColor = dark ? '#121420' : '#FAF9F6';
  ctx.textBaseline = 'middle';
  let runningWordIdx = 0;

  lines.forEach((line, i) => {
    const tokens = line.split(/\s+/).filter(Boolean);
    const spaceW = ctx.measureText(' ').width;
    const totalW = ctx.measureText(line).width;
    let cursorX = w / 2 - totalW / 2;
    const centerY = boxY + padY * 0.95 + (i + 0.5) * lineH;

    ctx.textAlign = 'left';
    tokens.forEach((tok, ti) => {
      const tw = ctx.measureText(tok).width;
      const isActive = runningWordIdx === (timed?.length === flatTokens.length ? exactIndex : estimatedActiveIdx);

      if (isActive) {
        const pillPadX = w * 0.011;
        roundRectPath(
          ctx,
          cursorX - pillPadX,
          centerY - fontSize * 0.62,
          tw + pillPadX * 2,
          fontSize * 1.24,
          Math.max(6, fontSize * 0.24)
        );
        ctx.fillStyle = '#3723bd';
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
      } else {
        ctx.fillStyle = defaultTextColor;
      }
      ctx.fillText(tok, cursorX, centerY);
      cursorX += tw + (ti < tokens.length - 1 ? spaceW : 0);
      runningWordIdx++;
    });
  });

  ctx.restore();
}

/**
 * Shared deterministic Codex-tier frame renderer combining:
 * Aurora Mesh Background -> Three.js 3D Hero & Particles -> Glassmorphic / Product / Kinetic Scene -> Brand Badge & Live Equalizer -> Zero-Overflow Word-Highlighted Captions.
 */
// Reuse the expensive soft-focus layer across nearby frames. Foreground
// text, illustrations and captions still paint at the full output resolution.
const softLayers=new WeakMap<CanvasRenderingContext2D,{key:string;canvas:HTMLCanvasElement}>();
export function renderFrame(
  ctx: CanvasRenderingContext2D,
  plan: ScenePlan,
  rawTimeMs: number,
  opts: RenderOptions
): void {
  const { width: w, height: h, showCaptions = true, threeCanvas, logoImage, productImage } = opts;
  const voiceEnergy = clamp01(opts.voiceEnergy ?? 0);
  const font =
    opts.fontFamily ||
    (plan.typography==='editorial'?'Georgia, "Noto Serif Devanagari", serif':plan.typography === 'mono_data'
      ? '"JetBrains Mono", "Noto Sans Devanagari", monospace'
      : '"Plus Jakarta Sans", "Noto Sans Devanagari", system-ui, sans-serif');

  const base = plan.palette || STYLE_PALETTES[plan.style] || STYLE_PALETTES.clean;
  const hasAiBeats = plan.scenes.some((s) => Boolean(s.beats?.length));
  if(plan.blueprint && !hasAiBeats){
    const words=plan.words?.length?plan.words:plan.captions.flatMap(cap=>{
      const tokens=cap.text.split(/\s+/),step=(cap.endMs-cap.startMs)/tokens.length;
      return tokens.map((word,i)=>({word,startMs:cap.startMs+i*step,endMs:cap.startMs+(i+1)*step}));
    });
    ctx.save();ctx.scale(w/540,h/960);
    paintStyle(ctx,plan.blueprint,rawTimeMs,plan.durationMs,words,plan.motionWords?.length?plan.motionWords:words,plan.creative?.seed??0,voiceEnergy,showCaptions,productImage,logoImage);
    ctx.restore();drawBrandOverlay(ctx,base,w,h,logoImage,opts.brandName||plan.brandName);
    return;
  }
  const cut=sceneIndex(plan,Math.max(0,rawTimeMs));
  const seed=plan.creative?.seed??0;
  const layout=(seed+cut*5+Math.floor(cut/3))%4;
  const paper=plan.scenes[cut]?.beats && (cut+seed)%5===2 && isDarkHex(base.bg);
  const palette = (plan.creative?.topic==='cinema'||(plan.creative?.topic==='product'&&productImage))?{...base,bg:'#10142f',ink:'#ffffff',accent:'#4537af',accentSecondary:'#ffce84'}:paper ? {...base,bg:'#f6f4ff',surface:'#ffffff',bgAccent:'#dee6ff',ink:'#11132b',accent:'#5231ec',muted:'#323459'} : {...base,ink:isDarkHex(base.bg)?'#fffcfa':'#11132b'};
  const rule=plan.direction;
  const ref=references[seed%references.length];
  const tint=rule?.bg??(paper?ref[1]:ref[0]);
  if(plan.scenes[cut]?.beats && (rule?.bg||isDarkHex(tint)===isDarkHex(palette.bg))){
    palette.bg=tint;palette.bgAccent=tint;palette.ink=isDarkHex(tint)?'#ffffff':'#10142a';
  }
  if(rule?.accent)palette.accentSecondary=rule.accent;
  const timeMs = Math.max(0, Math.min(plan.durationMs, rawTimeMs));

  ctx.save();
  if(plan.scenes[cut]?.beats && typeof document!=='undefined'){
    const key=[palette.bg,palette.accent,palette.accentSecondary,plan.style,Math.floor(timeMs/200)].join(':');
    const prev=softLayers.get(ctx);
    const canvas=prev?.canvas??document.createElement('canvas');
    if(prev?.key!==key){
      canvas.width=270;canvas.height=480;
      drawDynamicBackground(canvas.getContext('2d')!,270,480,palette,Math.floor(timeMs/200)*200,plan.style,.18);
      softLayers.set(ctx,{key,canvas});
    }
    ctx.drawImage(canvas,0,0,w,h);
  }else drawDynamicBackground(ctx, w, h, palette, timeMs, plan.style, voiceEnergy);

  const activeIdx = sceneIndex(plan, timeMs);
  const scene = plan.scenes[activeIdx] || plan.scenes[plan.scenes.length - 1];
  const sceneSpan = Math.max(100, scene.endMs - scene.startMs);
  const localT = clamp01((timeMs - scene.startMs) / sceneSpan);

  // Determine whether this scene showcases the user's Product Image hero card
  const showingProductCard = Boolean(
    productImage &&
      scene.kind !== 'closing' &&
      scene.kind !== 'chart_bar' &&
      scene.kind !== 'comparison' &&
      scene.kind !== 'connected_points' &&
      (scene.showProduct || (scene.focusMs==null && activeIdx === 0 && plan.showProductImage))
  );

  const cue = cueAt(plan, scene.startMs, timeMs);
  const useIllustration = !showingProductCard &&
    ['kinetic', 'orbit_3d', 'icon_reveal'].includes(scene.kind);
  const hasIllustration = useIllustration && motionCues(plan).some(c => c.motif && c.ms >= scene.startMs && c.ms < scene.endMs);
  const phrase=plan.captions.find((c,i)=>timeMs>=c.startMs && timeMs<(plan.captions[i+1]?.startMs??plan.durationMs+1));
  const phraseBeat=phrase?scene.beats?.find(b=>b.ms>=phrase.startMs && b.ms<phrase.endMs):undefined;
  const beat=scene.beats?.find(b=>b.ms===cue?.ms)??phraseBeat;
  const topic=plan.creative?.topic;
  // Only cinema reels use the fullscreen poster loop. Product videos showcase the product photo
  // on showingProductCard scenes while problem/action/benefit phrases play full motion graphics!
  const poster=topic==='cinema';
  if(poster){
    const age=timeMs-(phrase?.startMs??scene.startMs);
    
    const line=phrase?.text??'';
    
    const label=line;
    ctx.save();
    ctx.scale(w/540,h/960);
    const product: HTMLImageElement | null | undefined = null;
    const seconds=timeMs*.001;
    const reveal=easeOutCubic(clamp01(age/420));
    const beatNo=phrase?plan.captions.indexOf(phrase):activeIdx;
    const phase=(beatNo+seed)%3;
    const color=rule?.accent??(product?'#ffd39c':'#7fffe1');
    const sky=ctx.createLinearGradient(0,0,470,960);
    sky.addColorStop(0,rule?.bg&&isDarkHex(rule.bg)?rule.bg:product?'#130812':'#0b0d29');
    sky.addColorStop(.54,product?'#6e182e':'#63397e');
    sky.addColorStop(1,'#070913');
    ctx.fillStyle=sky;ctx.fillRect(0,0,540,960);
    if(product){
      const cx=270+Math.sin(seconds*.9)*40;
      const glow=ctx.createRadialGradient(cx,380,15,cx,380,356);
      glow.addColorStop(0,'#ffc47d');glow.addColorStop(.52,'#a34239');glow.addColorStop(1,'#42082200');
      ctx.fillStyle=glow;ctx.fillRect(0,0,540,800);
      for(let i=0;i<18;i++){
        ctx.beginPath();ctx.moveTo(-60,510+i*6);
        ctx.bezierCurveTo(190,820+Math.sin(seconds)*68,380,70+i*8,640,150+i*14);
        ctx.strokeStyle=hexToRgba(color,.11);ctx.lineWidth=1;ctx.stroke();
      }
      for(let j=0;j<48;j++){
        const x=(j*101+seconds*9)%550,y=820-(j*71+seconds*(15+j%8))%820;
        ctx.fillStyle=hexToRgba(color,.45+.32*Math.sin(j+seconds*2));ctx.beginPath();ctx.arc(x,y,1+j%4*.55,0,Math.PI*2);ctx.fill();
      }
      const large=phase===2;
      const size=(phase===1?298:large?430:350)+8*Math.sin(seconds*1.5)+15*reveal;
      const cy=phase===1?452:large?335:342;
      if(phase===1){
        for(let j=0;j<11;j++){
          ctx.save();ctx.translate(270,cy);ctx.rotate(j*.571+seconds*.17);
          const gold=ctx.createLinearGradient(0,0,0,-235);
          gold.addColorStop(0,'#580827');gold.addColorStop(.7,'#d45156');gold.addColorStop(1,'#ffbf76');
          ctx.beginPath();ctx.ellipse(0,-145,50,93,0,0,Math.PI*2);ctx.fillStyle=gold;ctx.fill();ctx.restore();
        }
      }
      ctx.save();ctx.translate(270,cy+8*Math.sin(seconds*2));
      ctx.rotate(.032*Math.sin(seconds*1.6));
      ctx.fillStyle=color;ctx.shadowColor='#17030c';ctx.shadowBlur=32;ctx.shadowOffsetY=21;
      roundRectPath(ctx,-size/2-2,-size/2-2,size+4,size+4,25);ctx.fill();
      ctx.shadowBlur=0;ctx.shadowOffsetY=0;
      roundRectPath(ctx,-size/2,-size/2,size,size,23);ctx.clip();
      ctx.fillStyle=contrastBacking(product);ctx.fillRect(-size/2,-size/2,size,size);
      const crop=large ? .90+.06*reveal:.94;
      drawImageContain(ctx,product,-size*crop/2,-size*crop/2,size*crop,size*crop);
      const x=(seconds%3)*265-350;
      const gloss=ctx.createLinearGradient(x,0,x+110,40);
      gloss.addColorStop(0,'#ffffff00');gloss.addColorStop(.5,'#ffffff28');gloss.addColorStop(1,'#ffffff00');
      ctx.fillStyle=gloss;ctx.fillRect(-210,-210,420,420);ctx.restore();
    }else{
      const slash=/action|एक्शन|supernatural|fantasy|फैंटेसी|कॉमेडी|comedy|sci-fi/iu.test(line);
      const language=/hindi|tamil|telugu|language|हिंदी|तमिल|तेलुग|भाषा|लैंग्वेज/iu.test(line);
      const story=/stories|story|कहानी|स्टोरी/iu.test(line);
      const sun=phase===0?'#ff7579':phase===1?'#ffcb76':'#7fffe1';
      const mx=270+Math.sin(seconds*.7)*98;
      ctx.fillStyle=sun;ctx.beginPath();ctx.arc(mx,326,136+12*reveal,0,Math.PI*2);ctx.fill();
      for(let i=0;i<48;i++){
        ctx.fillStyle='#ffffff9a';ctx.fillRect((i*117+seconds*17)%540,100+(i*79)%410,2,2);
      }
      for(let z=0;z<3;z++)for(let i=0;i<16;i++){
        const x=(i*49+seconds*(16+z*15))%750-104,y=380+z*87+Math.sin(i*21+z*4)*74;
        ctx.fillStyle=['#483362','#252347','#10142f'][z];ctx.fillRect(x,y,50,740-y);
        ctx.fillRect(x+14,y-21,4,23);
        for(let k=0;k<9;k++)if((i+k)%3){
          ctx.fillStyle=k%2?'#ffc696a0':'#86f9ff88';ctx.fillRect(x+7+12*(k%3),y+12+21*Math.floor(k/3),6,11);
        }
      }
      const endCard=/follow|subscribe|फॉलो|सब्सक्राइब/iu.test(line);
      const slate=/release|releas|movie|episode|trailer|film|रिलीज|फ़िल्म|फिल्म|मूवी/iu.test(line);
      const count=story&&/three|teen|तीन|3/iu.test(plan.captions.slice(Math.max(0,beatNo-1),beatNo+1).map(v=>v.text).join(' '))?3:1;
      for(let k=0;k<count;k++){
        ctx.save();ctx.translate(270+(k-(count-1)/2)*153,360+Math.sin(seconds*3+k)*10);
        ctx.rotate(slash?-.19:Math.sin(seconds*2+k)*.06);
        const scale=(count===3 ? .45:.88)*(.86+.14*reveal);ctx.scale(scale,scale);
        if(endCard){
          illustrate(ctx,'action',Math.max(0,age),voiceEnergy,color);ctx.restore();continue;
        }
        if(slash){
          ctx.rotate(-.1);
          for(let m=0;m<2;m++){
            ctx.beginPath();
            for(let n=0;n<36;n++){
              const a=n*Math.PI/18,r=(n%2?115:200)*(1-.17*m)+Math.sin(seconds*7+n)*11;
              ctx.lineTo(r*Math.cos(a),r*.82*Math.sin(a));
            }
            ctx.closePath();ctx.fillStyle=m?'#ff4d49':'#ffed63';ctx.fill();
          }
          ctx.fillStyle='#1a112e';ctx.beginPath();ctx.moveTo(16,-120);ctx.lineTo(-69,12);ctx.lineTo(-8,8);ctx.lineTo(-38,123);ctx.lineTo(79,-23);ctx.lineTo(12,-14);ctx.fill();
          ctx.restore();continue;
        }
        if(slate&&!language&&!story){
          ctx.fillStyle='#12132f';roundRectPath(ctx,-154,-55,308,180,12);ctx.fill();
          ctx.fillStyle='#ffffff';
          for(let n=0;n<3;n++)ctx.fillRect(-126,n*38+1,249-n*43,5);
          for(const j of [0,1]){
            ctx.save();ctx.translate(-154,-56);ctx.rotate(j*(-.46*(1-reveal)-.11));
            ctx.fillStyle='#24223b';ctx.fillRect(0,-38*j,308,38);
            for(let n=0;n<6;n++){
              ctx.save();ctx.translate(18+n*49,-38*j);ctx.transform(1,0,-.36,1,0,0);
              ctx.fillStyle=n%2?color:'#fff';ctx.fillRect(0,0,23,38);ctx.restore();
            }
            ctx.restore();
          }
          ctx.restore();continue;
        }
        ctx.fillStyle='#0b0e25';roundRectPath(ctx,-160,-96,320,192,19);ctx.fill();
        ctx.strokeStyle=sun;ctx.lineWidth=3;ctx.stroke();
        for(let j=-5;j<=5;j++)for(const side of [-1,1]){
          ctx.fillStyle='#fafaff';ctx.fillRect(j*26-7,side*77-5,14,10);
        }
        ctx.fillStyle=color;
        if(language){
          ctx.font='900 66px '+font;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('अ  /  A',0,0,240);
        }else if(count===3){
          ctx.font='900 84px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText('0'+(k+1),0,0);
        }else{
          ctx.beginPath();ctx.moveTo(-29,-50);ctx.lineTo(52,0);ctx.lineTo(-29,50);ctx.fill();
        }
        ctx.restore();
      }
      if(slash)for(let j=0;j<16;j++){
        const x=(j*97+seconds*650)%740-140,y=155+j*32;
        ctx.strokeStyle=sun;ctx.lineWidth=1+j%4;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+80,y-32);ctx.stroke();
      }
    }
    const textY=product?(phase===1?174:674):606;
    const title=fitTextToBox(ctx,label,440,product?39:42,16,850,font,2);
    if(!product){
      ctx.fillStyle='#090d22eb';roundRectPath(ctx,28,textY-title.lines.length*title.lineH/2-15,484,title.lines.length*title.lineH+38,21);ctx.fill();
    }
    ctx.textBaseline='middle';
    title.lines.forEach((line,i)=>{
      ctx.fillStyle=i===title.lines.length-1?color:'#ffffff';
      drawSafeSingleLine(ctx,line,270,textY+12*(1-reveal)+(i-(title.lines.length-1)/2)*title.lineH,442,title.fontSize,title.fontSize,850,font);
    });
    if(showCaptions && phrase){
      const v=clamp01(age/Math.max(1,phrase.endMs-phrase.startMs));
      ctx.fillStyle=color;
      const y=textY+title.lines.length*title.lineH/2+32;
      roundRectPath(ctx,193,y,154*v+.1,4,2);ctx.fill();
    }
    ctx.restore();
  }else if(scene.beats && !showingProductCard && scene.kind!=='closing'){
    const age=Math.max(0,timeMs-(phrase?.startMs??scene.startMs));
    const dark=isDarkHex(palette.bg);
    const hot=dark?'#ffdf80':palette.accent;
    const calm=plan.creative?.tone==='calm'||plan.creative?.tone==='serious';
    const hook=activeIdx===0 && age<2000;
    const last=activeIdx===plan.scenes.length-1;
    const exit=Math.min(1,Math.max(0,(scene.endMs-timeMs)/160));
    const drift=(calm?2:7)*Math.sin(age*.003);
    const zoom=1+(calm ? .025:.065)*Math.min(1,age/1800)+voiceEnergy*.018;
    const flipped=layout===1||last&&plan.creative?.intent==='sell';
    const spoken=(plan.motionWords?.length?plan.motionWords:plan.words)?.filter(v=>v.startMs>=(phrase?.startMs??scene.startMs) && v.startMs<(phrase?.endMs??scene.endMs))??[];
    const active=spoken.filter(v=>v.startMs<=timeMs).at(-1);
    const relevant=phrase && cue && cue.ms>=phrase.startMs && cue.ms<phrase.endMs;
    const anchor=rule?.keyword?spoken.find(v=>v.startMs<=timeMs && v.word.toLowerCase().includes(rule.keyword.toLowerCase())):undefined;
    const override=rule && (anchor||(!rule.keyword && !relevant));
    const prop=override && rule.object!=='auto'?{kind:rule.object,word:anchor?.word??'',ms:anchor?.startMs??scene.startMs}:propAt(spoken,timeMs);
    const art=anchor && opts.directorArt;
    const move=shot(seed,phrase?plan.captions.indexOf(phrase):cut,rule,calm);
    const externalImg=beat?.mediaUrl ? opts.sceneAssets?.get(beat.mediaUrl) : undefined;
    const hero=externalImg ? 'external' : (art || prop?.kind || (relevant && cue.motif));
    const presenter=!hero && !!plan.creative;
    const lineText=phrase?.text??'';
    const isWarnLine=/\b(rust|rusted|rusty|stain|dirty|dust|damage|broken|crack|leak|error|problem|issue|wrong|mistake|loss|jang|zang|ganda|kharab|nuksan|daag|dikkat|na ho|nahi)\b|जंग|ज़ंग|गंदा|खराब|नुकसान|समस्या|गलती|नहीं|नही/iu.test(lineText);
    const isCleanLine=/\b(clean|wash|wipe|shine|polish|sparkle|fresh|saaf|safai|chamak)\b|साफ|साफ़|सफाई|चमक/iu.test(lineText);
    const isFixLine=/\b(fix|repair|service|tool|wrench|mechanic|coating|paint|theek|thik|marammat)\b|मरम्मत|ठीक|रिपेयर/iu.test(lineText);
    const isResultLine=/\b(done|ready|complete|perfect|solved|shield|protect|safe|guarantee|warranty|result|best|quality|poora|puri|suraksha|majboot)\b|पूरा|पूरी|सुरक्षा|गारंटी|बेस्ट|तैयार/iu.test(lineText);
    const fallbackPose=(['present','point','explain','think','present','explain'] as const)[(activeIdx+seed)%6];
    const actorPose=beat?.pose??(
      isWarnLine?'warn':isCleanLine?'clean':isFixLine?'fix':
      /[?？]/.test(lineText)?'think':
      plan.creative?.topic==='technology'?'type':
      plan.creative?.topic==='motivation' && last?'celebrate':
      fallbackPose
    );
    const isAlertMood=actorPose==='warn'||actorPose==='shock'||isWarnLine;
    const moodAccent=isAlertMood?'#ef4444':isCleanLine||actorPose==='clean'?'#06b6d4':isFixLine||actorPose==='fix'?'#f59e0b':(isResultLine||actorPose==='celebrate')?'#10b981':palette.accent;
    const moodTag=isAlertMood?'ALERT':isCleanLine||actorPose==='clean'?'CLEAN':isFixLine||actorPose==='fix'?'REPAIR':(isResultLine||actorPose==='celebrate')?'RESULT':hook?'HOOK':last?'TAKEAWAY':`STEP ${String(activeIdx+1).padStart(2,'0')}`;
    const sceneSeed=seed+activeIdx*3+cut;
    const beatIdx=beat && scene.beats ? Math.max(0,scene.beats.indexOf(beat)) : 0;
    const resolvedChar:CharacterId=beat?.character && characters.includes(beat.character)
      ? beat.character
      : characters[(activeIdx+beatIdx+seed)%characters.length];
    const dicebearImg=opts.sceneAssets?.get(avatarKeyForBeat(resolvedChar,beat?.pose||'present',sceneSeed));
    const motionMode=(activeIdx+seed)%4; // 0: Spotlight+Reactor, 1: Split Duo, 2: Editorial Poster, 3: Radar Sticker Pop

    if(plan.creative){
      ctx.save();ctx.scale(w/540,h/960);
      setDesign(ctx,layout,timeMs/1000,palette.ink,moodAccent);
      ctx.restore();
    }
    const press=active && /^(click|tap|क्लिक|टैप)/iu.test(active.word);
    const label=phrase ? (relevant && beat?.label || phrase.text) : '';
    const elapsed=art&&anchor?timeMs-anchor.startMs:prop?timeMs-prop.ms:cue?timeMs-cue.ms:age;
    const side=(activeIdx+seed)%2?1:-1;
    const spring=(v:number)=>1-Math.exp(-v/88)*Math.cos(v/76);
    const impact=calm?easeOutCubic(clamp01(elapsed/320)):spring(elapsed);

    // Top-right editorial scene progress chip (e.g. "02 / 08")
    ctx.save();
    ctx.scale(w/540,h/960);
    const counterText=`${String(activeIdx+1).padStart(2,'0')} / ${String(plan.scenes.length).padStart(2,'0')}`;
    ctx.fillStyle=dark?'rgba(255,255,255,0.14)':'rgba(17,20,42,0.08)';
    roundRectPath(ctx,432,34,76,28,14);ctx.fill();
    ctx.fillStyle=dark?'#ffffff':'#11142a';
    ctx.font='800 12px "JetBrains Mono", monospace';
    ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillText(counterText,470,48);
    // Thin animated scene accent bar at top
    ctx.fillStyle=moodAccent;
    roundRectPath(ctx,32,20,476*clamp01((timeMs)/Math.max(1,plan.durationMs)),5,3);ctx.fill();
    ctx.restore();

    const drawPoseBadge=(bx:number,by:number,size:number)=>{
      ctx.save();
      ctx.translate(bx,by+Math.sin(timeMs*.007)*3);
      ctx.fillStyle=moodAccent;
      ctx.beginPath();ctx.arc(0,0,size,0,Math.PI*2);ctx.fill();
      ctx.strokeStyle='#ffffff';ctx.lineWidth=3.5;ctx.stroke();
      ctx.fillStyle='#ffffff';
      ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.font=`900 ${Math.round(size*1.06)}px system-ui, sans-serif`;
      const glyph=isAlertMood?'!':(isCleanLine||actorPose==='clean')?'✦':(isFixLine||actorPose==='fix')?'⚙':(isResultLine||actorPose==='celebrate')?'✓':actorPose==='think'?'?':actorPose==='point'?'→':'★';
      ctx.fillText(glyph,0,1);
      ctx.restore();
    };

    const drawVisualPayload=(maxW:number,maxH:number)=>{
      if(hero==='external' && externalImg){
        if(beat?.mediaKind==='illustration' || beat?.mediaKind==='photo'){
          ctx.save();
          roundRectPath(ctx,-maxW/2,-maxH/2,maxW,maxH,24);
          ctx.clip();
          const coverScale=Math.max(maxW/externalImg.naturalWidth,maxH/externalImg.naturalHeight)*(1.05+.05*Math.sin(elapsed*.0009));
          const dw=externalImg.naturalWidth*coverScale,dh=externalImg.naturalHeight*coverScale;
          ctx.drawImage(externalImg,-dw/2,-dh/2,dw,dh);
          ctx.restore();
          ctx.save();
          roundRectPath(ctx,-maxW/2,-maxH/2,maxW,maxH,24);
          ctx.strokeStyle=hexToRgba(moodAccent,.85);ctx.lineWidth=4;ctx.stroke();
          ctx.restore();
        }else{
          const glow=ctx.createRadialGradient(0,0,18,0,0,Math.min(maxW,maxH)*.62);
          glow.addColorStop(0,hexToRgba(moodAccent,.42));
          glow.addColorStop(1,hexToRgba(moodAccent,0));
          ctx.fillStyle=glow;ctx.beginPath();ctx.arc(0,0,Math.min(maxW,maxH)*.62,0,Math.PI*2);ctx.fill();
          const sc=Math.min((maxW*.92)/Math.max(1,externalImg.naturalWidth),(maxH*.92)/Math.max(1,externalImg.naturalHeight));
          const dw=externalImg.naturalWidth*sc,dh=externalImg.naturalHeight*sc;
          ctx.drawImage(externalImg,-dw/2,-dh/2,dw,dh);
        }
      }else if(art){
        const s=Math.min(maxW/art.naturalWidth,maxH/art.naturalHeight);
        ctx.drawImage(art,-art.naturalWidth*s/2,-art.naturalHeight*s/2,art.naturalWidth*s,art.naturalHeight*s);
      }else if(prop){
        ctx.save();const sc=Math.min(maxW/340,maxH/240);ctx.scale(sc,sc);
        paintProp(ctx,prop,timeMs,side);ctx.restore();
      }else if(relevant && cue.motif){
        ctx.save();const sc=Math.min(maxW/360,maxH/250);ctx.scale(sc,sc);
        if(cue.motif==='climb'){
          ctx.save();ctx.translate(-68,20);ctx.scale(.71,.71);
          performer(ctx,sceneSeed,'celebrate',timeMs,voiceEnergy,'motivation',resolvedChar);ctx.restore();
          ctx.translate(96,33);ctx.scale(.46,.46);
        }
        illustrate(ctx,cue.motif,elapsed,voiceEnergy,moodAccent,cue.variation,cue.word);
        ctx.restore();
      }
    };

    const drawBurstSparks=()=>{
      if(age>650) return;
      const bp=clamp01(age/650);
      ctx.save();
      for(let i=0;i<10;i++){
        const a=(i*Math.PI*2)/10+sceneSeed*.3;
        const r1=75+bp*115,r2=r1+22*(1-bp);
        ctx.strokeStyle=hexToRgba(i%2?moodAccent:palette.accentSecondary,(1-bp)*.9);
        ctx.lineWidth=4*(1-bp)+1;
        ctx.beginPath();ctx.moveTo(Math.cos(a)*r1,Math.sin(a)*r1);
        ctx.lineTo(Math.cos(a)*r2,Math.sin(a)*r2);ctx.stroke();
      }
      ctx.restore();
    };

    const drawAvatarMedallion=(cx:number,cy:number,r:number,showBadge=true)=>{
      ctx.save();
      const bob=Math.sin(timeMs*.0045+sceneSeed)*4+voiceEnergy*5;
      ctx.translate(cx,cy+bob);
      if(dicebearImg){
        ctx.shadowColor='rgba(15,23,42,.26)';ctx.shadowBlur=18;ctx.shadowOffsetY=7;
        ctx.beginPath();ctx.arc(0,0,r+6,0,Math.PI*2);ctx.fillStyle='#ffffff';ctx.fill();
        ctx.shadowBlur=0;ctx.shadowOffsetY=0;
        ctx.beginPath();ctx.arc(0,0,r+6,0,Math.PI*2);
        ctx.strokeStyle=moodAccent;ctx.lineWidth=Math.max(3,r*.045);ctx.stroke();
        ctx.save();ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);ctx.clip();
        ctx.drawImage(dicebearImg,-r,-r,r*2,r*2);ctx.restore();
        if(showBadge) drawPoseBadge(r*.72,-r*.68,Math.max(14,r*.21));
      }else{
        const sc=r/110;ctx.scale(sc,sc);
        performer(ctx,sceneSeed,actorPose,timeMs,voiceEnergy,plan.creative!.topic,resolvedChar);
      }
      ctx.restore();
    };

    ctx.save();
    ctx.translate(w/2,h*(flipped ? .355:.445));
    ctx.scale(w/540,h/960);
    ctx.scale(zoom,zoom);
    decorate(ctx,move.stage,age,dark?hot:moodAccent);
    arrive(ctx,move.entry,hero?elapsed:age,move.duration);
    tiltStage(ctx,age,voiceEnergy,side);
    drawBurstSparks();

    if(motionMode===2){
      // Oversized translucent editorial scene number watermark behind the visual stage
      ctx.save();
      ctx.font='900 220px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillStyle=hexToRgba(moodAccent,dark?.14:.09);
      ctx.fillText(String(activeIdx+1).padStart(2,'0'),side*-18,-108);
      ctx.restore();
    }

    if(press && !hero && !presenter){
      const r=35+(timeMs-active!.startMs)*.21;
      ctx.strokeStyle=hot;ctx.lineWidth=5;ctx.beginPath();ctx.arc(0,135,r,0,Math.PI*2);ctx.stroke();
      ctx.fillStyle=palette.ink;ctx.beginPath();ctx.moveTo(0,135);ctx.lineTo(20,198);ctx.lineTo(32,177);ctx.lineTo(55,171);ctx.fill();
    }

    if(hero){
      if(motionMode===1){
        // LAYOUT 1: Split Character + Graphic Duo with animated connecting beam
        const leftX=side*-104,rightX=side*96;
        ctx.save();
        ctx.strokeStyle=hexToRgba(moodAccent,.65);ctx.lineWidth=4;ctx.setLineDash([8,8]);
        ctx.lineDashOffset=-age*.04;
        ctx.beginPath();ctx.moveTo(leftX,8);ctx.lineTo(rightX,8);ctx.stroke();
        ctx.restore();
        drawAvatarMedallion(leftX*(0.75+0.25*impact),6,88,true);
        ctx.save();
        ctx.translate(rightX*(0.8+0.2*impact),6+drift);
        ctx.rotate(side*.035*Math.sin(elapsed/420));
        ctx.scale(.84+.18*impact,.84+.18*impact);
        roundRectPath(ctx,-116,-116,232,232,32);
        ctx.fillStyle=dark?'rgba(20,22,46,0.86)':'rgba(255,255,255,0.94)';ctx.fill();
        ctx.strokeStyle=hexToRgba(moodAccent,.55);ctx.lineWidth=3;ctx.stroke();
        drawVisualPayload(208,196);
        ctx.restore();
      }else if(motionMode===3){
        // LAYOUT 3: High-Energy Radar Rings + Big Floating Sticker + Character Cameo
        for(let i=0;i<3;i++){
          const rr=128+i*36+Math.sin(age*.004+i)*10+voiceEnergy*14;
          ctx.beginPath();ctx.arc(0,0,rr,0,Math.PI*2);
          ctx.strokeStyle=hexToRgba(i%2?moodAccent:palette.accentSecondary,.22-i*.05);
          ctx.lineWidth=3-i*.5;ctx.stroke();
        }
        ctx.save();
        ctx.translate(0,drift);
        ctx.rotate(side*((.09)*(1-impact)+.02*Math.sin(elapsed/380)));
        ctx.scale(.78+.26*impact,.78+.26*impact);
        drawVisualPayload(290,235);
        ctx.restore();
        drawAvatarMedallion(side*134,94,54,true);
      }else{
        // LAYOUT 0 & 2: Hero Spotlight Frosted Stage Card + Corner Brackets + DiceBear Reactor
        ctx.save();
        ctx.translate(0,flipped?0:16);
        ctx.rotate(side*(motionMode===2?.035:.02)*(1-impact)+side*.012*Math.sin(elapsed/460));
        const grad=ctx.createLinearGradient(-196,-136,196,136);
        grad.addColorStop(0,dark?'rgba(24,26,56,0.92)':'rgba(255,255,255,0.96)');
        grad.addColorStop(1,hexToRgba(moodAccent,dark?.24:.10));
        ctx.shadowColor='rgba(12,14,38,.26)';ctx.shadowBlur=28;ctx.shadowOffsetY=12;
        roundRectPath(ctx,-198,-136,396,272,motionMode===2?24:36);
        ctx.fillStyle=grad;ctx.fill();
        ctx.shadowBlur=0;ctx.shadowOffsetY=0;
        ctx.strokeStyle=hexToRgba(moodAccent,.48);ctx.lineWidth=3;ctx.stroke();
        // Crisp kinetic corner brackets
        const bk=24;
        ctx.strokeStyle=moodAccent;ctx.lineWidth=5;
        for(const sx of [-1,1])for(const sy of [-1,1]){
          ctx.beginPath();
          ctx.moveTo(sx*184,sy*(122-bk));ctx.lineTo(sx*184,sy*122);ctx.lineTo(sx*(184-bk),sy*122);
          ctx.stroke();
        }
        ctx.scale(.86+.16*impact,.86+.16*impact);
        drawVisualPayload(334,224);
        ctx.restore();
        drawAvatarMedallion(side*148,108,52,true);
      }
    }else if(presenter){
      // Narrator-focused moment: big expressive DiceBear character + voice-reactive concentric rings
      const actorArrival=easeOutCubic(clamp01(age/280));
      for(let i=0;i<3;i++){
        const rr=138+i*30+Math.sin(age*.005+i)*9+voiceEnergy*16;
        ctx.beginPath();ctx.arc(0,-6,rr,0,Math.PI*2);
        ctx.strokeStyle=hexToRgba(i%2?moodAccent:palette.accentSecondary,.28-i*.06);
        ctx.lineWidth=3;ctx.stroke();
      }
      ctx.save();
      ctx.translate(0,(flipped?0:14)+18*(1-actorArrival));
      ctx.scale(.90+actorArrival*.14,.90+actorArrival*.14);
      drawAvatarMedallion(0,-6,122,true);
      ctx.restore();
    }else{
      ctx.rotate(-.09*side+age*.00004);
      for(let i=0;i<5;i++){
        ctx.beginPath();
        const r=175+i*24+14*Math.sin(age/440+i*.45)+voiceEnergy*12;
        ctx.ellipse(0,0,r,r*.84,0,0,Math.PI*2);
        ctx.strokeStyle=hexToRgba(hot,.07+i*.035);ctx.lineWidth=1.6;ctx.stroke();
        const a=i*2+age/840;
        ctx.fillStyle=i%2?hot:palette.accent;ctx.beginPath();ctx.arc(r*Math.cos(a),r*.84*Math.sin(a),4+i,0,Math.PI*2);ctx.fill();
      }
    }
    // Floating mood tag pill anchored above stage (e.g. ALERT, CLEAN, REPAIR, RESULT, STEP 02)
    ctx.save();
    const pillY=motionMode===1?-148:-162;
    ctx.font='800 13px "Plus Jakarta Sans", sans-serif';
    const pw=Math.max(88,ctx.measureText(moodTag).width+32);
    ctx.fillStyle=moodAccent;
    ctx.shadowColor=hexToRgba(moodAccent,.42);ctx.shadowBlur=12;ctx.shadowOffsetY=4;
    roundRectPath(ctx,-pw/2,pillY-15,pw,30,15);ctx.fill();
    ctx.shadowBlur=0;ctx.shadowOffsetY=0;
    ctx.fillStyle='#ffffff';ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillText(moodTag,0,pillY+1);
    ctx.restore();

    ctx.restore();

    if(label){
      const word=plan.words?.length && active && label.includes(active.word) ? active.word : '';
      const current=spoken.filter(v=>v.startMs<=timeMs);
      const progressive=current.slice(-3).map(v=>v.word).join(' ');
      const lead=presenter||hero||!word||hook||last||calm||current.length<2 ? label : progressive;
      const size=hero||presenter ? (hook ? .102:.086):lead.length<7 ? .186:.128;
      let title=fitTextToBox(ctx,lead,w*.80,w*size,w*.040,900,font,hero||presenter?2:3);
      if(title.lines.join('').replace(/\s/g,'')!==lead.replace(/\s/g,'') || title.lineH*title.lines.length>h*(hero||presenter ? .165:.30)){
        title=fitTextToBox(ctx,lead,w*.82,w*.064,w*.028,850,font,hero||presenter?3:4);
      }
      const p=spring(hero?elapsed:word?timeMs-active!.startMs:age);
      ctx.save();
      ctx.translate(w*.5,h*(hero||presenter ? (flipped ? .635:.205):.409));
      const scale=(.88+.12*p)*(last?1:.95+.05*exit);
      ctx.scale(scale,scale);
      const breadth=Math.min(w*.76,Math.max(w*.20,...title.lines.map(l=>ctx.measureText(l).width)))*easeOutCubic(clamp01(age/280));
      ctx.fillStyle=moodAccent;
      roundRectPath(ctx,-breadth/2,title.lines.length*title.lineH/2+w*.018,Math.max(1,breadth),w*.012,8);
      ctx.fill();
      ctx.textBaseline='middle';
      title.lines.forEach((line,i)=>{
        ctx.fillStyle=hero||presenter?palette.ink:hot;
        drawSafeSingleLine(ctx,line,side*(1-p)*w*.065,(i-(title.lines.length-1)/2)*title.lineH,w*.82,title.fontSize,title.fontSize,900,font);
      });
      ctx.restore();
    }
  } else if (!hasIllustration && !showingProductCard && scene.kind === 'kinetic' && scene.object3d === 'none') {
    // Type-led poster for abstract subjects. A single voice-responsive composition
    // replaces unrelated stock symbols when there is no literal illustration.
    ctx.save();
    ctx.translate(w * .5, h * .385);
    const elapsed = Math.max(0, timeMs - scene.startMs);
    const arrival = easeOutCubic(clamp01(elapsed / 320));
    const side = activeIdx % 2 ? -1 : 1;
    ctx.rotate(side * .045 * (1-arrival));
    const pulse = voiceEnergy * w * .018;
    for (let i=0; i<6; i++) {
      ctx.beginPath();
      const angle = side * (.18 + Math.sin(elapsed / 1300 + i * .15) * .22);
      ctx.ellipse(0, 0, w * (.344+i*.034) + pulse, h * (.121+i*.017) + pulse, angle, 0, Math.PI * 2);
      ctx.strokeStyle = hexToRgba(i%2 ? palette.accent : palette.accentSecondary, .18 + .04*i);
      ctx.lineWidth = w * .002;
      ctx.stroke();
    }
    const title = fitTextToBox(ctx, scene.headline, w*.74, w*.115, w*.045, 850, font, 3);
    ctx.textBaseline = 'middle';
    title.lines.forEach((line, i) => {
      const p = easeOutCubic(clamp01((elapsed-i*55)/225));
      const y = (i-(title.lines.length-1)/2)*title.lineH;
      ctx.fillStyle = palette.ink;
      ctx.globalAlpha = .3+.7*p;
      drawSafeSingleLine(ctx,line,(1-p)*side*w*.07,y,w*.74,title.fontSize,title.fontSize,850,font);
    });
    ctx.restore();
    ctx.save();
    for (let j=-16; j<=16; j++) {
      const height = w*(.01+(.014+voiceEnergy*.085)*(.52+.48*Math.cos(elapsed/100+j*.71)));
      ctx.fillStyle = Math.abs(j)<10 ? palette.accent : palette.accentSecondary;
      roundRectPath(ctx,w*(.495+j*.016),h*.61-height/2,w*.009,height,w*.004);
      ctx.fill();
    }
    if (scene.sublabel) {
      ctx.fillStyle=palette.muted;
      ctx.textBaseline='middle';
      drawSafeSingleLine(ctx,scene.sublabel,w*.5,h*.15,w*.7,w*.042,w*.027,700,font);
    }
    ctx.restore();
  } else if (hasIllustration) {
    const age = timeMs - (cue?.ms ?? scene.startMs);
    ctx.save();
    ctx.translate(w / 2, h * 0.448);
    ctx.scale(w / 540, h / 960);
    if (cue?.motif) {
      illustrate(ctx, cue.motif, age, voiceEnergy, palette.accent, cue.variation, cue.word);
    } else {
      ctx.fillStyle = palette.accent;
      for (let i = -17; i <= 17; i++) {
        const size = 8 + (22 + 124 * voiceEnergy) * (.52 + .48 * Math.sin(age / 86 + i * .51));
        roundRectPath(ctx, i * 10 - 3, -size / 2, 6, size, 3);
        ctx.fill();
      }
    }
    ctx.restore();
    // Keep one focal phrase above the illustration instead of duplicating full subtitles.
    const label = scene.focusMs==null && plan.plannerSource === 'deterministic' && cue?.word
      ? cue.word.replace(/[,.!?।]+$/u, '').toUpperCase()
      : scene.headline;
    const title = fitTextToBox(ctx, label, w * .78, w * (label.length < 13 ? .108 : .083), w * .044, 850, font, 2);
    ctx.fillStyle = palette.ink;
    ctx.textBaseline = 'middle';
    title.lines.forEach((line, i) => {
      const y = h * .213 + 12 * (1 - easeOutCubic(clamp01(age / 180))) + (i - (title.lines.length - 1) / 2) * title.lineH;
      drawSafeSingleLine(ctx, line, w / 2, y, w * .78, title.fontSize, title.fontSize, 850, font);
    });
  } else {
    // Composite Three.js WebGL layer (softened behind product showcase card so product stays crystal sharp)
    const has3D = Boolean(threeCanvas && scene.object3d !== 'none' && !showingProductCard);
    if (threeCanvas && scene.object3d !== 'none') {
      ctx.save();
      const base3dAlpha = showingProductCard ? 0.32 : 1;
      ctx.globalAlpha = base3dAlpha * easeOutCubic(Math.min(1, localT / 0.24));
      ctx.drawImage(threeCanvas, 0, 0, w, h);
      ctx.restore();
    }

    // Transition choreography with crisp energy
    const enterT = easeOutExpo(Math.min(1, localT / 0.24));
    let offsetX = 0;
    let camScale = 1 + 0.032 * localT + voiceEnergy * 0.012;
    let alpha = 1;

    if (scene.transition === 'slide') {
      offsetX = (1 - enterT) * w * 0.14;
      alpha = 0.25 + 0.75 * enterT;
    } else if (scene.transition === 'zoom') {
      camScale = 0.92 + 0.08 * enterT + 0.03 * localT;
      alpha = 0.3 + 0.7 * enterT;
    } else if (scene.transition === 'fade') {
      alpha = 0.18 + 0.82 * enterT;
    } else if (scene.transition === 'wipe') {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w * enterT, h);
      ctx.clip();
    }

    if (activeIdx < plan.scenes.length - 1 && localT > 0.92) {
      alpha *= clamp01((1 - localT) / 0.08);
    }

    // STRICT GLOBAL SAFE-AREA CLIPPING so ZERO scene content can ever spill past horizontal video edges
    ctx.save();
    ctx.beginPath();
    ctx.rect(w * 0.03, 0, w * 0.94, h);
    ctx.clip();

    ctx.translate(w / 2 + offsetX, h / 2);
    ctx.scale(camScale, camScale);
    ctx.translate(-w / 2, -h / 2);
    ctx.globalAlpha = alpha;

    if (showingProductCard && productImage) {
      // Dedicated studio flagship Product Showcase layout
      drawProductHeroCard(ctx, productImage, palette, w / 2, h * 0.34, w * 0.64, h * 0.3, localT, timeMs, voiceEnergy);
      const safeW = w * (1 - APP_CONFIG.safeMarginX * 2);
      if (scene.sublabel) {
        ctx.save();
        ctx.fillStyle = palette.accentSecondary;
        drawSafeSingleLine(ctx, scene.sublabel.toUpperCase(), w / 2, h * 0.545, safeW, w * 0.032, w * 0.022, 700, font);
        ctx.restore();
      }
      drawKineticHeadline(ctx, scene.headline, w / 2, h * 0.625, safeW, w * 0.082, w * 0.044, palette, localT, font, 2, scene.emphasisWord, voiceEnergy);
    } else {
      switch (scene.kind) {
        case 'clock':
          drawClockScene(ctx, scene, palette, w, h, localT, font, has3D, voiceEnergy);
          break;
        case 'timeline':
          drawTimelineScene(ctx, scene, palette, w, h, localT, font, has3D, voiceEnergy);
          break;
        case 'counter':
          drawCounterScene(ctx, scene, palette, w, h, localT, font, has3D, voiceEnergy);
          break;
        case 'chart_bar':
          drawChartBarScene(ctx, scene, palette, w, h, localT, font, voiceEnergy);
          break;
        case 'comparison':
          drawComparisonScene(ctx, scene, palette, w, h, localT, font, voiceEnergy);
          break;
        case 'connected_points':
          drawConnectedPointsScene(ctx, scene, palette, w, h, localT, font, voiceEnergy);
          break;
        case 'icon_reveal':
          drawIconRevealScene(ctx, scene, palette, w, h, localT, font, has3D, voiceEnergy);
          break;
        case 'closing':
          drawClosingScene(ctx, scene, palette, w, h, localT, font, has3D, voiceEnergy, logoImage, opts.brandName || plan.brandName);
          break;
        case 'orbit_3d':
        case 'kinetic':
        default:
          drawKineticOrOrbitScene(ctx, scene, palette, w, h, localT, font, has3D, voiceEnergy);
          break;
      }
    }
    ctx.restore();

    if (scene.transition === 'wipe') {
      // Glowing edge beam along the wipe edge
      if (enterT > 0.02 && enterT < 0.98) {
        ctx.save();
        ctx.fillStyle = palette.accentSecondary;
        ctx.fillRect(w * enterT - 3, 0, 6, h);
        ctx.restore();
      }
      ctx.restore();
    }

  }

  if(scene.beats && activeIdx>0 && timeMs-scene.startMs<170){
    const u=clamp01((timeMs-scene.startMs)/170);
    ctx.save();ctx.globalAlpha=.22*(1-u);
    ctx.fillStyle=palette.accent;
    if(layout%2)ctx.fillRect(0,0,w,h*(1-u)**3);
    else ctx.fillRect(w*easeOutCubic(u),0,w,h);
    ctx.restore();
  }
  // Top gradient progress rail inside safe zone
  const progMargin = w * APP_CONFIG.safeMarginX;
  const progW = w - progMargin * 2;
  const progY = h * 0.048;
  const progH = Math.max(4, h * 0.0046);
  ctx.fillStyle = hexToRgba(palette.ink, 0.14);
  roundRectPath(ctx, progMargin, progY, progW, progH, 99);
  ctx.fill();
  const progGrad = ctx.createLinearGradient(progMargin, progY, progMargin + progW, progY);
  progGrad.addColorStop(0, palette.accent);
  progGrad.addColorStop(1, palette.accentSecondary);
  ctx.fillStyle = progGrad;
  roundRectPath(ctx, progMargin, progY, progW * (timeMs / Math.max(1, plan.durationMs)), progH, 99);
  ctx.fill();

  // Persistent Brand Logo corner badge (hidden only when closing hero already shows logo prominently)
  const heroLogo = !poster && scene.kind === 'closing' && scene.showLogoHero !== false;
  drawBrandOverlay(ctx, palette, w, h, heroLogo ? null : logoImage, opts.brandName || plan.brandName,
    !poster && !showingProductCard && activeIdx === 0 ? productImage : null);

  // Voice-reactive micro equalizer bars (top-right safe corner)
  drawVoiceEqualizer(ctx, palette, w, h, timeMs, voiceEnergy);

  // Live zero-overflow word-highlighted captions
  if (showCaptions && !poster && plan.captions.length > 0) {
    const activeCaption =
      plan.captions.find((c) => timeMs >= c.startMs && timeMs < c.endMs) ||
      (timeMs >= plan.durationMs - 40 ? plan.captions[plan.captions.length - 1] : undefined);
    if (activeCaption) {
      drawHighlightedCaption(ctx, activeCaption, plan.words, timeMs, palette, w, h, font, voiceEnergy);
    }
  }

  ctx.restore();
}
