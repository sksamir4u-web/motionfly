import {
  ArrowRight,
  Check,
  Mic,
  Play,
  Sparkles,
  Subtitles,
  Zap,
} from 'lucide-react';
import {
  HERO_STUDIO_IMAGE,
  SAMPLE_BUSINESS_IMAGE,
  SAMPLE_HINDI_IMAGE,
  type SampleVideo,
  type SubscriptionPlan,
} from '../lib/defaults.ts';
import type { StylePreset } from '../shared/sceneSchema.ts';

interface LandingSectionsProps {
  plans: SubscriptionPlan[];
  samples: SampleVideo[];
  onStartFree: () => void;
  onBuyPlan: (planId: string) => void;
  onTrySampleScript: (script: string, style: StylePreset) => void;
}

export function LandingSections({
  plans,
  samples,
  onStartFree,
  onBuyPlan,
  onTrySampleScript,
}: LandingSectionsProps) {
  return (
    <div className="space-y-20 sm:space-y-24 pb-16">
      {/* Studio showcase banner */}
      <section className="max-w-5xl mx-auto px-4 sm:px-6">
        <div className="relative overflow-hidden rounded-3xl bg-[#141624] text-white grid lg:grid-cols-12 items-center">
          <div className="lg:col-span-6 p-7 sm:p-10 space-y-5 z-10">
            <p className="text-xs font-bold uppercase tracking-widest text-[#FDE68A]">
              No Software Download Required
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-extrabold leading-[1.1] tracking-tight [text-wrap:balance]">
              Start Free — 40 Second Video
            </h2>
            <p className="text-sm sm:text-[15px] text-white/75 leading-relaxed">
              Record your voice on your phone or paste a Hindi, Hinglish, or English script.
              MotionFly AI animates scenes, syncs captions, mixes background music, and exports
              watermark-free 9:16 video right inside this page.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={onStartFree}
                className="min-h-[46px] px-6 rounded-xl bg-[#F59E0B] hover:bg-[#D97706] text-[#141624] text-sm font-bold inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                Start Free — 40s Video
                <ArrowRight className="h-4 w-4" />
              </button>
              <span className="text-xs text-white/65">1 free video · No watermark · Free download</span>
            </div>
          </div>

          <div className="lg:col-span-6 h-64 sm:h-80 lg:h-full relative overflow-hidden">
            <img
              src={HERO_STUDIO_IMAGE}
              alt="Creator studio desk with smartphone displaying vertical motion video"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-center"
            />
            <div className="absolute inset-0 bg-gradient-to-t lg:bg-gradient-to-r from-[#141624] via-[#141624]/25 to-transparent" />
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="max-w-5xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="max-w-xl">
          <p className="text-xs font-bold uppercase tracking-wider text-[#0D9488]">How It Works</p>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#141624] mt-1.5 tracking-tight">
            Three simple steps from thought to Reel
          </h2>
        </div>

        <div className="grid md:grid-cols-3 gap-6 border-t border-[#141624]/8 pt-8">
          {[
            {
              step: '01',
              icon: Mic,
              title: 'Upload audio or type script',
              text: 'Supports MP3, WAV, and M4A recordings up to 20 MB and 40 seconds, or write directly in Hindi, Hinglish, or English.',
              color: 'text-[#3730A3]',
            },
            {
              step: '02',
              icon: Sparkles,
              title: 'Auto scenes, captions & music',
              text: 'OpenAI understands your message, creates timed motion graphics, Devanagari-safe captions, and smooth background audio.',
              color: 'text-[#0D9488]',
            },
            {
              step: '03',
              icon: Subtitles,
              title: 'Download watermark-free Full HD',
              text: 'Preview and export a crisp Full HD 1080×1920 vertical video ready for Instagram Reels, YouTube Shorts, and WhatsApp Status.',
              color: 'text-[#D97706]',
            },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.step} className="space-y-3">
                <div className="flex items-center justify-between">
                  <Icon className={`h-6 w-6 ${item.color}`} strokeWidth={2} />
                  <span className="font-mono text-xs text-[#737890] tabular-nums">{item.step}</span>
                </div>
                <h3 className="font-display text-lg font-bold text-[#141624]">{item.title}</h3>
                <p className="text-sm text-[#4E5369] leading-relaxed">{item.text}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Sample Reels Showcase */}
      <section id="samples-section" className="max-w-5xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#3730A3]">Sample Videos</p>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#141624] mt-1.5 tracking-tight">
              See what creators make with MotionFly AI
            </h2>
          </div>
          <p className="text-xs text-[#4E5369]">
            <span className="sm:hidden">Swipe left/right · </span>Tap any sample to load its script
          </p>
        </div>

        <div className="flex overflow-x-auto snap-x snap-mandatory gap-4 -mx-4 px-4 pb-3 thin-scroll sm:mx-0 sm:px-0 sm:pb-0 sm:grid sm:grid-cols-2 lg:grid-cols-3 sm:gap-6 sm:overflow-visible">
          {samples.map((sample, idx) => {
            const fallbackPoster = idx % 2 === 0 ? SAMPLE_HINDI_IMAGE : SAMPLE_BUSINESS_IMAGE;
            return (
              <article
                key={sample.id}
                className="group w-[78vw] max-w-[300px] shrink-0 snap-start sm:w-auto sm:max-w-none bg-white rounded-2xl border border-[#141624]/10 overflow-hidden flex flex-col transition-transform duration-300 hover:-translate-y-1 shadow-[0_6px_24px_rgba(20,22,36,0.05)]"
              >
                <div className="relative aspect-[9/12] bg-[#141624] overflow-hidden">
                  {sample.videoUrl ? (
                    <video
                      src={sample.videoUrl}
                      poster={sample.thumbnailUrl || fallbackPoster}
                      controls
                      playsInline
                      preload="metadata"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <>
                      <img
                        src={sample.thumbnailUrl || fallbackPoster}
                        alt={sample.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#141624]/75 via-transparent to-transparent" />
                      <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-white text-xs">
                        <span className="font-semibold">{sample.category}</span>
                        <span className="tabular-nums opacity-85">{sample.durationSec}s · 9:16</span>
                      </div>
                    </>
                  )}
                </div>

                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-bold text-[#141624]">{sample.title}</h3>
                    <p className="text-xs text-[#4E5369] mt-1 leading-relaxed">{sample.description}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onTrySampleScript(sample.script, sample.style)}
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#F8F9FC] hover:bg-[#3730A3] hover:text-white text-[#3730A3] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Try this script
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* Pricing Plans (exact 4 plans) */}
      <section id="pricing-section" className="max-w-5xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="text-center max-w-2xl mx-auto space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-[#0D9488]">Simple Pricing</p>
          <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-[#141624] tracking-tight">
            Start free. Upgrade only when you create more.
          </h2>
          <p className="text-sm text-[#4E5369]">
            Every plan creates watermark-free vertical videos up to 40 seconds.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {plans.map((plan) => {
            const isPopular = plan.id === 'pro';
            const isFree = plan.priceInr === 0;
            return (
              <div
                key={plan.id}
                className={`rounded-2xl p-6 flex flex-col justify-between gap-5 border transition-all ${
                  isPopular
                    ? 'bg-[#141624] text-white border-[#141624] shadow-[0_18px_40px_rgba(20,22,36,0.2)]'
                    : 'bg-white text-[#141624] border-[#141624]/10'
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
                    <p className={`text-xs mt-1 tabular-nums ${isPopular ? 'text-white/75' : 'text-[#4E5369]'}`}>
                      {isFree ? '1 lifetime video' : `${plan.videoCredits} videos`}
                    </p>
                  </div>

                  <ul className={`space-y-2 text-xs pt-2 border-t ${isPopular ? 'border-white/12 text-white/85' : 'border-[#141624]/8 text-[#4E5369]'}`}>
                    <li className="flex items-start gap-2">
                      <Check className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${isPopular ? 'text-[#FDE68A]' : 'text-[#0D9488]'}`} />
                      <span>Up to {plan.maxSeconds}s per video</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${isPopular ? 'text-[#FDE68A]' : 'text-[#0D9488]'}`} />
                      <span>No watermark · Free Full HD download</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <Check className={`h-3.5 w-3.5 shrink-0 mt-0.5 ${isPopular ? 'text-[#FDE68A]' : 'text-[#0D9488]'}`} />
                      <span>Hindi, Hinglish &amp; English</span>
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
            );
          })}
        </div>
      </section>

      {/* Final CTA strip */}
      <section className="max-w-5xl mx-auto px-4 sm:px-6">
        <div className="rounded-3xl bg-gradient-to-r from-[#3730A3] via-[#4338CA] to-[#0D9488] p-8 sm:p-10 text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#FDE68A]">
              <Zap className="h-3.5 w-3.5" />
              Ready in minutes
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-tight">
              Your first 40-second video is free.
            </h2>
            <p className="text-sm text-white/80">Sign in with Google and download with zero watermark.</p>
          </div>
          <button
            type="button"
            onClick={onStartFree}
            className="min-h-[48px] px-6 rounded-xl bg-white hover:bg-[#F8F9FC] text-[#3730A3] text-sm font-bold cursor-pointer whitespace-nowrap shrink-0"
          >
            Start Free — 40 Second Video
          </button>
        </div>
      </section>
    </div>
  );
}
