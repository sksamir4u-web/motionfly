import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_GEO_PRICING,
  normalizeCountryCode,
  resolveCountryPrice,
  roundAmountForCurrency,
  sanitizeGeoPricingConfig,
  type GeoPricingConfig,
  type ResolvedCountryPrice,
  type SupportedCurrency,
} from '../../src/shared/geoPricing.ts';

export interface ServerPlanEntry {
  id: string;
  name: string;
  priceInr: number;
  videoCredits: number;
}

export const SERVER_PAID_PLAN_CATALOG: Record<string, ServerPlanEntry> = {
  pack45: { id: 'pack45', name: 'Creator Pack', priceInr: 399, videoCredits: 45 },
};

// ---- Server-authoritative Geo-Pricing Cache (Runtime + Public Firestore REST) ----
let runtimeGeoPricing: GeoPricingConfig | null = null;
let firestoreGeoCache: { ts: number; data: GeoPricingConfig } | null = null;
const GEO_CACHE_TTL_MS = 60_000;
let cachedFirebaseProjectId: string | null = null;

function getFirebaseProjectIdForRest(): string | null {
  if (cachedFirebaseProjectId) return cachedFirebaseProjectId;
  const envId = (process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || '').trim();
  if (envId) {
    cachedFirebaseProjectId = envId;
    return envId;
  }
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
    cachedFirebaseProjectId = parsed.projectId || null;
    return cachedFirebaseProjectId;
  } catch {
    return null;
  }
}

function decodeFirestoreValue(val: unknown): unknown {
  if (!val || typeof val !== 'object') return undefined;
  const v = val as Record<string, unknown>;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('stringValue' in v) return String(v.stringValue);
  if ('mapValue' in v) {
    const fields = (v.mapValue as { fields?: Record<string, unknown> })?.fields;
    if (!fields) return {};
    const out: Record<string, unknown> = {};
    for (const [k, fv] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(fv);
    }
    return out;
  }
  return undefined;
}

export function setRuntimeGeoPricing(raw: unknown): GeoPricingConfig {
  const clean = sanitizeGeoPricingConfig(raw);
  runtimeGeoPricing = clean;
  firestoreGeoCache = { ts: Date.now(), data: clean };
  return clean;
}

