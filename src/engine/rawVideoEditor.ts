import {cueAt,sceneIndex} from '../shared/motionCues.ts';
import {illustrate} from '../shared/illustrations.ts';
import { guardedExport, recordFrames } from './renderGuard.ts';
import { drawBrandOverlay } from '../shared/sceneRenderer.ts';
import { preloadImage } from '../lib/imageTools.ts';
import { APP_CONFIG, type ScenePlan } from '../shared/sceneSchema.ts';
import { DEFAULT_PALETTES, splitGraphemes } from '../shared/deterministicPlanner.ts';
import { detectExportCodec, type BrowserExportResult } from './browserExporter.ts';
import { startProceduralAudioMix } from './audioMix.ts';
import { patchWebmDuration, probeDurationWithSeekMs } from './mp4Encoder.ts';

export type RawVideoFraming = 'cover' | 'blur_fit';

export interface RawVideoInfo {
  durationMs: number;
  width: number;
  height: number;
  url: string;
}

export async function probeRawVideoFile(file: File): Promise<RawVideoInfo> {
  const url = URL.createObjectURL(file);
  return new Promise<RawVideoInfo>((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = url;

    const timer = window.setTimeout(() => {
      URL.revokeObjectURL(url);
      reject(new Error('Timed out reading video metadata.'));
    }, 10000);

    video.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const durationMs = Math.round((video.duration || 0) * 1000);
      if (!Number.isFinite(durationMs) || durationMs <= 0) {
        URL.revokeObjectURL(url);
        reject(new Error('Could not determine video duration.'));
        return;
      }
      resolve({
        durationMs,
        width: video.videoWidth || 1080,
        height: video.videoHeight || 1920,
        url,
      });
    };

    video.onerror = () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(url);
      reject(new Error('This video format could not be decoded by your browser. Try MP4 (H.264) or WebM.'));
    };
  });
}

function wrapCaptionLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (ctx.measureText(w).width > maxWidth) {
        // Grapheme-safe fallback for very long Hindi/English words
        let chunk = '';
        for (const ch of splitGraphemes(w)) {
          if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        current = chunk;
      } else {
        current = w;
      }
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 3);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Edits a user's raw 30-40s video directly in the browser to Full HD 1080x1920:
 * - Smart 9:16 framing (Full Crop or Blurred Studio Fit for horizontal clips)
 * - Animated hook banner from OpenAI scene direction
 * - Word-synced / caption-synced Hindi, Hinglish & English captions
 * - Subtle contrast polish, vignette, and top progress bar
 * - Preserves original video audio + mixes optional ducked background music
 */
export async function exportRawVideoInBrowser(params: {
  videoFile: File;
  logoUrl?: string | null;
  productImageUrl?: string | null;
  brandName?: string;
  plan: ScenePlan;
  voiceBuffer?: AudioBuffer | null;
  framing: RawVideoFraming;
  showCaptions: boolean;
  musicEnabled: boolean;
  onProgress?: (fraction: number, stage: 'rendering' | 'checking_video') => void;
  signal?: AbortSignal;
}): Promise<BrowserExportResult> {
  return guardedExport(params.signal, params.plan.durationMs, params.onProgress,
    (signal, progress, recovery) => renderAttempt(params, signal, progress, recovery));
}

