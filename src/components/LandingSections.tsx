import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  Check,
  Film,
  Layers,
  Mic,
  Play,
  SlidersHorizontal,
  Sparkles,
  Subtitles,
  Type,
  Volume2,
  Zap,
} from 'lucide-react';
import {
  HERO_STUDIO_IMAGE,
  SAMPLE_BUSINESS_IMAGE,
  SAMPLE_HINDI_IMAGE,
  type FeatureVideosSettings,
  type SampleVideo,
  type SubscriptionPlan,
} from '../lib/defaults.ts';
import type { BannerTargetTab } from './AllInOneBanner.tsx';

interface LandingSectionsProps {
  plans: SubscriptionPlan[];
  samples: SampleVideo[];
  featureVideos?: FeatureVideosSettings;
  onStartFree: () => void;
  onOpenMode: (tab: BannerTargetTab) => void;
  onBuyPlan: (planId: string) => void;
}

function toCloudinaryFramePoster(url: string | undefined | null): string {
  if (!url) return '';
  const clean = url.trim();
  if (!clean.includes('res.cloudinary.com') || !clean.includes('/video/upload/')) return '';
  const withFrame = /\/video\/upload\/[^/]*so_[^/]+\//.test(clean)
    ? clean
    : clean.replace('/video/upload/', '/video/upload/so_2,f_jpg,q_auto:good,w_540/');
  return withFrame.replace(/\.(mp4|webm|mov|m4v)(\?.*)?$/i, '.jpg$2');
}

function getSamplePosterInfo(
  sample: SampleVideo,
  fallbackPoster: string
): { posterUrl: string; useVideoFrame: boolean } {
  const fromThumb = toCloudinaryFramePoster(sample.thumbnailUrl);
  if (fromThumb) return { posterUrl: fromThumb, useVideoFrame: false };

  const fromVideo = toCloudinaryFramePoster(sample.videoUrl);
  if (fromVideo) return { posterUrl: fromVideo, useVideoFrame: false };

  if (sample.thumbnailUrl && sample.thumbnailUrl.trim()) {
    return { posterUrl: sample.thumbnailUrl.trim(), useVideoFrame: false };
  }

  if (sample.videoUrl && sample.videoUrl.trim()) {
    return { posterUrl: fallbackPoster, useVideoFrame: true };
  }

  return { posterUrl: fallbackPoster, useVideoFrame: false };
}

