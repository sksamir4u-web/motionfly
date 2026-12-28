import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  Check,
  Infinity as InfinityIcon,
  Mic,
  Play,
  Sparkles,
  Subtitles,
  Type,
  Volume2,
  VolumeX,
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
import { useFirebase } from '../lib/firebaseContext.tsx';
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

export function LandingSections({
  plans,
  samples,
  featureVideos,
  onStartFree,
  onOpenMode,
  onBuyPlan,
}: LandingSectionsProps) {
  const { visitorPricing } = useFirebase();
  const [failedSpotlightUrls, setFailedSpotlightUrls] = useState<Record<string, boolean>>({});
  const [videoMuted, setVideoMuted] = useState(true);
  const heroVideoRef = useRef<HTMLVideoElement | null>(null);

  const rawSpotlightUrl =
    featureVideos?.scriptVideoUrl || featureVideos?.audioVideoUrl || featureVideos?.rawVideoUrl || '';
  const activeSpotlightUrl =
    rawSpotlightUrl && /^https?:\/\//i.test(rawSpotlightUrl.trim()) && !failedSpotlightUrls[rawSpotlightUrl.trim()]
      ? rawSpotlightUrl.trim()
      : '';

  const toggleHeroSound = () => {
    const nextMuted = !videoMuted;
    setVideoMuted(nextMuted);
    const el = heroVideoRef.current;
    if (el) {
      el.muted = nextMuted;
      if (!nextMuted) {
        void el.play().catch(() => {});
      }
    }
  };

  return (
    <div className="space-y-16 sm:space-y-20 pb-16">
      {/* 1. Sample Reels Showcase — Hidden cleanly when no samples exist */}
      {samples.length > 0 && (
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
      )}

      {/* 2. Single Landscape Auto-Play Demo Video + Clean Bullet Points (No Tabs) */}
      <section id="features-section" className="max-w-5xl mx-auto px-4 sm:px-6 space-y-6">
        <Reveal>
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#141624] via-[#1E1B4B] to-[#0F766E] text-white shadow-[0_22px_50px_rgba(20,22,36,0.18)]">
            <div className="relative z-10 grid lg:grid-cols-12 gap-6 lg:gap-8 p-6 sm:p-8 items-center">
              {/* Left concise headline + clean bullets */}
              <div className="lg:col-span-5 space-y-4">
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold leading-[1.15] tracking-tight">
                  See MotionFly AI in action
                </h2>

                <ul className="space-y-2.5 text-sm text-white/90">
                  <li className="flex items-start gap-2.5">
                    <Check className="h-4 w-4 text-[#60A5FA] shrink-0 mt-0.5" strokeWidth={2.5} />
                    <span>Upload Final Voiceover — keep your real voice</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="h-4 w-4 text-[#60A5FA] shrink-0 mt-0.5" strokeWidth={2.5} />
                    <span>Write Final Voiceover — AI narration &amp; scenes</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="h-4 w-4 text-[#60A5FA] shrink-0 mt-0.5" strokeWidth={2.5} />
                    <span>Auto-synced Hindi, Hinglish &amp; English captions</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="h-4 w-4 text-[#60A5FA] shrink-0 mt-0.5" strokeWidth={2.5} />
                    <span>Full HD 1080×1920 · No watermark</span>
                  </li>
                </ul>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={onStartFree}
                    className="min-h-[44px] px-6 rounded-xl bg-white hover:bg-[#F8F9FC] text-[#141624] text-sm font-bold inline-flex items-center gap-2 transition-transform duration-200 hover:-translate-y-0.5 cursor-pointer whitespace-nowrap"
                  >
                    Start Now {visitorPricing.perVideoFormatted}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Right Landscape (16:9) Auto-Play Video — Muted by Default with Sound On/Off Toggle */}
              <div className="lg:col-span-7">
                <div className="relative w-full aspect-video rounded-2xl overflow-hidden bg-[#0B0E1D] border border-white/15 shadow-2xl">
                  {activeSpotlightUrl ? (
                    <>
                      <video
                        ref={heroVideoRef}
                        key={activeSpotlightUrl}
                        src={activeSpotlightUrl}
                        autoPlay
                        muted={videoMuted}
                        loop
                        playsInline
                        preload="auto"
                        onError={() =>
                          setFailedSpotlightUrls((prev) => ({ ...prev, [activeSpotlightUrl]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={toggleHeroSound}
                        aria-label={videoMuted ? 'Turn sound on' : 'Mute sound'}
                        className="absolute bottom-3 right-3 min-h-[36px] px-3 rounded-full bg-black/70 hover:bg-black/85 backdrop-blur-sm border border-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        {videoMuted ? (
                          <>
                            <VolumeX className="h-3.5 w-3.5" />
                            Sound On
                          </>
                        ) : (
                          <>
                            <Volume2 className="h-3.5 w-3.5 text-[#5EEAD4]" />
                            Mute
                          </>
                        )}
                      </button>
                    </>
                  ) : (
                    <img
                      src={HERO_STUDIO_IMAGE}
                      alt="MotionFly AI Studio landscape preview"
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>
              </div>
            </div>
          </div>
        </Reveal>

        {/* 2 Clickable Feature Bento Cards directly below */}
        <div className="grid md:grid-cols-2 gap-4">
          {CORE_FEATURES.map((feat, idx) => {
            const Icon = feat.icon;
            return (
              <Reveal key={feat.id} delayMs={idx * 70}>
                <button
                  type="button"
                  onClick={() => onOpenMode(feat.id)}
                  className="group w-full h-full text-left rounded-2xl p-5 border bg-white/95 border-[#141624]/10 hover:border-[#141624]/25 hover:shadow-[0_10px_28px_rgba(20,22,36,0.08)] transition-all duration-300 cursor-pointer flex flex-col justify-between gap-4 hover:-translate-y-1"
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
                          ? 'Type final spoken lines in Hindi, Hinglish or English to get AI narration, animated scenes & captions.'
                          : 'Upload MP3, WAV or M4A voice up to 40s — keep your voice with synced visuals.'}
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
              Start Now — {visitorPricing.perVideoFormatted}
            </h2>
            <p className="text-sm sm:text-[15px] text-white/75 leading-relaxed">
              Get 45 Full HD 9:16 videos for just {visitorPricing.formatted}. Your credits never expire — upload your
              final voiceover or write exact spoken lines right inside your browser.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => onBuyPlan('pack45')}
                className="min-h-[46px] px-6 rounded-xl bg-[#F59E0B] hover:bg-[#D97706] text-[#141624] text-sm font-bold inline-flex items-center gap-2 cursor-pointer transition-all duration-200 hover:-translate-y-0.5 whitespace-nowrap"
              >
                Start Now {visitorPricing.perVideoFormatted}
                <ArrowRight className="h-4 w-4" />
              </button>
              <span className="text-xs text-white/65">
                {visitorPricing.formatted} for 45 videos · No expiry · No watermark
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
              title: 'Upload or write final voiceover',
              text: 'Upload your ready MP3/WAV/M4A voiceover (up to 40s), or write the exact spoken lines you want narrated.',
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

      {/* 5. Single Simple Pricing Plan: ₹399 for 45 Videos (₹9/Video · No Expiry) */}
      <section id="pricing-section" className="max-w-5xl mx-auto px-4 sm:px-6 space-y-8">
        <Reveal className="text-center max-w-2xl mx-auto space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-[#0D9488]">
            One Simple Plan
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-[#141624] tracking-tight">
            Just {visitorPricing.perVideoFormatted}. Never Expires.
          </h2>
          <p className="text-sm text-[#4E5369]">
            No subscriptions, no hidden tiers, no expiry dates. Pay {visitorPricing.formatted} once and get 45 Full HD videos.
          </p>
        </Reveal>

        {(() => {
          const singlePlan = plans.find((p) => p.id === 'pack45' && p.priceInr > 0) || plans.find((p) => p.priceInr > 0) || {
            id: 'pack45',
            name: 'Creator Pack',
            priceInr: 399,
            videoCredits: 45,
            maxSeconds: 40,
          };
          return (
            <Reveal className="max-w-lg mx-auto">
              <div className="relative overflow-hidden rounded-3xl p-7 sm:p-8 bg-gradient-to-br from-[#0A112C] via-[#172151] to-[#2E1065] text-white border border-white/15 shadow-[0_24px_56px_rgba(20,22,36,0.28)] space-y-6">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-16 -right-12 h-44 w-44 rounded-full bg-[#38BDF8]/25 blur-3xl"
                />

                <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-[#7DD3FC]">
                      {singlePlan.name}
                    </p>
                    <div className="flex items-baseline gap-2.5 mt-1">
                      <span className="font-display text-5xl font-extrabold tabular-nums">
                        {visitorPricing.formatted}
                      </span>
                      <span className="text-sm font-semibold text-[#C4B5FD]">
                        for {singlePlan.videoCredits} videos
                      </span>
                    </div>
                    {!visitorPricing.isIndia && (
                      <p className="text-xs font-semibold text-[#BAE6FD] mt-1">
                        {visitorPricing.countryName} · {visitorPricing.currency}
                      </p>
                    )}
                  </div>
                  <span className="inline-flex items-center rounded-xl bg-white/15 border border-white/25 px-3 py-1.5 text-xs font-extrabold text-[#FDE68A] whitespace-nowrap">
                    {visitorPricing.perVideoFormatted}
                  </span>
                </div>

                <div className="relative z-10 inline-flex items-center gap-2 rounded-xl bg-[#10B981]/15 border border-[#34D399]/35 px-3.5 py-2 text-xs font-bold text-[#6EE7B7]">
                  <InfinityIcon className="h-4 w-4 shrink-0" />
                  <span>No Expiry — use your {singlePlan.videoCredits} videos anytime</span>
                </div>

                <ul className="relative z-10 space-y-2.5 text-sm text-white/90 pt-4 border-t border-white/15">
                  <li className="flex items-start gap-2.5">
                    <Check className="h-4 w-4 text-[#38BDF8] shrink-0 mt-0.5" strokeWidth={2.5} />
                    <span>Upload Final Voiceover (MP3, WAV, M4A)</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="h-4 w-4 text-[#38BDF8] shrink-0 mt-0.5" strokeWidth={2.5} />
                    <span>Write Final Voiceover (up to {singlePlan.maxSeconds}s)</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="h-4 w-4 text-[#38BDF8] shrink-0 mt-0.5" strokeWidth={2.5} />
                    <span>Auto-synced captions, scenes &amp; background music</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="h-4 w-4 text-[#38BDF8] shrink-0 mt-0.5" strokeWidth={2.5} />
                    <span>Full HD 1080×1920 · Zero watermark · Instant download</span>
                  </li>
                </ul>

                <button
                  type="button"
                  onClick={() => onBuyPlan(singlePlan.id)}
                  className="relative z-10 w-full min-h-[52px] rounded-2xl bg-gradient-to-r from-[#38BDF8] via-[#6366F1] to-[#A855F7] hover:brightness-110 text-white text-base font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer shadow-[0_14px_32px_rgba(99,102,241,0.42)] transition-transform duration-200 hover:-translate-y-0.5"
                >
                  Start Now {visitorPricing.perVideoFormatted}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </Reveal>
          );
        })()}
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
              One Simple Price · No Expiry
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight">
              Create Full HD videos at just {visitorPricing.perVideoFormatted}.
            </h2>
            <p className="text-sm text-white/80">
              {visitorPricing.formatted} for 45 videos · Upload or Write Final Voiceover · Zero watermark.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onBuyPlan('pack45')}
            className="relative z-10 min-h-[48px] px-6 rounded-xl bg-white hover:bg-[#F8F9FC] text-[#3730A3] text-sm font-bold cursor-pointer whitespace-nowrap shrink-0 transition-transform duration-200 hover:-translate-y-0.5"
          >
            Start Now {visitorPricing.perVideoFormatted}
          </button>
        </div>
      </Reveal>
    </div>
  );
}
