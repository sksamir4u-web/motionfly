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
export function detectExportCodec(): SupportedCodecInfo {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return { supported: false, mimeType: '', extension: 'webm', label: 'Unavailable' };
  }

  const candidates: Array<{ mimeType: string; extension: 'mp4' | 'webm'; label: string }> = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', extension: 'mp4', label: 'MP4' },
    { mimeType: 'video/mp4', extension: 'mp4', label: 'MP4' },
    { mimeType: 'video/webm;codecs=vp9,opus', extension: 'webm', label: 'WebM' },
    { mimeType: 'video/webm;codecs=vp8,opus', extension: 'webm', label: 'WebM' },
    { mimeType: 'video/webm', extension: 'webm', label: 'WebM' },
  ];

  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) {
      return { supported: true, ...c };
    }
  }

  return { supported: false, mimeType: '', extension: 'webm', label: 'Unsupported' };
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
  const codec = detectExportCodec();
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

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas context.');

  // Dedicated Three.js 3D backdrop layer (scales cleanly to 1080x1920 output)
  const threeLayer = new ThreeMotionLayer(540, 960);
  const palette = params.plan.palette || DEFAULT_PALETTES[params.plan.style];

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const audioCtx = new AudioCtx();
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume().catch(() => {});
  }
  const audioDest = audioCtx.createMediaStreamDestination();

  const paintAt = (timeMs: number) => {
    const activeIdx = sceneIndex(params.plan, timeMs);
    const scene = params.plan.scenes[activeIdx] || params.plan.scenes[params.plan.scenes.length - 1];
    const localT = Math.max(0, Math.min(1, (timeMs - scene.startMs) / Math.max(100, scene.endMs - scene.startMs)));

    const drew3D = threeLayer.render({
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
      threeCanvas: drew3D ? threeLayer.canvas : null,
      logoImage,
      productImage,
      brandName: params.brandName,
      voiceEnergy,
    });
  };

  paintAt(0);

  const videoStream = canvas.captureStream(APP_CONFIG.fps);
  const combined = new MediaStream([
    ...videoStream.getVideoTracks(),
    ...audioDest.stream.getAudioTracks(),
  ]);

  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(combined, {
    mimeType: codec.mimeType,
    videoBitsPerSecond: 5_000_000,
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

  return new Promise<BrowserExportResult>((resolve, reject) => {
    let rafId = 0;
    let settled = false;

    const cleanup = () => {
      cancelAnimationFrame(rafId);
      audioHandle.stop();
      videoStream.getTracks().forEach((t) => t.stop());
      threeLayer.dispose();
      void audioCtx.close().catch(() => {});
    };

    if (params.signal) {
      params.signal.addEventListener(
        'abort',
        () => {
          if (settled) return;
          settled = true;
          try {
            recorder.stop();
          } catch {
            // ignore
          }
          cleanup();
          reject(new Error('Export cancelled.'));
        },
        { once: true }
      );
    }

    recorder.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Export failed during recording. Please retry.'));
    };

    recorder.onstop = () => {
      if (settled) return;
      settled = true;
      params.onProgress?.(1, 'checking_video');
      cleanup();

      const blob = new Blob(chunks, { type: codec.mimeType });
      if (blob.size < 1024) {
        reject(new Error('Exported video file was empty. Please retry.'));
        return;
      }

      resolve({
        blob,
        url: URL.createObjectURL(blob),
        mimeType: codec.mimeType,
        extension: codec.extension,
        durationMs,
        width,
        height,
      });
    };

    recorder.start(150);
    const startWall = performance.now();

    const tick = () => {
      if (settled) return;
      const elapsed = audioCtx.state === 'running'
        ? Math.max(0, (audioCtx.currentTime - audioHandle.startedAt) * 1000)
        : performance.now() - startWall;
      const t = Math.min(durationMs, elapsed);
      paintAt(t);
      params.onProgress?.(t / Math.max(1, durationMs), 'rendering');

      if (elapsed >= durationMs + 60) {
        params.onProgress?.(0.99, 'checking_video');
        try {
          recorder.stop();
        } catch {
          // ignore
        }
        return;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  });
}
