import crypto from 'node:crypto';

export interface ServerPlanEntry {
  id: string;
  name: string;
  priceInr: number;
  videoCredits: number;
}

export const SERVER_PAID_PLAN_CATALOG: Record<string, ServerPlanEntry> = {
  starter: { id: 'starter', name: 'Starter', priceInr: 199, videoCredits: 5 },
  pro: { id: 'pro', name: 'Pro', priceInr: 499, videoCredits: 25 },
  business: { id: 'business', name: 'Business', priceInr: 999, videoCredits: 60 },
};

export interface RuntimePaymentConfig {
  razorpayKeyId: string;
  razorpayKeySecret: string;
  payuMerchantKey: string;
  payuMerchantSalt: string;
  payuMode: 'test' | 'live';
}

let runtimePaymentConfig: Partial<RuntimePaymentConfig> = {};

// Bounded in-memory order registry & anti-replay set for verified payments
interface PendingRazorpayOrder {
  orderId: string;
  userId: string;
  planId: string;
  amountPaise: number;
  createdAt: number;
}

const pendingOrders = new Map<string, PendingRazorpayOrder>();
const consumedPaymentIds = new Set<string>();
const MAX_PENDING_ORDERS = 500;
const MAX_CONSUMED_PAYMENTS = 2000;
const ORDER_TTL_MS = 60 * 60 * 1000; // 1 hour

function pruneExpiredOrders(): void {
  const now = Date.now();
  for (const [k, v] of pendingOrders.entries()) {
    if (now - v.createdAt > ORDER_TTL_MS) {
      pendingOrders.delete(k);
    }
  }
  while (pendingOrders.size > MAX_PENDING_ORDERS) {
    const oldestKey = pendingOrders.keys().next().value;
    if (!oldestKey) break;
    pendingOrders.delete(oldestKey);
  }
  while (consumedPaymentIds.size > MAX_CONSUMED_PAYMENTS) {
    const oldestId = consumedPaymentIds.values().next().value;
    if (!oldestId) break;
    consumedPaymentIds.delete(oldestId);
  }
}

export function setRuntimePaymentConfig(cfg: Partial<RuntimePaymentConfig>): void {
  runtimePaymentConfig = {
    razorpayKeyId: cfg.razorpayKeyId?.trim() || runtimePaymentConfig.razorpayKeyId || '',
    razorpayKeySecret: cfg.razorpayKeySecret?.trim() || runtimePaymentConfig.razorpayKeySecret || '',
    payuMerchantKey: cfg.payuMerchantKey?.trim() || runtimePaymentConfig.payuMerchantKey || '',
    payuMerchantSalt: cfg.payuMerchantSalt?.trim() || runtimePaymentConfig.payuMerchantSalt || '',
    payuMode: cfg.payuMode === 'live' ? 'live' : runtimePaymentConfig.payuMode || 'test',
  };
}

export function getEffectivePaymentConfig(): RuntimePaymentConfig {
  return {
    razorpayKeyId: (process.env.RAZORPAY_KEY_ID || runtimePaymentConfig.razorpayKeyId || '').trim(),
    razorpayKeySecret: (process.env.RAZORPAY_KEY_SECRET || runtimePaymentConfig.razorpayKeySecret || '').trim(),
    payuMerchantKey: (process.env.PAYU_MERCHANT_KEY || runtimePaymentConfig.payuMerchantKey || '').trim(),
    payuMerchantSalt: (process.env.PAYU_MERCHANT_SALT || runtimePaymentConfig.payuMerchantSalt || '').trim(),
    payuMode: runtimePaymentConfig.payuMode || 'test',
  };
}

export function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a.toLowerCase());
  const bufB = Buffer.from(b.toLowerCase());
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function createRazorpayOrder(params: {
  userId: string;
  planId: string;
  receipt?: string;
}): Promise<
  | { ok: true; orderId: string; amountPaise: number; currency: 'INR'; keyId: string; plan: ServerPlanEntry }
  | { ok: false; code: string; message: string; httpStatus: number }
