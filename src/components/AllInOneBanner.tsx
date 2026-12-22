import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Film,
  Layers,
  Mic,
  Type,
} from 'lucide-react';

export type BannerTargetTab = 'script' | 'audio' | 'raw_video';

interface BannerSlide {
  id: string;
  tag: string;
  title: string;
  detail: string;
  cta: string;
  tab?: BannerTargetTab;
  icon: typeof Layers;
  surface: string;
  accentText: string;
  progressColor: string;
}

const SLIDES: BannerSlide[] = [
  {
    id: 'all-in-one',
    tag: 'All-in-One',
    title: 'Text → Video · Audio → Video · AI Video Edit',
    detail: '1 free Full HD 40s video · No watermark',
    cta: 'Start free',
    tab: 'script',
    icon: Layers,
    surface: 'from-[#0B1026] via-[#1C1B57] to-[#0E3F42]',
    accentText: 'text-[#FDE68A]',
    progressColor: 'bg-[#FDE68A]',
  },
  {
    id: 'text-to-video',
    tag: 'Text to Video',
    title: 'Write in Hindi, Hinglish or English',
    detail: 'AI voice, animated scenes & Full HD captions',
    cta: 'Try script',
    tab: 'script',
    icon: Type,
    surface: 'from-[#1E1B4B] via-[#3730A3] to-[#2563EB]',
    accentText: 'text-[#BFDBFE]',
    progressColor: 'bg-[#93C5FD]',
  },
  {
    id: 'audio-to-video',
    tag: 'Audio to Video',
    title: 'Turn MP3, WAV & M4A into 9:16 Reels',
    detail: 'Your voice preserved · Auto-synced visuals',
    cta: 'Upload audio',
    tab: 'audio',
    icon: Mic,
    surface: 'from-[#0F3D3E] via-[#0D9488] to-[#1D4ED8]',
    accentText: 'text-[#99F6E4]',
    progressColor: 'bg-[#5EEAD4]',
  },
  {
    id: 'ai-video-edit',
    tag: 'AI Video Edit',
    title: 'Edit raw 40s clips in one click',
    detail: 'Auto captions, hook banner, 9:16 fit & music',
    cta: 'Edit clip',
    tab: 'raw_video',
    icon: Film,
    surface: 'from-[#1C1917] via-[#4C1D95] to-[#B45309]',
    accentText: 'text-[#FCD34D]',
    progressColor: 'bg-[#FBBF24]',
  },
];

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
    }, 4500);
    return () => window.clearInterval(timer);
  }, [paused]);

  const slide = SLIDES[index];
  const Icon = slide.icon;

  const prev = () => setIndex((i) => (i - 1 + SLIDES.length) % SLIDES.length);
  const next = () => setIndex((i) => (i + 1) % SLIDES.length);

  return (
    <div
      className="w-full max-w-[920px] mx-auto px-3 sm:px-6 pt-3 sm:pt-4"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div
        role="region"
        aria-roledescription="carousel"
        aria-label="MotionFly AI platform capabilities"
        className={`relative overflow-hidden rounded-2xl bg-gradient-to-r ${slide.surface} text-white shadow-[0_10px_28px_rgba(15,23,42,0.16)] transition-all duration-500`}
      >
        {/* Subtle radial highlight */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-12 -top-12 h-32 w-48 rounded-full bg-white/10 blur-2xl"
        />

        <div className="relative z-10 px-3 sm:px-4 h-[52px] sm:h-[48px] flex items-center justify-between gap-2.5 sm:gap-4">
          {/* Slide Content (clickable to jump straight into the matching Studio tab) */}
          <button
            key={slide.id}
            type="button"
            onClick={() => onSelectMode(slide.tab || 'script')}
            className="flex-1 min-w-0 flex items-center gap-2.5 sm:gap-3 text-left cursor-pointer group animate-fade-up"
          >
            <span className="h-7 w-7 rounded-lg bg-white/14 border border-white/15 flex items-center justify-center shrink-0">
              <Icon className={`h-3.5 w-3.5 ${slide.accentText}`} strokeWidth={2.2} />
            </span>

            <div className="min-w-0 flex items-center gap-2 sm:gap-2.5 overflow-hidden">
              <span
                className={`text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.09em] whitespace-nowrap shrink-0 ${slide.accentText}`}
              >
                {slide.tag}
              </span>
              <span className="hidden sm:inline text-white/30 text-xs shrink-0" aria-hidden="true">
                |
              </span>
              <span className="text-[12px] sm:text-[13px] font-semibold text-white truncate">
                {slide.title}
              </span>
              <span className="hidden md:inline text-xs text-white/70 truncate">
                — {slide.detail}
              </span>
            </div>

            <span className="hidden sm:inline-flex items-center gap-1 ml-auto text-xs font-semibold text-white/95 group-hover:text-white whitespace-nowrap shrink-0 pl-2">
              {slide.cta}
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </span>
          </button>

          {/* Compact navigation dots + micro chevrons */}
          <div className="flex items-center gap-1.5 shrink-0">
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
                      active ? `w-5 ${slide.progressColor}` : 'w-1.5 bg-white/35 hover:bg-white/60'
                    }`}
                  />
                );
              })}
            </div>

            <div className="hidden sm:flex items-center ml-1 border-l border-white/15 pl-1.5">
              <button
                type="button"
                onClick={prev}
                aria-label="Previous highlight"
                className="h-6 w-6 rounded-md flex items-center justify-center text-white/70 hover:text-white hover:bg-white/12 cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={next}
                aria-label="Next highlight"
                className="h-6 w-6 rounded-md flex items-center justify-center text-white/70 hover:text-white hover:bg-white/12 cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
