import { guardedExport, recordFrames } from './renderGuard.ts';
import { followSpeech, sceneIndex } from '../shared/motionCues.ts';
import { APP_CONFIG, type ScenePlan } from '../shared/sceneSchema.ts';
import { DEFAULT_PALETTES } from '../shared/deterministicPlanner.ts';
import { renderFrame } from '../shared/sceneRenderer.ts';
import { ThreeMotionLayer } from './threeBackdrop.ts';
import { computeVoiceEnvelope, startProceduralAudioMix } from './audioMix.ts';
import { preloadImage } from '../lib/imageTools.ts';

export interface SupportedCodecInfo {
  supported: boolean;
  mimeType: string;
  extension: 'mp4' | 'webm';
  label: string;
}

/**
 * Detects real browser MediaRecorder codec support.
 * Uses native MP4 when supported; labels WebM honestly otherwise (never renames WebM to MP4).
 */
export function detectExportCodec(preferWebm = false): SupportedCodecInfo {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return { supported: false, mimeType: '', extension: 'webm', label: 'Unavailable' };
  }

  const mp4Candidates: Array<{ mimeType: string; extension: 'mp4' | 'webm'; label: string }> = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4', label: 'MP4' },
    { mimeType: 'video/mp4', extension: 'mp4', label: 'MP4' },
  ];
  const webmCandidates: Array<{ mimeType: string; extension: 'mp4' | 'webm'; label: string }> = [
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm', label: 'WebM' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm', label: 'WebM' },
    { mimeType: 'video/webm', extension: 'webm', label: 'WebM' },
  ];

  const candidates = preferWebm
    ? [...webmCandidates, ...mp4Candidates]
    : [...mp4Candidates, ...webmCandidates];

  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) {
      return { supported: true, ...c };
    }
  }

  return { supported: false, mimeType: '', extension: 'webm', label: 'Unsupported' };
}

/**
 * Probes the real playable duration of a freshly recorded Blob when the browser
 * reports a finite duration (WebM files recorded by MediaRecorder may report Infinity).
 */
export async function probeExportedBlobDurationMs(blob: Blob): Promise<number | null> {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return null;
  const probeUrl = URL.createObjectURL(blob);
  try {
    return await new Promise<number | null>((resolve) => {
      const vid = document.createElement('video');
      vid.preload = 'metadata';
      vid.muted = true;
      vid.playsInline = true;
      let settled = false;
      const done = (val: number | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        vid.onloadedmetadata = null;
        vid.onerror = null;
        vid.removeAttribute('src');
        vid.load();
        resolve(val);
      };
      const timer = window.setTimeout(() => done(null), 2500);
      vid.onloadedmetadata = () => {
        const d = vid.duration;
        done(Number.isFinite(d) && d > 0 ? Math.round(d * 1000) : null);
      };
      vid.onerror = () => done(null);
      vid.src = probeUrl;
    });
  } finally {
    URL.revokeObjectURL(probeUrl);
  }
}

export interface BrowserExportResult {
  blob: Blob;
  url: string;
  mimeType: string;
  extension: 'mp4' | 'webm';
  durationMs: number;
  width: number;
  height: number;
}

/**
 * Renders 1080x1920 30 FPS Instagram Reel output locally using:
 * Three.js 3D hero objects & particles + Codex-tier Canvas 2D motion graphics + Brand Logo/Product + Voice-Reactive Audio Mix.
 */
export async function exportVideoInBrowser(params: {
  plan: ScenePlan;
  voiceBuffer?: AudioBuffer | null;
  musicEnabled: boolean;
  logoUrl?: string | null;
  productImageUrl?: string | null;
  brandName?: string;
  onProgress?: (fraction: number, stage: 'rendering' | 'checking_video') => void;
  signal?: AbortSignal;
}): Promise<BrowserExportResult> {
  return guardedExport(params.signal, params.plan.durationMs, params.onProgress,
    (signal, progress, recovery) => renderAttempt(params, signal, progress, recovery));
}

