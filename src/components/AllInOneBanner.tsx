import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Film,
  Layers,
  Mic,
  Play,
  SlidersHorizontal,
  Sparkles,
  Type,
} from 'lucide-react';

export type BannerTargetTab = 'script' | 'audio' | 'raw_video';

interface BannerSlide {
  id: string;
  tag: string;
  title: string;
  detail: string;
  cta: string;
  tab: BannerTargetTab;
  icon: typeof Layers;
  surface: string;
  glowA: string;
  glowB: string;
  accentText: string;
  dotActive: string;
  iconGrad: string;
}

const SLIDES: BannerSlide[] = [
  {
    id: 'all-in-one',
    tag: 'All-in-One Platform',
    title: 'Text to Video · Audio to Video · AI Video Edit',
    detail: 'Create, narrate, caption & edit Full HD 40-second Reels — 1 free video with zero watermark.',
    cta: 'Start Free',
    tab: 'script',
    icon: Layers,
    surface: 'from-[#090F2A] via-[#1E1B5E] to-[#0B4248]',
    glowA: 'bg-[#6366F1]/45',
    glowB: 'bg-[#14B8A6]/40',
    accentText: 'text-[#FDE68A]',
    dotActive: 'bg-[#FDE68A]',
    iconGrad: 'from-[#818CF8]/90 via-[#4F46E5]/85 to-[#0D9488]/90',
  },
  {
    id: 'text-to-video',
    tag: 'Text to Video',
    title: 'Write a script, get a complete Full HD Reel',
    detail: 'Hindi, Hinglish & English scripts turned into natural AI voice, animated scenes & synced captions.',
    cta: 'Try Script',
    tab: 'script',
    icon: Type,
    surface: 'from-[#171547] via-[#312E81] to-[#1D4ED8]',
    glowA: 'bg-[#60A5FA]/45',
    glowB: 'bg-[#818CF8]/40',
    accentText: 'text-[#BFDBFE]',
    dotActive: 'bg-[#93C5FD]',
    iconGrad: 'from-[#60A5FA]/90 via-[#4F46E5]/90 to-[#312E81]/95',
  },
  {
    id: 'audio-to-video',
    tag: 'Voice to Video',
    title: 'Turn MP3, WAV & M4A recordings into Reels',
    detail: 'Your original voice stays crystal clear while AI syncs motion graphics, captions & soft music.',
    cta: 'Upload Audio',
    tab: 'audio',
    icon: Mic,
    surface: 'from-[#092C2F] via-[#0F766E] to-[#0369A1]',
    glowA: 'bg-[#2DD4BF]/45',
    glowB: 'bg-[#38BDF8]/40',
    accentText: 'text-[#99F6E4]',
    dotActive: 'bg-[#5EEAD4]',
    iconGrad: 'from-[#2DD4BF]/90 via-[#0D9488]/90 to-[#0284C7]/95',
  },
  {
    id: 'ai-video-edit',
    tag: 'AI Video Edit',
    title: 'Polish raw 40-second clips in one click',
    detail: 'Auto 9:16 smart framing, animated opening hook banner, synced captions, progress bar & BGM.',
    cta: 'Edit Video',
    tab: 'raw_video',
    icon: Film,
    surface: 'from-[#231047] via-[#5B21B6] to-[#B45309]',
    glowA: 'bg-[#F59E0B]/45',
    glowB: 'bg-[#A855F7]/45',
    accentText: 'text-[#FDE68A]',
    dotActive: 'bg-[#FCD34D]',
    iconGrad: 'from-[#FBBF24]/95 via-[#D97706]/90 to-[#7C3AED]/95',
  },
];