> {
  const plan = SERVER_PAID_PLAN_CATALOG[params.planId];
  if (!plan) {
    return { ok: false, code: 'INVALID_PLAN', message: 'Selected plan is not available.', httpStatus: 400 };
  }
  const cfg = getEffectivePaymentConfig();
  if (!cfg.razorpayKeyId || !cfg.razorpayKeySecret) {
    return {
      ok: false,
      code: 'RAZORPAY_NOT_CONFIGURED',
      message: 'Razorpay API keys are not configured on the server yet. Add RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET in Admin Payments or Vercel Env Vars.',
      httpStatus: 503,
    };
  }

  const amountPaise = Math.round(plan.priceInr * 100);
  const receipt = (params.receipt || `mf_${plan.id}_${Date.now()}`).slice(0, 40);
  const auth = Buffer.from(`${cfg.razorpayKeyId}:${cfg.razorpayKeySecret}`).toString('base64');

  try {
    const res = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: amountPaise,
        currency: 'INR',
        receipt,
        notes: {
          userId: params.userId.slice(0, 64),
          planId: plan.id,
          credits: String(plan.videoCredits),
        },
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      id?: string;
      amount?: number;
      error?: { description?: string };
    };

    if (!res.ok || !data.id) {
      return {
        ok: false,
        code: 'RAZORPAY_ORDER_FAILED',
        message: data.error?.description || 'Could not create Razorpay payment order.',
        httpStatus: 502,
      };
    }

    pruneExpiredOrders();
    pendingOrders.set(data.id, {
      orderId: data.id,
      userId: params.userId,
      planId: plan.id,
      amountPaise,
      createdAt: Date.now(),
    });

    return {
      ok: true,
      orderId: data.id,
      amountPaise,
      currency: 'INR',
      keyId: cfg.razorpayKeyId,
      plan,
    };
  } catch {
    return {
      ok: false,
      code: 'RAZORPAY_NETWORK_ERROR',
      message: 'Could not reach Razorpay. Please try again in a moment.',
      httpStatus: 502,
    };
  }
}

export async function verifyRazorpayPayment(params: {
  userId: string;
  orderId: string;
  paymentId: string;
  signature: string;
  planId: string;
}): Promise<
  | {
      ok: true;
      orderId: string;
      paymentId: string;
      plan: ServerPlanEntry;
      verifiedAt: string;
    }
  | { ok: false; code: string; message: string; httpStatus: number }