async function renderAttempt(params: Parameters<typeof exportVideoInBrowser>[0], signal: AbortSignal,
  progress: NonNullable<typeof params.onProgress>, recovery: boolean): Promise<BrowserExportResult> {
  const releases: Array<()=>void> = [];
  const cleanup = () => {
    while (releases.length) {
      try { releases.pop()!(); } catch (error) { console.warn('Release render resource', error); }
    }
  };
  try {
  signal.throwIfAborted();
  const codec = detectExportCodec(recovery);
  if (!codec.supported) {
    throw new Error('This browser does not support video recording export. Try Chrome, Edge, or Firefox.');
  }

  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const [logoImage, productImage] = await Promise.all([
    preloadImage(params.logoUrl),
    preloadImage(params.productImageUrl),
  ]);
  const voiceEnvelope = computeVoiceEnvelope(params.voiceBuffer, APP_CONFIG.fps);

  params = { ...params, plan: followSpeech(params.plan, voiceEnvelope, APP_CONFIG.fps) };
  const width = APP_CONFIG.defaultWidth;
  const height = APP_CONFIG.defaultHeight;

  signal.throwIfAborted();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas context.');

  // Dedicated Three.js 3D backdrop layer (scales cleanly to 1080x1920 output)
  const threeLayer = recovery ? null : new ThreeMotionLayer(540, 960);
  releases.push(()=>threeLayer?.dispose());
  const palette = params.plan.palette || DEFAULT_PALETTES[params.plan.style];

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  signal.throwIfAborted();
  const audioCtx = new AudioCtx();
  releases.push(()=>{void audioCtx.close().catch(()=>{});});
  signal.addEventListener('abort',cleanup,{once:true});
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume();
    signal.throwIfAborted();
  }
  const audioDest = audioCtx.createMediaStreamDestination();

  const paintAt = (timeMs: number) => {
    const activeIdx = sceneIndex(params.plan, timeMs);
    const scene = params.plan.scenes[activeIdx] || params.plan.scenes[params.plan.scenes.length - 1];
    const localT = Math.max(0, Math.min(1, (timeMs - scene.startMs) / Math.max(100, scene.endMs - scene.startMs)));

    const drew3D = threeLayer?.render({
      objectId: scene.object3d,
      particleStyle: scene.particles,
      cameraMove: scene.cameraMove,
      palette,
      localT,
      timeMs,
    });

    const envIdx = Math.min(voiceEnvelope.length - 1, Math.max(0, Math.floor((timeMs / 1000) * APP_CONFIG.fps)));
    const voiceEnergy = voiceEnvelope.length > 0 ? voiceEnvelope[envIdx] : 0.25 + 0.15 * Math.sin(timeMs * 0.008);

    renderFrame(ctx, params.plan, timeMs, {
      width,
      height,
      showCaptions: true,
      threeCanvas: drew3D && threeLayer ? threeLayer.canvas : null,
      logoImage,
      productImage,
      brandName: params.brandName,
      voiceEnergy,
    });
  };

  paintAt(0);

  const videoStream = canvas.captureStream(APP_CONFIG.fps);
  releases.push(()=>videoStream.getTracks().forEach(track=>track.stop()));
  const combined = new MediaStream([
    ...videoStream.getVideoTracks(),
    ...audioDest.stream.getAudioTracks(),
  ]);

  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(combined, {
    mimeType: codec.mimeType,
    videoBitsPerSecond: recovery ? 3_500_000 : 5_000_000,
    audioBitsPerSecond: 128_000,
  });

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const audioHandle = startProceduralAudioMix({
    ctx: audioCtx,
    destination: audioDest,
    plan: params.plan,
    voiceBuffer: params.voiceBuffer,
    musicEnabled: params.musicEnabled,
    startOffsetSec: 0,
    muted: false,
  });

  const durationMs = params.plan.durationMs;

  releases.push(()=>audioHandle.stop());
  await recordFrames({
    recorder, duration: durationMs, signal, progress, cleanup,
    clock: () => (audioCtx.currentTime - audioHandle.startedAt) * 1000,
    paint: paintAt,
  });
  signal.throwIfAborted();
  const blob = new Blob(chunks, { type: codec.mimeType });
  if (blob.size < 1024) throw new Error('Exported file was empty. Please retry.');
  const actualDurationMs = await probeExportedBlobDurationMs(blob);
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
