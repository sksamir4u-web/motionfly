import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Banknote,
  Check,
  Copy,
  Gift,
  Share2,
  Sparkles,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useFirebase } from '../lib/firebaseContext.tsx';

interface ReferralPopupProps {
  onOpenWallet: () => void;
  onStartPlan: () => void;
  forceOpen?: boolean;
  onCloseForce?: () => void;
}

export function ReferralPopup({
  onOpenWallet,
  onStartPlan,
  forceOpen = false,
  onCloseForce,
}: ReferralPopupProps) {
  const { user, profile, referralSettings, ensureReferralCode } = useFirebase();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [refCode, setRefCode] = useState<string>('');

  const rewardInr = referralSettings.rewardInr || 100;

  useEffect(() => {
    if (forceOpen) {
      setOpen(true);
      return;
    }
    if (!referralSettings.enabled || !referralSettings.popupEnabled) return;
    if (typeof window === 'undefined') return;
    if (/^\/arman(\/|$)/i.test(window.location.pathname)) return;
    try {
      if (sessionStorage.getItem('mf_ref_popup_closed_v1') === '1') return;
    } catch {
      // ignore storage errors
    }
    const timer = window.setTimeout(() => {
      setOpen(true);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [forceOpen, referralSettings.enabled, referralSettings.popupEnabled]);

  useEffect(() => {
    if (!open || !user || !profile) return;
    if (profile.referralCode) {
      setRefCode(profile.referralCode);
    } else {
      void ensureReferralCode().then((code) => {
        if (code) setRefCode(code);
      });
    }
  }, [open, user, profile, ensureReferralCode]);

  const close = () => {
    setOpen(false);
    try {
      sessionStorage.setItem('mf_ref_popup_closed_v1', '1');
    } catch {
      // ignore storage errors
    }
    if (onCloseForce) onCloseForce();
  };

  if (!open) return null;

  const referralUrl =
    typeof window !== 'undefined' && refCode
      ? `${window.location.origin}/?ref=${encodeURIComponent(refCode)}`
      : '';

  const copyLink = async () => {
    if (!referralUrl) return;
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore clipboard errors
    }
  };

  const shareWhatsApp = () => {
    if (!referralUrl) return;
    const msg = encodeURIComponent(
      `MotionFly AI se sirf ₹9/Video me Full HD 40s Reels banao (₹399 me 45 videos, never expires)! Mera link use karke join karo: ${referralUrl}`
    );
    window.open(`https://wa.me/?text=${msg}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Refer & Earn ₹${rewardInr}`}
      onClick={close}
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-[#05091A]/75 backdrop-blur-sm animate-fade-in"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-[440px] p-[1.5px] rounded-[30px] bg-gradient-to-br from-[#34D399] via-[#38BDF8] to-[#A855F7] shadow-[0_30px_90px_rgba(16,185,129,0.32),0_0_60px_rgba(99,102,241,0.28)] animate-scale-in"
      >
        <div className="relative overflow-hidden rounded-[28.5px] bg-gradient-to-b from-[#0C1436] via-[#0F1B4A] to-[#1E1144] text-white p-6 sm:p-7">
          {/* Animated ambient glow orbs */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-16 -left-12 h-40 w-40 rounded-full bg-[#10B981]/35 blur-3xl animate-drift-slow"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-16 -right-12 h-44 w-44 rounded-full bg-[#A855F7]/35 blur-3xl animate-drift-slow"
            style={{ animationDelay: '1.2s' }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/10 to-transparent animate-gloss-sweep"
          />

          <button
            type="button"
            onClick={close}
            aria-label="Close referral popup"
            className="absolute top-4 right-4 z-20 h-9 w-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/80 hover:text-white cursor-pointer transition-colors"
          >
            <X className="h-4.5 w-4.5" />
          </button>

          <div className="relative z-10 text-center space-y-4">
            {/* Floating Animated Gift + Rupee Badge */}
            <div className="relative mx-auto h-20 w-20 flex items-center justify-center">
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-full bg-[#34D399]/25 animate-ping"
                style={{ animationDuration: '2.4s' }}
              />
              <div className="relative h-16 w-16 rounded-2xl bg-gradient-to-br from-[#F59E0B] via-[#EC4899] to-[#7C3AED] border border-white/40 shadow-[0_12px_30px_rgba(236,72,153,0.45),inset_0_1px_0_rgba(255,255,255,0.65)] flex items-center justify-center animate-float-gentle">
                <Gift className="h-8 w-8 text-white drop-shadow" strokeWidth={2.2} />
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#10B981]/20 border border-[#34D399]/40 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#6EE7B7]">
                <Sparkles className="h-3.5 w-3.5" />
                Refer &amp; Earn Program
              </span>
              <h2 className="font-display text-2xl sm:text-[28px] font-extrabold leading-[1.12] tracking-tight">
                Refer Your Friend &amp; Get{' '}
                <span className="bg-gradient-to-r from-[#FDE68A] via-[#6EE7B7] to-[#7DD3FC] bg-clip-text text-transparent">
                  ₹{rewardInr}
                </span>
              </h2>
              <p className="text-sm font-bold text-[#6EE7B7]">
                Instant Bank / UPI Withdrawal!
              </p>
            </div>

            {/* 3 Animated Steps */}
            <div className="grid grid-cols-3 gap-2 pt-1 text-center">
              {[
                { icon: Share2, title: 'Share Link', sub: 'WhatsApp / IG', color: 'text-[#7DD3FC]' },
                { icon: Users, title: 'Friend Joins', sub: '₹399 Pack', color: 'text-[#C4B5FD]' },
                { icon: Banknote, title: `Get ₹${rewardInr}`, sub: 'Bank / UPI', color: 'text-[#6EE7B7]' },
              ].map((step) => {
                const Icon = step.icon;
                return (
                  <div
                    key={step.title}
                    className="rounded-2xl bg-white/10 border border-white/15 px-2 py-3 space-y-1 backdrop-blur-md"
                  >
                    <Icon className={`h-5 w-5 mx-auto ${step.color}`} strokeWidth={2.2} />
                    <p className="text-[11px] font-extrabold text-white leading-tight">{step.title}</p>
                    <p className="text-[10px] text-white/65 leading-tight">{step.sub}</p>
                  </div>
                );
              })}
            </div>

            {user && profile && referralUrl ? (
              <div className="space-y-2.5 pt-1">
                <div className="rounded-xl bg-black/30 border border-white/15 px-3 py-2 flex items-center justify-between gap-2 text-left">
                  <span className="text-[11px] font-mono text-[#BAE6FD] truncate flex-1">{referralUrl}</span>
                  <button
                    type="button"
                    onClick={() => void copyLink()}
                    className="min-h-[30px] px-2.5 rounded-lg bg-[#38BDF8] hover:bg-[#0EA5E9] text-[#05091A] text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={shareWhatsApp}
                    className="min-h-[44px] rounded-xl bg-[#10B981] hover:bg-[#059669] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-lg"
                  >
                    <Share2 className="h-4 w-4" />
                    Share on WhatsApp
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      onOpenWallet();
                    }}
                    className="min-h-[44px] rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Wallet className="h-4 w-4" />
                    Open Wallet
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    close();
                    onStartPlan();
                  }}
                  className="w-full min-h-[48px] rounded-2xl bg-gradient-to-r from-[#10B981] via-[#38BDF8] to-[#6366F1] hover:brightness-110 text-[#05091A] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer shadow-[0_12px_28px_rgba(16,185,129,0.35)]"
                >
                  Start Now ₹9/Video &amp; Unlock Referral
                  <ArrowRight className="h-4 w-4" />
                </button>
                <p className="text-[11px] text-white/65">
                  Activate ₹399 Creator Pack (45 Videos) to get your referral link &amp; earn ₹{rewardInr} per friend.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={close}
              className="text-xs font-semibold text-white/55 hover:text-white/90 cursor-pointer"
            >
              Maybe later
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
