import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Pause,
  Play,
  PlaySquare,
  Share2,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { SampleVideo } from '../lib/defaults.ts';
import { useFirebase } from '../lib/firebaseContext.tsx';

interface SampleReelsViewerProps {
  samples: SampleVideo[];
  audioUnlockNonce: number;
  onBack: () => void;
  onCreateLikeThis: (sample: SampleVideo) => void;
}

function toCloudinaryFramePoster(url: string | undefined | null): string {
  if (!url) return '';
  const clean = url.trim();
  if (!clean.includes('res.cloudinary.com') || !clean.includes('/video/upload/')) return '';
  const withFrame = /\/video\/upload\/[^/]*so_[^/]+\//.test(clean)
    ? clean
    : clean.replace('/video/upload/', '/video/upload/so_2,f_jpg,q_auto:good,w_720/');
  return withFrame.replace(/\.(mp4|webm|mov|m4v)(\?.*)?$/i, '.jpg$2');
}

function isValidVideoUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  return /^https?:\/\//i.test(url.trim());
}

function resolvePoster(sample: SampleVideo): string {
  return (
    toCloudinaryFramePoster(sample.thumbnailUrl) ||
    toCloudinaryFramePoster(sample.videoUrl) ||
    (sample.thumbnailUrl?.trim() ?? '')
  );
}

interface ReelSlideProps {
  sample: SampleVideo;
  index: number;
  total: number;
  isActive: boolean;
  isNearby: boolean;
  isMuted: boolean;
  autoplayBlocked: boolean;
  showScrollHint: boolean;
  ctaLabel: string;
  onToggleMute: () => void;
  onUnmuteAndPlay: () => void;
  onAutoplayBlocked: (blocked: boolean) => void;
  onCreateLikeThis: (sample: SampleVideo) => void;
  onShare: (sample: SampleVideo) => void;
  copiedId: string | null;
}