function SampleVideoCard({
  sample,
  fallbackPoster,
}: {
  sample: SampleVideo;
  fallbackPoster: string;
}) {
  const [playing, setPlaying] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const { posterUrl, useVideoFrame } = getSamplePosterInfo(sample, fallbackPoster);
  const resolvedPoster = imgFailed ? fallbackPoster : posterUrl;
  const hasVideo = Boolean(sample.videoUrl && sample.videoUrl.trim());
  const frameSrc =
    hasVideo && !sample.videoUrl!.includes('#t=')
      ? `${sample.videoUrl}#t=1.5`
      : sample.videoUrl || '';

  return (
    <article className="group w-[60vw] max-w-[230px] shrink-0 snap-start sm:w-[228px] sm:max-w-none bg-white rounded-2xl border border-[#141624]/10 overflow-hidden flex flex-col transition-all duration-300 hover:-translate-y-1.5 shadow-[0_6px_24px_rgba(20,22,36,0.06)] hover:shadow-[0_18px_40px_rgba(20,22,36,0.12)]">
      <div className="relative aspect-[9/16] bg-[#141624] overflow-hidden">
        {hasVideo && playing ? (
          <video
            src={sample.videoUrl}
            poster={resolvedPoster}
            controls
            autoPlay
            playsInline
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="relative w-full h-full">
            {useVideoFrame ? (
              <video
                src={frameSrc}
                poster={fallbackPoster}
                preload="auto"
                muted
                playsInline
                className="w-full h-full object-cover pointer-events-none"
              />
            ) : (
              <img
                src={resolvedPoster}
                alt={sample.title}
                referrerPolicy="no-referrer"
                onError={() => {
                  if (!imgFailed) setImgFailed(true);
                }}
                className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#141624]/80 via-[#141624]/15 to-transparent pointer-events-none" />
            {hasVideo && (
              <button
                type="button"
                onClick={() => setPlaying(true)}
                aria-label={`Play ${sample.title}`}
                className="absolute inset-0 flex items-center justify-center cursor-pointer group/play"
              >
                <span className="h-14 w-14 rounded-full bg-white/95 text-[#141624] shadow-[0_10px_30px_rgba(0,0,0,0.35)] flex items-center justify-center transition-transform duration-200 group-hover/play:scale-110">
                  <Play className="h-6 w-6 fill-[#3730A3] text-[#3730A3] ml-0.5" />
                </span>
              </button>
            )}
            <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-white text-[11px] pointer-events-none">
              <span className="font-semibold truncate">{sample.category}</span>
              <span className="tabular-nums opacity-90 shrink-0 ml-2">
                {sample.durationSec}s · 9:16
              </span>
            </div>
          </div>
        )}
      </div>

      <div className="p-3.5">
        <h3 className="font-display text-sm font-bold text-[#141624] leading-snug line-clamp-1">
          {sample.title}
        </h3>
        <p className="text-[11px] text-[#4E5369] mt-1 leading-relaxed line-clamp-2">
          {sample.description}
        </p>
      </div>
    </article>
  );
}

function Reveal({
  children,
  className = '',
  delayMs = 0,
}: {
  children: ReactNode;
  className?: string;
  delayMs?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (
      typeof window === 'undefined' ||
      !('IntersectionObserver' in window) ||
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -30px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={delayMs > 0 ? { transitionDelay: `${delayMs}ms` } : undefined}
      className={`reveal-base ${visible ? 'reveal-visible' : ''} ${className}`}
    >
      {children}
    </div>
  );
}

interface CoreFeatureDef {
  id: BannerTargetTab;
  index: string;
  label: string;
  shortTag: string;
  headline: string;
  summary: string;
  points: string[];
  cta: string;
  icon: typeof Type;
  accentColor: string;
  softBg: string;
  panelGradient: string;
  highlightText: string;
  progressBar: string;
}

const CORE_FEATURES: CoreFeatureDef[] = [
  {
    id: 'script',
    index: '01',
    label: 'Text to Video',
    shortTag: 'Script to Reel',
    headline: 'Turn any Hindi, Hinglish or English script into an animated Reel',
    summary:
      'Paste your idea or message — MotionFly AI generates natural narration, builds timed motion scenes, applies Devanagari-safe captions, and mixes background music.',
    points: [
      'Up to 40-second narrated script with auto scene timing',
      'Clean Hindi, Hinglish & English typography baked in',
      'Full HD 1080×1920 export with zero watermark',
    ],
    cta: 'Try Text to Video',
    icon: Type,
    accentColor: 'text-[#3730A3]',
    softBg: 'bg-[#EEF2FF]',
    panelGradient: 'from-[#1E1B4B] via-[#312E81] to-[#1D4ED8]',
    highlightText: 'text-[#BFDBFE]',
    progressBar: 'bg-[#93C5FD]',
  },
  {
    id: 'audio',
    index: '02',
    label: 'Audio to Video',
    shortTag: 'Voice to Reel',
    headline: 'Keep your real voice. Let AI animate the entire video',
    summary:
      'Upload an MP3, WAV or M4A recording up to 40 seconds. OpenAI transcribes every word precisely, syncs kinetic captions, and generates matching visual scenes around your voice.',
    points: [
      'Supports MP3, WAV & M4A files up to 20 MB and 40s',
      'Word-synced animated captions that stay sharp on mobile',
      'Your original voice stays crystal clear over ducked music',
    ],
    cta: 'Try Audio to Video',
    icon: Mic,
    accentColor: 'text-[#0D9488]',
    softBg: 'bg-[#F0FDFA]',
    panelGradient: 'from-[#0D3335] via-[#0F766E] to-[#0284C7]',
    highlightText: 'text-[#99F6E4]',
    progressBar: 'bg-[#5EEAD4]',
  },
  {
    id: 'raw_video',
    index: '03',
    label: 'AI Video Edit',
    shortTag: 'Raw Clip Polish',
    headline: 'Drop a raw 40s clip and export a scroll-stopping Reel',
    summary:
      'No timeline editing needed. Upload raw camera footage up to 40 seconds — get smart 9:16 framing, an animated opening hook banner, synced captions, progress bar, and music.',
    points: [
      'Auto smart 9:16 framing (blur-fit or full cover crop)',
      'Animated AI hook banner crafted from what you say',
      'Original audio preserved with optional ducked BGM',
    ],
    cta: 'Try AI Video Edit',
    icon: Film,
    accentColor: 'text-[#B45309]',
    softBg: 'bg-[#FFFBEB]',
    panelGradient: 'from-[#2E1065] via-[#5B21B6] to-[#B45309]',
    highlightText: 'text-[#FDE68A]',
    progressBar: 'bg-[#FCD34D]',
  },
];

function TextToVideoDemo() {
  return (
    <div className="relative mx-auto w-full max-w-[260px] aspect-[9/14] rounded-[26px] bg-[#0B1026] p-3.5 border border-white/15 shadow-[0_24px_56px_rgba(11,16,38,0.45)] flex flex-col justify-between overflow-hidden">
      {/* Top Reel progress bar */}
      <div className="relative z-10 h-1 w-full rounded-full bg-white/15 overflow-hidden">
        <div className="h-full w-full rounded-full bg-[#93C5FD] animate-timeline-glide" />
      </div>

      {/* Animated scene block */}
      <div className="relative z-10 space-y-3 my-auto py-4">
        <div className="rounded-xl bg-white/10 border border-white/12 p-3 space-y-1.5 animate-slide-in-soft">
          <div className="flex items-center justify-between text-[10px] text-[#BFDBFE] font-semibold">
            <span>Script Input</span>
            <span className="tabular-nums">0:00 – 0:40</span>
          </div>
          <p className="text-[12px] leading-snug text-white/95 font-medium">
            “Aaj apna business Instagram Reels par grow karein bina editing sikhe.”
          </p>
        </div>

        <div className="flex justify-center text-[#93C5FD]/80" aria-hidden="true">
          <Sparkles className="h-4 w-4 animate-float-gentle" />
        </div>

        <div className="rounded-xl bg-gradient-to-br from-[#3730A3] to-[#2563EB] p-3.5 border border-white/20 shadow-lg animate-caption-cycle">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-[#FDE68A]">
            Synced Scene Caption
          </p>
          <p className="font-display text-[15px] font-extrabold text-white mt-1 leading-tight">
            Bina editing sikhe Full HD Reels!
          </p>
        </div>
      </div>

      {/* Bottom mini voice readout */}
      <div className="relative z-10 flex items-center justify-between gap-2 text-[10px] text-white/75 pt-2 border-t border-white/10">
        <span className="inline-flex items-center gap-1.5 font-medium">
          <Volume2 className="h-3.5 w-3.5 text-[#93C5FD]" />
          AI Voice Ready
        </span>
        <span className="tabular-nums">1080×1920</span>
      </div>

      {/* Subtle ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-10 -right-10 h-36 w-36 rounded-full bg-[#3B82F6]/30 blur-2xl animate-drift-slow"
      />
    </div>
  );
}

const WAVE_HEIGHTS = [0.4, 0.85, 0.55, 1, 0.65, 0.9, 0.45, 0.95, 0.6, 0.8, 0.5, 0.72, 0.42, 0.88];

function AudioToVideoDemo() {
  return (
    <div className="relative mx-auto w-full max-w-[260px] aspect-[9/14] rounded-[26px] bg-[#072628] p-3.5 border border-white/15 shadow-[0_24px_56px_rgba(7,38,40,0.45)] flex flex-col justify-between overflow-hidden">
      <div className="relative z-10 h-1 w-full rounded-full bg-white/15 overflow-hidden">
        <div className="h-full w-full rounded-full bg-[#5EEAD4] animate-timeline-glide" />
      </div>

      <div className="relative z-10 space-y-4 my-auto py-3">
        {/* Live Voice Waveform */}
        <div className="rounded-xl bg-white/10 border border-white/12 p-3.5 space-y-2.5">
          <div className="flex items-center justify-between text-[10px] text-[#99F6E4] font-semibold">
            <span className="inline-flex items-center gap-1">
              <Mic className="h-3 w-3" />
              Original Voice
            </span>
            <span className="tabular-nums">MP3 · 35s</span>
          </div>
          <div className="flex items-center justify-between gap-[3px] h-12 px-1" aria-hidden="true">
            {WAVE_HEIGHTS.map((h, i) => (
              <span
                key={i}
                className="flex-1 rounded-full bg-gradient-to-t from-[#14B8A6] to-[#99F6E4] animate-wave-bar"
                style={{
                  height: `${Math.round(h * 100)}%`,
                  animationDelay: `${i * 0.08}s`,
                  animationDuration: `${0.9 + (i % 4) * 0.16}s`,
                }}
              />
            ))}
          </div>
        </div>

        {/* Synced Caption Card */}
        <div className="rounded-xl bg-white/95 text-[#0F172A] p-3 shadow-lg animate-caption-cycle">
          <p className="text-[10px] font-bold text-[#0F766E] uppercase tracking-wider">
            Auto-Synced Caption
          </p>
          <p className="font-display text-[14px] font-extrabold mt-0.5 leading-snug">
            Aapki <span className="text-[#0D9488] underline decoration-2 underline-offset-2">aawaz</span> ke sath
            har shabd time par!
          </p>
        </div>
      </div>

      <div className="relative z-10 flex items-center justify-between text-[10px] text-white/75 pt-2 border-t border-white/10">
        <span className="font-medium">Smart Music Ducking</span>
        <span className="tabular-nums">Full HD</span>
      </div>

      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-10 -left-10 h-40 w-40 rounded-full bg-[#14B8A6]/30 blur-2xl animate-drift-slow"
      />
    </div>
  );
}

function RawVideoEditDemo() {
  return (
    <div className="relative mx-auto w-full max-w-[260px] aspect-[9/14] rounded-[26px] bg-[#1E1036] p-3.5 border border-white/15 shadow-[0_24px_56px_rgba(30,16,54,0.5)] flex flex-col justify-between overflow-hidden">
      {/* Blurred backdrop representing smart 9:16 fill */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#6D28D9]/45 via-[#312E81]/35 to-[#D97706]/35 blur-xl scale-110"
      />

      {/* Top progress */}
      <div className="relative z-10 h-1 w-full rounded-full bg-white/15 overflow-hidden">
        <div className="h-full w-full rounded-full bg-[#FCD34D] animate-timeline-glide" />
      </div>

      {/* Animated Hook Banner */}
      <div className="relative z-10 mt-2 rounded-lg bg-[#F59E0B] text-[#141624] px-2.5 py-1.5 text-center shadow-md animate-hook-pop">
        <p className="text-[11px] font-extrabold leading-tight tracking-tight">
          Stop scrolling — watch this!
        </p>
      </div>

      {/* Framed raw video preview card */}
      <div className="relative z-10 my-auto">
        <div className="relative aspect-[16/10] rounded-xl overflow-hidden border border-white/25 bg-[#141624] shadow-lg">
          <img
            src={HERO_STUDIO_IMAGE}
            alt="Raw horizontal video clip smartly framed inside vertical 9:16 canvas"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover scale-105 animate-float-gentle"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />
          <div className="absolute top-1.5 right-2 text-[9px] font-bold text-[#FDE68A] tracking-wide">
            9:16 FIT
          </div>
        </div>
      </div>

      {/* Bottom synced caption */}
      <div className="relative z-10 space-y-2">
        <div className="rounded-lg bg-black/55 backdrop-blur-sm px-2.5 py-1.5 text-center border border-white/15 animate-caption-cycle">
          <p className="text-[11px] font-bold text-white leading-tight">
            Hook banner + synced captions ready
          </p>
        </div>
        <div className="flex items-center justify-between text-[10px] text-white/80 pt-1 border-t border-white/12">
          <span className="inline-flex items-center gap-1">
            <SlidersHorizontal className="h-3 w-3 text-[#FCD34D]" />
            Auto Polish
          </span>
          <span className="tabular-nums">Max 40s</span>
        </div>
      </div>
    </div>
  );
}

export function LandingSections({
  plans,
  samples,
  featureVideos,
  onStartFree,
  onOpenMode,
  onBuyPlan,
}: LandingSectionsProps) {
  const [activeFeatureIdx, setActiveFeatureIdx] = useState(0);
  const [featurePaused, setFeaturePaused] = useState(false);
  const [failedSpotlightUrls, setFailedSpotlightUrls] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (featurePaused) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const id = window.setInterval(() => {
      setActiveFeatureIdx((i) => (i + 1) % CORE_FEATURES.length);
    }, 6200);
    return () => window.clearInterval(id);
  }, [featurePaused]);

  const activeFeature = CORE_FEATURES[activeFeatureIdx];
  const rawSpotlightUrl =
    activeFeature.id === 'script'
      ? featureVideos?.scriptVideoUrl
      : activeFeature.id === 'audio'
      ? featureVideos?.audioVideoUrl
      : featureVideos?.rawVideoUrl;
  const activeSpotlightUrl =
    rawSpotlightUrl && /^https?:\/\//i.test(rawSpotlightUrl.trim()) && !failedSpotlightUrls[rawSpotlightUrl.trim()]
      ? rawSpotlightUrl.trim()
      : '';

  return (
    <div className="space-y-16 sm:space-y-20 pb-16">
      {/* 1. Sample Reels Showcase — Right below Studio Composer in true 9:16 Reel ratio */}
      <section id="samples-section" className="max-w-5xl mx-auto px-4 sm:px-6 space-y-5">
        <Reveal className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#3730A3]">
              Sample Videos
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#141624] mt-1 tracking-tight">
              See what creators make with MotionFly AI
            </h2>
          </div>
          <p className="text-xs text-[#4E5369]">
            <span className="sm:hidden">Swipe left/right · </span>Tap play to preview
          </p>
        </Reveal>

        <div className="flex overflow-x-auto snap-x snap-mandatory gap-3.5 -mx-4 px-4 pb-3 thin-scroll sm:mx-0 sm:px-0 sm:pb-0 sm:overflow-visible sm:flex-wrap sm:justify-center sm:gap-5">
          {samples.map((sample, idx) => (
            <SampleVideoCard
              key={sample.id}
              sample={sample}
              fallbackPoster={idx % 2 === 0 ? SAMPLE_HINDI_IMAGE : SAMPLE_BUSINESS_IMAGE}
            />
          ))}
        </div>
      </section>

      {/* 2. Three Best Features — Interactive Motion Spotlight + Quick Switch Cards */}
      <section
        id="features-section"
        className="max-w-5xl mx-auto px-4 sm:px-6 space-y-8"
        onMouseEnter={() => setFeaturePaused(true)}
        onMouseLeave={() => setFeaturePaused(false)}
      >
        <Reveal className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5 max-w-xl">
            <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#3730A3]">
              <Layers className="h-3.5 w-3.5" />
              All-in-One Video Suite
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-[#141624] leading-[1.1] tracking-tight [text-wrap:balance]">
              Three powerful modes. One simple studio.
            </h2>
          </div>

          {/* Interactive mode switcher tabs */}
          <div
            role="tablist"
            aria-label="Explore core video features"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-white border border-[#141624]/10 shadow-sm self-start sm:self-auto"
          >
            {CORE_FEATURES.map((feat, idx) => {
              const Icon = feat.icon;
              const active = idx === activeFeatureIdx;
              return (
                <button
                  key={feat.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveFeatureIdx(idx)}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-all duration-200 cursor-pointer ${
                    active
                      ? 'bg-[#141624] text-white shadow-sm'
                      : 'text-[#4E5369] hover:text-[#141624] hover:bg-[#F8F9FC]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{feat.label}</span>
                  <span className="sm:hidden">{feat.index}</span>
                </button>
              );
            })}
          </div>
        </Reveal>

        {/* Active Spotlight Stage with Live Animated Preview */}
        <Reveal>
          <div
            className={`relative overflow-hidden rounded-3xl bg-gradient-to-br ${activeFeature.panelGradient} text-white transition-all duration-500 shadow-[0_22px_50px_rgba(20,22,36,0.2)]`}
          >
            {/* Subtle drifting ambient light */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -left-16 -top-20 h-64 w-64 rounded-full bg-white/10 blur-3xl animate-drift-slow"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-12 -bottom-24 h-72 w-72 rounded-full bg-black/20 blur-3xl"
            />

            <div
              key={activeFeature.id}
              className="relative z-10 grid lg:grid-cols-12 gap-8 lg:gap-10 p-6 sm:p-10 items-center animate-slide-in-soft"
            >
              {/* Left Copy */}
              <div className="lg:col-span-7 space-y-5">
                <div className="flex items-center gap-2 text-xs font-semibold text-white/80">
                  <span className={`font-mono font-bold tabular-nums ${activeFeature.highlightText}`}>
                    {activeFeature.index}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className={activeFeature.highlightText}>{activeFeature.label}</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeFeature.shortTag}</span>
                </div>

                <h3 className="font-display text-2xl sm:text-[32px] font-extrabold leading-[1.15] tracking-tight [text-wrap:balance]">
                  {activeFeature.headline}
                </h3>

                <p className="text-sm sm:text-[15px] text-white/80 leading-relaxed max-w-xl">
                  {activeFeature.summary}
                </p>

                <ul className="space-y-2.5 pt-1">
                  {activeFeature.points.map((pt) => (
                    <li key={pt} className="flex items-start gap-2.5 text-sm text-white/92">
                      <Check
                        className={`h-4 w-4 shrink-0 mt-0.5 ${activeFeature.highlightText}`}
                        strokeWidth={2.5}
                      />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>

                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <button
                    type="button"
                    onClick={() => onOpenMode(activeFeature.id)}
                    className="min-h-[46px] px-6 rounded-xl bg-white hover:bg-[#F8F9FC] text-[#141624] text-sm font-bold inline-flex items-center gap-2 transition-transform duration-200 hover:-translate-y-0.5 cursor-pointer whitespace-nowrap"
                  >
                    {activeFeature.cta}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                  <span className="text-xs text-white/70">
                    1 free Full HD video · No watermark
                  </span>
                </div>
              </div>

              {/* Right Live Auto-Play Video (when configured in Admin) or Animated Preview */}
              <div className="lg:col-span-5 flex items-center justify-center">
                {activeSpotlightUrl ? (
                  <div className="relative w-full max-w-[270px] aspect-[9/16] rounded-[26px] border border-white/20 bg-[#0B0E1D] shadow-2xl overflow-hidden">
                    <video
                      key={activeSpotlightUrl}
                      src={activeSpotlightUrl}
                      autoPlay
                      muted
                      loop
                      playsInline
                      preload="auto"
                      onError={() =>
                        setFailedSpotlightUrls((prev) => ({ ...prev, [activeSpotlightUrl]: true }))
                      }
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <>
                    {activeFeature.id === 'script' && <TextToVideoDemo />}
                    {activeFeature.id === 'audio' && <AudioToVideoDemo />}
                    {activeFeature.id === 'raw_video' && <RawVideoEditDemo />}
                  </>
                )}
              </div>
            </div>
          </div>
        </Reveal>

        {/* 3 Clickable Feature Bento Cards directly below */}
        <div className="grid md:grid-cols-3 gap-4">
          {CORE_FEATURES.map((feat, idx) => {
            const Icon = feat.icon;
            const isSelected = idx === activeFeatureIdx;
            return (
              <Reveal key={feat.id} delayMs={idx * 70}>
                <button
                  type="button"
                  onClick={() => {
                    setActiveFeatureIdx(idx);
                    onOpenMode(feat.id);
                  }}
                  className={`group w-full h-full text-left rounded-2xl p-5 border transition-all duration-300 cursor-pointer flex flex-col justify-between gap-4 hover:-translate-y-1 ${
                    isSelected
                      ? 'bg-white border-[#141624]/25 shadow-[0_14px_34px_rgba(20,22,36,0.1)]'
                      : 'bg-white/90 border-[#141624]/10 hover:border-[#141624]/25 hover:shadow-[0_10px_28px_rgba(20,22,36,0.08)]'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span
                        className={`h-10 w-10 rounded-xl ${feat.softBg} ${feat.accentColor} flex items-center justify-center transition-transform duration-300 group-hover:scale-105`}
                      >
                        <Icon className="h-5 w-5" strokeWidth={2.2} />
                      </span>
                      <span className="font-mono text-xs text-[#737890] tabular-nums">
                        {feat.index}
                      </span>
                    </div>
                    <div>
                      <h3 className="font-display text-lg font-extrabold text-[#141624]">
                        {feat.label}
                      </h3>
                      <p className="text-xs text-[#4E5369] mt-1 leading-relaxed">
                        {feat.id === 'script'
                          ? 'Type in Hindi, Hinglish or English to get AI narration, animated scenes & captions.'
                          : feat.id === 'audio'
                          ? 'Upload MP3, WAV or M4A voice up to 40s — keep your voice with synced visuals.'
                          : 'Upload raw 40s video — get 9:16 fit, opening hook banner, captions & music.'}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-bold ${feat.accentColor}`}
                  >
                    Open in Studio
                    <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-1" />
                  </span>
                </button>
              </Reveal>
            );
          })}
        </div>
      </section>

      {/* 3. Studio Showcase Banner */}
      <Reveal className="max-w-5xl mx-auto px-4 sm:px-6">
        <div className="group relative overflow-hidden rounded-3xl bg-[#141624] text-white grid lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-6 p-7 sm:p-10 space-y-5 z-10 flex flex-col justify-center">
            <p className="text-xs font-bold uppercase tracking-widest text-[#FDE68A]">
              No Software Download Required
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-extrabold leading-[1.1] tracking-tight [text-wrap:balance]">
              Start Free — 40 Second Video
            </h2>
            <p className="text-sm sm:text-[15px] text-white/75 leading-relaxed">
              Create with Text to Video, Audio to Video, or AI Video Edit right inside your
              browser. MotionFly AI exports watermark-free Full HD 9:16 video in minutes.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={onStartFree}
                className="min-h-[46px] px-6 rounded-xl bg-[#F59E0B] hover:bg-[#D97706] text-[#141624] text-sm font-bold inline-flex items-center gap-2 cursor-pointer transition-all duration-200 hover:-translate-y-0.5 whitespace-nowrap"
              >
                Start Free — 40s Video
                <ArrowRight className="h-4 w-4" />
              </button>
              <span className="text-xs text-white/65">
                1 free video · No watermark · Free download
              </span>
            </div>
          </div>

          <div className="lg:col-span-6 h-64 sm:h-80 lg:h-full relative overflow-hidden">
            <img
              src={HERO_STUDIO_IMAGE}
              alt="Creator studio desk with smartphone displaying vertical motion video"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-center transition-transform duration-700 group-hover:scale-105"
            />
            <div className="absolute inset-0 bg-gradient-to-t lg:bg-gradient-to-r from-[#141624] via-[#141624]/25 to-transparent" />
          </div>
        </div>
      </Reveal>

      {/* 4. How It Works */}
      <section className="max-w-5xl mx-auto px-4 sm:px-6 space-y-8">
        <Reveal className="max-w-xl">
          <p className="text-xs font-bold uppercase tracking-wider text-[#0D9488]">How It Works</p>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#141624] mt-1.5 tracking-tight">
            Three simple steps from idea to Full HD Reel
          </h2>
        </Reveal>

        <div className="grid md:grid-cols-3 gap-6 border-t border-[#141624]/8 pt-8">
          {[
            {
              step: '01',
              icon: Mic,
              title: 'Choose script, audio or raw clip',
              text: 'Type a script, upload MP3/WAV/M4A voice (up to 40s), or drop raw camera footage up to 40 seconds right inside this page.',
              color: 'text-[#3730A3]',
            },
            {
              step: '02',
              icon: Sparkles,
              title: 'Auto scenes, hook, captions & music',
              text: 'OpenAI plans your visuals, generates a scroll-stopping hook banner, syncs Devanagari-safe captions, and mixes background audio.',
              color: 'text-[#0D9488]',
            },
            {
              step: '03',
              icon: Subtitles,
              title: 'Download watermark-free Full HD',
              text: 'Preview and export a crisp Full HD 1080×1920 vertical video ready for Instagram Reels, YouTube Shorts, and WhatsApp Status.',
              color: 'text-[#D97706]',
            },
          ].map((item, idx) => {
            const Icon = item.icon;
            return (
              <Reveal key={item.step} delayMs={idx * 80} className="space-y-3">
                <div className="flex items-center justify-between">
                  <Icon className={`h-6 w-6 ${item.color}`} strokeWidth={2} />
                  <span className="font-mono text-xs text-[#737890] tabular-nums">{item.step}</span>
                </div>
                <h3 className="font-display text-lg font-bold text-[#141624]">{item.title}</h3>
                <p className="text-sm text-[#4E5369] leading-relaxed">{item.text}</p>
              </Reveal>
            );
          })}
        </div>
      </section>

      {/* 5. Pricing Plans (exact 4 plans) */}
      <section id="pricing-section" className="max-w-5xl mx-auto px-4 sm:px-6 space-y-8">
        <Reveal className="text-center max-w-2xl mx-auto space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-[#0D9488]">
            Simple Pricing
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-[#141624] tracking-tight">
            Start free. Upgrade only when you create more.
          </h2>
          <p className="text-sm text-[#4E5369]">
            Every plan includes Text to Video, Audio to Video &amp; AI Video Edit up to 40 seconds.
          </p>
        </Reveal>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {plans.map((plan, idx) => {
            const isPopular = plan.id === 'pro';
            const isFree = plan.priceInr === 0;
            return (
              <Reveal key={plan.id} delayMs={idx * 65} className="h-full">
                <div
                  className={`h-full rounded-2xl p-6 flex flex-col justify-between gap-5 border transition-all duration-300 hover:-translate-y-1 ${
                    isPopular
                      ? 'bg-[#141624] text-white border-[#141624] shadow-[0_18px_40px_rgba(20,22,36,0.2)]'
                      : 'bg-white text-[#141624] border-[#141624]/10 hover:shadow-[0_14px_30px_rgba(20,22,36,0.08)]'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-lg font-extrabold">{plan.name}</h3>
                      {isPopular && (
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#FDE68A]">
                          Popular
                        </span>
                      )}
                    </div>

                    <div>
                      <p className="font-display text-3xl font-extrabold tabular-nums">
                        ₹{plan.priceInr}
                      </p>
                      <p
                        className={`text-xs mt-1 tabular-nums ${
                          isPopular ? 'text-white/75' : 'text-[#4E5369]'
                        }`}
                      >
                        {isFree ? '1 lifetime video' : `${plan.videoCredits} videos`}
                      </p>
                    </div>

                    <ul
                      className={`space-y-2 text-xs pt-2 border-t ${
                        isPopular
                          ? 'border-white/12 text-white/85'
                          : 'border-[#141624]/8 text-[#4E5369]'
                      }`}
                    >
                      <li className="flex items-start gap-2">
                        <Check
                          className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${
                            isPopular ? 'text-[#FDE68A]' : 'text-[#0D9488]'
                          }`}
                        />
                        <span>Video Edit (raw clip up to {plan.maxSeconds}s)</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <Check
                          className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${
                            isPopular ? 'text-[#FDE68A]' : 'text-[#0D9488]'
                          }`}
                        />
                        <span>Text to Video (Hindi &amp; English)</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <Check
                          className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${
                            isPopular ? 'text-[#FDE68A]' : 'text-[#0D9488]'
                          }`}
                        />
                        <span>Voice to Video (MP3, WAV, M4A)</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <Check
                          className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${
                            isPopular ? 'text-[#FDE68A]' : 'text-[#0D9488]'
                          }`}
                        />
                        <span>No watermark · Full HD download</span>
                      </li>
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => (isFree ? onStartFree() : onBuyPlan(plan.id))}
                    className={`w-full min-h-[44px] rounded-xl text-sm font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      isPopular
                        ? 'bg-[#F59E0B] hover:bg-[#D97706] text-[#141624]'
                        : isFree
                        ? 'bg-[#F8F9FC] hover:bg-[#141624]/8 text-[#141624] border border-[#141624]/12'
                        : 'bg-[#3730A3] hover:bg-[#312E81] text-white'
                    }`}
                  >
                    {isFree ? 'Start Free' : 'Buy Plan'}
                  </button>
                </div>
              </Reveal>
            );
          })}
        </div>
      </section>

      {/* 6. Final CTA Strip */}
      <Reveal className="max-w-5xl mx-auto px-4 sm:px-6">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-[#3730A3] via-[#4338CA] to-[#0D9488] p-8 sm:p-10 text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-10 -top-12 h-48 w-48 rounded-full bg-white/15 blur-2xl animate-drift-slow"
          />
          <div className="relative z-10 space-y-1.5">
            <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#FDE68A]">
              <Zap className="h-3.5 w-3.5" />
              Ready in minutes
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight">
              Your first 40-second video is free.
            </h2>
            <p className="text-sm text-white/80">
              Text to Video · Audio to Video · AI Video Edit — download with zero watermark.
            </p>
          </div>
          <button
            type="button"
            onClick={onStartFree}
            className="relative z-10 min-h-[48px] px-6 rounded-xl bg-white hover:bg-[#F8F9FC] text-[#3730A3] text-sm font-bold cursor-pointer whitespace-nowrap shrink-0 transition-transform duration-200 hover:-translate-y-0.5"
          >
            Start Free — 40 Second Video
          </button>
        </div>
      </Reveal>
    </div>
  );
}