function SlideGraphic({ id }: { id: string }) {
  if (id === 'all-in-one') {
    return (
      <div className="relative flex items-center justify-center h-[88px] w-[184px] sm:w-[206px] select-none shrink-0" aria-hidden="true">
        {/* Glossy stacked floating cards for the 3 core tools */}
        <div
          className="absolute left-0 top-3 h-14 w-14 rounded-2xl bg-gradient-to-br from-white/30 to-white/10 backdrop-blur-md border border-white/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_12px_24px_rgba(0,0,0,0.28)] flex flex-col items-center justify-center gap-0.5 animate-float-stagger"
          style={{ animationDelay: '0s' }}
        >
          <Type className="h-4.5 w-4.5 text-[#BFDBFE]" strokeWidth={2.2} />
          <span className="text-[9px] font-bold text-white/95">Text</span>
        </div>

        <div
          className="relative z-10 h-16 w-16 rounded-2xl bg-gradient-to-br from-[#FDE68A]/35 via-white/25 to-white/10 backdrop-blur-md border border-white/40 shadow-[inset_0_1.5px_0_rgba(255,255,255,0.7),0_16px_30px_rgba(0,0,0,0.34)] flex flex-col items-center justify-center gap-0.5 animate-float-stagger"
          style={{ animationDelay: '0.6s' }}
        >
          <Play className="h-5 w-5 text-[#FDE68A] fill-[#FDE68A]/80" />
          <span className="text-[9px] font-extrabold text-white">Voice</span>
        </div>

        <div
          className="absolute right-0 top-3 h-14 w-14 rounded-2xl bg-gradient-to-br from-white/30 to-white/10 backdrop-blur-md border border-white/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_12px_24px_rgba(0,0,0,0.28)] flex flex-col items-center justify-center gap-0.5 animate-float-stagger"
          style={{ animationDelay: '1.2s' }}
        >
          <Film className="h-4.5 w-4.5 text-[#FCD34D]" strokeWidth={2.2} />
          <span className="text-[9px] font-bold text-white/95">Edit</span>
        </div>

        <svg viewBox="0 0 180 24" className="absolute -bottom-1 w-44 h-6 opacity-60">
          <path
            d="M12 18 Q90 -4 168 18"
            fill="none"
            stroke="url(#arcGlow)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray="4 4"
          />
          <defs>
            <linearGradient id="arcGlow" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0%" stopColor="#93C5FD" />
              <stop offset="50%" stopColor="#FDE68A" />
              <stop offset="100%" stopColor="#5EEAD4" />
            </linearGradient>
          </defs>
        </svg>
      </div>
    );
  }

  if (id === 'text-to-video') {
    return (
      <div className="relative flex items-center justify-center h-[88px] w-[184px] sm:w-[206px] select-none shrink-0" aria-hidden="true">
        <div className="w-[172px] rounded-2xl bg-gradient-to-br from-white/24 to-white/8 backdrop-blur-md border border-white/30 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_14px_30px_rgba(0,0,0,0.3)] space-y-2 animate-float-stagger">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1 text-[9px] font-bold text-[#BFDBFE]">
              <Sparkles className="h-3 w-3" />
              Script → Reel
            </span>
            <span className="text-[9px] font-mono text-white/75 tabular-nums">9:16</span>
          </div>
          <div className="space-y-1.5">
            <div className="h-2 w-full rounded-full bg-white/30 overflow-hidden">
              <div className="h-full w-full bg-[#93C5FD] rounded-full animate-timeline-glide" />
            </div>
            <div className="h-2 w-4/5 rounded-full bg-white/20" />
          </div>
          <div className="pt-0.5 flex items-center justify-between text-[9px] font-semibold text-white/90">
            <span>AI Voice + Captions</span>
            <span className="text-[#FDE68A]">40s</span>
          </div>
        </div>
      </div>
    );
  }

  if (id === 'audio-to-video') {
    const heights = [0.45, 0.9, 0.6, 1, 0.55, 0.85, 0.4, 0.95, 0.65];
    return (
      <div className="relative flex items-center justify-center h-[88px] w-[184px] sm:w-[206px] select-none shrink-0" aria-hidden="true">
        <div className="w-[172px] rounded-2xl bg-gradient-to-br from-white/24 to-white/8 backdrop-blur-md border border-white/30 p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_14px_30px_rgba(0,0,0,0.3)] space-y-2 animate-float-stagger">
          <div className="flex items-center justify-between text-[9px] font-bold text-[#99F6E4]">
            <span className="inline-flex items-center gap-1">
              <Mic className="h-3 w-3" />
              Live Voice Sync
            </span>
            <span className="text-white/75 tabular-nums">Full HD</span>
          </div>
          <div className="flex items-center justify-between gap-1 h-8 px-1">
            {heights.map((h, i) => (
              <span
                key={i}
                className="flex-1 rounded-full bg-gradient-to-t from-[#2DD4BF] via-[#5EEAD4] to-white animate-wave-bar"
                style={{
                  height: `${Math.round(h * 100)}%`,
                  animationDelay: `${i * 0.09}s`,
                  animationDuration: `${0.85 + (i % 3) * 0.18}s`,
                }}
              />
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex items-center justify-center h-[88px] w-[184px] sm:w-[206px] select-none shrink-0" aria-hidden="true">
      <div className="w-[172px] rounded-2xl bg-gradient-to-br from-white/24 to-white/8 backdrop-blur-md border border-white/30 p-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.55),0_14px_30px_rgba(0,0,0,0.3)] space-y-2 animate-float-stagger">
        <div className="rounded-lg bg-[#F59E0B] text-[#141624] px-2 py-0.5 text-[9px] font-extrabold text-center shadow animate-hook-pop">
          Hook Banner Auto-Added
        </div>
        <div className="flex items-center gap-2">
          <span className="h-8 w-8 rounded-lg bg-gradient-to-br from-[#FDE68A]/50 to-[#7C3AED]/60 border border-white/35 flex items-center justify-center shrink-0">
            <SlidersHorizontal className="h-4 w-4 text-white" />
          </span>
          <div className="flex-1 space-y-1.5">
            <div className="h-1.5 w-full rounded-full bg-white/25 overflow-hidden">
              <div className="h-full w-full bg-[#FCD34D] rounded-full animate-timeline-glide" />
            </div>
            <p className="text-[9px] font-semibold text-white/90">Smart 9:16 + BGM</p>
          </div>
        </div>
      </div>
    </div>
  );
}

interface AllInOneBannerProps {
  onSelectMode: (tab: BannerTargetTab) => void;
}

export function AllInOneBanner({ onSelectMode }: AllInOneBannerProps) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const timer = window.setInterval(() => {
      setIndex((i) => (i + 1) % SLIDES.length);
    }, 5200);
    return () => window.clearInterval(timer);
  }, [paused]);

  const slide = SLIDES[index];
  const Icon = slide.icon;

  const prev = () => setIndex((i) => (i - 1 + SLIDES.length) % SLIDES.length);
  const next = () => setIndex((i) => (i + 1) % SLIDES.length);

  return (
    <div
      className="w-full max-w-5xl mx-auto px-3 sm:px-6 pt-3 sm:pt-5"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div
        role="region"
        aria-roledescription="carousel"
        aria-label="MotionFly AI platform capabilities"
        className={`relative overflow-hidden rounded-3xl bg-gradient-to-br ${slide.surface} text-white ring-1 ring-inset ring-white/25 shadow-[0_18px_48px_rgba(15,23,42,0.24)] transition-all duration-500`}
      >
        {/* Glossy upper glass reflection */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/16 via-white/5 to-transparent"
        />

        {/* Ambient moving color glow orbs */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -top-14 -left-10 h-44 w-44 rounded-full ${slide.glowA} blur-3xl animate-drift-slow`}
        />
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -bottom-16 right-8 h-48 w-56 rounded-full ${slide.glowB} blur-3xl animate-drift-slow`}
          style={{ animationDelay: '1.8s' }}
        />

        {/* Subtle diagonal glossy sheen sweep */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/14 to-transparent animate-gloss-sweep"
        />

        {/* Main Content Grid — full text visible with zero truncation */}
        <div className="relative z-10 px-4 py-4 sm:px-7 sm:py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 sm:gap-6">
          <div
            key={slide.id}
            className="flex-1 min-w-0 flex items-start sm:items-center gap-3.5 sm:gap-5 animate-slide-in-soft"
          >
            {/* Glossy 3D-like Icon Tile */}
            <div
              className={`relative h-12 w-12 sm:h-14 sm:w-14 rounded-2xl bg-gradient-to-br ${slide.iconGrad} border border-white/35 shadow-[inset_0_1.5px_0_rgba(255,255,255,0.65),0_12px_28px_rgba(0,0,0,0.3)] flex items-center justify-center shrink-0 overflow-hidden`}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/40 to-transparent"
              />
              <Icon className="relative z-10 h-6 w-6 sm:h-7 sm:w-7 text-white drop-shadow" strokeWidth={2.2} />
            </div>

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-bold uppercase tracking-[0.11em]">
                <span className={slide.accentText}>{slide.tag}</span>
                <span className="text-white/35" aria-hidden="true">·</span>
                <span className="text-white/80 font-semibold normal-case tracking-normal">
                  Up to 40s · Full HD · No watermark
                </span>
              </div>

              <h2 className="font-display text-[17px] sm:text-[21px] font-extrabold leading-snug text-white tracking-tight">
                {slide.title}
              </h2>

              <p className="text-[12.5px] sm:text-[13.5px] text-white/82 leading-relaxed max-w-2xl">
                {slide.detail}
              </p>

              {/* Inline glossy action CTA on mobile so everything fits nicely */}
              <div className="pt-2 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onSelectMode(slide.tab)}
                  className="min-h-[38px] px-4 rounded-xl bg-white hover:bg-[#F8F9FC] text-[#141624] text-xs font-extrabold inline-flex items-center gap-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_8px_20px_rgba(0,0,0,0.22)] transition-transform duration-200 hover:-translate-y-0.5 cursor-pointer whitespace-nowrap"
                >
                  {slide.cta}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>

                {/* Quick mode jump links (clean text buttons, clickable) */}
                <div className="flex items-center gap-1.5 text-[11px] text-white/75">
                  {SLIDES.slice(1).map((s, sIdx) => {
                    const active = index === sIdx + 1;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setIndex(sIdx + 1)}
                        className={`px-2 py-1 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-white/20 text-white font-bold'
                            : 'hover:bg-white/10 hover:text-white'
                        }`}
                      >
                        {s.tag.replace(' to Video', '')}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Right Animated Glossy Graphic Stage */}
          <div className="hidden md:flex items-center justify-center shrink-0">
            <SlideGraphic key={slide.id} id={slide.id} />
          </div>
        </div>

        {/* Bottom Slim Glossy Control Bar (dots + chevrons + auto-slide bar) */}
        <div className="relative z-10 px-4 sm:px-7 py-2 border-t border-white/12 bg-black/15 backdrop-blur-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5" role="tablist" aria-label="Choose slide">
            {SLIDES.map((s, idx) => {
              const active = idx === index;
              return (
                <button
                  key={s.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-label={`Show ${s.tag}`}
                  onClick={() => setIndex(idx)}
                  className={`h-2 rounded-full transition-all duration-300 cursor-pointer ${
                    active ? `w-7 ${slide.dotActive} shadow-sm` : 'w-2 bg-white/35 hover:bg-white/65'
                  }`}
                />
              );
            })}
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={prev}
              aria-label="Previous slide"
              className="h-7 w-7 rounded-lg flex items-center justify-center text-white/80 hover:text-white hover:bg-white/15 cursor-pointer transition-colors"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={next}
              aria-label="Next slide"
              className="h-7 w-7 rounded-lg flex items-center justify-center text-white/80 hover:text-white hover:bg-white/15 cursor-pointer transition-colors"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          {/* Animated bottom progress line */}
          {!paused && (
            <div
              key={`${slide.id}-${index}`}
              aria-hidden="true"
              className={`pointer-events-none absolute left-0 right-0 bottom-0 h-[2px] ${slide.dotActive} opacity-80 animate-slide-progress`}
            />
          )}
        </div>
      </div>
    </div>
  );
}