function ReelSlide({
  sample,
  index,
  total,
  isActive,
  isNearby,
  isMuted,
  autoplayBlocked,
  showScrollHint,
  ctaLabel,
  onToggleMute,
  onUnmuteAndPlay,
  onAutoplayBlocked,
  onCreateLikeThis,
  onShare,
  copiedId,
}: ReelSlideProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const flashTimerRef = useRef<number | null>(null);

  const [isPausedByUser, setIsPausedByUser] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [progress, setProgress] = useState(0);
  const [videoError, setVideoError] = useState(false);
  const [flashIcon, setFlashIcon] = useState<'play' | 'pause' | null>(null);

  const hasVideo = isValidVideoUrl(sample.videoUrl) && !videoError;
  const posterUrl = useMemo(() => resolvePoster(sample), [sample]);

  const showFlash = useCallback((kind: 'play' | 'pause') => {
    setFlashIcon(kind);
    if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    flashTimerRef.current = window.setTimeout(() => setFlashIcon(null), 650);
  }, []);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
    };
  }, []);

  // Reset user pause when sliding away or back into this reel
  useEffect(() => {
    if (!isActive) {
      setIsPausedByUser(false);
      setProgress(0);
      setFlashIcon(null);
      const v = videoRef.current;
      if (v) {
        v.pause();
        try {
          v.currentTime = 0;
        } catch {
          // Ignore seek errors before metadata loads
        }
      }
    }
  }, [isActive]);

  // Keep muted property synchronized with global reel audio preference
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = isMuted;
  }, [isMuted]);

  // Auto-play active reel (with sound when permitted; fall back to muted playback if blocked)
  useEffect(() => {
    if (!isActive || !hasVideo || isPausedByUser) return;
    const v = videoRef.current;
    if (!v) return;

    let cancelled = false;
    const attemptPlay = async () => {
      v.muted = isMuted;
      try {
        await v.play();
        if (!cancelled) {
          onAutoplayBlocked(false);
          setIsPlaying(true);
        }
      } catch (err: unknown) {
        if (cancelled) return;
        const name = err instanceof Error ? err.name : '';
        // If browser blocked unmuted autoplay, gracefully fall back to muted autoplay
        if (!isMuted && (name === 'NotAllowedError' || name === 'AbortError' || name === '')) {
          v.muted = true;
          onAutoplayBlocked(true);
          try {
            await v.play();
            if (!cancelled) setIsPlaying(true);
          } catch {
            if (!cancelled) setIsPlaying(false);
          }
        } else {
          setIsPlaying(false);
        }
      }
    };

    void attemptPlay();
    return () => {
      cancelled = true;
    };
  }, [isActive, hasVideo, isPausedByUser, isMuted, onAutoplayBlocked]);

  const handleTogglePlay = () => {
    if (!hasVideo) return;
    const v = videoRef.current;
    if (!v) return;

    // If playback was muted due to autoplay restriction, first tap unlocks sound cleanly
    if (isActive && autoplayBlocked && !v.paused) {
      onUnmuteAndPlay();
      return;
    }

    if (v.paused) {
      setIsPausedByUser(false);
      v.muted = isMuted;
      v.play()
        .then(() => {
          onAutoplayBlocked(false);
          setIsPlaying(true);
        })
        .catch(() => {
          v.muted = true;
          onAutoplayBlocked(true);
          v.play().catch(() => {});
        });
      showFlash('play');
    } else {
      setIsPausedByUser(true);
      v.pause();
      setIsPlaying(false);
      showFlash('pause');
    }
  };

  return (
    <section
      data-reel-index={index}
      aria-label={`Sample reel ${index + 1} of ${total}: ${sample.title}`}
      className="relative h-full w-full shrink-0 snap-start snap-always flex items-center justify-center bg-black overflow-hidden"
    >
      {/* Desktop: centered 9:16 portrait stage; Mobile: edge-to-edge full viewport */}
      <div className="relative h-full w-full lg:h-[calc(100%-28px)] lg:max-h-[860px] lg:w-auto lg:aspect-[9/16] lg:rounded-[26px] lg:border lg:border-white/12 lg:shadow-[0_28px_80px_rgba(0,0,0,0.72)] overflow-hidden bg-[#0B0D14]">
        {hasVideo ? (
          <video
            ref={videoRef}
            src={sample.videoUrl}
            poster={posterUrl || undefined}
            playsInline
            loop
            preload={isActive ? 'auto' : isNearby ? 'metadata' : 'none'}
            muted={isMuted}
            onPlaying={() => {
              setIsPlaying(true);
              setIsBuffering(false);
            }}
            onPause={() => setIsPlaying(false)}
            onWaiting={() => setIsBuffering(true)}
            onCanPlay={() => setIsBuffering(false)}
            onError={() => setVideoError(true)}
            onTimeUpdate={(e) => {
              const el = e.currentTarget;
              if (el.duration > 0) {
                setProgress(Math.min(1, el.currentTime / el.duration));
              }
            }}
            className="h-full w-full object-cover select-none"
          />
        ) : (
          <div className="h-full w-full relative flex flex-col items-center justify-center px-6 text-center bg-gradient-to-br from-[#11152A] via-[#0B0D14] to-[#1A1330]">
            {posterUrl && (
              <img
                src={posterUrl}
                alt={sample.title}
                referrerPolicy="no-referrer"
                className="absolute inset-0 h-full w-full object-cover opacity-35"
              />
            )}
            <div className="relative z-10 max-w-xs space-y-3">
              <div className="mx-auto h-14 w-14 rounded-2xl bg-white/10 backdrop-blur-sm flex items-center justify-center text-white/85">
                <PlaySquare className="h-7 w-7" />
              </div>
              <p className="text-sm font-semibold text-white">{sample.title}</p>
              <p className="text-xs text-white/70">Video preview unavailable</p>
            </div>
          </div>
        )}

        {/* Top & bottom contrast scrims for legible controls over bright video frames */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-black/75 via-black/30 to-transparent"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-64 lg:h-52 bg-gradient-to-t from-black/90 via-black/55 to-transparent"
        />

        {/* Full-frame tap-to-pause / resume hit target */}
        {hasVideo && (
          <button
            type="button"
            onClick={handleTogglePlay}
            aria-label={isPlaying ? 'Pause reel' : 'Play reel'}
            className="absolute inset-0 z-10 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/60"
          />
        )}

        {/* Brief center feedback icon on tap */}
        {(flashIcon || (isPausedByUser && isActive && hasVideo)) && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
          >
            <div className="h-16 w-16 rounded-full bg-black/55 backdrop-blur-md text-white flex items-center justify-center border border-white/15 transition-transform duration-150 scale-100">
              {flashIcon === 'pause' || (isPausedByUser && !flashIcon) ? (
                <Pause className="h-7 w-7 fill-white" />
              ) : (
                <Play className="h-7 w-7 fill-white ml-0.5" />
              )}
            </div>
          </div>
        )}

        {/* Subtle buffering spinner only when active and waiting */}
        {isActive && isBuffering && hasVideo && !isPausedByUser && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center"
          >
            <span className="h-9 w-9 rounded-full border-2 border-white/25 border-t-white animate-spin" />
          </div>
        )}

        {/* Tap for Sound prompt shown only when browser blocked unmuted autoplay */}
        {isActive && autoplayBlocked && hasVideo && (
          <div className="absolute top-[74px] left-1/2 -translate-x-1/2 z-30">
            <button
              type="button"
              onClick={onUnmuteAndPlay}
              className="min-h-[40px] px-4 rounded-full bg-black/70 hover:bg-black/85 backdrop-blur-md border border-white/25 text-white text-xs font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer shadow-lg transition-transform duration-150 active:scale-95"
            >
              <VolumeX className="h-4 w-4 text-white" />
              <span>Tap for Sound</span>
            </button>
          </div>
        )}

        {/* Right-side vertical Reels action rail (thumb zone) */}
        <div className="absolute right-3 bottom-[calc(108px+env(safe-area-inset-bottom))] lg:bottom-6 z-30 flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={isMuted || autoplayBlocked ? 'Unmute reels' : 'Mute reels'}
            className="flex flex-col items-center gap-1 cursor-pointer group"
          >
            <span className="h-11 w-11 rounded-full bg-black/50 group-hover:bg-black/70 backdrop-blur-md border border-white/15 text-white flex items-center justify-center transition-colors">
              {isMuted || autoplayBlocked ? (
                <VolumeX className="h-5 w-5" />
              ) : (
                <Volume2 className="h-5 w-5" />
              )}
            </span>
            <span className="text-[10px] font-semibold text-white/90 drop-shadow">
              {isMuted || autoplayBlocked ? 'Muted' : 'Sound'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onShare(sample)}
            aria-label={`Share ${sample.title}`}
            className="flex flex-col items-center gap-1 cursor-pointer group"
          >
            <span className="h-11 w-11 rounded-full bg-black/50 group-hover:bg-black/70 backdrop-blur-md border border-white/15 text-white flex items-center justify-center transition-colors">
              {copiedId === sample.id ? (
                <Check className="h-5 w-5 text-emerald-400" />
              ) : (
                <Share2 className="h-5 w-5" />
              )}
            </span>
            <span className="text-[10px] font-semibold text-white/90 drop-shadow">
              {copiedId === sample.id ? 'Copied' : 'Share'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onCreateLikeThis(sample)}
            aria-label={`Create reel like ${sample.title}`}
            className="flex flex-col items-center gap-1 cursor-pointer group"
          >
            <span className="h-11 w-11 rounded-full bg-indigo-600 group-hover:bg-indigo-500 border border-white/20 text-white flex items-center justify-center shadow-lg transition-colors">
              <Sparkles className="h-5 w-5" />
            </span>
            <span className="text-[10px] font-semibold text-white/90 drop-shadow">
              Create
            </span>
          </button>
        </div>

        {/* Bottom-left clean caption overlay (zero pills) */}
        <div className="pointer-events-none absolute left-4 right-[74px] bottom-[calc(98px+env(safe-area-inset-bottom))] lg:bottom-6 z-30 space-y-2.5 text-white">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-white/80 tracking-wide">
            <span className="truncate">{sample.category || 'Sample'}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums shrink-0">{sample.durationSec}s</span>
            <span aria-hidden="true">·</span>
            <span className="shrink-0">9:16</span>
          </div>

          <div className="space-y-1">
            <h2 className="font-display text-base font-bold leading-snug line-clamp-1 drop-shadow">
              {sample.title}
            </h2>
            {sample.description && (
              <p className="text-xs text-white/82 leading-relaxed line-clamp-2 drop-shadow">
                {sample.description}
              </p>
            )}
          </div>

          <div className="pointer-events-auto flex items-center gap-3 pt-0.5">
            <button
              type="button"
              onClick={() => onCreateLikeThis(sample)}
              className="min-h-[40px] px-4 rounded-xl bg-white hover:bg-white/92 text-[#141624] text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shadow-lg transition-transform duration-150 active:scale-95"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#3730A3]" />
              <span>{ctaLabel}</span>
            </button>
          </div>
        </div>

        {/* Swipe up hint shown only on the first reel */}
        {showScrollHint && index === 0 && total > 1 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-[calc(86px+env(safe-area-inset-bottom))] lg:hidden z-20 flex flex-col items-center text-white/75"
          >
            <ChevronUp className="h-4 w-4 animate-bounce" />
          </div>
        )}

        {/* Compositor-only video playback progress track */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-[calc(82px+env(safe-area-inset-bottom))] lg:bottom-0 z-30 h-[2.5px] bg-white/20 overflow-hidden"
        >
          <div
            className="h-full w-full bg-white origin-left"
            style={{ transform: `scaleX(${isActive ? progress : 0})` }}
          />
        </div>
      </div>
    </section>
  );
}

