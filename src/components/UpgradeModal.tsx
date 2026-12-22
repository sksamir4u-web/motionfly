import { useEffect, useState } from 'react';
import { AlertCircle, Check, CheckCircle2, CreditCard, LogIn, ShieldCheck, X } from 'lucide-react';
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

interface RazorpayResponse {
  razorpay_payment_id?: string;
  razorpay_order_id?: string;
}

interface RazorpayConstructor {
  new (options: Record<string, unknown>): {
    open: () => void;
    on: (event: string, handler: (resp: { error?: { description?: string } }) => void) => void;
  };
}

function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if ((window as unknown as { Razorpay?: RazorpayConstructor }).Razorpay) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export function UpgradeModal({ open, reason, initialPlanId, onClose }: UpgradeModalProps) {
  const { user, profile, plans, paymentSettings, signInWithGoogle, authBusy } = useFirebase();
  const paidPlans = plans.filter((p) => p.priceInr > 0);
  const [selectedId, setSelectedId] = useState<string>(initialPlanId || 'pro');
  const [paymentNote, setPaymentNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedOrder, setSubmittedOrder] = useState<{
    planName: string;
    priceInr: number;
    credits: number;
    gatewayLabel: string;
  } | null>(null);

  useEffect(() => {
    if (open && initialPlanId) {
      setSelectedId(initialPlanId);
      setError(null);
      setSubmittedOrder(null);
    }
  }, [open, initialPlanId]);

  if (!open) return null;

  const selectedPlan: SubscriptionPlan | undefined =
    paidPlans.find((p) => p.id === selectedId) || paidPlans.find((p) => p.id === 'pro') || paidPlans[0];

  const razorpayReady =
    paymentSettings.activeGateway === 'razorpay' &&
    paymentSettings.razorpayEnabled &&
    paymentSettings.razorpayKeyId.trim().length > 4;

  const payuReady =
    paymentSettings.activeGateway === 'payu' &&
    paymentSettings.payuEnabled &&
    paymentSettings.payuMerchantKey.trim().length > 2;

  const saveSubscriptionOrder = async (noteText: string, gatewayLabel: string) => {
    if (!user || !selectedPlan) return;
    const subId = `sub_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    await setDoc(doc(db, 'subscriptions', subId), {
      id: subId,
      userId: user.uid,
      userEmail: (user.email || '').slice(0, 120),
      planId: selectedPlan.id,
      planName: selectedPlan.name,
      priceInr: selectedPlan.priceInr,
      creditsGranted: selectedPlan.videoCredits,
      status: 'pending',
      ...(noteText.trim() ? { paymentNote: noteText.trim().slice(0, 240) } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    setSubmittedOrder({
      planName: selectedPlan.name,
      priceInr: selectedPlan.priceInr,
      credits: selectedPlan.videoCredits,
      gatewayLabel,
    });
    setPaymentNote('');
  };

  const handleCheckout = async () => {
    setError(null);
    if (!user) {
      await signInWithGoogle();
      return;
    }
    if (!selectedPlan) return;

    setSubmitting(true);
    try {
      // Razorpay Checkout (when enabled by Admin)
      if (razorpayReady) {
        const loaded = await loadRazorpayScript();
        const Rzp = (window as unknown as { Razorpay?: RazorpayConstructor }).Razorpay;
        if (!loaded || !Rzp) {
          setError('Could not load Razorpay checkout. Please check your internet connection or try again.');
          return;
        }

        const rzp = new Rzp({
          key: paymentSettings.razorpayKeyId.trim(),
          amount: Math.round(selectedPlan.priceInr * 100),
          currency: 'INR',
          name: 'MotionFly AI',
          description: `${selectedPlan.name} Plan — ${selectedPlan.videoCredits} Full HD Videos`,
          prefill: {
            name: profile?.displayName || user.displayName || '',
            email: user.email || '',
          },
          theme: { color: '#3730A3' },
          handler: async (resp: RazorpayResponse) => {
            const refId = resp.razorpay_payment_id || 'received';
            const note = `Razorpay ID: ${refId}${paymentNote.trim() ? ` · ${paymentNote.trim()}` : ''}`;
            try {
              await saveSubscriptionOrder(note, 'Razorpay');
            } catch (err) {
              try {
                handleFirestoreError(err, OperationType.CREATE, 'subscriptions');
              } catch {
                setError(`Payment ID ${refId} captured. Please contact support to record your order.`);
              }
            } finally {
              setSubmitting(false);
            }
          },
          modal: {
            ondismiss: () => setSubmitting(false),
          },
        });

        rzp.on('payment.failed', (resp) => {
          setError(resp?.error?.description || 'Razorpay payment failed. Please try again.');
          setSubmitting(false);
        });

        rzp.open();
        return;
      }

      // PayU request flow (salt never exposed to browser; server/admin verifies before crediting)
      if (payuReady) {
        const note = `PayU (${paymentSettings.payuMode.toUpperCase()})${
          paymentNote.trim() ? ` · ${paymentNote.trim()}` : ''
        }`;
        await saveSubscriptionOrder(note, `PayU (${paymentSettings.payuMode})`);
        return;
      }

      // Default Manual / UPI Request flow
      await saveSubscriptionOrder(paymentNote, 'Manual / UPI');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, 'subscriptions');
      } catch {
        setError(
          'Could not submit your plan request right now. Please make sure the plan is synced in Admin Panel and try again.'
        );
      }
    } finally {
      if (!razorpayReady) {
        setSubmitting(false);
      }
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
        className="w-full max-w-[700px] max-h-[90vh] overflow-y-auto thin-scroll bg-white rounded-2xl border border-[#141624]/10 p-5 sm:p-7 shadow-[0_24px_64px_rgba(20,22,36,0.28)]"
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
                  : 'Create more 40-second Full HD videos with Video Edit, Text to Video & Voice to Video.')}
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
              Order Recorded — Pending Activation
            </h3>
            <p className="text-sm text-[#4E5369] max-w-md mx-auto leading-relaxed">
              Your <strong className="text-[#141624]">{submittedOrder.planName}</strong> order
              (₹{submittedOrder.priceInr} · {submittedOrder.credits} videos via {submittedOrder.gatewayLabel})
              has been saved. Credits are added immediately after payment verification.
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
                    <ul className="mt-2.5 pt-2 border-t border-[#141624]/8 space-y-1 text-[11px] text-[#4E5369]">
                      <li className="flex items-center gap-1.5">
                        <Check className="h-3 w-3 text-[#0D9488] shrink-0" />
                        <span>Video Edit</span>
                      </li>
                      <li className="flex items-center gap-1.5">
                        <Check className="h-3 w-3 text-[#0D9488] shrink-0" />
                        <span>Text to Video</span>
                      </li>
                      <li className="flex items-center gap-1.5">
                        <Check className="h-3 w-3 text-[#0D9488] shrink-0" />
                        <span>Voice to Video</span>
                      </li>
                      <li className="flex items-center gap-1.5">
                        <Check className="h-3 w-3 text-[#0D9488] shrink-0" />
                        <span>Full HD · No watermark</span>
                      </li>
                    </ul>
                  </button>
                );
              })}
            </div>

            {/* Free plan summary row */}
            <div className="rounded-xl bg-[#F8F9FC] border border-[#141624]/8 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#4E5369]">
              <span>
                Free tier: <strong className="text-[#141624]">1 lifetime video</strong> · Video Edit, Text &amp; Voice to Video
              </span>
              <span className="text-[#0D9488] font-semibold">Up to 40s · ₹0</span>
            </div>

            {/* Active gateway notice / note input */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="payment-note" className="block text-xs font-semibold text-[#141624]">
                  {razorpayReady
                    ? 'WhatsApp / contact note (optional)'
                    : payuReady
                    ? 'Transaction ref / WhatsApp number (optional)'
                    : 'UPI reference / phone / payment note (optional)'}
                </label>
                <span className="text-[11px] font-bold text-[#3730A3] inline-flex items-center gap-1">
                  <CreditCard className="h-3 w-3" />
                  {razorpayReady ? 'Razorpay' : payuReady ? `PayU (${paymentSettings.payuMode})` : 'Manual / UPI'}
                </span>
              </div>
              <input
                id="payment-note"
                type="text"
                maxLength={240}
                value={paymentNote}
                onChange={(e) => setPaymentNote(e.target.value)}
                placeholder={
                  razorpayReady
                    ? 'Optional note for faster activation'
                    : payuReady
                    ? 'e.g. PayU Txn ID or WhatsApp number'
                    : 'e.g. UPI Ref 4123... or WhatsApp number for activation'
                }
                className="w-full min-h-[44px] rounded-xl border border-[#141624]/15 bg-[#F8F9FC] px-3.5 text-sm text-[#141624] placeholder:text-[#737890]"
              />
              <p className="text-[11px] text-[#4E5369] flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-[#0D9488] shrink-0" />
                {razorpayReady
                  ? 'Razorpay checkout opens securely. Credits activate immediately after verification.'
                  : payuReady
                  ? 'PayU checkout mode is enabled by Admin. Credits activate after verification.'
                  : 'Orders start as Pending and credits are added immediately after admin payment verification.'}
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
              onClick={() => void handleCheckout()}
              className="w-full min-h-[48px] rounded-xl bg-[#3730A3] hover:bg-[#312E81] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {!user ? (
                <>
                  <LogIn className="h-4 w-4" />
                  Sign in with Google to Buy {selectedPlan?.name}
                </>
              ) : submitting ? (
                razorpayReady ? 'Opening Razorpay…' : 'Submitting order…'
              ) : razorpayReady ? (
                `Pay ₹${selectedPlan?.priceInr} with Razorpay — ${selectedPlan?.name}`
              ) : payuReady ? (
                `Proceed with PayU — ₹${selectedPlan?.priceInr}`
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
