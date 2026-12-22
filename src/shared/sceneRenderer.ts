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
  width: number;
  height: number;
  showCaptions?: boolean;
  fontFamily?: string;
  threeCanvas?: HTMLCanvasElement | null; // Optional pre-rendered Three.js WebGL frame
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

function easeOutBack(t: number): number {
  const x = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return r * 0.299 + g * 0.587 + b * 0.114 < 128;
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function truncateWithEllipsis(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  const graphemes = splitGraphemes(text);
  while (graphemes.length > 0 && ctx.measureText(graphemes.join('') + '…').width > maxWidth) {
    graphemes.pop();
  }
  return graphemes.join('') + '…';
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
        lines[maxLines - 1] = truncateWithEllipsis(ctx, lines[maxLines - 1], maxWidth);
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
  const pop = 0.85 + 0.15 * easeOutBack(progress);
  ctx.scale(pop, pop);
  ctx.globalAlpha = clamp01(progress * 1.4);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(3, size * 0.068);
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

function drawDynamicBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  palette: ColorPalette,
  timeMs: number,
  style: ResolvedStyle
) {
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, w, h);

  const driftX = Math.sin(timeMs * 0.00055) * w * 0.08;
  const driftY = Math.cos(timeMs * 0.00042) * h * 0.04;
  const grad = ctx.createRadialGradient(
    w * 0.5 + driftX,
    h * 0.36 + driftY,
    w * 0.04,
    w * 0.5 + driftX,
    h * 0.36 + driftY,
    w * 0.92
  );
  grad.addColorStop(0, palette.bgAccent);
  grad.addColorStop(1, palette.bg);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle geometric editorial grid
  const dark = isDarkHex(palette.bg);
  const gridColor = dark ? 'rgba(255,255,255,0.045)' : 'rgba(28,27,31,0.045)';
  const step = Math.round(w / (style === 'infographic' ? 9 : 7));
  ctx.strokeStyle = gridColor;
  ctx.lineWidth = Math.max(1, w * 0.0014);
  ctx.beginPath();
  for (let x = step; x < w; x += step) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  for (let y = step; y < h; y += step) {
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();

  // Animated orbiting accent shape paths
  ctx.save();
  ctx.strokeStyle = hexToRgba(palette.accent, dark ? 0.14 : 0.09);
  ctx.lineWidth = Math.max(2, w * 0.0022);
  const ringR = w * 0.44 + Math.sin(timeMs * 0.001) * w * 0.015;
  ctx.beginPath();
  ctx.arc(w * 0.5, h * 0.38, ringR, timeMs * 0.0003, timeMs * 0.0003 + Math.PI * 1.1);
  ctx.stroke();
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
  has3D: boolean
) {
  const cx = w / 2;
  const entry = easeOutCubic(Math.min(1, localT / 0.3));
  const sweep = easeOutQuart(Math.min(1, localT / 0.7));
  const targetVal = scene.value && scene.value > 0 ? scene.value : 10;

  if (!has3D) {
    const cy = h * 0.37;
    const radius = Math.min(w * 0.25, h * 0.16);
    const sweepAngle = (targetVal <= 60 ? targetVal / 60 : 1) * Math.PI * 2 * sweep;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.arc(0, 0, radius * 1.1, 0, Math.PI * 2);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.9, -Math.PI / 2, -Math.PI / 2 + sweepAngle);
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = Math.max(8, w * 0.018);
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
  }

  if (scene.sublabel) {
    ctx.save();
    ctx.globalAlpha = entry;
    ctx.fillStyle = palette.muted;
    ctx.font = `600 ${Math.round(w * 0.044)}px ${font}`;
    ctx.textAlign = 'center';
    ctx.fillText(scene.sublabel, cx, has3D ? h * 0.56 : h * 0.18);
    ctx.restore();
  }

  ctx.save();
  ctx.globalAlpha = entry;
  ctx.fillStyle = palette.ink;
  ctx.font = `800 ${Math.round(w * 0.12)}px ${font}`;
  ctx.textAlign = 'center';
  const displayedVal = Math.round(targetVal * sweep);
  const label = scene.value ? `${displayedVal} ${scene.unit || 'min'}` : scene.headline;
  ctx.fillText(label, cx, h * 0.635 + (1 - entry) * h * 0.02);
  ctx.restore();
}

