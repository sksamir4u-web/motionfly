import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  CreditCard,
  Gift,
  Infinity as InfinityIcon,
  LogIn,
  ShieldCheck,
  Sparkles,
  Tag,
  X,
  Zap,
} from 'lucide-react';
import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { useFirebase } from '../lib/firebaseContext.tsx';
import {
  DEFAULT_PLANS,
  generateReferralCode,
  type ReferralSettingsPublic,
  type SubscriptionPlan,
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

interface CashfreeInstance {
  checkout: (options: {
    paymentSessionId: string;
    redirectTarget?: '_modal' | '_self' | '_blank';
  }) => Promise<{
    error?: { message?: string };
    paymentDetails?: { paymentMessage?: string };
    redirect?: boolean;
  }>;
}

type CashfreeConstructor = (options: { mode: 'sandbox' | 'production' }) => CashfreeInstance;

function loadCashfreeScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if ((window as unknown as { Cashfree?: CashfreeConstructor }).Cashfree) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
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

export function UpgradeModal({ open, reason, onClose }: UpgradeModalProps) {
  const {
    user,
    profile,
    plans,
    paymentSettings,
    referralSettings,
    visitorPricing,
    capturedRefCode,
    signInWithGoogle,
    signInForCheckout,
    refreshProfile,
    trackCheckoutStart,
    trackPaidConversion,
    authBusy,
    getIdToken,
  } = useFirebase();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manualRefCode, setManualRefCode] = useState('');
  const [showRefInput, setShowRefInput] = useState(false);
  const [activatedOrder, setActivatedOrder] = useState<{
    planName: string;
    priceInr: number;
    paidLabel: string;
    credits: number;
    paymentRef: string;
    gatewayLabel: string;
    isNewSignup: boolean;
    referralCode?: string;
  } | null>(null);

  const selectedPlan: SubscriptionPlan =
    plans.find((p) => p.id === 'pack45' && p.priceInr > 0) ||
    plans.find((p) => p.priceInr > 0) || {
      ...DEFAULT_PLANS[0],
      updatedAt: null,
    };

  const activeRefCode = (capturedRefCode || manualRefCode)
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .toUpperCase()
    .slice(0, 20);

  useEffect(() => {
    if (open) {
      setError(null);
      setActivatedOrder(null);
      if (capturedRefCode) {
        setManualRefCode(capturedRefCode);
      }
      trackMetaEvent('ViewContent', {
        content_type: 'product',
        content_ids: [selectedPlan.id],
        content_name: selectedPlan.name,
        value: visitorPricing.amount,
        currency: visitorPricing.currency,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, capturedRefCode]);

  if (!open) return null;

  const razorpayReady =
    paymentSettings.activeGateway === 'razorpay' &&
    paymentSettings.razorpayEnabled &&
    paymentSettings.razorpayKeyId.trim().length > 4;

  const payuReady =
    paymentSettings.activeGateway === 'payu' &&
    paymentSettings.payuEnabled &&
    paymentSettings.payuMerchantKey.trim().length > 2;

  const cashfreeReady =
    paymentSettings.activeGateway === 'cashfree' &&
    Boolean(paymentSettings.cashfreeEnabled) &&
    String(paymentSettings.cashfreeAppId || '').trim().length > 4;

  const activateVerifiedPlan = async (params: {
    gateway: 'razorpay' | 'payu' | 'cashfree';
    orderId: string;
    paymentId: string;
    planId: string;
    planName: string;
    priceInr: number;
    creditsGranted: number;
    paidLabel?: string;
    paidCurrency?: string;
    paidAmount?: number;
    countryCode?: string;
  }) => {
    const activeUser = auth.currentUser || user;
    if (!activeUser) throw new Error('Google session expired. Please contact Support with your Payment ID.');

    const prefix =
      params.gateway === 'razorpay' ? 'rzp' : params.gateway === 'cashfree' ? 'cf' : 'payu';
    const subId = safeSubIdFromRef(prefix, params.paymentId);
    const subRef = doc(db, 'subscriptions', subId);
    const userRef = doc(db, 'users', activeUser.uid);

    // Pre-resolve referral code + server-side referralPublic doc before starting transaction
    // so an unconfigured settings/referralPublic or invalid code NEVER blocks buyer's paid activation.
    let resolvedReferrerUid = '';
    let resolvedReferrerCode = '';
    let liveRewardInr = 0;

    if (activeRefCode.length >= 4 && referralSettings.enabled) {
      try {
        const [refCodeSnap, refPubSnap] = await Promise.all([
          getDoc(doc(db, 'referralCodes', activeRefCode)),
          getDoc(doc(db, 'settings', 'referralPublic')),
        ]);
        if (refCodeSnap.exists() && refPubSnap.exists()) {
          const refData = refCodeSnap.data() as { ownerUid?: string; code?: string };
          const pubData = refPubSnap.data() as Partial<ReferralSettingsPublic>;
          const candidateUid = String(refData.ownerUid || '');
          if (
            candidateUid &&
            candidateUid !== activeUser.uid &&
            pubData.enabled === true &&
            typeof pubData.rewardInr === 'number' &&
            pubData.rewardInr > 0
          ) {
            resolvedReferrerUid = candidateUid;
            resolvedReferrerCode = String(refData.code || activeRefCode);
            liveRewardInr = Math.round(pubData.rewardInr);
          }
        }
      } catch {
        // Never block paid plan activation if referral lookup fails
      }
    }

    const newOwnRefCode = generateReferralCode(activeUser.uid);
    let activatedNew = false;
    let isNewSignup = false;
    let finalOwnRefCode = '';

    await runTransaction(db, async (tx) => {
      const existingSub = await tx.get(subRef);
      if (existingSub.exists()) {
        return;
      }

      const userSnap = await tx.get(userRef);
      const referrerRef = resolvedReferrerUid ? doc(db, 'users', resolvedReferrerUid) : null;
      const referrerSnap = referrerRef ? await tx.get(referrerRef) : null;

      // 1. Write verified active subscription order (must existAfter for referral ledger rule)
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
        paymentNote: (
          params.paidCurrency && params.paidAmount
            ? `${params.gateway.toUpperCase()} verified ${params.paidCurrency} ${params.paidAmount}${params.countryCode ? ` [${params.countryCode}]` : ''} (${params.paymentId})`
            : `${params.gateway.toUpperCase()} verified (${params.paymentId})`
        ).slice(0, 240),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const creditsToGrant = Math.round(params.creditsGranted);

      // 2. Create brand-new Pay-First user OR upgrade existing user
      if (!userSnap.exists()) {
        isNewSignup = true;
        finalOwnRefCode = newOwnRefCode;
        const safeName = (activeUser.displayName || activeUser.email?.split('@')[0] || 'Creator')
          .trim()
          .slice(0, 80);
        const newUserPayload: Record<string, unknown> = {
          uid: activeUser.uid,
          email: (activeUser.email || '').slice(0, 120),
          displayName: safeName || 'Creator',
          role: 'user',
          planId: params.planId,
          creditsRemaining: creditsToGrant,
          freeVideoUsed: false,
          totalVideosCreated: 0,
          referralCode: newOwnRefCode,
          walletBalanceInr: 0,
          totalReferralEarningsInr: 0,
          totalReferrals: 0,
          hasPaidPlan: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (activeUser.photoURL && activeUser.photoURL.length <= 600) {
          newUserPayload.photoURL = activeUser.photoURL;
        }
        if (resolvedReferrerUid && resolvedReferrerCode) {
          newUserPayload.referredByCode = resolvedReferrerCode;
          newUserPayload.referredByUid = resolvedReferrerUid;
        }
        tx.set(userRef, newUserPayload);
      } else {
        const current = userSnap.data() as Partial<UserProfile>;
        const prevCredits = typeof current.creditsRemaining === 'number' ? Math.max(0, current.creditsRemaining) : 0;
        finalOwnRefCode = current.referralCode || '';
        tx.update(userRef, {
          planId: params.planId,
          creditsRemaining: prevCredits + creditsToGrant,
          hasPaidPlan: true,
          updatedAt: serverTimestamp(),
        });
      }

      // 3. Credit referrer wallet atomically on buyer's FIRST paid signup
      const canCreditReferrer =
        isNewSignup &&
        Boolean(referrerRef) &&
        Boolean(referrerSnap?.exists()) &&
        liveRewardInr > 0 &&
        Boolean(resolvedReferrerUid) &&
        resolvedReferrerUid !== activeUser.uid;

      if (canCreditReferrer && referrerRef && referrerSnap) {
        const rData = referrerSnap.data() as Partial<UserProfile>;
        const prevWallet = typeof rData.walletBalanceInr === 'number' ? Math.max(0, rData.walletBalanceInr) : 0;
        const prevEarned =
          typeof rData.totalReferralEarningsInr === 'number' ? Math.max(0, rData.totalReferralEarningsInr) : 0;
        const prevCount = typeof rData.totalReferrals === 'number' ? Math.max(0, rData.totalReferrals) : 0;

        tx.update(referrerRef, {
          walletBalanceInr: prevWallet + liveRewardInr,
          totalReferralEarningsInr: prevEarned + liveRewardInr,
          totalReferrals: prevCount + 1,
          updatedAt: serverTimestamp(),
        });

        tx.set(doc(db, 'referrals', subId), {
          id: subId,
          referrerUid: resolvedReferrerUid,
          referrerCode: resolvedReferrerCode,
          referredUid: activeUser.uid,
          referredEmail: (activeUser.email || '').slice(0, 120),
          referredName: (activeUser.displayName || activeUser.email?.split('@')[0] || 'Creator').slice(0, 80),
          orderId: subId,
          rewardInr: liveRewardInr,
          status: 'credited',
          createdAt: serverTimestamp(),
        });
      }

      activatedNew = true;
    });

    // Register public referral code index for brand-new user (best-effort)
    if (isNewSignup && finalOwnRefCode) {
      await setDoc(doc(db, 'referralCodes', finalOwnRefCode), {
        code: finalOwnRefCode,
        ownerUid: activeUser.uid,
        ownerName: (activeUser.displayName || activeUser.email?.split('@')[0] || 'Creator').slice(0, 80),
        createdAt: serverTimestamp(),
      }).catch(() => {});
    }

    if (activatedNew) {
      trackPaidConversion();
      try {
        localStorage.removeItem('mf_ref_code_v1');
      } catch {
        // ignore storage errors
      }
      if (isNewSignup) {
        trackMetaEvent('CompleteRegistration', {
          content_name: params.planName,
          value: params.paidAmount ?? Math.round(params.priceInr),
          currency: params.paidCurrency || 'INR',
        });
      }
      trackMetaEvent(
        'Purchase',
        {
          content_type: 'product',
          content_ids: [params.planId],
          content_name: params.planName,
          value: params.paidAmount ?? Math.round(params.priceInr),
          currency: params.paidCurrency || 'INR',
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
      paidLabel: params.paidLabel || `₹${params.priceInr}`,
      credits: params.creditsGranted,
      paymentRef: params.paymentId,
      gatewayLabel:
        params.gateway === 'razorpay'
          ? 'Razorpay'
          : params.gateway === 'cashfree'
          ? 'Cashfree'
          : 'PayU',
      isNewSignup,
      referralCode: finalOwnRefCode || undefined,
    });
  };

  const handleDirectPay = async () => {
    setError(null);
    let checkoutUser = auth.currentUser || user;

    // Pay-First Signup: verify buyer's Google email *solely* to attach the payment,
    // without creating an unpaid Firestore profile yet.
    if (!checkoutUser) {
      checkoutUser = await signInForCheckout();
      if (!checkoutUser) {
        return;
      }
    }

    setSubmitting(true);
    try {
      const idToken = (await checkoutUser.getIdToken(false).catch(() => null)) || (await getIdToken(false));
      if (!idToken) {
        setError('Could not verify your Google session. Please retry.');
        return;
      }

      if (razorpayReady) {
        trackCheckoutStart();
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
          description: `${selectedPlan.name} — ${selectedPlan.videoCredits} Full HD Videos (No Expiry)`,
          prefill: {
            name: profile?.displayName || checkoutUser.displayName || '',
            email: checkoutUser.email || '',
          },
          theme: { color: '#3730A3' },
          handler: async (resp: RazorpaySuccessResponse) => {
            try {
              const latestToken =
                (await (auth.currentUser || checkoutUser)?.getIdToken(false).catch(() => null)) || idToken;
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

      if (payuReady) {
        trackCheckoutStart();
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

      if (cashfreeReady) {
        trackCheckoutStart();
        trackMetaEvent('InitiateCheckout', {
          content_type: 'product',
          content_ids: [selectedPlan.id],
          content_name: selectedPlan.name,
          value: visitorPricing.amount,
          currency: visitorPricing.currency,
          num_items: 1,
        });
        const orderRes = await fetch('/api/payments/cashfree/create-order', {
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
          paymentSessionId?: string;
          mode?: 'sandbox' | 'production';
          message?: string;
        };

        if (!orderRes.ok || !orderData.ok || !orderData.orderId || !orderData.paymentSessionId) {
          setError(
            orderData.message ||
              'Cashfree checkout is not ready yet. Ask admin to verify App ID & Secret Key in Admin → Payments.'
          );
          return;
        }

        const loaded = await loadCashfreeScript();
        const CashfreeFn = (window as unknown as { Cashfree?: CashfreeConstructor }).Cashfree;
        if (!loaded || !CashfreeFn) {
          setError('Could not load Cashfree checkout. Check your internet connection and retry.');
          return;
        }

        const cashfree = CashfreeFn({
          mode: orderData.mode === 'sandbox' ? 'sandbox' : 'production',
        });
        const result = await cashfree.checkout({
          paymentSessionId: orderData.paymentSessionId,
          redirectTarget: '_modal',
        });

        if (result?.error?.message) {
          setError(result.error.message || 'Cashfree payment cancelled or failed.');
          return;
        }

        const latestToken =
          (await (auth.currentUser || checkoutUser)?.getIdToken(false).catch(() => null)) || idToken;
        const verifyRes = await fetch('/api/payments/cashfree/verify', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${latestToken}`,
          },
          body: JSON.stringify({
            orderId: orderData.orderId,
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
          currency?: string;
          amountCharged?: number;
          countryCode?: string;
          creditsGranted?: number;
          message?: string;
        };

        if (!verifyRes.ok || !verifyData.verified || !verifyData.orderId || !verifyData.paymentId) {
          setError(
            verifyData.message ||
              `Cashfree order ${orderData.orderId} is not confirmed as paid yet.`
          );
          return;
        }

        const paidCur = verifyData.currency || visitorPricing.currency;
        const paidAmt = verifyData.amountCharged ?? visitorPricing.amount;
        const paidLabel =
          paidCur === 'INR' ? `₹${Math.round(paidAmt)}` : `${paidCur} ${paidAmt}`;

        await activateVerifiedPlan({
          gateway: 'cashfree',
          orderId: verifyData.orderId,
          paymentId: verifyData.paymentId,
          planId: verifyData.planId || selectedPlan.id,
          planName: verifyData.planName || selectedPlan.name,
          priceInr: verifyData.priceInr ?? selectedPlan.priceInr,
          creditsGranted: verifyData.creditsGranted ?? selectedPlan.videoCredits,
          paidLabel,
          paidCurrency: paidCur,
          paidAmount: paidAmt,
          countryCode: verifyData.countryCode || visitorPricing.countryCode,
        });
        return;
      }

      setError(
        'Direct online payment gateway is not enabled yet. Please ask admin to activate Cashfree, Razorpay, or PayU with valid API keys inside Admin → Payments.'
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
      aria-label="Start Now ₹9/Video"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#070D22]/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[460px] max-h-[90vh] overflow-y-auto thin-scroll bg-white rounded-3xl border border-[#141624]/10 p-5 sm:p-7 shadow-[0_28px_72px_rgba(5,9,25,0.42)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#0D9488]">
              <Sparkles className="h-3.5 w-3.5" />
              Pay Once · Instant Signup · No Expiry
            </p>
            <h2 className="font-display text-2xl font-extrabold text-[#141624] mt-0.5">
              Start Now {visitorPricing.perVideoFormatted}
            </h2>
            <p className="text-sm text-[#4E5369] mt-1">
              {reason || 'Your account activates immediately right after payment succeeds.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close plan modal"
            className="h-10 w-10 rounded-xl flex items-center justify-center text-[#737890] hover:text-[#141624] hover:bg-[#F8F9FC] cursor-pointer shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {activatedOrder ? (
          <div className="rounded-2xl bg-[#F0FDFA] border border-[#0D9488]/25 p-6 text-center space-y-3">
            <CheckCircle2 className="h-11 w-11 text-[#0D9488] mx-auto" />
            <h3 className="font-display text-xl font-extrabold text-[#141624]">
              {activatedOrder.isNewSignup ? 'Account Created & ' : ''}
              {activatedOrder.credits} Videos Unlocked!
            </h3>
            <p className="text-sm text-[#4E5369] max-w-md mx-auto leading-relaxed">
              Payment of <strong className="text-[#141624]">{activatedOrder.paidLabel}</strong> via{' '}
              {activatedOrder.gatewayLabel} verified!{' '}
              <strong className="text-[#0D9488]">+{activatedOrder.credits} Full HD video credits</strong>{' '}
              (never expire) have been added to your account.
            </p>
            {referralSettings.enabled && activatedOrder.referralCode && (
              <div className="rounded-xl bg-white border border-[#0D9488]/25 px-3 py-2 text-xs text-[#0F766E]">
                <Gift className="h-3.5 w-3.5 inline mr-1 -mt-0.5" />
                Earn <strong>₹{referralSettings.rewardInr}</strong> per friend with code{' '}
                <span className="font-mono font-bold">{activatedOrder.referralCode}</span>
              </div>
            )}
            <p className="text-xs font-mono text-[#0F766E]">
              Payment ID: {activatedOrder.paymentRef}
            </p>
            <button
              type="button"
              onClick={() => {
                setActivatedOrder(null);
                onClose();
              }}
              className="min-h-[44px] px-6 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#6366F1] text-white text-sm font-bold cursor-pointer mt-2"
            >
              Start Creating Videos
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Single Flagship Plan Card */}
            <div className="relative overflow-hidden rounded-2xl p-5 bg-gradient-to-br from-[#0A112C] via-[#172151] to-[#2E1065] text-white border border-white/15 shadow-[0_14px_32px_rgba(37,99,235,0.22)]">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-[#7DD3FC]">
                    {selectedPlan.name}
                  </p>
                  <div className="flex items-baseline gap-2 mt-1">
                    <span className="font-display text-4xl font-extrabold tabular-nums">
                      {visitorPricing.formatted}
                    </span>
                    <span className="text-sm font-semibold text-[#C4B5FD]">
                      / {selectedPlan.videoCredits} videos
                    </span>
                  </div>
                  {!visitorPricing.isIndia && (
                    <p className="text-[11px] font-semibold text-[#BAE6FD] mt-1">
                      Showing {visitorPricing.countryName} pricing ({visitorPricing.currency})
                    </p>
                  )}
                </div>
                <span className="inline-flex items-center gap-1 rounded-xl bg-white/15 border border-white/25 px-2.5 py-1 text-xs font-extrabold text-[#FDE68A] whitespace-nowrap">
                  {visitorPricing.perVideoFormatted}
                </span>
              </div>

              <div className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-[#6EE7B7]">
                <InfinityIcon className="h-4 w-4 shrink-0" />
                <span>Credits never expire — use anytime at your own pace</span>
              </div>

              <ul className="mt-4 pt-3.5 border-t border-white/15 space-y-2 text-xs text-white/90">
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-[#38BDF8] shrink-0" />
                  <span>{selectedPlan.videoCredits} Full HD (1080×1920) videos · up to {selectedPlan.maxSeconds}s</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-[#38BDF8] shrink-0" />
                  <span>Upload Final Voiceover &amp; Write Final Voiceover</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="h-4 w-4 text-[#38BDF8] shrink-0" />
                  <span>Auto-synced Hindi, Hinglish &amp; English captions + music</span>
                </li>
                {referralSettings.enabled && (
                  <li className="flex items-center gap-2 text-[#6EE7B7]">
                    <Gift className="h-4 w-4 shrink-0" />
                    <span>Unlock ₹{referralSettings.rewardInr}/friend instant bank referral wallet</span>
                  </li>
                )}
              </ul>
            </div>

            {/* Referral code badge / optional manual input */}
            {referralSettings.enabled && !profile && (
              activeRefCode && !showRefInput ? (
                <div className="rounded-xl bg-[#ECFDF5] border border-[#10B981]/30 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-[#065F46]">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <Tag className="h-3.5 w-3.5 text-[#059669]" />
                    Referral code applied: <strong className="font-mono">{activeRefCode}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowRefInput(true)}
                    className="font-bold underline cursor-pointer"
                  >
                    Change
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={20}
                    placeholder="Have a referral code? (optional)"
                    value={manualRefCode}
                    onChange={(e) => setManualRefCode(e.target.value.toUpperCase())}
                    className="flex-1 min-h-[38px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3 text-xs font-mono uppercase text-[#141624]"
                  />
                  {showRefInput && (
                    <button
                      type="button"
                      onClick={() => setShowRefInput(false)}
                      className="text-xs font-bold text-[#3730A3] px-2 cursor-pointer"
                    >
                      Done
                    </button>
                  )}
                </div>
              )
            )}

            {/* Instant activation strip */}
            <div className="rounded-xl bg-[#F0FDFA] border border-[#0D9488]/20 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#0F766E]">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Zap className="h-3.5 w-3.5 shrink-0" />
                Auto Signup on Payment
              </span>
              <span className="inline-flex items-center gap-1 font-bold text-[#3730A3]">
                <CreditCard className="h-3.5 w-3.5" />
                {cashfreeReady
                  ? 'Cashfree (UPI / Card)'
                  : razorpayReady
                  ? 'Razorpay (UPI / Card)'
                  : payuReady
                  ? 'PayU Checkout'
                  : 'Gateway Setup Required'}
              </span>
            </div>

            <p className="text-[11px] text-[#4E5369] flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-[#0D9488] shrink-0" />
              No free unpaid accounts. Select your Google email and complete {visitorPricing.formatted} payment to unlock immediately.
            </p>

            {error && (
              <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] p-3 flex items-start gap-2 text-xs text-[#991B1B]">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="button"
              disabled={submitting || authBusy}
              onClick={() => void handleDirectPay()}
              className="w-full min-h-[50px] rounded-2xl bg-gradient-to-r from-[#2563EB] via-[#4F46E5] to-[#7C3AED] hover:brightness-110 disabled:opacity-60 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer shadow-[0_12px_28px_rgba(79,70,229,0.35)]"
            >
              {submitting || authBusy
                ? 'Opening secure checkout…'
                : `Pay ${visitorPricing.formatted} & ${profile ? 'Add' : 'Create Account +'}${selectedPlan.videoCredits} Videos`}
            </button>

            {!user && (
              <div className="text-center pt-1">
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => {
                    onClose();
                    void signInWithGoogle();
                  }}
                  className="text-xs font-semibold text-[#4E5369] hover:text-[#3730A3] inline-flex items-center gap-1 cursor-pointer"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Already purchased a plan? Sign in with Google
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
