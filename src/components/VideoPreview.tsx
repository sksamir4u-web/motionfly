import { followSpeech, sceneIndex } from '../shared/motionCues.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import type { ScenePlan } from '../shared/sceneSchema.ts';
import { DEFAULT_PALETTES } from '../shared/deterministicPlanner.ts';
import { renderFrame } from '../shared/sceneRenderer.ts';
import { ThreeMotionLayer } from '../engine/threeBackdrop.ts';
import { computeVoiceEnvelope, startProceduralAudioMix } from '../engine/audioMix.ts';
import { preloadImage } from '../lib/imageTools.ts';
import { preloadSceneAssets } from '../lib/sceneAssets.ts';

interface VideoPreviewProps {
  plan: ScenePlan;
  voiceBuffer?: AudioBuffer | null;
  musicEnabled: boolean;
  logoUrl?: string | null;
  productImageUrl?: string | null;
  brandName?: string;
}

function formatTime(ms: number): string {
  const s = Math.max(0, ms / 1000);
  return `${Math.floor(s)}.${Math.floor((s % 1) * 10)}s`;
}

export function VideoPreview({
  plan: originalPlan,
  voiceBuffer,
  musicEnabled,
  logoUrl,
  productImageUrl,
  brandName,
}: VideoPreviewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const threeRef = useRef<ThreeMotionLayer | null>(null);
  const logoImgRef = useRef<HTMLImageElement | null>(null);
  const productImgRef = useRef<HTMLImageElement | null>(null);
  const sceneAssetsRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const rafRef = useRef<number>(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioHandleRef = useRef<{ startedAt: number; stop: () => void; setMuted: (m: boolean) => void } | null>(null);
  const playStartWallRef = useRef<number>(0);
  const playStartOffsetRef = useRef<number>(0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentMs, setCurrentMs] = useState(0);
  const [muted, setMuted] = useState(false);

  const voiceEnvelope = useMemo(() => computeVoiceEnvelope(voiceBuffer, 30), [voiceBuffer]);

  const plan = useMemo(() => followSpeech(originalPlan, voiceEnvelope, 30), [originalPlan, voiceEnvelope]);
  const width = 540;
  const height = 960;

  const paint = (timeMs: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const palette = plan.palette || DEFAULT_PALETTES[plan.style];
    const activeIdx = sceneIndex(plan, timeMs);
    const scene = plan.scenes[activeIdx] || plan.scenes[plan.scenes.length - 1];
    const localT = Math.max(0, Math.min(1, (timeMs - scene.startMs) / Math.max(100, scene.endMs - scene.startMs)));

    const drew3D = threeRef.current?.render({
      objectId: scene.object3d,
      particleStyle: scene.particles,
      cameraMove: scene.cameraMove,
      palette,
      localT,
      timeMs,
    });

    const envIdx = Math.min(voiceEnvelope.length - 1, Math.max(0, Math.floor((timeMs / 1000) * 30)));
    const voiceEnergy = voiceEnvelope.length > 0 ? voiceEnvelope[envIdx] : 0.25 + 0.15 * Math.sin(timeMs * 0.008);

    renderFrame(ctx, plan, timeMs, {
      width,
      height,
      showCaptions: true,
      threeCanvas: drew3D ? threeRef.current?.canvas : null,
      logoImage: logoImgRef.current,
      productImage: productImgRef.current,
      brandName,
      voiceEnergy,
      sceneAssets: sceneAssetsRef.current,
    });
  };

  const stopAudio = () => {
    audioHandleRef.current?.stop();
    audioHandleRef.current = null;
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  };

  const startPlayback = async (fromMs: number) => {
    stopAudio();
    cancelAnimationFrame(rafRef.current);

    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }

    const startMs = fromMs >= plan.durationMs - 100 ? 0 : fromMs;
    playStartOffsetRef.current = startMs;
    playStartWallRef.current = performance.now();
    setIsPlaying(true);

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
      audioCtxRef.current = ctx;
      audioHandleRef.current = startProceduralAudioMix({
        ctx,
        destination: ctx.destination,
        plan,
        voiceBuffer,
        musicEnabled,
        startOffsetSec: startMs / 1000,
        muted,
      });
    } catch {
      // Visual playback continues cleanly
    }

    const loop = () => {
      const clock = audioCtxRef.current;
      const handle = audioHandleRef.current;
      const elapsed = handle && clock?.state === 'running'
        ? Math.max(0, (clock.currentTime - handle.startedAt) * 1000)
        : performance.now() - playStartWallRef.current;
      const nextMs = Math.min(plan.durationMs, playStartOffsetRef.current + elapsed);
      setCurrentMs(nextMs);
      paint(nextMs);

      if (nextMs >= plan.durationMs) {
        stopAudio();
        setIsPlaying(false);
        return;
      }
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
  };

  const pausePlayback = () => {
    cancelAnimationFrame(rafRef.current);
    stopAudio();
    setIsPlaying(false);
  };

  useEffect(() => {
    threeRef.current = new ThreeMotionLayer(width, height);
    let active = true;
    const init = async () => {
      const [logoImg, productImg, assetsMap] = await Promise.all([
        preloadImage(logoUrl),
        preloadImage(productImageUrl),
        preloadSceneAssets(plan),
      ]);
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      if (!active) return;
      logoImgRef.current = logoImg;
      productImgRef.current = productImg;
      sceneAssetsRef.current = assetsMap;
      paint(0);
    };
    void init();

    return () => {
      active = false;
      cancelAnimationFrame(rafRef.current);
      stopAudio();
      threeRef.current?.dispose();
      threeRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, musicEnabled, logoUrl, productImageUrl, voiceEnvelope]);

  useEffect(() => {
    audioHandleRef.current?.setMuted(muted);
  }, [muted]);

  const handleTogglePlay = () => {
    if (isPlaying) pausePlayback();
    else void startPlayback(currentMs);
  };

  return (
    <div className="flex flex-col items-center gap-3 w-full">
      <div
        className="relative w-full max-w-[300px] sm:max-w-[320px] aspect-[9/16] rounded-2xl overflow-hidden bg-[#111116] shadow-[0_12px_40px_rgba(28,27,31,0.14)]"
        onClick={handleTogglePlay}
        role="button"
        tabIndex={0}
        aria-label={isPlaying ? 'Pause video preview' : 'Play video preview'}
        onKeyDown={(e) => {
          if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault();
            handleTogglePlay();
          }
        }}
      >
        <canvas ref={canvasRef} width={width} height={height} className="w-full h-full block cursor-pointer" />
        {!isPlaying && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/15">
            <span className="h-14 w-14 rounded-full bg-white/95 text-[#1C1B1F] flex items-center justify-center shadow-md">
              <Play className="h-6 w-6 ml-0.5 fill-current" />
            </span>
          </div>
        )}
      </div>

      <div className="w-full max-w-[320px] flex items-center gap-2">
        <button
          type="button"
          onClick={handleTogglePlay}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-white text-[#1C1B1F] border border-[#1C1B1F]/10 hover:bg-[#1C1B1F]/5 transition-colors cursor-pointer shrink-0"
        >
          {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}
        </button>

        <div className="flex-1 flex flex-col gap-1 min-w-0">
          <input
            type="range"
            min={0}
            max={plan.durationMs}
            step={50}
            value={Math.round(currentMs)}
            onChange={(e) => {
              const target = Number(e.target.value);
              setCurrentMs(target);
              paint(target);
              if (isPlaying) void startPlayback(target);
            }}
            aria-label="Seek video preview"
            className="w-full accent-[#3730A3] h-2 cursor-pointer"
          />
          <div className="flex justify-between text-[11px] text-[#5C5962] tabular-nums">
            <span>{formatTime(currentMs)}</span>
            <span>{formatTime(plan.durationMs)}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void startPlayback(0)}
          aria-label="Replay"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-white text-[#1C1B1F] border border-[#1C1B1F]/10 hover:bg-[#1C1B1F]/5 transition-colors cursor-pointer shrink-0"
        >
          <RotateCcw className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => setMuted((m) => !m)}
          aria-label={muted ? 'Unmute audio' : 'Mute audio'}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-white text-[#1C1B1F] border border-[#1C1B1F]/10 hover:bg-[#1C1B1F]/5 transition-colors cursor-pointer shrink-0"
        >
          {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
}