function drawTimelineScene(
  ctx: CanvasRenderingContext2D,
  scene: SceneItem,
  palette: ColorPalette,
  w: number,
  h: number,
  localT: number,
  font: string,
  has3D: boolean
) {
  const cx = w / 2;
  const count = scene.points?.length || Math.min(7, Math.max(3, scene.value || 7));
  const labels = scene.points?.length ? scene.points : Array.from({ length: count }, (_, i) => `Day ${i + 1}`);
  const entry = easeOutCubic(Math.min(1, localT / 0.3));
  const markerY = has3D ? h * 0.57 : h * 0.44;
  const trackW = w * 0.78;
  const startX = (w - trackW) / 2;
  const stepX = count > 1 ? trackW / (count - 1) : 0;

  ctx.save();
  ctx.globalAlpha = entry;
  ctx.fillStyle = palette.ink;
  ctx.font = `800 ${Math.round(w * 0.088)}px ${font}`;
  ctx.textAlign = 'center';
  ctx.fillText(scene.headline, cx, has3D ? h * 0.48 : h * 0.25);
  ctx.restore();

  if (scene.sublabel) {
    ctx.save();
    ctx.globalAlpha = entry;
    ctx.fillStyle = palette.muted;
    ctx.font = `600 ${Math.round(w * 0.04)}px ${font}`;
    ctx.textAlign = 'center';
    ctx.fillText(scene.sublabel, cx, has3D ? h * 0.43 : h * 0.2);
    ctx.restore();
  }

  // Baseline + animated line
  ctx.save();
  ctx.strokeStyle = hexToRgba(palette.ink, 0.14);
  ctx.lineWidth = Math.max(5, w * 0.011);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(startX, markerY);
  ctx.lineTo(startX + trackW, markerY);
  ctx.stroke();

  const lineProg = easeOutCubic(Math.min(1, Math.max(0, (localT - 0.08) / 0.7)));
  ctx.strokeStyle = palette.accent;
  ctx.beginPath();
  ctx.moveTo(startX, markerY);
  ctx.lineTo(startX + trackW * lineProg, markerY);
  ctx.stroke();

  const r = Math.min(w * 0.046, (trackW / count) * 0.36);
  for (let i = 0; i < count; i++) {
    const mx = count > 1 ? startX + i * stepX : cx;
    const threshold = 0.08 + (i / Math.max(1, count - 1)) * 0.65;
    const lit = clamp01((localT - threshold) / 0.16);
    const pop = lit > 0 ? 0.8 + 0.2 * easeOutBack(lit) : 0.8;

    ctx.save();
    ctx.translate(mx, markerY);
    ctx.scale(pop, pop);
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = lit > 0.2 ? palette.accent : palette.surface;
    ctx.fill();
    ctx.strokeStyle = lit > 0.2 ? palette.accent : palette.muted;
    ctx.lineWidth = Math.max(2, w * 0.004);
    ctx.stroke();

    ctx.fillStyle = lit > 0.2 ? '#FFFFFF' : palette.muted;
    ctx.font = `700 ${Math.round(r * 0.88)}px ${font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), 0, 1);
    ctx.restore();

    ctx.save();
    ctx.globalAlpha = 0.4 + 0.6 * lit;
    ctx.fillStyle = palette.ink;
    ctx.font = `600 ${Math.round(w * 0.028)}px ${font}`;
    ctx.textAlign = 'center';
    ctx.fillText(labels[i].replace(/^(Day|दिन)\s*/i, 'D').slice(0, 6), mx, markerY + r + h * 0.026);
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
  has3D: boolean
) {
  const cx = w / 2;
  const targetVal = scene.value ?? 0;
  const countProg = easeOutQuart(Math.min(1, localT / 0.65));
  const currentVal = Number.isInteger(targetVal)
    ? Math.round(targetVal * countProg)
    : Number((targetVal * countProg).toFixed(1));
  const pop = 0.86 + 0.14 * easeOutBack(Math.min(1, localT / 0.36));

  if (scene.sublabel) {
    ctx.save();
    ctx.globalAlpha = easeOutCubic(Math.min(1, localT / 0.28));
    ctx.fillStyle = palette.muted;
    ctx.font = `600 ${Math.round(w * 0.044)}px ${font}`;
    ctx.textAlign = 'center';
    ctx.fillText(scene.sublabel, cx, has3D ? h * 0.5 : h * 0.22);
    ctx.restore();
  }

  ctx.save();
  ctx.translate(cx, has3D ? h * 0.59 : h * 0.44);
  ctx.scale(pop, pop);
  ctx.fillStyle = palette.ink;
  ctx.font = `800 ${Math.round(w * 0.185)}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const str = scene.unit === '₹' ? `₹${currentVal}` : String(currentVal);
  ctx.fillText(str, 0, 0);

  if (scene.unit && scene.unit !== '₹') {
    ctx.fillStyle = palette.accent;
    ctx.font = `700 ${Math.round(w * 0.056)}px ${font}`;
    ctx.fillText(scene.unit, 0, w * 0.115);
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
  font: string
) {
  const cx = w / 2;
  const marginX = w * APP_CONFIG.safeMarginX;
  const innerW = w - marginX * 2;
  const bars = scene.bars?.length
    ? scene.bars
    : [
        { label: 'D1', value: 20 },
        { label: 'D3', value: 45 },
        { label: 'D5', value: 70 },
        { label: 'D7', value: 100 },
      ];
  const maxVal = Math.max(1, ...bars.map((b) => b.value));

  ctx.save();
  ctx.fillStyle = palette.ink;
  ctx.font = `800 ${Math.round(w * 0.072)}px ${font}`;
  ctx.textAlign = 'center';
  wrapText(ctx, scene.headline, innerW, 2).forEach((ln, idx) => ctx.fillText(ln, cx, h * 0.24 + idx * w * 0.08));

  const chartBottom = h * 0.62;
  const chartH = h * 0.26;
  const gap = w * 0.035;
  const barW = (innerW - gap * (bars.length - 1)) / bars.length;

  bars.forEach((b, i) => {
    const p = easeOutQuart(Math.max(0, Math.min(1, (localT - i * 0.08) / 0.5)));
    const bh = Math.max(12, (b.value / maxVal) * chartH * p);
    const bx = marginX + i * (barW + gap);
    const by = chartBottom - bh;

    roundRectPath(ctx, bx, by, barW, bh, w * 0.02);
    ctx.fillStyle = i === bars.length - 1 ? palette.accentSecondary : palette.accent;
    ctx.fill();

    ctx.fillStyle = palette.ink;
    ctx.font = `700 ${Math.round(w * 0.034)}px ${font}`;
    ctx.fillText(String(Math.round(b.value * p)), bx + barW / 2, by - w * 0.025);
    ctx.fillStyle = palette.muted;
    ctx.fillText(b.label, bx + barW / 2, chartBottom + w * 0.04);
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
  font: string
) {
  const cx = w / 2;
  const marginX = w * APP_CONFIG.safeMarginX;
  const innerW = w - marginX * 2;
  ctx.save();
  ctx.fillStyle = palette.ink;
  ctx.font = `800 ${Math.round(w * 0.072)}px ${font}`;
  ctx.textAlign = 'center';
  wrapText(ctx, scene.headline, innerW, 2).forEach((ln, idx) => ctx.fillText(ln, cx, h * 0.28 + idx * w * 0.08));

  const left = scene.compareLeft || { label: 'Before', value: '—', ratio: 0.3 };
  const right = scene.compareRight || { label: 'After', value: '—', ratio: 0.88 };
  const barH = h * 0.075;
  const startY = h * 0.42;

  [
    { item: left, color: palette.muted, y: startY },
    { item: right, color: palette.accent, y: startY + barH + h * 0.07 },
  ].forEach(({ item, color, y }, idx) => {
    const p = easeOutQuart(Math.min(1, Math.max(0, (localT - idx * 0.14) / 0.5)));
    ctx.fillStyle = palette.ink;
    ctx.font = `700 ${Math.round(w * 0.04)}px ${font}`;
    ctx.textAlign = 'left';
    ctx.fillText(item.label, marginX, y - h * 0.018);
    ctx.textAlign = 'right';
    ctx.fillStyle = color;
    ctx.fillText(item.value, marginX + innerW, y - h * 0.018);
    roundRectPath(ctx, marginX, y, innerW, barH, w * 0.025);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    roundRectPath(ctx, marginX, y, Math.max(w * 0.04, innerW * item.ratio * p), barH, w * 0.025);
    ctx.fillStyle = color;
    ctx.fill();
  });
  ctx.restore();
}

function drawConnectedPointsScene(
  ctx: CanvasRenderingContext2D,
  scene: SceneItem,
  palette: ColorPalette,
  w: number,
  h: number,
  localT: number,
  font: string
) {
  const marginX = w * APP_CONFIG.safeMarginX;
  const innerW = w - marginX * 2;
  const points = scene.points?.length ? scene.points.slice(0, 4) : [scene.headline];
  const startY = h * 0.34;
  const spacing = h * 0.1;
  const nodeR = w * 0.032;
  const nodeX = marginX + nodeR * 1.4;

  if (points.length > 1) {
    const spineProg = easeOutCubic(Math.min(1, localT / 0.65));
    ctx.save();
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = Math.max(3, w * 0.008);
    ctx.beginPath();
    ctx.moveTo(nodeX, startY);
    ctx.lineTo(nodeX, startY + spacing * (points.length - 1) * spineProg);
    ctx.stroke();
    ctx.restore();
  }

  points.forEach((pt, i) => {
    const reveal = easeOutCubic(Math.min(1, Math.max(0, (localT - i * 0.14) / 0.28)));
    const py = startY + i * spacing;
    ctx.save();
    ctx.globalAlpha = reveal;
    ctx.translate((1 - reveal) * w * 0.04, 0);
    roundRectPath(ctx, marginX, py - h * 0.04, innerW, h * 0.08, w * 0.03);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(nodeX, py, nodeR, 0, Math.PI * 2);
    ctx.fillStyle = palette.accent;
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(nodeR * 1.05)}px ${font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), nodeX, py + 1);
    ctx.fillStyle = palette.ink;
    ctx.font = `700 ${Math.round(w * 0.044)}px ${font}`;
    ctx.textAlign = 'left';
    const tx = nodeX + nodeR * 1.85;
    ctx.fillText(truncateWithEllipsis(ctx, pt, marginX + innerW - tx - w * 0.03), tx, py + 1);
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
  has3D: boolean
) {
  const cx = w / 2;
  const maxW = w * (1 - APP_CONFIG.safeMarginX * 2);
  const fontSize = scene.headline.length > 32 ? Math.round(w * 0.068) : Math.round(w * 0.086);
  const centerY = has3D ? h * 0.56 : h * 0.44;

  if (scene.sublabel) {
    ctx.save();
    ctx.globalAlpha = easeOutCubic(Math.min(1, localT / 0.25));
    ctx.fillStyle = palette.accent;
    ctx.font = `700 ${Math.round(w * 0.038)}px ${font}`;
    ctx.textAlign = 'center';
    ctx.fillText(scene.sublabel, cx, centerY - h * 0.085);
    ctx.restore();
  }

  ctx.save();
  ctx.font = `800 ${fontSize}px ${font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lines = wrapText(ctx, scene.headline, maxW, 3);
  const lineH = fontSize * 1.24;
  const startY = centerY - ((lines.length - 1) * lineH) / 2;

  lines.forEach((line, idx) => {
    const lp = easeOutCubic(Math.min(1, Math.max(0, (localT - idx * 0.1) / 0.34)));
    ctx.save();
    ctx.globalAlpha = lp;
    ctx.fillStyle = palette.ink;
    ctx.fillText(line, cx, startY + idx * lineH + (1 - lp) * fontSize * 0.45);
    ctx.restore();
  });

  const ruleProg = easeOutCubic(Math.min(1, Math.max(0, (localT - 0.18) / 0.38)));
  const ruleW = w * 0.22 * ruleProg;
  ctx.fillStyle = palette.accentSecondary;
  roundRectPath(ctx, cx - ruleW / 2, startY + lines.length * lineH * 0.58 + fontSize * 0.24, ruleW, Math.max(5, w * 0.011), 99);
  ctx.fill();
  ctx.restore();
}

function drawIconRevealScene(
  ctx: CanvasRenderingContext2D,
  scene: SceneItem,
  palette: ColorPalette,
  w: number,
  h: number,
  localT: number,
  font: string,
  has3D: boolean
) {
  const cx = w / 2;
  if (!has3D) {
    const iy = h * 0.34;
    const box = Math.min(w * 0.26, h * 0.16);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, iy, box * 0.68, 0, Math.PI * 2);
    ctx.fillStyle = palette.surface;
    ctx.fill();
    ctx.restore();
    drawVectorIcon(ctx, scene.visual === 'none' ? 'spark' : scene.visual, cx, iy, box * 0.9, palette.accent, Math.min(1, localT / 0.45));
  }
  drawKineticOrOrbitScene(ctx, scene, palette, w, h, localT, font, has3D);
}

function drawClosingScene(
  ctx: CanvasRenderingContext2D,
  scene: SceneItem,
  palette: ColorPalette,
  w: number,
  h: number,
  localT: number,
  font: string,
  has3D: boolean
) {
  const cx = w / 2;
  const badgeY = has3D ? h * 0.48 : h * 0.33;
  const badgeR = w * 0.072;
  const pop = easeOutBack(Math.min(1, localT / 0.38));

  ctx.save();
  ctx.translate(cx, badgeY);
  ctx.scale(0.8 + 0.2 * pop, 0.8 + 0.2 * pop);
  ctx.beginPath();
  ctx.arc(0, 0, badgeR, 0, Math.PI * 2);
  ctx.fillStyle = palette.accent;
  ctx.fill();
  ctx.restore();

  drawVectorIcon(ctx, scene.visual === 'none' ? 'check' : scene.visual, cx, badgeY, badgeR * 1.15, '#FFFFFF', Math.min(1, localT / 0.45));

  const entry = easeOutCubic(Math.min(1, Math.max(0, (localT - 0.1) / 0.32)));
  ctx.save();
  ctx.globalAlpha = entry;
  ctx.fillStyle = palette.ink;
  ctx.font = `800 ${Math.round(w * 0.088)}px ${font}`;
  ctx.textAlign = 'center';
  const lines = wrapText(ctx, scene.headline, w * 0.8, 2);
  const startY = badgeY + badgeR + h * 0.058 + (1 - entry) * h * 0.02;
  lines.forEach((ln, idx) => ctx.fillText(ln, cx, startY + idx * w * 0.105));
  if (scene.sublabel) {
    ctx.fillStyle = palette.muted;
    ctx.font = `600 ${Math.round(w * 0.04)}px ${font}`;
    ctx.fillText(scene.sublabel, cx, startY + lines.length * w * 0.105 + h * 0.008);
  }
  ctx.restore();
}

/**
 * Draws synced phrase captions with live word-by-word highlighting when word timestamps exist.
 */
function drawHighlightedCaption(
  ctx: CanvasRenderingContext2D,
  text: string,
  activeWords: WordTimestamp[] | undefined,
  timeMs: number,
  palette: ColorPalette,
  w: number,
  h: number,
  font: string
) {
  const maxW = w * (1 - APP_CONFIG.safeMarginX * 2);
  const fontSize = Math.round(w * 0.042);
  ctx.save();
  ctx.font = `700 ${fontSize}px ${font}`;

  const lines = wrapText(ctx, text, maxW - w * 0.08, 2);
  if (!lines.length) {
    ctx.restore();
    return;
  }

  const lineH = fontSize * 1.36;
  const maxLineW = Math.max(...lines.map((l) => ctx.measureText(l).width));
  const padX = w * 0.044;
  const padY = h * 0.015;
  const boxW = Math.min(maxW, maxLineW + padX * 2);
  const boxH = lines.length * lineH + padY * 1.8;
  const boxBottom = h * (1 - APP_CONFIG.safeMarginBottom - 0.015);
  const boxX = (w - boxW) / 2;
  const boxY = boxBottom - boxH;

  const dark = isDarkHex(palette.bg);
  roundRectPath(ctx, boxX, boxY, boxW, boxH, w * 0.03);
  ctx.fillStyle = dark ? 'rgba(248, 247, 244, 0.96)' : 'rgba(24, 24, 30, 0.92)';
  ctx.fill();

  const defaultTextColor = dark ? '#111116' : '#FAF9F6';
  const activeWord = activeWords?.find((wd) => timeMs >= wd.startMs && timeMs < wd.endMs)?.word;

  ctx.textBaseline = 'middle';
  lines.forEach((line, i) => {
    const tokens = line.split(/\s+/);
    const totalW = ctx.measureText(line).width;
    let cursorX = w / 2 - totalW / 2;
    const centerY = boxY + padY * 0.92 + (i + 0.5) * lineH;

    ctx.textAlign = 'left';
    tokens.forEach((tok, ti) => {
      const tw = ctx.measureText(tok).width;
      const spaceW = ti < tokens.length - 1 ? ctx.measureText(' ').width : 0;
      const isActive = Boolean(activeWord && tok.toLowerCase() === activeWord.toLowerCase());

      if (isActive) {
        roundRectPath(ctx, cursorX - w * 0.008, centerY - fontSize * 0.62, tw + w * 0.016, fontSize * 1.24, w * 0.014);
        ctx.fillStyle = palette.accent;
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
      } else {
        ctx.fillStyle = defaultTextColor;
      }
      ctx.fillText(tok, cursorX, centerY);
      cursorX += tw + spaceW;
    });
  });

  ctx.restore();
}

/**
 * Shared deterministic frame renderer combining:
 * Dynamic Background -> Three.js 3D Object & Particles -> Crisp Vector/Typography Scene -> Word-Highlighted Captions.
 */
export function renderFrame(
  ctx: CanvasRenderingContext2D,
  plan: ScenePlan,
  rawTimeMs: number,
  opts: RenderOptions
): void {
  const { width: w, height: h, showCaptions = true, threeCanvas } = opts;
  const font =
    opts.fontFamily ||
    (plan.typography === 'mono_data'
      ? '"JetBrains Mono", "Noto Sans Devanagari", monospace'
      : '"Plus Jakarta Sans", "Noto Sans Devanagari", system-ui, sans-serif');

  const palette = plan.palette || STYLE_PALETTES[plan.style] || STYLE_PALETTES.clean;
  const timeMs = Math.max(0, Math.min(plan.durationMs, rawTimeMs));

  ctx.save();
  drawDynamicBackground(ctx, w, h, palette, timeMs, plan.style);

  const activeIdx = Math.max(
    0,
    plan.scenes.findIndex((s) => timeMs >= s.startMs && timeMs <= s.endMs)
  );
  const scene = plan.scenes[activeIdx] || plan.scenes[plan.scenes.length - 1];
  const sceneSpan = Math.max(100, scene.endMs - scene.startMs);
  const localT = clamp01((timeMs - scene.startMs) / sceneSpan);

  // Composite Three.js WebGL layer (3D hero objects + particles + camera motion)
  const has3D = Boolean(threeCanvas && scene.object3d !== 'none');
  if (has3D && threeCanvas) {
    ctx.save();
    ctx.globalAlpha = easeOutCubic(Math.min(1, localT / 0.25));
    ctx.drawImage(threeCanvas, 0, 0, w, h);
    ctx.restore();
  }

  // Scene transition choreography
  const enterT = easeOutCubic(Math.min(1, localT / 0.22));
  let offsetX = 0;
  let camScale = 1 + 0.028 * localT;
  let alpha = 1;

  if (scene.transition === 'slide') {
    offsetX = (1 - enterT) * w * 0.1;
    alpha = 0.25 + 0.75 * enterT;
  } else if (scene.transition === 'zoom') {
    camScale = 0.94 + 0.06 * enterT + 0.025 * localT;
    alpha = 0.3 + 0.7 * enterT;
  } else if (scene.transition === 'fade') {
    alpha = 0.2 + 0.8 * enterT;
  } else if (scene.transition === 'wipe') {
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w * enterT, h);
    ctx.clip();
  }

  if (activeIdx < plan.scenes.length - 1 && localT > 0.92) {
    alpha *= clamp01((1 - localT) / 0.08);
  }

  ctx.save();
  ctx.translate(w / 2 + offsetX, h / 2);
  ctx.scale(camScale, camScale);
  ctx.translate(-w / 2, -h / 2);
  ctx.globalAlpha = alpha;

  switch (scene.kind) {
    case 'clock':
      drawClockScene(ctx, scene, palette, w, h, localT, font, has3D);
      break;
    case 'timeline':
      drawTimelineScene(ctx, scene, palette, w, h, localT, font, has3D);
      break;
    case 'counter':
      drawCounterScene(ctx, scene, palette, w, h, localT, font, has3D);
      break;
    case 'chart_bar':
      drawChartBarScene(ctx, scene, palette, w, h, localT, font);
      break;
    case 'comparison':
      drawComparisonScene(ctx, scene, palette, w, h, localT, font);
      break;
    case 'connected_points':
      drawConnectedPointsScene(ctx, scene, palette, w, h, localT, font);
      break;
    case 'icon_reveal':
      drawIconRevealScene(ctx, scene, palette, w, h, localT, font, has3D);
      break;
    case 'closing':
      drawClosingScene(ctx, scene, palette, w, h, localT, font, has3D);
      break;
    case 'orbit_3d':
    case 'kinetic':
    default:
      drawKineticOrOrbitScene(ctx, scene, palette, w, h, localT, font, has3D);
      break;
  }
  ctx.restore();

  if (scene.transition === 'wipe') {
    ctx.restore();
  }

  // Top progress rail inside safe zone
  const progMargin = w * APP_CONFIG.safeMarginX;
  const progW = w - progMargin * 2;
  const progY = h * 0.052;
  ctx.fillStyle = hexToRgba(palette.ink, 0.12);
  roundRectPath(ctx, progMargin, progY, progW, Math.max(4, h * 0.0042), 99);
  ctx.fill();
  ctx.fillStyle = palette.accent;
  roundRectPath(ctx, progMargin, progY, progW * (timeMs / Math.max(1, plan.durationMs)), Math.max(4, h * 0.0042), 99);
  ctx.fill();

  // Live word-highlighted captions
  if (showCaptions && plan.captions.length > 0) {
    const activeCaption =
      plan.captions.find((c) => timeMs >= c.startMs && timeMs < c.endMs) ||
      (timeMs >= plan.durationMs - 40 ? plan.captions[plan.captions.length - 1] : undefined);
    if (activeCaption) {
      drawHighlightedCaption(ctx, activeCaption.text, plan.words, timeMs, palette, w, h, font);
    }
  }

  ctx.restore();
}
