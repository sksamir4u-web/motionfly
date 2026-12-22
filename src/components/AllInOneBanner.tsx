import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Film,
  Layers,
  Mic,
  Play,
  Sparkles,
  Type,
} from 'lucide-react';

export type BannerTargetTab = 'script' | 'audio' | 'raw_video';

interface BannerSlide {
  id: string;
  tag: string;
  bullets: string[];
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
    tag: 'All-in-One Studio',
    bullets: ['Text to Video', 'Voice to Video', 'AI Video Edit'],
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
    bullets: ['Hindi & English', 'AI voice + scenes', 'Full HD · 40s'],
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
    bullets: ['MP3, WAV & M4A', 'Auto-sync captions', 'No watermark'],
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
    bullets: ['Raw clip (40s)', 'Auto hook banner', 'Smart 9:16 + BGM'],
    cta: 'Edit Clip',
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

function MiniGlossGraphic({ id }: { id: string }) {
  if (id === 'all-in-one') {
    return (
      <div className="relative flex items-center gap-1.5 select-none shrink-0" aria-hidden="true">
        <span className="h-9 w-9 rounded-xl bg-white/18 backdrop-blur-md border border-white/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.5)] flex items-center justify-center animate-float-stagger">
          <Type className="h-4 w-4 text-[#BFDBFE]" />
        </span>
        <span
          className="h-10 w-10 rounded-xl bg-[#FDE68A]/25 backdrop-blur-md border border-white/40 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] flex items-center justify-center animate-float-stagger"
          style={{ animationDelay: '0.5s' }}
        >
          <Play className="h-4 w-4 text-[#FDE68A] fill-[#FDE68A]" />
        </span>
        <span
          className="h-9 w-9 rounded-xl bg-white/18 backdrop-blur-md border border-white/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.5)] flex items-center justify-center animate-float-stagger"
          style={{ animationDelay: '1s' }}
        >
          <Film className="h-4 w-4 text-[#FCD34D]" />
        </span>
      </div>
    );
  }

  if (id === 'audio-to-video') {
    const heights = [0.45, 0.95, 0.6, 1, 0.55, 0.85, 0.4];
    return (
      <div className="flex items-center gap-[3px] h-8 px-2.5 rounded-xl bg-white/14 backdrop-blur-md border border-white/25 shrink-0" aria-hidden="true">
        {heights.map((h, i) => (
          <span
            key={i}
            className="w-[3px] rounded-full bg-gradient-to-t from-[#2DD4BF] to-white animate-wave-bar"
            style={{
              height: `${Math.round(h * 100)}%`,
              animationDelay: `${i * 0.09}s`,
              animationDuration: `${0.85 + (i % 3) * 0.16}s`,
            }}
          />
        ))}
      </div>
    );
  }

  if (id === 'text-to-video') {
    return (
      <div className="w-24 px-2.5 py-2 rounded-xl bg-white/14 backdrop-blur-md border border-white/25 space-y-1.5 shrink-0" aria-hidden="true">
        <div className="flex items-center justify-between text-[9px] font-bold text-[#BFDBFE]">
          <Sparkles className="h-3 w-3" />
          <span>9:16</span>
        </div>
        <div className="h-1.5 w-full rounded-full bg-white/25 overflow-hidden">
          <div className="h-full w-full bg-[#93C5FD] rounded-full animate-timeline-glide" />
        </div>
      </div>
    );
  }

  return (
    <div className="px-2.5 py-1.5 rounded-xl bg-[#F59E0B] text-[#141624] text-[10px] font-extrabold shadow animate-hook-pop whitespace-nowrap shrink-0" aria-hidden="true">
      Hook + 9:16 Fit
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
      className="w-full max-w-5xl mx-auto px-3 sm:px-6 pt-2.5 sm:pt-3.5"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div
        role="region"
        aria-roledescription="carousel"
        aria-label="MotionFly AI platform capabilities"
        className={`relative overflow-hidden rounded-2xl bg-gradient-to-r ${slide.surface} text-white ring-1 ring-inset ring-white/25 shadow-[0_12px_32px_rgba(15,23,42,0.2)] transition-all duration-500`}
      >
        {/* Glossy upper glass reflection */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/18 via-white/4 to-transparent"
        />

        {/* Ambient moving glow orbs */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -top-10 -left-8 h-28 w-28 rounded-full ${slide.glowA} blur-2xl animate-drift-slow`}
        />
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -bottom-10 right-6 h-28 w-36 rounded-full ${slide.glowB} blur-2xl animate-drift-slow`}
          style={{ animationDelay: '1.6s' }}
        />

        {/* Subtle glossy sheen sweep */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-1/4 bg-gradient-to-r from-transparent via-white/14 to-transparent animate-gloss-sweep"
        />

        {/* Compact Slim Banner Body */}
        <div className="relative z-10 px-3 py-2.5 sm:px-5 sm:py-3 flex items-center justify-between gap-2.5 sm:gap-4">
          {/* Clickable Left Zone: Glossy Icon + Title + Bullet Points */}
          <button
            key={slide.id}
            type="button"
            onClick={() => onSelectMode(slide.tab)}
            className="flex-1 min-w-0 flex items-center gap-2.5 sm:gap-3.5 text-left cursor-pointer group animate-slide-in-soft"
          >
            <div
              className={`relative h-9 w-9 sm:h-11 sm:w-11 rounded-xl bg-gradient-to-br ${slide.iconGrad} border border-white/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.65),0_8px_18px_rgba(0,0,0,0.28)] flex items-center justify-center shrink-0 overflow-hidden`}
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/40 to-transparent"
              />
              <Icon className="relative z-10 h-4.5 w-4.5 sm:h-5 sm:w-5 text-white drop-shadow" strokeWidth={2.2} />
            </div>

            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-2">
                <span className="font-display text-[13.5px] sm:text-[16px] font-extrabold leading-tight text-white tracking-tight truncate">
                  {slide.tag}
                </span>
                <span className={`hidden sm:inline text-[10px] font-bold uppercase tracking-wider ${slide.accentText} shrink-0`}>
                  · 1 Free Video
                </span>
              </div>

              {/* Clean short bullet points (slim on mobile & desktop) */}
              <ul className="flex flex-wrap items-center gap-x-2.5 gap-y-0 text-[11px] sm:text-[12px] text-white/88 font-medium leading-tight">
                {slide.bullets.map((pt, i) => (
                  <li key={pt} className="inline-flex items-center gap-1 whitespace-nowrap">
                    <span
                      className={`h-1 w-1 rounded-full shrink-0 ${slide.dotActive}`}
                      aria-hidden="true"
                    />
                    <span className={i === 2 ? 'hidden min-[380px]:inline' : ''}>{pt}</span>
                  </li>
                ))}
              </ul>
            </div>
          </button>

          {/* Compact Animated Graphic (tablet/desktop only) */}
          <div className="hidden md:flex items-center">
            <MiniGlossGraphic key={slide.id} id={slide.id} />
          </div>

          {/* Right Controls: Slim CTA + Dots + Arrows */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onSelectMode(slide.tab)}
              className="hidden sm:inline-flex min-h-[34px] px-3.5 rounded-xl bg-white hover:bg-[#F8F9FC] text-[#141624] text-xs font-extrabold items-center gap-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_6px_16px_rgba(0,0,0,0.2)] transition-transform duration-200 hover:-translate-y-0.5 cursor-pointer whitespace-nowrap"
            >
              {slide.cta}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>

            <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1 sm:gap-1.5">
              <div className="flex items-center gap-1" role="tablist" aria-label="Choose slide">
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
                      className={`h-1.5 rounded-full transition-all duration-300 cursor-pointer ${
                        active ? `w-4 ${slide.dotActive}` : 'w-1.5 bg-white/35 hover:bg-white/65'
                      }`}
                    />
                  );
                })}
              </div>

              <div className="hidden sm:flex items-center border-l border-white/15 pl-1">
                <button
                  type="button"
                  onClick={prev}
                  aria-label="Previous slide"
                  className="h-6 w-6 rounded-md flex items-center justify-center text-white/75 hover:text-white hover:bg-white/15 cursor-pointer"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={next}
                  aria-label="Next slide"
                  className="h-6 w-6 rounded-md flex items-center justify-center text-white/75 hover:text-white hover:bg-white/15 cursor-pointer"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Hairline bottom auto-advance progress bar */}
        {!paused && (
          <div
            key={`${slide.id}-${index}`}
            aria-hidden="true"
            className={`pointer-events-none absolute left-0 right-0 bottom-0 h-[2px] ${slide.dotActive} opacity-80 animate-slide-progress`}
          />
        )}
      </div>
    </div>
  );
}
