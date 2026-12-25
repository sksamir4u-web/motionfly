import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  CreditCard,
  Gift,
  Loader2,
  LogIn,
  ShieldCheck,
  X,
  Zap,
} from 'lucide-react';
import { doc, getDoc, runTransaction, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { useFirebase } from '../lib/firebaseContext.tsx';
import {
  type SubscriptionPlan,
  type TrialRequest,
  type UserProfile,
} from '../lib/defaults.ts';
import { trackMetaEvent } from '../lib/metaPixel.ts';

interface UpgradeModalProps {
  open: boolean;
  reason?: string;
  initialPlanId?: string;
  onClose: () => void;
}

interface RazorpaySuccessResponse {
  razorpay_payment_id?: string;
  razorpay_order_id?: string;
  razorpay_signature?: string;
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

function safeSubIdFromRef(prefix: string, ref: string): string {
  const clean = ref.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return `${prefix}_${clean || Date.now()}`;
}

export function UpgradeModal({ open, reason, initialPlanId, onClose }: UpgradeModalProps) {
  const { user, profile, plans, paymentSettings, signInWithGoogle, refreshProfile, authBusy, getIdToken } =
    useFirebase();
  const paidPlans = plans.filter((p) => p.priceInr > 0);
  const [selectedId, setSelectedId] = useState<string>(initialPlanId || 'pro');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activatedOrder, setActivatedOrder] = useState<{
    planName: string;
    priceInr: number;
    credits: number;
    paymentRef: string;
    gatewayLabel: string;
  } | null>(null);

  // One-time extra trial request state
  const [trialReqStatus, setTrialReqStatus] = useState<'loading' | 'available' | 'sent' | 'approved' | 'hidden'>('hidden');
  const [trialReqBusy, setTrialReqBusy] = useState(false);
  const [trialReqError, setTrialReqError] = useState<string | null>(null);
  const [trialReqSentNow, setTrialReqSentNow] = useState(false);
  const [showEmailOnlyFallback, setShowEmailOnlyFallback] = useState(false);

  useEffect(() => {
    if (open) {
      const targetId = initialPlanId || 'pro';
      setSelectedId(targetId);
      setError(null);
      setActivatedOrder(null);
      setTrialReqError(null);
      setTrialReqSentNow(false);
      setShowEmailOnlyFallback(false);

      const viewedPlan =
        paidPlans.find((p) => p.id === targetId) ||
        paidPlans.find((p) => p.id === 'pro') ||
        paidPlans[0];
      if (viewedPlan) {
        trackMetaEvent('ViewContent', {
          content_type: 'product',
          content_ids: [viewedPlan.id],
          content_name: viewedPlan.name,
          value: viewedPlan.priceInr,
          currency: 'INR',
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialPlanId]);

  useEffect(() => {
    if (!open) {
      setTrialReqStatus('hidden');
      return;
    }
    if (!user) {
      setTrialReqStatus('available');
      return;
    }
    const cacheKey = `mf_trial_req_sent_${user.uid}`;
    try {
      if (localStorage.getItem(cacheKey) === '1') {
        setTrialReqStatus('hidden');
        return;
      }
    } catch {
      // ignore storage errors
    }

    let active = true;
    setTrialReqStatus('loading');
    void getDoc(doc(db, 'trialRequests', user.uid))
      .then((snap) => {
        if (!active) return;
        if (snap.exists()) {
          const data = snap.data() as TrialRequest;
          try {
            localStorage.setItem(cacheKey, '1');
          } catch {
            // ignore
          }
          setTrialReqStatus(data.status === 'approved' ? 'approved' : 'hidden');
        } else {
          setTrialReqStatus('available');
        }
      })
      .catch(() => {
        if (active) setTrialReqStatus('available');
      });

    return () => {
      active = false;
    };
  }, [open, user]);

  const submitTrialRequest = async (notificationsEnabled: boolean) => {
    const activeUser = auth.currentUser || user;
    if (!activeUser) return;
    setTrialReqBusy(true);
    setTrialReqError(null);
    try {
      const displayName = (profile?.displayName || activeUser.displayName || activeUser.email?.split('@')[0] || 'Creator')
        .trim()
        .slice(0, 100);
      await setDoc(doc(db, 'trialRequests', activeUser.uid), {
        id: activeUser.uid,
        userId: activeUser.uid,
        userEmail: (activeUser.email || '').slice(0, 120),
        userName: displayName,
        note: 'User wants 1 more trial video credit.',
        notificationsEnabled,
        status: 'pending',
        userNotified: false,
        congratsEmailed: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      try {
        localStorage.setItem(`mf_trial_req_sent_${activeUser.uid}`, '1');
      } catch {
        // ignore
      }
      setTrialReqStatus('sent');
      setTrialReqSentNow(true);
      trackMetaEvent(
        'Lead',
        {
          content_name: 'Extra Trial Video Request',
          value: 0,
          currency: 'INR',
        },
        `trial_${activeUser.uid}`
      );
      if (notificationsEnabled && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
          new Notification('Trial Request Sent — MotionFly AI', {
            body: 'Admin received your note! You will get an alert as soon as +1 bonus credit is added.',
            icon: '/pwa-192x192.png',
          });
        } catch {
          // ignore notification constructor error on restricted mobile webviews
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('permission')) {
        // Already exists (strict one-time rule)
        try {
          localStorage.setItem(`mf_trial_req_sent_${activeUser.uid}`, '1');
        } catch {
          // ignore
        }
        setTrialReqStatus('sent');
        setTrialReqSentNow(true);
      } else {
        setTrialReqError('Could not send your request right now. Please try again.');
      }
    } finally {
      setTrialReqBusy(false);
    }
  };

  const handleRequestExtraTrial = async () => {
    setTrialReqError(null);
    if (!user) {
      await signInWithGoogle();
      return;
    }

    // If browser doesn't support Notifications (e.g. non-installed iOS Safari tab), proceed with email/in-app notice
    if (typeof window === 'undefined' || typeof Notification === 'undefined') {
      await submitTrialRequest(false);
      return;
    }

    if (Notification.permission === 'granted') {
      await submitTrialRequest(true);
      return;
    }

    // Request browser notification permission first as required
    try {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') {
        await submitTrialRequest(true);
      } else {
        setShowEmailOnlyFallback(true);
        setTrialReqError(
          'Please click "Allow" on browser notifications so we can alert you instantly when admin adds your 1 bonus trial credit.'
        );
      }
    } catch {
      setShowEmailOnlyFallback(true);
      setTrialReqError(
        'Could not prompt notification permission. Allow notifications in browser settings or send request via email alert only.'
      );
    }
  };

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

  const activateVerifiedPlan = async (params: {
    gateway: 'razorpay' | 'payu';
    orderId: string;
    paymentId: string;
    planId: string;
    planName: string;
    priceInr: number;
    creditsGranted: number;
  }) => {
    const activeUser = auth.currentUser || user;
    if (!activeUser) throw new Error('Please sign in with Google again.');

    const subId = safeSubIdFromRef(params.gateway === 'razorpay' ? 'rzp' : 'payu', params.paymentId);
    const subRef = doc(db, 'subscriptions', subId);
    const userRef = doc(db, 'users', activeUser.uid);

    let activatedNew = false;
    await runTransaction(db, async (tx) => {
      const existingSub = await tx.get(subRef);
      if (existingSub.exists()) {
        // Already activated once — idempotent protection against double-crediting
        return;
      }
      const userSnap = await tx.get(userRef);
      if (!userSnap.exists()) {
        throw new Error('User profile not found. Please refresh and retry.');
      }
      const current = userSnap.data() as Partial<UserProfile>;
      const prevCredits = typeof current.creditsRemaining === 'number' ? Math.max(0, current.creditsRemaining) : 0;

      tx.set(subRef, {
        id: subId,
        userId: activeUser.uid,
        userEmail: (activeUser.email || '').slice(0, 120),
        planId: params.planId,
        planName: params.planName.slice(0, 40),
        priceInr: Math.round(params.priceInr),
        creditsGranted: Math.round(params.creditsGranted),
        status: 'active',
        paymentGateway: params.gateway,
        paymentRef: params.paymentId.slice(0, 120),
        orderRef: params.orderId.slice(0, 120),
        paymentNote: `${params.gateway.toUpperCase()} verified (${params.paymentId})`.slice(0, 240),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(userRef, {
        planId: params.planId,
        creditsRemaining: prevCredits + Math.round(params.creditsGranted),
        updatedAt: serverTimestamp(),
      });
      activatedNew = true;
    });

    if (activatedNew) {
      trackMetaEvent(
        'Purchase',
        {
          content_type: 'product',
          content_ids: [params.planId],
          content_name: params.planName,
          value: Math.round(params.priceInr),
          currency: 'INR',
          num_items: 1,
          order_id: params.orderId,
        },
        params.paymentId
      );
    }

    await refreshProfile().catch(() => null);
    setActivatedOrder({
      planName: params.planName,
      priceInr: params.priceInr,
      credits: params.creditsGranted,
      paymentRef: params.paymentId,
      gatewayLabel: params.gateway === 'razorpay' ? 'Razorpay' : 'PayU',
    });
  };

  const handleDirectPay = async () => {
    setError(null);
    if (!user) {
      await signInWithGoogle();
      return;
    }
    if (!selectedPlan) return;

    setSubmitting(true);
    try {
      const idToken = await getIdToken(false);
      if (!idToken) {
        setError('Could not verify your Google session. Please sign out and sign in again.');
        return;
      }

      // 1. Direct Razorpay Checkout with server-side Order + HMAC verification + Instant Auto-Activation
      if (razorpayReady) {
        trackMetaEvent('InitiateCheckout', {
          content_type: 'product',
          content_ids: [selectedPlan.id],
          content_name: selectedPlan.name,
          value: selectedPlan.priceInr,
          currency: 'INR',
          num_items: 1,
        });
        const orderRes = await fetch('/api/payments/razorpay/create-order', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ planId: selectedPlan.id }),
        });
        const orderData = (await orderRes.json().catch(() => ({}))) as {
          ok?: boolean;
          orderId?: string;
          amountPaise?: number;
          currency?: string;
          keyId?: string;
          message?: string;
        };

        if (!orderRes.ok || !orderData.ok || !orderData.orderId || !orderData.keyId) {
          setError(
            orderData.message ||
              'Online checkout is not ready yet. Ask admin to verify Razorpay Key ID & Secret in Admin → Payments.'
          );
          return;
        }

        const loaded = await loadRazorpayScript();
        const Rzp = (window as unknown as { Razorpay?: RazorpayConstructor }).Razorpay;
        if (!loaded || !Rzp) {
          setError('Could not load Razorpay checkout. Check your internet connection and retry.');
          return;
        }

        const rzp = new Rzp({
          key: orderData.keyId,
          order_id: orderData.orderId,
          amount: orderData.amountPaise,
          currency: orderData.currency || 'INR',
          name: 'MotionFly AI',
          description: `${selectedPlan.name} Plan — ${selectedPlan.videoCredits} Full HD Videos`,
          prefill: {
            name: profile?.displayName || user.displayName || '',
            email: user.email || '',
          },
          theme: { color: '#3730A3' },
          handler: async (resp: RazorpaySuccessResponse) => {
            try {
              const latestToken = (await getIdToken(false)) || idToken;
              const verifyRes = await fetch('/api/payments/razorpay/verify', {
                method: 'POST',
                credentials: 'same-origin',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${latestToken}`,
                },
                body: JSON.stringify({
                  razorpay_order_id: resp.razorpay_order_id || orderData.orderId,
                  razorpay_payment_id: resp.razorpay_payment_id,
                  razorpay_signature: resp.razorpay_signature,
                  planId: selectedPlan.id,
                }),
              });
              const verifyData = (await verifyRes.json().catch(() => ({}))) as {
                ok?: boolean;
                verified?: boolean;
                orderId?: string;
                paymentId?: string;
                planId?: string;
                planName?: string;
                priceInr?: number;
                creditsGranted?: number;
                message?: string;
              };

              if (!verifyRes.ok || !verifyData.verified || !verifyData.paymentId || !verifyData.orderId) {
                setError(
                  verifyData.message ||
                    `Payment ${resp.razorpay_payment_id || ''} could not be verified automatically. Please contact Support with your Payment ID.`
                );
                return;
              }

              await activateVerifiedPlan({
                gateway: 'razorpay',
                orderId: verifyData.orderId,
                paymentId: verifyData.paymentId,
                planId: verifyData.planId || selectedPlan.id,
                planName: verifyData.planName || selectedPlan.name,
                priceInr: verifyData.priceInr ?? selectedPlan.priceInr,
                creditsGranted: verifyData.creditsGranted ?? selectedPlan.videoCredits,
              });
            } catch (err) {
              try {
                handleFirestoreError(err, OperationType.WRITE, 'subscriptions');
              } catch {
                setError(
                  `Payment ID ${resp.razorpay_payment_id || ''} succeeded, but activation could not finish. Please contact Support.`
                );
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
          setError(resp?.error?.description || 'Payment failed or was cancelled. No amount was credited.');
          setSubmitting(false);
        });

        rzp.open();
        return;
      }

      // 2. Direct PayU Checkout (server-signed SHA-512 redirect)
      if (payuReady) {
        trackMetaEvent('InitiateCheckout', {
          content_type: 'product',
          content_ids: [selectedPlan.id],
          content_name: selectedPlan.name,
          value: selectedPlan.priceInr,
          currency: 'INR',
          num_items: 1,
        });
        const initRes = await fetch('/api/payments/payu/init', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ planId: selectedPlan.id }),
        });
        const initData = (await initRes.json().catch(() => ({}))) as {
          ok?: boolean;
          actionUrl?: string;
          fields?: Record<string, string>;
          message?: string;
        };
        if (!initRes.ok || !initData.ok || !initData.actionUrl || !initData.fields) {
          setError(initData.message || 'PayU checkout is not configured on the server yet.');
          return;
        }
        const form = document.createElement('form');
        form.method = 'POST';
        form.action = initData.actionUrl;
        for (const [k, v] of Object.entries(initData.fields)) {
          const input = document.createElement('input');
          input.type = 'hidden';
          input.name = k;
          input.value = v;
          form.appendChild(input);
        }
        document.body.appendChild(form);
        form.submit();
        return;
      }

      setError(
        'Direct online payment gateway is not enabled yet. Please ask admin to turn ON Razorpay (or PayU) with valid API keys inside Admin → Payments.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start payment checkout. Please retry.');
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
      aria-label="Upgrade plan"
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
                  ? 'Your 1 free video is used. Pay directly to activate more Full HD credits instantly.'
                  : 'Instant automatic activation — pay via UPI, Card, or Netbanking.')}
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

        {activatedOrder ? (
          <div className="rounded-2xl bg-[#F0FDFA] border border-[#0D9488]/25 p-6 text-center space-y-3">
            <CheckCircle2 className="h-11 w-11 text-[#0D9488] mx-auto" />
            <h3 className="font-display text-xl font-extrabold text-[#141624]">
              {activatedOrder.planName} Plan Activated!
            </h3>
            <p className="text-sm text-[#4E5369] max-w-md mx-auto leading-relaxed">
              Payment of <strong className="text-[#141624]">₹{activatedOrder.priceInr}</strong> via{' '}
              {activatedOrder.gatewayLabel} verified!{' '}
              <strong className="text-[#0D9488]">+{activatedOrder.credits} Full HD video credits</strong>{' '}
              have been added to your account immediately.
            </p>
            <p className="text-xs font-mono text-[#0F766E]">
              Payment ID: {activatedOrder.paymentRef}
            </p>
            <p className="text-[11px] text-[#4E5369]">
              Tracked automatically in My Profile → Subscription Orders &amp; Admin Panel.
            </p>
            <button
              type="button"
              onClick={() => {
                setActivatedOrder(null);
                onClose();
              }}
              className="min-h-[44px] px-6 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-sm font-semibold cursor-pointer mt-2"
            >
              Start Creating Videos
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
                        <span>Upload Voiceover</span>
                      </li>
                      <li className="flex items-center gap-1.5">
                        <Check className="h-3 w-3 text-[#0D9488] shrink-0" />
                        <span>Write Voiceover</span>
                      </li>
                      <li className="flex items-center gap-1.5">
                        <Check className="h-3 w-3 text-[#0D9488] shrink-0" />
                        <span>Auto-synced captions</span>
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

            {/* Instant activation info strip */}
            <div className="rounded-xl bg-[#F0FDFA] border border-[#0D9488]/20 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#0F766E]">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Zap className="h-3.5 w-3.5 shrink-0" />
                Instant Auto-Activation · No manual approval needed
              </span>
              <span className="inline-flex items-center gap-1 font-bold text-[#3730A3]">
                <CreditCard className="h-3.5 w-3.5" />
                {razorpayReady ? 'Razorpay (UPI / Card)' : payuReady ? 'PayU Checkout' : 'Gateway Setup Required'}
              </span>
            </div>

            <p className="text-[11px] text-[#4E5369] flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-[#0D9488] shrink-0" />
              Every payment is verified on the server, credited automatically, and tracked in your profile &amp; admin console.
            </p>

            {error && (
              <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] p-3 flex items-start gap-2 text-xs text-[#991B1B]">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="button"
              disabled={submitting || authBusy || !selectedPlan}
              onClick={() => void handleDirectPay()}
              className="w-full min-h-[48px] rounded-xl bg-[#3730A3] hover:bg-[#312E81] disabled:opacity-60 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {!user ? (
                <>
                  <LogIn className="h-4 w-4" />
                  Sign in with Google to Buy {selectedPlan?.name}
                </>
              ) : submitting ? (
                'Starting secure payment…'
              ) : (
                `Pay ₹${selectedPlan?.priceInr} & Activate ${selectedPlan?.name} Now`
              )}
            </button>

            {/* Compact colorful one-time bonus trial video button */}
            {trialReqStatus === 'available' && (
              <div className="pt-1 flex flex-col items-center gap-2">
                <button
                  type="button"
                  disabled={trialReqBusy}
                  onClick={() => void handleRequestExtraTrial()}
                  className="min-h-[38px] px-4 py-2 rounded-full bg-gradient-to-r from-[#F59E0B] via-[#EC4899] to-[#7C3AED] hover:opacity-95 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 shadow-[0_6px_18px_rgba(236,72,153,0.32)] transition-transform hover:-translate-y-0.5 cursor-pointer"
                >
                  {trialReqBusy ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Sending request…
                    </>
                  ) : (
                    <>
                      <Gift className="h-3.5 w-3.5" />
                      Get 1 More Trial Video
                    </>
                  )}
                </button>
                <p className="text-[11px] text-[#737890] text-center">
                  One-time bonus request · Allows alert when admin adds +1 credit
                </p>

                {trialReqError && (
                  <div className="w-full rounded-xl bg-[#FFFBEB] border border-[#FCD34D] px-3 py-2 text-[11px] text-[#92400E] text-center space-y-1">
                    <p>{trialReqError}</p>
                    {showEmailOnlyFallback && (
                      <button
                        type="button"
                        disabled={trialReqBusy}
                        onClick={() => void submitTrialRequest(false)}
                        className="font-bold text-[#3730A3] underline cursor-pointer"
                      >
                        Send request with email alert instead
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {trialReqSentNow && (
              <div className="rounded-2xl border border-[#0D9488]/30 bg-[#F0FDFA] p-3.5 flex items-start gap-2.5 text-xs text-[#0F766E]">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">Request sent to admin!</p>
                  <p className="mt-0.5 text-[#0F766E]/90">
                    You&apos;ll receive an automatic notification &amp; congratulation email as soon as your 1 bonus trial credit is added.
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