> {
  const cfg = getEffectivePaymentConfig();
  if (!cfg.razorpayKeyId || !cfg.razorpayKeySecret) {
    return {
      ok: false,
      code: 'RAZORPAY_NOT_CONFIGURED',
      message: 'Razorpay secret is not configured on the server.',
      httpStatus: 503,
    };
  }

  if (consumedPaymentIds.has(params.paymentId)) {
    return {
      ok: false,
      code: 'PAYMENT_ALREADY_USED',
      message: 'This payment has already been credited to an account.',
      httpStatus: 409,
    };
  }

  const expectedSig = crypto
    .createHmac('sha256', cfg.razorpayKeySecret)
    .update(`${params.orderId}|${params.paymentId}`)
    .digest('hex');

  if (!timingSafeHexEqual(params.signature, expectedSig)) {
    return {
      ok: false,
      code: 'INVALID_SIGNATURE',
      message: 'Payment signature verification failed.',
      httpStatus: 400,
    };
  }

  pruneExpiredOrders();
  const knownOrder = pendingOrders.get(params.orderId);
  if (knownOrder && knownOrder.userId !== params.userId) {
    return {
      ok: false,
      code: 'ORDER_USER_MISMATCH',
      message: 'This payment order belongs to a different account.',
      httpStatus: 403,
    };
  }

  const plan = knownOrder
    ? SERVER_PAID_PLAN_CATALOG[knownOrder.planId]
    : SERVER_PAID_PLAN_CATALOG[params.planId];

  if (!plan) {
    return { ok: false, code: 'INVALID_PLAN', message: 'Unknown plan.', httpStatus: 400 };
  }

  // Confirm captured/authorized status directly from Razorpay when reachable (serverless safe)
  const auth = Buffer.from(`${cfg.razorpayKeyId}:${cfg.razorpayKeySecret}`).toString('base64');
  try {
    const payRes = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(params.paymentId)}`, {
      headers: { Authorization: `Basic ${auth}` },
    });
    if (payRes.ok) {
      const pay = (await payRes.json().catch(() => ({}))) as {
        status?: string;
        amount?: number;
        order_id?: string;
        currency?: string;
      };
      if (pay.order_id && pay.order_id !== params.orderId) {
        return { ok: false, code: 'ORDER_MISMATCH', message: 'Payment does not match this order.', httpStatus: 400 };
      }
      if (typeof pay.amount === 'number' && pay.amount !== Math.round(plan.priceInr * 100)) {
        return { ok: false, code: 'AMOUNT_MISMATCH', message: 'Paid amount does not match the selected plan.', httpStatus: 400 };
      }
      if (pay.status && !['captured', 'authorized'].includes(pay.status)) {
        return {
          ok: false,
          code: 'PAYMENT_NOT_CAPTURED',
          message: `Payment status is "${pay.status}". Please wait a moment and try verifying again.`,
          httpStatus: 402,
        };
      }
    }
  } catch {
    // HMAC signature already verified cryptographically above
  }

  consumedPaymentIds.add(params.paymentId);
  pendingOrders.delete(params.orderId);

  return {
    ok: true,
    orderId: params.orderId,
    paymentId: params.paymentId,
    plan,
    verifiedAt: new Date().toISOString(),
  };
}

export function createPayUCheckoutParams(params: {
  userId: string;
  userName: string;
  userEmail: string;
  planId: string;
  returnUrl: string;
}):
  | {
      ok: true;
      actionUrl: string;
      fields: Record<string, string>;
      plan: ServerPlanEntry;
    }
  | { ok: false; code: string; message: string; httpStatus: number } {
  const plan = SERVER_PAID_PLAN_CATALOG[params.planId];
  if (!plan) {
    return { ok: false, code: 'INVALID_PLAN', message: 'Selected plan is not available.', httpStatus: 400 };
  }
  const cfg = getEffectivePaymentConfig();
  if (!cfg.payuMerchantKey || !cfg.payuMerchantSalt) {
    return {
      ok: false,
      code: 'PAYU_NOT_CONFIGURED',
      message: 'PayU Merchant Key & Salt are not configured on the server yet.',
      httpStatus: 503,
    };
  }

  const txnid = `mf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`.slice(0, 30);
  const amount = plan.priceInr.toFixed(2);
  const productinfo = `MotionFly ${plan.name} (${plan.videoCredits} videos)`;
  const firstname = (params.userName || 'Creator').replace(/[^\w\s-]/g, '').trim().slice(0, 40) || 'Creator';
  const email = params.userEmail.trim().slice(0, 100);
  const udf1 = params.userId.slice(0, 64);
  const udf2 = plan.id;

  const hashString = `${cfg.payuMerchantKey}|${txnid}|${amount}|${productinfo}|${firstname}|${email}|${udf1}|${udf2}|||||||||${cfg.payuMerchantSalt}`;
  const hash = crypto.createHash('sha512').update(hashString).digest('hex');

  return {
    ok: true,
    actionUrl: cfg.payuMode === 'live' ? 'https://secure.payu.in/_payment' : 'https://test.payu.in/_payment',
    plan,
    fields: {
      key: cfg.payuMerchantKey,
      txnid,
      amount,
      productinfo,
      firstname,
      email,
      udf1,
      udf2,
      surl: params.returnUrl,
      furl: params.returnUrl,
      hash,
    },
  };
}
