import { useState } from 'react';
import { AlertCircle, CheckCircle2, LogIn, ShieldCheck, X } from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { useFirebase } from '../lib/firebaseContext.tsx';
import type { SubscriptionPlan } from '../lib/defaults.ts';

interface UpgradeModalProps {
  open: boolean;
  reason?: string;
  initialPlanId?: string;
  onClose: () => void;
}

export function UpgradeModal({ open, reason, initialPlanId, onClose }: UpgradeModalProps) {
  const { user, profile, plans, signInWithGoogle, authBusy } = useFirebase();
  const paidPlans = plans.filter((p) => p.priceInr > 0);
  const [selectedId, setSelectedId] = useState<string>(initialPlanId || 'pro');
  const [paymentNote, setPaymentNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedOrder, setSubmittedOrder] = useState<{ planName: string; priceInr: number; credits: number } | null>(null);

  if (!open) return null;

  const selectedPlan: SubscriptionPlan | undefined =
    paidPlans.find((p) => p.id === selectedId) || paidPlans.find((p) => p.id === 'pro') || paidPlans[0];

  const handleSubmitOrder = async () => {
    setError(null);
    if (!user) {
      await signInWithGoogle();
      return;
    }
    if (!selectedPlan) return;

    setSubmitting(true);
    const subId = `sub_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    try {
      await setDoc(doc(db, 'subscriptions', subId), {
        id: subId,
        userId: user.uid,
        userEmail: (user.email || '').slice(0, 120),
        planId: selectedPlan.id,
        planName: selectedPlan.name,
        priceInr: selectedPlan.priceInr,
        creditsGranted: selectedPlan.videoCredits,
        status: 'pending',
        ...(paymentNote.trim() ? { paymentNote: paymentNote.trim().slice(0, 240) } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setSubmittedOrder({
        planName: selectedPlan.name,
        priceInr: selectedPlan.priceInr,
        credits: selectedPlan.videoCredits,
      });
      setPaymentNote('');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `subscriptions/${subId}`);
      } catch {
        setError(
          'Could not submit your plan request right now. Please make sure the plan is seeded in Admin Panel and try again.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Upgrade to Pro plan"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#141624]/55 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[680px] max-h-[90vh] overflow-y-auto thin-scroll bg-white rounded-2xl border border-[#141624]/10 p-5 sm:p-7 shadow-[0_24px_64px_rgba(20,22,36,0.28)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h2 className="font-display text-2xl font-extrabold text-[#141624]">
              Upgrade Your Video Credits
            </h2>
            <p className="text-sm text-[#4E5369] mt-1">
              {reason ||
                (profile?.freeVideoUsed
                  ? 'Your 1 free video is used. Choose a plan to keep creating 40-second watermark-free videos.'
                  : 'Create more 40-second Full HD videos with Hindi, Hinglish & English narration.')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close upgrade modal"
            className="h-10 w-10 rounded-xl flex items-center justify-center text-[#737890] hover:text-[#141624] hover:bg-[#F8F9FC] cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {submittedOrder ? (
          <div className="rounded-2xl bg-[#F0FDFA] border border-[#0D9488]/25 p-6 text-center space-y-3">
            <CheckCircle2 className="h-10 w-10 text-[#0D9488] mx-auto" />
            <h3 className="font-display text-xl font-bold text-[#141624]">
              Request Submitted — Pending Activation
            </h3>
            <p className="text-sm text-[#4E5369] max-w-md mx-auto leading-relaxed">
              Your order for the <strong className="text-[#141624]">{submittedOrder.planName}</strong> plan
              (₹{submittedOrder.priceInr} · {submittedOrder.credits} videos) has been recorded. Our admin will
              verify payment and activate your credits promptly.
            </p>
            <p className="text-xs text-[#0D9488] font-medium">
              Check status anytime in My Profile → Subscription Orders.
            </p>
            <button
              type="button"
              onClick={() => {
                setSubmittedOrder(null);
                onClose();
              }}
              className="min-h-[44px] px-6 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-sm font-semibold cursor-pointer mt-2"
            >
              Done
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Plan selector grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {paidPlans.map((plan) => {
                const selected = selectedPlan?.id === plan.id;
                const isPopular = plan.id === 'pro';
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setSelectedId(plan.id)}
                    className={`relative rounded-2xl p-4 text-left border transition-all cursor-pointer ${
                      selected
                        ? 'border-[#3730A3] bg-[#3730A3]/[0.04] ring-2 ring-[#3730A3]/20'
                        : 'border-[#141624]/12 bg-white hover:border-[#3730A3]/40'
                    }`}
                  >
                    {isPopular && (
                      <span className="text-[11px] font-bold uppercase tracking-wider text-[#0D9488] block mb-1">
                        Most Popular
                      </span>
                    )}
                    <p className="font-display text-lg font-extrabold text-[#141624]">{plan.name}</p>
                    <p className="font-display text-2xl font-extrabold text-[#3730A3] mt-1 tabular-nums">
                      ₹{plan.priceInr}
                    </p>
                    <p className="text-xs font-semibold text-[#141624] mt-1 tabular-nums">
                      {plan.videoCredits} videos · Up to {plan.maxSeconds}s
                    </p>
                    <p className="text-[11px] text-[#4E5369] mt-2 leading-relaxed">
                      No watermark · Full HD 9:16 download
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Free plan summary row */}
            <div className="rounded-xl bg-[#F8F9FC] border border-[#141624]/8 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#4E5369]">
              <span>Free tier includes <strong className="text-[#141624]">1 lifetime video</strong> · No watermark · ₹0</span>
              <span className="text-[#0D9488] font-semibold">Up to 40s per video</span>
            </div>

            {/* Honest payment request note */}
            <div className="space-y-1.5">
              <label htmlFor="payment-note" className="block text-xs font-semibold text-[#141624]">
                UPI reference / phone / payment note (optional)
              </label>
              <input
                id="payment-note"
                type="text"
                maxLength={240}
                value={paymentNote}
                onChange={(e) => setPaymentNote(e.target.value)}
                placeholder="e.g. UPI Ref 4123... or WhatsApp number for activation"
                className="w-full min-h-[44px] rounded-xl border border-[#141624]/15 bg-[#F8F9FC] px-3.5 text-sm text-[#141624] placeholder:text-[#737890]"
              />
              <p className="text-[11px] text-[#4E5369] flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-[#0D9488] shrink-0" />
                Orders start as Pending and credits are added immediately after admin payment verification.
              </p>
            </div>

            {error && (
              <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] p-3 flex items-start gap-2 text-xs text-[#991B1B]">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="button"
              disabled={submitting || authBusy || !selectedPlan}
              onClick={() => void handleSubmitOrder()}
              className="w-full min-h-[48px] rounded-xl bg-[#3730A3] hover:bg-[#312E81] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {!user ? (
                <>
                  <LogIn className="h-4 w-4" />
                  Sign in with Google to Buy {selectedPlan?.name}
                </>
              ) : submitting ? (
                'Submitting order…'
              ) : (
                `Request ${selectedPlan?.name} Plan — ₹${selectedPlan?.priceInr}`
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