async function renderAttempt(params: Parameters<typeof exportRawVideoInBrowser>[0], signal: AbortSignal,
  progress: NonNullable<typeof params.onProgress>, recovery: boolean): Promise<BrowserExportResult> {
  const releases: Array<()=>void> = [];
  const cleanup = () => {
    while (releases.length) {
      try { releases.pop()!(); } catch (error) { console.warn('Release render resource', error); }
    }
  };
  try {
  signal.throwIfAborted();
  const codec = detectExportCodec(true);
  if (!codec.supported) {
    throw new Error('This browser does not support Full HD video export. Try Chrome, Edge, or Firefox.');
  }

  if (document.fonts?.ready) {
    await document.fonts.ready;
  }

  const [logo, product] = await Promise.all([preloadImage(params.logoUrl), preloadImage(params.productImageUrl)]);
  const width = APP_CONFIG.defaultWidth; // 1080
  const height = APP_CONFIG.defaultHeight; // 1920

  signal.throwIfAborted();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas context.');

  const videoUrl = URL.createObjectURL(params.videoFile);
  const video = document.createElement('video');
  releases.push(()=>{video.pause(); video.removeAttribute('src'); video.load(); URL.revokeObjectURL(videoUrl);});
  video.src = videoUrl;
  video.playsInline = true;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';
  // Mute DOM video element if we already decoded its audio buffer (avoid doubling audio)
  video.muted = Boolean(params.voiceBuffer);

  await new Promise<void>((resolve, reject) => {
    signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
    const onReady = () => resolve();
    video.addEventListener('canplay', onReady, { once: true });
    video.addEventListener('error', () => reject(new Error('Could not load raw video for rendering.')), {
      once: true,
    });
    video.load();
  });

  const palette = params.plan.palette || DEFAULT_PALETTES[params.plan.style];
  const accentColor = palette.accent || '#4F46E5';
  const hookHeadline = params.plan.scenes[0]?.headline || '';
  const durationMs = Math.min(
    APP_CONFIG.maxDurationMs,
    Math.max(1000, Math.round((video.duration || params.plan.durationMs / 1000) * 1000))
  );

  const AudioCtx =
    window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  signal.throwIfAborted();
  const audioCtx = new AudioCtx();
  releases.push(()=>{void audioCtx.close().catch(()=>{});});
  signal.addEventListener('abort',cleanup,{once:true});
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume();
    signal.throwIfAborted();
  }
  const audioDest = audioCtx.createMediaStreamDestination();

  // If browser failed to decode audioBuffer beforehand, fall back to capturing video element audio
  let fallbackMediaSrc: MediaElementAudioSourceNode | null = null;
  if (!params.voiceBuffer) {
    try {
      video.muted = false;
      fallbackMediaSrc = audioCtx.createMediaElementSource(video);
      fallbackMediaSrc.connect(audioDest);
    } catch {
      // Video may have no audio track
    }
  }

  // Lightweight offscreen canvas for blur_fit backdrop (16x fewer pixels than full 1080x1920 blur)
  const bgCanvas = document.createElement('canvas');
  bgCanvas.width = 270;
  bgCanvas.height = 480;
  const bgCtx = bgCanvas.getContext('2d');

  const paintOverlayFrame = (timeMs: number) => {
    const vw = video.videoWidth || width;
    const vh = video.videoHeight || height;
    const targetAspect = width / height;
    const srcAspect = vw / vh;

    ctx.fillStyle = '#0D1020';
    ctx.fillRect(0, 0, width, height);

    if (params.framing === 'blur_fit' && Math.abs(srcAspect - targetAspect) > 0.15) {
      // Fast soft blurred studio backdrop
      if (bgCtx) {
        bgCtx.save();
        bgCtx.filter = 'blur(10px) brightness(0.62)';
        const bgScale = Math.max(bgCanvas.width / vw, bgCanvas.height / vh) * 1.1;
        const bw = vw * bgScale;
        const bh = vh * bgScale;
        bgCtx.drawImage(video, (bgCanvas.width - bw) / 2, (bgCanvas.height - bh) / 2, bw, bh);
        bgCtx.restore();
        ctx.drawImage(bgCanvas, 0, 0, width, height);
      }

      // Sharp foreground centered video with subtle drop shadow
      const fitScale = Math.min(width / vw, (height * 0.72) / vh);
      const fw = vw * fitScale;
      const fh = vh * fitScale;
      const fx = (width - fw) / 2;
      const fy = (height - fh) / 2 - 40;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.45)';
      ctx.shadowBlur = 42;
      drawRoundedRect(ctx, fx, fy, fw, fh, 28);
      ctx.clip();
      ctx.drawImage(video, fx, fy, fw, fh);
      ctx.restore();
    } else {
      // Full-bleed smart center crop to 1080x1920
      const scale = Math.max(width / vw, height / vh);
      const dw = vw * scale;
      const dh = vh * scale;
      ctx.save();
      ctx.filter = 'contrast(1.04) saturate(1.06)';
      ctx.drawImage(video, (width - dw) / 2, (height - dh) / 2, dw, dh);
      ctx.restore();
    }

    // Readability gradient overlays at top & bottom for captions/hook
    const topGrad = ctx.createLinearGradient(0, 0, 0, 340);
    topGrad.addColorStop(0, 'rgba(10, 12, 24, 0.52)');
    topGrad.addColorStop(1, 'rgba(10, 12, 24, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, width, 340);

    const botGrad = ctx.createLinearGradient(0, height - 620, 0, height);
    botGrad.addColorStop(0, 'rgba(10, 12, 24, 0)');
    botGrad.addColorStop(0.55, 'rgba(10, 12, 24, 0.55)');
    botGrad.addColorStop(1, 'rgba(10, 12, 24, 0.82)');
    ctx.fillStyle = botGrad;
    ctx.fillRect(0, height - 620, width, 620);

    // Top animated progress bar
    const frac = Math.max(0, Math.min(1, timeMs / Math.max(1, durationMs)));
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(0, 0, width, 10);
    ctx.fillStyle = accentColor;
    ctx.fillRect(0, 0, width * frac, 10);

    const hookEnd = Math.min(2000,durationMs*.45,params.plan.scenes[0]?.endMs??2000);
    const shot=params.plan.scenes[sceneIndex(params.plan,timeMs)];
    const marker=cueAt(params.plan,shot.startMs,timeMs);
    if(params.plan.creative && marker?.motif && timeMs>=hookEnd && timeMs-marker.ms<1480 && !product){
      ctx.save();
      ctx.translate(width*.205,height*.595);
      ctx.scale(width/1620,width/1620);
      illustrate(ctx,marker.motif,timeMs-marker.ms,.15,accentColor,marker.variation,marker.word);
      ctx.restore();
    }
    if (hookHeadline && timeMs < hookEnd) {
      const enter = Math.min(1, timeMs / 280);
      const exit = Math.min(1, (hookEnd - timeMs) / Math.min(500, hookEnd*.3));
      const alpha = enter * exit;
      const slideY = (1 - enter) * -28;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '800 44px "Bricolage Grotesque", "Noto Sans Devanagari", sans-serif';
      const lines = wrapCaptionLines(ctx, hookHeadline, width - 160).slice(0, 2);
      const lineH = 56;
      const boxH = lines.length * lineH + 40;
      const boxW = Math.min(width - 100, Math.max(360, ...lines.map((l) => ctx.measureText(l).width)) + 72);
      const bx = (width - boxW) / 2;
      const by = (logo || params.brandName ? height*.14 : 128) + slideY;

      ctx.fillStyle = accentColor;
      drawRoundedRect(ctx, bx, by, boxW, boxH, 24);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      lines.forEach((line, idx) => {
        ctx.fillText(line, width / 2, by + 20 + lineH * (idx + 0.5),boxW-60);
      });
      ctx.restore();
    }

    drawBrandOverlay(ctx, palette, width, height, logo, params.brandName,
      timeMs >= hookEnd || !hookHeadline ? product : null);

    // Dynamic synced captions at Reel-safe bottom area
    if (params.showCaptions) {
      const activeCue = params.plan.captions.find((c) => timeMs >= c.startMs && timeMs <= c.endMs);
      if (activeCue && activeCue.text.trim()) {
        ctx.save();
        ctx.font = '800 54px "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif';
        const lines = wrapCaptionLines(ctx, activeCue.text, width - 140);
        const lineH = 70;
        const totalH = lines.length * lineH;
        const centerY = height - 350 - totalH / 2;

        // Soft backing strip for crystal-clear readability over any video background
        const maxLineW = Math.max(240, ...lines.map((l) => ctx.measureText(l).width));
        const padX = 36;
        const padY = 22;
        ctx.fillStyle = 'rgba(12, 14, 28, 0.78)';
        drawRoundedRect(
          ctx,
          (width - (maxLineW + padX * 2)) / 2,
          centerY - padY,
          maxLineW + padX * 2,
          totalH + padY * 2,
          24
        );
        ctx.fill();

        // Thin top accent highlight bar on active caption box
        ctx.fillStyle = '#FDE68A';
        drawRoundedRect(
          ctx,
          width / 2 - 44,
          centerY - padY - 5,
          88,
          6,
          3
        );
        ctx.fill();

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        lines.forEach((line, idx) => {
          const y = centerY + lineH * (idx + 0.5);
          ctx.lineWidth = 6;
          ctx.strokeStyle = 'rgba(0,0,0,0.4)';
          ctx.strokeText(line, width / 2, y);
          ctx.fillStyle = '#FFFFFF';
          ctx.fillText(line, width / 2, y);
        });
        ctx.restore();
      }
    }
  };

  paintOverlayFrame(0);

  const videoStream = canvas.captureStream(APP_CONFIG.fps);
  const videoTrack = videoStream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
  releases.push(()=>videoStream.getTracks().forEach(track=>track.stop()));
  const combined = new MediaStream([
    ...videoStream.getVideoTracks(),
    ...audioDest.stream.getAudioTracks(),
  ]);

  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(combined, {
    mimeType: codec.mimeType,
    videoBitsPerSecond: recovery ? 3_500_000 : 5_000_000, // crisp Full HD 1080x1920 bitrate
    audioBitsPerSecond: 128_000,
  });

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const audioHandle = startProceduralAudioMix({
    ctx: audioCtx,
    destination: audioDest,
    plan: params.plan,
    voiceBuffer: params.voiceBuffer || null,
    musicEnabled: params.musicEnabled,
    startOffsetSec: 0,
    muted: false,
  });

  releases.push(()=>audioHandle.stop());
  await recordFrames({
    recorder, duration: durationMs, signal, progress, cleanup,
    play: () => video.play(),
    clock: () =>
      video.ended && (durationMs <= 2500 || video.currentTime * 1000 >= durationMs * 0.85)
        ? durationMs
        : video.currentTime * 1000,
    paint: paintOverlayFrame,
    requestFrame: () => videoTrack?.requestFrame?.(),
  });
  signal.throwIfAborted();
  const rawBlob = new Blob(chunks, { type: codec.mimeType });
  if (rawBlob.size < 1024) throw new Error('Exported file was empty. Please retry.');
  const blob = codec.extension === 'webm' ? await patchWebmDuration(rawBlob, durationMs) : rawBlob;
  const actualDurationMs = await probeDurationWithSeekMs(blob);
  if (actualDurationMs !== null && durationMs >= 3000 && actualDurationMs < durationMs * 0.65) {
    throw new Error(
      `Browser encoder produced a truncated ${(actualDurationMs / 1000).toFixed(1)}s clip (expected ${(durationMs / 1000).toFixed(1)}s). Retrying in compatibility mode.`
    );
  }
  return {blob, url: URL.createObjectURL(blob), mimeType: codec.mimeType,
    extension: codec.extension, durationMs: actualDurationMs && actualDurationMs >= durationMs * 0.65 ? actualDurationMs : durationMs, width, height};
  } finally {
    signal.removeEventListener('abort',cleanup);
    cleanup();
  }
}