export async function getEffectiveGeoPricing(): Promise<GeoPricingConfig> {
  if (firestoreGeoCache && Date.now() - firestoreGeoCache.ts < GEO_CACHE_TTL_MS) {
    return firestoreGeoCache.data;
  }
  const projectId = getFirebaseProjectIdForRest();
  if (projectId) {
    try {
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/settings/geoPricingPublic`;
      const res = await fetch(url, { method: 'GET' });
      if (res.ok) {
        const docJson = (await res.json().catch(() => null)) as { fields?: Record<string, unknown> } | null;
        if (docJson?.fields) {
          const decoded: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(docJson.fields)) {
            decoded[k] = decodeFirestoreValue(v);
          }
          const clean = sanitizeGeoPricingConfig(decoded);
          firestoreGeoCache = { ts: Date.now(), data: clean };
          return clean;
        }
      }
    } catch {
      // Fallback safely to runtime/default pricing
    }
  }
  return runtimeGeoPricing || DEFAULT_GEO_PRICING;
}

export function extractCountryCodeFromHeaders(
  headers: Record<string, string | string[] | undefined>
): string {
  const read = (key: string): string => {
    const v = headers[key];
    const first = Array.isArray(v) ? v[0] : v;
    return String(first || '').split(',')[0].trim().toUpperCase();
  };
  const candidates = [
    read('x-vercel-ip-country'),
    read('cf-ipcountry'),
    read('x-country-code'),
  ];
  for (const c of candidates) {
    if (/^[A-Z]{2}$/.test(c) && c !== 'XX' && c !== 'T1') {
      return c;
    }
  }
  return 'IN';
}

export interface RuntimePaymentConfig {
  razorpayKeyId: string;
  razorpayKeySecret: string;
  payuMerchantKey: string;
  payuMerchantSalt: string;
  payuMode: 'test' | 'live';
  cashfreeAppId: string;
  cashfreeSecretKey: string;
  cashfreeMode: 'sandbox' | 'production';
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
    cashfreeAppId: cfg.cashfreeAppId?.trim() || runtimePaymentConfig.cashfreeAppId || '',
    cashfreeSecretKey: cfg.cashfreeSecretKey?.trim() || runtimePaymentConfig.cashfreeSecretKey || '',
    cashfreeMode:
      cfg.cashfreeMode === 'production' || cfg.cashfreeMode === 'sandbox'
        ? cfg.cashfreeMode
        : runtimePaymentConfig.cashfreeMode || 'production',
  };
}

export function getEffectivePaymentConfig(): RuntimePaymentConfig {
  const envCfMode = (process.env.CASHFREE_MODE || '').trim().toLowerCase();
  return {
    razorpayKeyId: (process.env.RAZORPAY_KEY_ID || runtimePaymentConfig.razorpayKeyId || '').trim(),
    razorpayKeySecret: (process.env.RAZORPAY_KEY_SECRET || runtimePaymentConfig.razorpayKeySecret || '').trim(),
    payuMerchantKey: (process.env.PAYU_MERCHANT_KEY || runtimePaymentConfig.payuMerchantKey || '').trim(),
    payuMerchantSalt: (process.env.PAYU_MERCHANT_SALT || runtimePaymentConfig.payuMerchantSalt || '').trim(),
    payuMode: runtimePaymentConfig.payuMode || 'test',
    cashfreeAppId: (process.env.CASHFREE_APP_ID || runtimePaymentConfig.cashfreeAppId || '').trim(),
    cashfreeSecretKey: (process.env.CASHFREE_SECRET_KEY || runtimePaymentConfig.cashfreeSecretKey || '').trim(),
    cashfreeMode:
      envCfMode === 'sandbox'
        ? 'sandbox'
        : envCfMode === 'production'
        ? 'production'
        : runtimePaymentConfig.cashfreeMode || 'production',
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

// ---- Cashfree PG API v2023-08-01 ----
const CASHFREE_API_VERSION = '2023-08-01';
const consumedCashfreeOrders = new Set<string>();

function getCashfreeBaseUrl(mode: 'sandbox' | 'production'): string {
  return mode === 'sandbox' ? 'https://sandbox.cashfree.com/pg' : 'https://api.cashfree.com/pg';
}

export async function createCashfreeOrder(params: {
  userId: string;
  userName: string;
  userEmail: string;
  planId: string;
  returnUrl: string;
  countryCode?: string;
}): Promise<
  | {
      ok: true;
      orderId: string;
      paymentSessionId: string;
      mode: 'sandbox' | 'production';
      plan: ServerPlanEntry;
      pricing: ResolvedCountryPrice;
    }
  | { ok: false; code: string; message: string; httpStatus: number }
> {
  const plan = SERVER_PAID_PLAN_CATALOG[params.planId];
  if (!plan) {
    return { ok: false, code: 'INVALID_PLAN', message: 'Selected plan is not available.', httpStatus: 400 };
  }
  const cfg = getEffectivePaymentConfig();
  if (!cfg.cashfreeAppId || !cfg.cashfreeSecretKey) {
    return {
      ok: false,
      code: 'CASHFREE_NOT_CONFIGURED',
      message:
        'Cashfree App ID & Secret Key are not configured on the server yet. Save & Activate Cashfree inside Admin → Payments (or set CASHFREE_APP_ID & CASHFREE_SECRET_KEY in Vercel Env Vars).',
      httpStatus: 503,
    };
  }

  const geoConfig = await getEffectiveGeoPricing();
  const pricing = resolveCountryPrice(geoConfig, params.countryCode || 'IN', plan.videoCredits);
  const orderAmount = roundAmountForCurrency(pricing.amount, pricing.currency);

  const shortUid = params.userId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10) || 'usr';
  const orderId = `cf_${shortUid}_${Date.now()}`.slice(0, 45);
  const safeCustomerId = params.userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'creator';
  const safeName = (params.userName || 'Creator').replace(/[^\w\s.-]/g, '').trim().slice(0, 50) || 'Creator';
  const safeEmail = params.userEmail.trim().slice(0, 100);

  try {
    const res = await fetch(`${getCashfreeBaseUrl(cfg.cashfreeMode)}/orders`, {
      method: 'POST',
      headers: {
        'x-client-id': cfg.cashfreeAppId,
        'x-client-secret': cfg.cashfreeSecretKey,
        'x-api-version': CASHFREE_API_VERSION,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        order_id: orderId,
        order_amount: orderAmount,
        order_currency: pricing.currency,
        customer_details: {
          customer_id: safeCustomerId,
          customer_name: safeName,
          customer_email: safeEmail,
          customer_phone: '9999999999',
        },
        order_meta: {
          return_url: `${params.returnUrl}?cf_order_id={order_id}`,
        },
        order_note: `MotionFly AI ${plan.name} (${plan.videoCredits} videos) — ${pricing.countryCode} ${pricing.currency} ${orderAmount}`,
        order_tags: {
          userId: params.userId.slice(0, 64),
          planId: plan.id,
          credits: String(plan.videoCredits),
          countryCode: pricing.countryCode,
          currency: pricing.currency,
        },
      }),
    });

    const data = (await res.json().catch(() => ({}))) as {
      order_id?: string;
      payment_session_id?: string;
      message?: string;
    };

    if (!res.ok || !data.order_id || !data.payment_session_id) {
      return {
        ok: false,
        code: 'CASHFREE_ORDER_FAILED',
        message:
          data.message ||
          `Could not create Cashfree ${pricing.currency} order. Ensure International Payments (${pricing.currency}) is active in your Cashfree dashboard.`,
        httpStatus: 502,
      };
    }

    return {
      ok: true,
      orderId: data.order_id,
      paymentSessionId: data.payment_session_id,
      mode: cfg.cashfreeMode,
      plan,
      pricing,
    };
  } catch {
    return {
      ok: false,
      code: 'CASHFREE_NETWORK_ERROR',
      message: 'Could not reach Cashfree servers. Please try again in a moment.',
      httpStatus: 502,
    };
  }
}

export async function verifyCashfreeOrder(params: {
  userId: string;
  orderId: string;
  planId: string;
}): Promise<
  | {
      ok: true;
      orderId: string;
      paymentId: string;
      plan: ServerPlanEntry;
      currency: SupportedCurrency;
      amountCharged: number;
      countryCode: string;
      countryName: string;
      verifiedAt: string;
    }
  | { ok: false; code: string; message: string; httpStatus: number }
> {
  const cfg = getEffectivePaymentConfig();
  if (!cfg.cashfreeAppId || !cfg.cashfreeSecretKey) {
    return {
      ok: false,
      code: 'CASHFREE_NOT_CONFIGURED',
      message: 'Cashfree App ID & Secret Key are not configured on the server.',
      httpStatus: 503,
    };
  }

  if (consumedCashfreeOrders.has(params.orderId)) {
    return {
      ok: false,
      code: 'ORDER_ALREADY_USED',
      message: 'This Cashfree order has already been credited to an account.',
      httpStatus: 409,
    };
  }

  const baseUrl = getCashfreeBaseUrl(cfg.cashfreeMode);
  const headers = {
    'x-client-id': cfg.cashfreeAppId,
    'x-client-secret': cfg.cashfreeSecretKey,
    'x-api-version': CASHFREE_API_VERSION,
  };

  try {
    const orderRes = await fetch(`${baseUrl}/orders/${encodeURIComponent(params.orderId)}`, { headers });
    const order = (await orderRes.json().catch(() => ({}))) as {
      order_id?: string;
      order_status?: string;
      order_amount?: number;
      order_currency?: string;
      order_tags?: Record<string, string>;
      customer_details?: { customer_id?: string };
      message?: string;
    };

    if (!orderRes.ok || !order.order_id) {
      return {
        ok: false,
        code: 'CASHFREE_ORDER_LOOKUP_FAILED',
        message: order.message || 'Could not verify Cashfree order status.',
        httpStatus: 502,
      };
    }

    const expectedOwner = order.order_tags?.userId;
    const expectedCustId = params.userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    if (
      (expectedOwner && expectedOwner !== params.userId) ||
      (!expectedOwner && order.customer_details?.customer_id && order.customer_details.customer_id !== expectedCustId)
    ) {
      return {
        ok: false,
        code: 'ORDER_USER_MISMATCH',
        message: 'This payment order belongs to a different account.',
        httpStatus: 403,
      };
    }

    const plan = SERVER_PAID_PLAN_CATALOG[order.order_tags?.planId || params.planId];
    if (!plan) {
      return { ok: false, code: 'INVALID_PLAN', message: 'Unknown plan.', httpStatus: 400 };
    }

    const orderCountryCode = normalizeCountryCode(order.order_tags?.countryCode || 'IN');
    const geoConfig = await getEffectiveGeoPricing();
    const expectedPricing = resolveCountryPrice(geoConfig, orderCountryCode, plan.videoCredits);

    const paidCurrency = String(order.order_currency || 'INR').toUpperCase();
    if (paidCurrency !== expectedPricing.currency) {
      return {
        ok: false,
        code: 'CURRENCY_MISMATCH',
        message: `Unexpected payment currency (${paidCurrency} vs expected ${expectedPricing.currency}).`,
        httpStatus: 400,
      };
    }
    const expectedAmount = roundAmountForCurrency(expectedPricing.amount, expectedPricing.currency);
    if (typeof order.order_amount !== 'number' || Math.abs(order.order_amount - expectedAmount) > 0.02) {
      return {
        ok: false,
        code: 'AMOUNT_MISMATCH',
        message: 'Paid amount does not match the selected plan price.',
        httpStatus: 400,
      };
    }
    if (order.order_status !== 'PAID') {
      return {
        ok: false,
        code: 'PAYMENT_NOT_PAID',
        message: `Payment status is "${order.order_status || 'PENDING'}". If you paid, wait a few seconds and retry verification.`,
        httpStatus: 402,
      };
    }

    // Fetch exact Cashfree payment reference ID (cf_payment_id) when available
    let paymentId = order.order_id;
    try {
      const payRes = await fetch(`${baseUrl}/orders/${encodeURIComponent(params.orderId)}/payments`, { headers });
      if (payRes.ok) {
        const payments = (await payRes.json().catch(() => [])) as Array<{
          cf_payment_id?: string | number;
          payment_status?: string;
        }>;
        const successPay = Array.isArray(payments)
          ? payments.find((p) => p.payment_status === 'SUCCESS') || payments[0]
          : undefined;
        if (successPay?.cf_payment_id !== undefined && String(successPay.cf_payment_id).length >= 4) {
          paymentId = String(successPay.cf_payment_id);
        }
      }
    } catch {
      // Order is already verified PAID above; fallback to order_id reference
    }

    while (consumedCashfreeOrders.size > MAX_CONSUMED_PAYMENTS) {
      const oldest = consumedCashfreeOrders.values().next().value;
      if (!oldest) break;
      consumedCashfreeOrders.delete(oldest);
    }
    consumedCashfreeOrders.add(params.orderId);

    return {
      ok: true,
      orderId: order.order_id,
      paymentId,
      plan,
      currency: expectedPricing.currency,
      amountCharged: expectedAmount,
      countryCode: expectedPricing.countryCode,
      countryName: expectedPricing.countryName,
      verifiedAt: new Date().toISOString(),
    };
  } catch {
    return {
      ok: false,
      code: 'CASHFREE_NETWORK_ERROR',
      message: 'Could not reach Cashfree verification API. Please try again.',
      httpStatus: 502,
    };
  }
}