export function SampleReelsViewer({
  samples,
  audioUnlockNonce,
  onBack,
  onCreateLikeThis,
}: SampleReelsViewerProps) {
  const { visitorPricing, user, profile } = useFirebase();
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  // Sound starts ON by default so clicking "Sample" plays reel 1 with audio immediately
  const [isMuted, setIsMuted] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [hasScrolled, setHasScrolled] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Re-enable sound intent whenever user taps the Sample nav button again
  useEffect(() => {
    if (audioUnlockNonce > 0) {
      setIsMuted(false);
      setAutoplayBlocked(false);
    }
  }, [audioUnlockNonce]);

  const orderedSamples = useMemo(() => {
    if (samples.length === 0) return [];
    // Keep playable samples first so the opening reel always auto-plays smoothly
    const playable = samples.filter((s) => isValidVideoUrl(s.videoUrl));
    const other = samples.filter((s) => !isValidVideoUrl(s.videoUrl));
    return [...playable, ...other];
  }, [samples]);

  // Honor ?reel=<id> query param when a shared reel link is opened
  useEffect(() => {
    if (orderedSamples.length === 0 || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const targetId = params.get('reel');
    if (!targetId) return;
    const idx = orderedSamples.findIndex((s) => s.id === targetId);
    if (idx > 0 && scrollContainerRef.current) {
      const targetEl = scrollContainerRef.current.querySelector<HTMLElement>(
        `[data-reel-index="${idx}"]`
      );
      targetEl?.scrollIntoView({ behavior: 'auto' });
      setActiveIndex(idx);
      setHasScrolled(true);
    }
  }, [orderedSamples]);

  // Track which reel occupies the viewport via IntersectionObserver
  useEffect(() => {
    const root = scrollContainerRef.current;
    if (!root || orderedSamples.length === 0) return;

    const slides = Array.from(root.querySelectorAll<HTMLElement>('[data-reel-index]'));
    if (slides.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx = -1;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > bestRatio) {
            bestRatio = entry.intersectionRatio;
            const raw = entry.target.getAttribute('data-reel-index');
            if (raw !== null) bestIdx = Number(raw);
          }
        }
        if (bestIdx >= 0 && bestRatio >= 0.6) {
          setActiveIndex((prev) => {
            if (prev !== bestIdx && bestIdx > 0) setHasScrolled(true);
            return bestIdx;
          });
        }
      },
      { root, threshold: [0.6, 0.85] }
    );

    slides.forEach((slide) => observer.observe(slide));
    return () => observer.disconnect();
  }, [orderedSamples]);

  const scrollToIndex = useCallback(
    (nextIndex: number) => {
      const root = scrollContainerRef.current;
      if (!root || orderedSamples.length === 0) return;
      const clamped = Math.max(0, Math.min(orderedSamples.length - 1, nextIndex));
      const target = root.querySelector<HTMLElement>(`[data-reel-index="${clamped}"]`);
      target?.scrollIntoView({ behavior: 'smooth' });
      setActiveIndex(clamped);
      if (clamped > 0) setHasScrolled(true);
    },
    [orderedSamples.length]
  );

  // Desktop keyboard navigation: ArrowDown / ArrowUp / M to mute
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault();
        scrollToIndex(activeIndex + 1);
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault();
        scrollToIndex(activeIndex - 1);
      } else if (e.key === 'm' || e.key === 'M') {
        setIsMuted((prev) => !prev);
        setAutoplayBlocked(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, scrollToIndex]);

  const handleToggleMute = useCallback(() => {
    if (autoplayBlocked) {
      setIsMuted(false);
      setAutoplayBlocked(false);
      return;
    }
    setIsMuted((prev) => !prev);
  }, [autoplayBlocked]);

  const handleUnmuteAndPlay = useCallback(() => {
    setIsMuted(false);
    setAutoplayBlocked(false);
  }, []);

  const handleShare = useCallback(async (sample: SampleVideo) => {
    const shareUrl = `${window.location.origin}/samples?reel=${encodeURIComponent(sample.id)}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: sample.title, text: sample.description, url: shareUrl });
        return;
      }
    } catch {
      // User cancelled native share sheet; fall through to clipboard copy silently
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedId(sample.id);
      window.setTimeout(() => setCopiedId((curr) => (curr === sample.id ? null : curr)), 2000);
    } catch {
      // Clipboard unavailable in restricted context
    }
  }, []);

  const hasCredits = Boolean(user && ((profile?.creditsRemaining ?? 0) > 0 || profile?.role === 'admin'));
  const ctaLabel = hasCredits
    ? 'Create Like This'
    : `Start Now ${visitorPricing.perVideoFormatted}`;

  if (orderedSamples.length === 0) {
    return (
      <div className="fixed inset-0 lg:left-[240px] z-30 bg-[#05060B] text-white flex flex-col items-center justify-center px-6 text-center pb-[calc(84px+env(safe-area-inset-bottom))] lg:pb-0">
        <div className="max-w-sm space-y-4">
          <div className="mx-auto h-14 w-14 rounded-2xl bg-white/10 flex items-center justify-center">
            <PlaySquare className="h-7 w-7 text-white/80" />
          </div>
          <h1 className="font-display text-xl font-bold">No sample reels yet</h1>
          <p className="text-sm text-white/70 leading-relaxed">
            New vertical sample reels will appear here as soon as they are published.
          </p>
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] px-5 rounded-xl bg-white text-[#141624] text-sm font-bold cursor-pointer hover:bg-white/90"
          >
            Back to Studio
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 lg:left-[240px] z-30 bg-black text-white overflow-hidden">
      {/* Minimal floating top bar */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-40 px-3 sm:px-5 pt-[calc(10px+env(safe-area-inset-top))] flex items-center justify-between gap-3">
        <div className="pointer-events-auto flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to home"
            className="h-10 w-10 rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md border border-white/15 text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="flex items-center gap-2 text-sm text-white drop-shadow min-w-0">
            <span className="font-display font-bold truncate">Sample Reels</span>
            <span aria-hidden="true" className="text-white/50">·</span>
            <span className="text-xs font-medium text-white/80 tabular-nums shrink-0">
              {activeIndex + 1} / {orderedSamples.length}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleToggleMute}
          aria-label={isMuted || autoplayBlocked ? 'Unmute audio' : 'Mute audio'}
          className="pointer-events-auto h-10 w-10 rounded-full bg-black/45 hover:bg-black/70 backdrop-blur-md border border-white/15 text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors"
        >
          {isMuted || autoplayBlocked ? (
            <VolumeX className="h-4.5 w-4.5" />
          ) : (
            <Volume2 className="h-4.5 w-4.5" />
          )}
        </button>
      </div>

      {/* Desktop vertical prev / next controls outside the 9:16 portrait frame */}
      {orderedSamples.length > 1 && (
        <div className="hidden lg:flex fixed right-7 top-1/2 -translate-y-1/2 z-40 flex-col gap-2.5">
          <button
            type="button"
            onClick={() => scrollToIndex(activeIndex - 1)}
            disabled={activeIndex === 0}
            aria-label="Previous reel"
            className="h-11 w-11 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 disabled:cursor-not-allowed border border-white/15 text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            <ChevronUp className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => scrollToIndex(activeIndex + 1)}
            disabled={activeIndex >= orderedSamples.length - 1}
            aria-label="Next reel"
            className="h-11 w-11 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 disabled:cursor-not-allowed border border-white/15 text-white flex items-center justify-center cursor-pointer transition-colors"
          >
            <ChevronDown className="h-5 w-5" />
          </button>
        </div>
      )}

      {/* Full-height Instagram Reels vertical snap-scroll feed */}
      <div
        ref={scrollContainerRef}
        className="h-full w-full overflow-y-scroll snap-y snap-mandatory overscroll-y-contain no-scrollbar"
      >
        {orderedSamples.map((sample, idx) => (
          <ReelSlide
            key={sample.id}
            sample={sample}
            index={idx}
            total={orderedSamples.length}
            isActive={idx === activeIndex}
            isNearby={Math.abs(idx - activeIndex) <= 1}
            isMuted={isMuted}
            autoplayBlocked={autoplayBlocked}
            showScrollHint={!hasScrolled}
            ctaLabel={ctaLabel}
            onToggleMute={handleToggleMute}
            onUnmuteAndPlay={handleUnmuteAndPlay}
            onAutoplayBlocked={setAutoplayBlocked}
            onCreateLikeThis={onCreateLikeThis}
            onShare={handleShare}
            copiedId={copiedId}
          />
        ))}
      </div>
    </div>
  );
}
