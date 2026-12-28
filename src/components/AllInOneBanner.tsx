import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Layers,
  Mic,
  PenLine,
  Play,
  Sparkles,
} from 'lucide-react';
import { useFirebase } from '../lib/firebaseContext.tsx';

export type BannerTargetTab = 'audio' | 'script';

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
    id: 'voiceover-studio',
    tag: 'Voiceover to Video Studio',
    bullets: ['Upload Final Voiceover', 'Write Final Voiceover', 'Full HD · 40s'],
    cta: 'Start Now ₹9/Video',
    tab: 'audio',
    icon: Layers,
    surface: 'from-[#05091A] via-[#0F1B4C] to-[#261458]',
    glowA: 'bg-[#2563EB]/50',
    glowB: 'bg-[#7C3AED]/45',
    accentText: 'text-[#93C5FD]',
    dotActive: 'bg-[#60A5FA]',
    iconGrad: 'from-[#38BDF8]/95 via-[#2563EB]/90 to-[#6366F1]/95',
  },
  {
    id: 'upload-voiceover',
    tag: 'Upload Final Voiceover',
    bullets: ['MP3, WAV & M4A', 'Auto-sync captions', 'No watermark'],
    cta: 'Upload Audio',
    tab: 'audio',
    icon: Mic,
    surface: 'from-[#061028] via-[#0C2D6B] to-[#312E81]',
    glowA: 'bg-[#38BDF8]/45',
    glowB: 'bg-[#6366F1]/45',
    accentText: 'text-[#BAE6FD]',
    dotActive: 'bg-[#38BDF8]',
    iconGrad: 'from-[#38BDF8]/95 via-[#2563EB]/90 to-[#4F46E5]/95',
  },
  {
    id: 'write-voiceover',
    tag: 'Write Final Voiceover',
    bullets: ['Hindi & Hinglish', 'AI voice + scenes', 'Exact spoken lines'],
    cta: 'Write Lines',
    tab: 'script',
    icon: PenLine,
    surface: 'from-[#110B2E] via-[#2E1065] to-[#1D4ED8]',
    glowA: 'bg-[#8B5CF6]/50',
    glowB: 'bg-[#3B82F6]/45',
    accentText: 'text-[#DDD6FE]',
    dotActive: 'bg-[#A78BFA]',
    iconGrad: 'from-[#A78BFA]/95 via-[#6366F1]/90 to-[#2563EB]/95',
  },
];

function MiniGlossGraphic({ id }: { id: string }) {
  if (id === 'voiceover-studio') {
    return (
      <div className="relative flex items-center gap-1.5 select-none shrink-0" aria-hidden="true">
        <span className="h-9 w-9 rounded-xl bg-white/15 backdrop-blur-md border border-[#60A5FA]/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.45)] flex items-center justify-center animate-float-stagger">
          <Mic className="h-4 w-4 text-[#93C5FD]" />
        </span>
        <span
          className="h-10 w-10 rounded-xl bg-[#6366F1]/35 backdrop-blur-md border border-white/40 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)] flex items-center justify-center animate-float-stagger"
          style={{ animationDelay: '0.5s' }}
        >
          <Play className="h-4 w-4 text-white fill-white" />
        </span>
        <span
          className="h-9 w-9 rounded-xl bg-white/15 backdrop-blur-md border border-[#A78BFA]/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.45)] flex items-center justify-center animate-float-stagger"
          style={{ animationDelay: '1s' }}
        >
          <PenLine className="h-4 w-4 text-[#DDD6FE]" />
        </span>
      </div>
    );
  }

  if (id === 'upload-voiceover') {
    const heights = [0.45, 0.95, 0.6, 1, 0.55, 0.85, 0.4];
    return (
      <div className="flex items-center gap-[3px] h-8 px-2.5 rounded-xl bg-white/12 backdrop-blur-md border border-[#38BDF8]/30 shrink-0" aria-hidden="true">
        {heights.map((h, i) => (
          <span
            key={i}
            className="w-[3px] rounded-full bg-gradient-to-t from-[#38BDF8] to-white animate-wave-bar"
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

  return (
    <div className="w-24 px-2.5 py-2 rounded-xl bg-white/12 backdrop-blur-md border border-[#A78BFA]/30 space-y-1.5 shrink-0" aria-hidden="true">
      <div className="flex items-center justify-between text-[9px] font-bold text-[#DDD6FE]">
        <Sparkles className="h-3 w-3" />
        <span>9:16</span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-white/20 overflow-hidden">
        <div className="h-full w-full bg-gradient-to-r from-[#60A5FA] to-[#A78BFA] rounded-full animate-timeline-glide" />
      </div>
    </div>
  );
}

interface AllInOneBannerProps {
  onSelectMode: (tab: BannerTargetTab) => void;
}

export function AllInOneBanner({ onSelectMode }: AllInOneBannerProps) {
  const { visitorPricing } = useFirebase();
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
      className="w-full max-w-5xl mx-auto px-3 sm:px-6 pt-3 sm:pt-4"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <div
        role="region"
        aria-roledescription="carousel"
        aria-label="MotionFly AI voiceover studio capabilities"
        className={`relative overflow-hidden rounded-2xl bg-gradient-to-r ${slide.surface} text-white ring-1 ring-inset ring-white/20 shadow-[0_14px_38px_rgba(2,6,23,0.45)] transition-all duration-500`}
      >
        {/* Glossy upper glass reflection */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/14 via-white/4 to-transparent"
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
          className="pointer-events-none absolute inset-y-0 left-0 w-1/4 bg-gradient-to-r from-transparent via-white/12 to-transparent animate-gloss-sweep"
        />

        {/* Compact Slim Banner Body */}
        <div className="relative z-10 px-3 py-2.5 sm:px-5 sm:py-3 flex items-center justify-between gap-2.5 sm:gap-4">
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
                  · {visitorPricing.perVideoFormatted} · No Expiry
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-2 text-[11px] sm:text-[12px] text-white/85 font-medium leading-tight">
                {slide.bullets.map((pt, i) => (
                  <span key={pt} className={`inline-flex items-center gap-1.5 whitespace-nowrap ${i === 2 ? 'hidden min-[390px]:inline-flex' : ''}`}>
                    {i > 0 && <span aria-hidden="true" className="text-white/40">·</span>}
                    <span>{pt}</span>
                  </span>
                ))}
              </div>
            </div>
          </button>

          <div className="hidden md:flex items-center">
            <MiniGlossGraphic key={slide.id} id={slide.id} />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onSelectMode(slide.tab)}
              className="hidden sm:inline-flex min-h-[34px] px-3.5 rounded-xl bg-white hover:bg-[#F8FAFC] text-[#0B1126] text-xs font-extrabold items-center gap-1 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_6px_16px_rgba(0,0,0,0.22)] transition-transform duration-200 hover:-translate-y-0.5 cursor-pointer whitespace-nowrap"
            >
              {slide.id === 'voiceover-studio'
                ? `Start Now ${visitorPricing.perVideoFormatted}`
                : slide.cta}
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
