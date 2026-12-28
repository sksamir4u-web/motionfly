import crypto from 'node:crypto';

export const SUPPORT_EMAIL = 'support@motionflyai.com';
export const NO_REPLY_EMAIL = 'no-reply@motionflyai.com';
export const DEFAULT_ADMIN_ALERT_EMAIL = 'motionflyai@gmail.com';
export const DEFAULT_APP_URL = 'https://motionflyai.com';

export function getAdminAlertEmail(): string {
  return cleanEnvVal(process.env.ADMIN_ALERT_EMAIL) || DEFAULT_ADMIN_ALERT_EMAIL;
}

export type SignatureLayout = 'side-by-side' | 'stacked' | 'minimal';

export interface EmailSignatureData {
  enabled: boolean;
  layout: SignatureLayout;
  color: string;
  logoUrl?: string;
  businessName: string;
  tagline: string;
  phone: string;
  email: string;
  website: string;
  address: string;
}

export interface RuntimeEmailConfig {
  apiKey: string;
  webhookSecret: string;
  fromName: string;
  fromEmail: string;
  updatesFromName: string;
  updatesFromEmail: string;
  replyTo: string;
  inboundEnabled: boolean;
  outboundEnabled: boolean;
  signature: EmailSignatureData;
}

export interface BufferedInboundEmail {
  id: string;
  resendId: string;
  fromEmail: string;
  fromName: string;
  toEmail: string;
  subject: string;
  bodyText: string;
  receivedAtIso: string;
}

const DEFAULT_SIGNATURE: EmailSignatureData = {
  enabled: true,
  layout: 'side-by-side',
  color: '#0D9488',
  logoUrl: '',
  businessName: 'MotionFly AI',
  tagline: 'All-in-One AI Video Studio',
  phone: '',
  email: SUPPORT_EMAIL,
  website: DEFAULT_APP_URL,
  address: '',
};

let runtimeConfig: RuntimeEmailConfig = {
  apiKey: '',
  webhookSecret: '',
  fromName: 'MotionFly AI Support',
  fromEmail: '',
  updatesFromName: 'MotionFly AI',
  updatesFromEmail: '',
  replyTo: SUPPORT_EMAIL,
  inboundEnabled: false,
  outboundEnabled: false,
  signature: { ...DEFAULT_SIGNATURE },
};

const inboundBuffer: BufferedInboundEmail[] = [];
const MAX_INBOUND_BUFFER = 100;
const MAX_DETAIL_CACHE = 100;
const receivedDetailCache = new Map<
  string,
  { bodyText: string; fromRaw?: string; toRaw?: string; subject?: string }
>();

export function setRuntimeEmailConfig(partial: Partial<RuntimeEmailConfig>): RuntimeEmailConfig {
  const nextApiKey = partial.apiKey !== undefined ? partial.apiKey.trim() : runtimeConfig.apiKey;
  const autoEnableOutbound =
    partial.outboundEnabled === undefined && nextApiKey.length > 0 ? true : undefined;

  runtimeConfig = {
    ...runtimeConfig,
    ...partial,
    apiKey: nextApiKey,
    webhookSecret:
      partial.webhookSecret !== undefined ? partial.webhookSecret.trim() : runtimeConfig.webhookSecret,
    fromName: partial.fromName !== undefined ? partial.fromName.trim().slice(0, 80) : runtimeConfig.fromName,
    fromEmail: partial.fromEmail !== undefined ? partial.fromEmail.trim().slice(0, 120) : runtimeConfig.fromEmail,
    updatesFromName:
      partial.updatesFromName !== undefined
        ? partial.updatesFromName.trim().slice(0, 80)
        : runtimeConfig.updatesFromName,
    updatesFromEmail:
      partial.updatesFromEmail !== undefined
        ? partial.updatesFromEmail.trim().slice(0, 120)
        : runtimeConfig.updatesFromEmail,
    replyTo: partial.replyTo !== undefined ? partial.replyTo.trim().slice(0, 120) : runtimeConfig.replyTo,
    outboundEnabled:
      partial.outboundEnabled !== undefined
        ? partial.outboundEnabled
        : autoEnableOutbound ?? runtimeConfig.outboundEnabled,
    signature: partial.signature ? { ...runtimeConfig.signature, ...partial.signature } : runtimeConfig.signature,
  };
  return getEffectiveEmailConfig();
}

function cleanEnvVal(raw: unknown): string {
  return String(raw || '')
    .trim()
    .replace(/^['"]|['"]$/g, '')
    .trim();
}

export function getEffectiveEmailConfig(): RuntimeEmailConfig {
  const apiKey = runtimeConfig.apiKey.trim() || cleanEnvVal(process.env.RESEND_API_KEY);
  const webhookSecret =
    runtimeConfig.webhookSecret.trim() || cleanEnvVal(process.env.RESEND_WEBHOOK_SECRET);
  const rawFrom =
    runtimeConfig.fromEmail.trim() || cleanEnvVal(process.env.RESEND_FROM_EMAIL);
  const rawUpdatesFrom =
    runtimeConfig.updatesFromEmail.trim() || cleanEnvVal(process.env.RESEND_UPDATES_FROM_EMAIL);
  // Support mailbox defaults to support@motionflyai.com; automated updates default to no-reply@motionflyai.com
  const fromEmail = rawFrom || (apiKey ? SUPPORT_EMAIL : '');
  const updatesFromEmail = rawUpdatesFrom || (apiKey ? NO_REPLY_EMAIL : '');
  const updatesFromName = runtimeConfig.updatesFromName.trim() || 'MotionFly AI';
  const replyTo = runtimeConfig.replyTo.trim() || SUPPORT_EMAIL;

  return {
    ...runtimeConfig,
    apiKey,
    webhookSecret,
    fromEmail,
    updatesFromName,
    updatesFromEmail,
    replyTo,
    signature: { ...runtimeConfig.signature },
  };
}

export function getPublicEmailStatus() {
  const cfg = getEffectiveEmailConfig();
  const envApiKey = Boolean(cleanEnvVal(process.env.RESEND_API_KEY));
  const envWebhookSecret = Boolean(cleanEnvVal(process.env.RESEND_WEBHOOK_SECRET));
  const envFromEmail = Boolean(cleanEnvVal(process.env.RESEND_FROM_EMAIL));
  const envUpdatesFromEmail = Boolean(cleanEnvVal(process.env.RESEND_UPDATES_FROM_EMAIL));

  const apiKeySource: 'env' | 'runtime' | 'missing' = envApiKey
    ? 'env'
    : runtimeConfig.apiKey
    ? 'runtime'
    : 'missing';
  const webhookSecretSource: 'env' | 'runtime' | 'missing' = envWebhookSecret
    ? 'env'
    : runtimeConfig.webhookSecret
    ? 'runtime'
    : 'missing';

  return {
    configured: Boolean(cfg.apiKey && (cfg.fromEmail || cfg.updatesFromEmail)),
    apiKeyConfigured: Boolean(cfg.apiKey),
    apiKeySource,
    webhookSecretConfigured: Boolean(cfg.webhookSecret),
    webhookSecretSource,
    envFromEmail,
    envUpdatesFromEmail,
    isServerless: Boolean(process.env.VERCEL),
    fromName: cfg.fromName,
    fromEmail: cfg.fromEmail || SUPPORT_EMAIL,
    updatesFromName: cfg.updatesFromName || 'MotionFly AI',
    updatesFromEmail: cfg.updatesFromEmail || NO_REPLY_EMAIL,
    replyTo: cfg.replyTo,
    inboundEnabled: cfg.inboundEnabled,
    outboundEnabled: Boolean(cfg.outboundEnabled || cfg.apiKey),
  };
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHexColor(input: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(input.trim()) ? input.trim() : '#0D9488';
}

function sanitizeSafeLogoUrl(raw: string | undefined, opts?: { forOutboundEmail?: boolean }): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (trimmed.length > 220_000) return '';
  if (/^https:\/\//i.test(trimmed)) return trimmed;
  if (!opts?.forOutboundEmail && /^http:\/\//i.test(trimmed)) return trimmed;
  // Never embed inline base64 data: URIs in outbound emails — Gmail flags them as spam/phishing
  if (!opts?.forOutboundEmail && /^data:image\/(png|jpeg|jpg|webp);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  return '';
}

function sanitizeWebsiteHref(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function buildBrandedSignatureHtml(sig: EmailSignatureData): string {
  if (!sig.enabled) return '';
  const accent = sanitizeHexColor(sig.color);
  const logoSrc = sanitizeSafeLogoUrl(sig.logoUrl, { forOutboundEmail: true });
  const name = escapeHtml(sig.businessName || 'MotionFly AI');
  const tagline = escapeHtml(sig.tagline || '');
  const phone = escapeHtml(sig.phone || '');
  const email = escapeHtml(sig.email || SUPPORT_EMAIL);
  const websiteLabel = escapeHtml(sig.website.replace(/^https?:\/\//i, '') || '');
  const websiteHref = sanitizeWebsiteHref(sig.website || DEFAULT_APP_URL);
  const address = escapeHtml(sig.address || '');

  const lines: string[] = [];
  if (phone) lines.push(`<div style="margin:2px 0;color:#334155;font-size:13px;">Phone: ${phone}</div>`);
  if (email) {
    lines.push(
      `<div style="margin:2px 0;color:#334155;font-size:13px;">Email: <a href="mailto:${email}" style="color:#334155;text-decoration:none;">${email}</a></div>`
    );
  }
  if (websiteLabel && websiteHref) {
    lines.push(
      `<div style="margin:2px 0;color:#334155;font-size:13px;">Web: <a href="${escapeHtml(websiteHref)}" style="color:${accent};text-decoration:none;">${websiteLabel}</a></div>`
    );
  }
  if (address) {
    lines.push(`<div style="margin:3px 0 0;color:#475569;font-size:12px;line-height:1.45;">${address}</div>`);
  }

  const logoImg = logoSrc
    ? `<img src="${escapeHtml(logoSrc)}" alt="${name}" style="max-width:120px;max-height:60px;object-fit:contain;border-radius:8px;display:block;" />`
    : '';

  if (sig.layout === 'minimal') {
    return `
      <div style="margin-top:24px;padding-top:14px;border-top:1px solid #e2e8f0;font-family:Arial,Helvetica,sans-serif;">
        <p style="margin:0 0 8px;color:#64748b;font-style:italic;font-size:13px;">Thanks &amp; regards,</p>
        <div style="font-size:15px;font-weight:700;color:${accent};">${name}</div>
        ${tagline ? `<div style="font-size:12px;color:#64748b;margin-bottom:6px;">${tagline}</div>` : ''}
        ${lines.join('')}
      </div>
    `.trim();
  }

  if (sig.layout === 'stacked') {
    return `
      <div style="margin-top:24px;padding-top:14px;border-top:1px solid #e2e8f0;font-family:Arial,Helvetica,sans-serif;">
        <p style="margin:0 0 10px;color:#64748b;font-style:italic;font-size:13px;">Thanks &amp; regards,</p>
        ${logoImg ? `<div style="margin-bottom:10px;">${logoImg}</div>` : ''}
        <div style="border-left:3px solid ${accent};padding-left:12px;">
          <div style="font-size:15px;font-weight:700;color:${accent};">${name}</div>
          ${tagline ? `<div style="font-size:12px;color:#64748b;margin:2px 0 6px;">${tagline}</div>` : ''}
          ${lines.join('')}
        </div>
      </div>
    `.trim();
  }

  // Default: Side-by-Side branded card
  return `
    <div style="margin-top:24px;padding-top:14px;border-top:1px solid #e2e8f0;font-family:Arial,Helvetica,sans-serif;">
      <p style="margin:0 0 12px;color:#64748b;font-style:italic;font-size:13px;">Thanks &amp; regards,</p>
      <table cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
        <tr>
          ${
            logoImg
              ? `<td style="vertical-align:middle;padding-right:16px;">
                   <div style="padding:8px 12px;border:1px solid #e2e8f0;border-radius:10px;background:#ffffff;">${logoImg}</div>
                 </td>`
              : ''
          }
          <td style="vertical-align:middle;border-left:3px solid ${accent};padding-left:14px;">
            <div style="font-size:16px;font-weight:700;color:${accent};margin-bottom:2px;">${name}</div>
            ${tagline ? `<div style="font-size:12px;color:#64748b;margin-bottom:6px;">${tagline}</div>` : ''}
            ${lines.join('')}
          </td>
        </tr>
      </table>
    </div>
  `.trim();
}

function buildPlainTextSignature(sig: EmailSignatureData): string {
  if (!sig.enabled) return '';
  const lines = ['', 'Thanks & regards,', sig.businessName || 'MotionFly AI'];
  if (sig.tagline) lines.push(sig.tagline);
  if (sig.phone) lines.push(`Phone: ${sig.phone}`);
  if (sig.email) lines.push(`Email: ${sig.email}`);
  if (sig.website) lines.push(`Web: ${sig.website.replace(/^https?:\/\//i, '')}`);
  if (sig.address) lines.push(sig.address);
  return '\n' + lines.join('\n');
}

function wrapMotionFlyEmailTemplate(params: {
  badge: string;
  title: string;
  subtitle: string;
  headerGradient?: string;
  bodyHtml: string;
  signatureHtml?: string;
}): string {
  // Clean white transactional layout — avoids Gmail Promotions/Spam signals
  // (no full-bleed dark gradients, no pill badges, no box-shadows, no marketing footer copy)
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(params.title)}</title>
</head>
<body style="margin:0;padding:24px 12px;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;color:#111827;">
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:580px;margin:0 auto;border:1px solid #e5e7eb;border-top:3px solid #3730A3;border-radius:8px;">
    <tr>
      <td style="padding:22px 26px 14px;border-bottom:1px solid #f1f5f9;">
        <div style="font-size:12px;font-weight:700;color:#3730A3;letter-spacing:0.4px;margin-bottom:6px;">
          MotionFly AI
        </div>
        <h1 style="margin:0;font-size:20px;line-height:1.3;font-weight:700;color:#111827;">
          ${escapeHtml(params.title)}
        </h1>
        ${
          params.subtitle
            ? `<p style="margin:6px 0 0;font-size:13.5px;line-height:1.5;color:#4b5563;">${escapeHtml(params.subtitle)}</p>`
            : ''
        }
      </td>
    </tr>
    <tr>
      <td style="padding:22px 26px;">
        ${params.bodyHtml}
        ${params.signatureHtml || ''}
      </td>
    </tr>
    <tr>
      <td style="padding:14px 26px;font-size:12px;line-height:1.5;color:#6b7280;border-top:1px solid #f1f5f9;">
        Questions? Reply to this email or write to
        <a href="mailto:${SUPPORT_EMAIL}" style="color:#3730A3;text-decoration:none;">${SUPPORT_EMAIL}</a>.
        <br />MotionFly AI · motionflyai.com
      </td>
    </tr>
  </table>
</body>
</html>`.trim();
}

export function buildEmailHtml(bodyText: string, signatureHtml?: string): string {
  const safeBody = escapeHtml(bodyText).replace(/\r?\n/g, '<br />');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
</head>
<body style="margin:0;padding:12px 0;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,Helvetica,sans-serif;color:#111827;font-size:14.5px;line-height:1.6;">
  <div style="max-width:600px;">
    <div>${safeBody}</div>
    ${signatureHtml || ''}
  </div>
</body>
</html>`.trim();
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function dispatchResendPayload(payload: Record<string, unknown>, overrideApiKey?: string): Promise<{
  ok: boolean;
  id?: string;
  httpStatus?: number;
  error?: string;
  notConfigured?: boolean;
}> {
  const cfg = getEffectiveEmailConfig();
  const apiKey = cleanEnvVal(overrideApiKey) || cfg.apiKey;
  if (!apiKey) {
    return {
      ok: false,
      notConfigured: true,
      error: 'Resend API key is not configured yet. Add RESEND_API_KEY in Vercel Environment Variables.',
    };
  }

  const maxAttempts = 3;
  let lastError = 'Network error calling Resend API.';
  let lastStatus: number | undefined;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });
      lastStatus = res.status;
      const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
      if (res.ok) {
        return { ok: true, id: data.id, httpStatus: res.status };
      }

      const rawMsg = data.message || `Resend returned HTTP ${res.status}.`;
      const retryable = res.status === 429 || res.status >= 500;
      if (retryable && attempt < maxAttempts) {
        const retryAfterHeader = Number(res.headers.get('retry-after') || '');
        const delayMs =
          Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
            ? Math.min(2000, retryAfterHeader * 1000)
            : 450 * attempt;
        await sleepMs(delayMs);
        continue;
      }

      let hint = '';
      if (res.status === 401) {
        hint = ' Check that RESEND_API_KEY is valid and starts with "re_".';
      } else if (res.status === 403 && /domain|verify|from/i.test(rawMsg)) {
        hint = ' Verify motionflyai.com DNS records in Resend → Domains.';
      } else if (res.status === 422) {
        hint = ' Check that From Email belongs to your verified Resend domain.';
      } else if (res.status === 429) {
        hint = ' Resend rate limit reached (2 emails/sec). Please wait a second and retry.';
      }
      lastError = `${rawMsg}${hint}`;
      return {
        ok: false,
        httpStatus: res.status,
        error: lastError,
      };
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Network error calling Resend API.';
      if (attempt < maxAttempts) {
        await sleepMs(450 * attempt);
        continue;
      }
    }
  }

  return { ok: false, httpStatus: lastStatus, error: lastError };
}

function resolveFromHeader(
  cfg: RuntimeEmailConfig,
  overrideFrom?: string,
  overrideFromName?: string
): string {
  const fromEmail = (overrideFrom || cfg.fromEmail || SUPPORT_EMAIL).trim();
  const fromName = (overrideFromName || cfg.fromName || 'MotionFly AI Support').trim();
  return fromEmail.includes('<') ? fromEmail : `${fromName} <${fromEmail}>`;
}

export async function sendEmailViaResend(params: {
  to: string | string[];
  subject: string;
  bodyText: string;
  html?: string;
  replyTo?: string;
  attachSignature?: boolean;
  isAutomated?: boolean;
  overrideApiKey?: string;
  overrideFrom?: string;
  overrideFromName?: string;
  overrideSignature?: EmailSignatureData;
}): Promise<{ ok: boolean; id?: string; error?: string; notConfigured?: boolean }> {
  const cfg = getEffectiveEmailConfig();
  const apiKey = (params.overrideApiKey || cfg.apiKey).trim();
  const fromEmail = (params.overrideFrom || cfg.fromEmail).trim();

  if (!apiKey || !fromEmail) {
    return {
      ok: false,
      notConfigured: true,
      error: 'Resend API key or verified From Email is not configured yet.',
    };
  }

  const recipients = (Array.isArray(params.to) ? params.to : [params.to])
    .map((e) => e.trim())
    .filter((e) => e.includes('@'));
  const uniqueRecipients = Array.from(new Set(recipients.map((e) => e.toLowerCase())));
  if (!uniqueRecipients.length) {
    return { ok: false, error: 'Missing valid recipient email address.' };
  }

  const sig = params.overrideSignature || cfg.signature;
  const shouldAttachSig =
    params.attachSignature === false
      ? false
      : params.attachSignature === true || sig.enabled;
  const sigHtml = shouldAttachSig ? buildBrandedSignatureHtml(sig) : '';
  const finalText = shouldAttachSig
    ? `${params.bodyText}${buildPlainTextSignature(sig)}`
    : params.bodyText;

  const headers: Record<string, string> = {
    'X-Entity-Ref-ID': crypto.randomUUID(),
  };
  if (params.isAutomated) {
    headers['Auto-Submitted'] = 'auto-generated';
  }

  const payload: Record<string, unknown> = {
    from: resolveFromHeader(cfg, params.overrideFrom, params.overrideFromName),
    to: uniqueRecipients,
    subject: params.subject.trim().slice(0, 220),
    text: finalText,
    html: params.html || buildEmailHtml(params.bodyText, sigHtml),
    headers,
  };
  const replyTo = (params.replyTo || cfg.replyTo || SUPPORT_EMAIL).trim();
  if (replyTo && replyTo.includes('@')) {
    payload.reply_to = replyTo;
  }

  return dispatchResendPayload(payload, params.overrideApiKey);
}

// 1. Automated Branded Email: Plan Purchased / Credits Bought
export function buildPlanPurchaseEmailHtml(params: {
  userName: string;
  planName: string;
  creditsAdded: number;
  newBalance?: number;
  amountInr: number;
  paymentId?: string;
  orderId?: string;
  appUrl: string;
  signatureHtml?: string;
}): string {
  const safeName = escapeHtml(params.userName || 'Creator');
  const safePlan = escapeHtml(params.planName || 'Pro Plan');
  const safeCredits = Math.max(1, Math.round(params.creditsAdded));
  const safeAmount = Math.max(0, Math.round(params.amountInr));
  const safeHref = sanitizeWebsiteHref(params.appUrl) || DEFAULT_APP_URL;

  const metaRows: string[] = [
    `<tr><td style="padding:8px 0;color:#64748b;font-size:13px;border-bottom:1px solid #f1f5f9;">Plan</td><td style="padding:8px 0;color:#141624;font-size:13px;font-weight:700;text-align:right;border-bottom:1px solid #f1f5f9;">${safePlan}</td></tr>`,
    `<tr><td style="padding:8px 0;color:#64748b;font-size:13px;border-bottom:1px solid #f1f5f9;">Credits Added</td><td style="padding:8px 0;color:#0D9488;font-size:13px;font-weight:700;text-align:right;border-bottom:1px solid #f1f5f9;">+${safeCredits} Full HD Video${safeCredits === 1 ? '' : 's'}</td></tr>`,
  ];
  if (typeof params.newBalance === 'number' && Number.isFinite(params.newBalance)) {
    metaRows.push(
      `<tr><td style="padding:8px 0;color:#64748b;font-size:13px;border-bottom:1px solid #f1f5f9;">Updated Balance</td><td style="padding:8px 0;color:#141624;font-size:13px;font-weight:700;text-align:right;border-bottom:1px solid #f1f5f9;">${Math.max(0, Math.round(params.newBalance))} credit${params.newBalance === 1 ? '' : 's'}</td></tr>`
    );
  }
  if (safeAmount > 0) {
    metaRows.push(
      `<tr><td style="padding:8px 0;color:#64748b;font-size:13px;border-bottom:1px solid #f1f5f9;">Amount Paid</td><td style="padding:8px 0;color:#141624;font-size:13px;font-weight:700;text-align:right;border-bottom:1px solid #f1f5f9;">₹${safeAmount}</td></tr>`
    );
  }
  if (params.paymentId) {
    metaRows.push(
      `<tr><td style="padding:8px 0;color:#64748b;font-size:13px;border-bottom:1px solid #f1f5f9;">Payment ID</td><td style="padding:8px 0;color:#334155;font-size:12px;font-family:monospace;text-align:right;border-bottom:1px solid #f1f5f9;">${escapeHtml(params.paymentId)}</td></tr>`
    );
  }
  if (params.orderId) {
    metaRows.push(
      `<tr><td style="padding:8px 0;color:#64748b;font-size:13px;">Order ID</td><td style="padding:8px 0;color:#334155;font-size:12px;font-family:monospace;text-align:right;">${escapeHtml(params.orderId)}</td></tr>`
    );
  }

  const bodyHtml = `
    <div style="background:#EEF2FF;border:1px solid #C7D2FE;border-radius:16px;padding:20px;text-align:center;margin-bottom:22px;">
      <div style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.8px;color:#3730A3;margin-bottom:4px;">
        Payment Confirmed · Plan Active
      </div>
      <div style="font-size:32px;font-weight:800;color:#141624;line-height:1.15;">
        +${safeCredits} Video Credit${safeCredits === 1 ? '' : 's'}
      </div>
      <div style="font-size:13px;color:#475569;margin-top:6px;">
        ${safePlan} · Full HD 1080×1920 · Zero Watermark
      </div>
    </div>

    <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">
      Hi <strong>${safeName}</strong>, thank you for choosing MotionFly AI! Your order has been confirmed and your credits are ready to use right now.
    </p>

    <table cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#f8f9fc;border:1px solid #e2e8f0;border-radius:14px;padding:8px 16px;margin-bottom:22px;">
      ${metaRows.join('')}
    </table>

    <div style="text-align:center;margin:10px 0 8px;">
      <a href="${escapeHtml(safeHref)}" style="display:inline-block;background:#3730A3;color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 32px;border-radius:12px;">
        Start Creating Videos →
      </a>
    </div>
    <p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:#64748b;text-align:center;">
      Create 9:16 vertical Reels up to 40s · AI Voiceover · Auto Captions · Free Download
    </p>
  `;

  return wrapMotionFlyEmailTemplate({
    badge: '✅ Order Confirmation',
    title: `Your ${params.planName || 'Plan'} is Active!`,
    subtitle: 'Thank you for upgrading with MotionFly AI.',
    headerGradient: 'linear-gradient(135deg,#1E1B4B 0%,#3730A3 55%,#0D9488 100%)',
    bodyHtml,
    signatureHtml: params.signatureHtml,
  });
}

export async function sendPlanPurchaseEmailViaResend(params: {
  to: string;
  userName: string;
  planName: string;
  creditsAdded: number;
  newBalance?: number;
  amountInr: number;
  paymentId?: string;
  orderId?: string;
  appUrl?: string;
}): Promise<{ ok: boolean; id?: string; error?: string; notConfigured?: boolean }> {
  const cfg = getEffectiveEmailConfig();
  const updatesFrom = (cfg.updatesFromEmail || NO_REPLY_EMAIL).trim();
  if (!cfg.apiKey || !updatesFrom) {
    return { ok: false, notConfigured: true, error: 'Resend API key is not configured yet.' };
  }
  const appUrl = params.appUrl || DEFAULT_APP_URL;
  const sigHtml = cfg.signature.enabled ? buildBrandedSignatureHtml(cfg.signature) : '';
  const safeCredits = Math.max(1, Math.round(params.creditsAdded));

  const textBody =
    `Hi ${params.userName || 'Creator'},\n\n` +
    `Thank you for your purchase! Your ${params.planName} plan is now ACTIVE.\n` +
    `Credits added: +${safeCredits} Full HD Video${safeCredits === 1 ? '' : 's'}\n` +
    (typeof params.newBalance === 'number' ? `Updated balance: ${params.newBalance} credits\n` : '') +
    (params.amountInr > 0 ? `Amount paid: ₹${Math.round(params.amountInr)}\n` : '') +
    (params.paymentId ? `Payment ID: ${params.paymentId}\n` : '') +
    (params.orderId ? `Order ID: ${params.orderId}\n` : '') +
    `\nStart creating right now: ${appUrl}\n\n` +
    `Need help? Email us at ${SUPPORT_EMAIL}`;

  return sendEmailViaResend({
    to: params.to,
    subject: `Order confirmed: ${params.planName} (+${safeCredits} credits) — MotionFly AI`,
    bodyText: textBody,
    html: buildPlanPurchaseEmailHtml({ ...params, appUrl, signatureHtml: sigHtml }),
    overrideFrom: updatesFrom,
    overrideFromName: cfg.updatesFromName || 'MotionFly AI',
    replyTo: SUPPORT_EMAIL,
    attachSignature: false,
    isAutomated: true,
  });
}

// 1b. Automated Admin Celebratory Alert: "Congratulations! Sale Done" (sent to motionflyai@gmail.com)
function formatAdminSaleAmount(amount: number, currency?: string): string {
  const cur = String(currency || 'INR').toUpperCase();
  const safeNum = Number.isFinite(amount) && amount > 0 ? amount : 0;
  const formattedNum = Math.abs(safeNum - Math.round(safeNum)) < 0.005 ? String(Math.round(safeNum)) : safeNum.toFixed(2);
  const symbolMap: Record<string, string> = {
    INR: '₹',
    USD: '$',
    EUR: '€',
    GBP: '£',
    AED: 'AED ',
    CAD: 'CA$',
    AUD: 'A$',
    SGD: 'S$',
    SAR: 'SAR ',
  };
  return `${symbolMap[cur] || `${cur} `}${formattedNum}`;
}

export function buildSaleDoneAdminEmailHtml(params: {
  userName: string;
  userEmail: string;
  planName: string;
  creditsGranted: number;
  amountInr: number;
  currency?: string;
  countryName?: string;
  gateway: string;
  paymentId?: string;
  orderId?: string;
  appUrl: string;
}): string {
  const safeName = escapeHtml(params.userName || 'Creator');
  const safeEmail = escapeHtml(params.userEmail || 'Unknown email');
  const safePlan = escapeHtml(params.planName || 'Pro Plan');
  const safeCredits = Math.max(1, Math.round(params.creditsGranted || 1));
  const safeAmountText = escapeHtml(formatAdminSaleAmount(params.amountInr || 0, params.currency));
  const safeCountry = params.countryName ? escapeHtml(params.countryName) : '';
  const safeGateway = escapeHtml(params.gateway || 'Online Payment');
  const baseHref = (sanitizeWebsiteHref(params.appUrl) || DEFAULT_APP_URL).replace(/\/+$/, '');
  const adminHref = `${baseHref}/arman`;
  const saleTimeIst = new Date().toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });

  const rows: string[] = [
    `<tr><td style="padding:8px 0;color:#64748b;font-size:13px;border-bottom:1px solid #f1f5f9;">Customer</td><td style="padding:8px 0;color:#111827;font-size:13px;font-weight:700;text-align:right;border-bottom:1px solid #f1f5f9;">${safeName}</td></tr>`,
    `<tr><td style="padding:8px 0;color:#64748b;font-size:13px;border-bottom:1px solid #f1f5f9;">Email</td><td style="padding:8px 0;color:#3730A3;font-size:13px;font-weight:600;text-align:right;border-bottom:1px solid #f1f5f9;"><a href="mailto:${safeEmail}" style="color:#3730A3;text-decoration:none;">${safeEmail}</a></td></tr>`,
    ...(safeCountry
      ? [`<tr><td style="padding:8px 0;color:#64748b;font-size:13px;border-bottom:1px solid #f1f5f9;">Country</td><td style="padding:8px 0;color:#111827;font-size:13px;font-weight:700;text-align:right;border-bottom:1px solid #f1f5f9;">${safeCountry}</td></tr>`]
      : []),
    `<tr><td style="padding:8px 0;color:#64748b;font-size:13px;border-bottom:1px solid #f1f5f9;">Plan Purchased</td><td style="padding:8px 0;color:#111827;font-size:13px;font-weight:700;text-align:right;border-bottom:1px solid #f1f5f9;">${safePlan}</td></tr>`,
    `<tr><td style="padding:8px 0;color:#64748b;font-size:13px;border-bottom:1px solid #f1f5f9;">Credits Granted</td><td style="padding:8px 0;color:#0D9488;font-size:13px;font-weight:700;text-align:right;border-bottom:1px solid #f1f5f9;">+${safeCredits} Full HD Video${safeCredits === 1 ? '' : 's'}</td></tr>`,
    `<tr><td style="padding:8px 0;color:#64748b;font-size:13px;border-bottom:1px solid #f1f5f9;">Payment Gateway</td><td style="padding:8px 0;color:#111827;font-size:13px;font-weight:700;text-align:right;border-bottom:1px solid #f1f5f9;">${safeGateway}</td></tr>`,
    `<tr><td style="padding:8px 0;color:#64748b;font-size:13px;${params.paymentId || params.orderId ? 'border-bottom:1px solid #f1f5f9;' : ''}">Sale Time (IST)</td><td style="padding:8px 0;color:#334155;font-size:12.5px;font-weight:600;text-align:right;${params.paymentId || params.orderId ? 'border-bottom:1px solid #f1f5f9;' : ''}">${escapeHtml(saleTimeIst)}</td></tr>`,
  ];

  if (params.paymentId) {
    rows.push(
      `<tr><td style="padding:8px 0;color:#64748b;font-size:13px;${params.orderId ? 'border-bottom:1px solid #f1f5f9;' : ''}">Payment ID</td><td style="padding:8px 0;color:#334155;font-size:12px;font-family:monospace;text-align:right;${params.orderId ? 'border-bottom:1px solid #f1f5f9;' : ''}">${escapeHtml(params.paymentId)}</td></tr>`
    );
  }
  if (params.orderId) {
    rows.push(
      `<tr><td style="padding:8px 0;color:#64748b;font-size:13px;">Order ID</td><td style="padding:8px 0;color:#334155;font-size:12px;font-family:monospace;text-align:right;">${escapeHtml(params.orderId)}</td></tr>`
    );
  }

  const bodyHtml = `
    <div style="background:#ECFDF5;border:1px solid #A7F3D0;border-radius:14px;padding:22px 20px;text-align:center;margin-bottom:20px;">
      <div style="font-size:11.5px;font-weight:800;text-transform:uppercase;letter-spacing:0.9px;color:#047857;margin-bottom:6px;">
        Congratulations · New Sale Completed
      </div>
      <div style="font-size:38px;font-weight:800;color:#065F46;line-height:1.1;">
        ${safeAmountText}
      </div>
      <div style="font-size:13.5px;font-weight:600;color:#047857;margin-top:8px;">
        ${safePlan} · +${safeCredits} Video Credit${safeCredits === 1 ? '' : 's'}${safeCountry ? ` · ${safeCountry}` : ''}
      </div>
    </div>

    <p style="margin:0 0 16px;font-size:14.5px;line-height:1.6;color:#1e293b;">
      <strong>Badhai ho!</strong> Ek naya customer <strong>${safeName}</strong>${safeCountry ? ` (${safeCountry})` : ''} ne MotionFly AI par <strong>${safePlan}</strong> purchase kar liya hai. Payment verify ho chuka hai aur user ke credits active hain.
    </p>

    <table cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:6px 16px;margin-bottom:22px;">
      ${rows.join('')}
    </table>

    <div style="text-align:center;margin:8px 0 4px;">
      <a href="${escapeHtml(adminHref)}" style="display:inline-block;background:#047857;color:#ffffff;text-decoration:none;font-size:14.5px;font-weight:700;padding:13px 30px;border-radius:10px;">
        View Order in Admin Panel →
      </a>
    </div>
  `;

  return wrapMotionFlyEmailTemplate({
    badge: 'Sale Done',
    title: 'Congratulations! Sale Done',
    subtitle: `${formatAdminSaleAmount(params.amountInr || 0, params.currency)} received from ${params.userName || 'Creator'} for ${params.planName || 'Pro Plan'}.`,
    bodyHtml,
    signatureHtml: '',
  });
}

export async function sendSaleDoneAdminAlertViaResend(params: {
  userName: string;
  userEmail: string;
  planName: string;
  creditsGranted: number;
  amountInr: number;
  currency?: string;
  countryName?: string;
  gateway: string;
  paymentId?: string;
  orderId?: string;
  appUrl?: string;
}): Promise<{ ok: boolean; id?: string; error?: string; notConfigured?: boolean }> {
  const cfg = getEffectiveEmailConfig();
  const updatesFrom = (cfg.updatesFromEmail || NO_REPLY_EMAIL).trim();
  const adminRecipient = getAdminAlertEmail();
  if (!cfg.apiKey || !updatesFrom || !adminRecipient) {
    return { ok: false, notConfigured: true, error: 'Resend API key is not configured yet.' };
  }

  const appUrl = (sanitizeWebsiteHref(params.appUrl || '') || DEFAULT_APP_URL).replace(/\/+$/, '');
  const amountText = formatAdminSaleAmount(params.amountInr || 0, params.currency);
  const safeCredits = Math.max(1, Math.round(params.creditsGranted || 1));
  const safeName = (params.userName || params.userEmail || 'Creator').trim().slice(0, 80);
  const safePlan = (params.planName || 'Pro Plan').trim().slice(0, 60);
  const safeGateway = (params.gateway || 'Online Payment').trim().slice(0, 40);

  const textBody =
    `Congratulations! Sale Done — MotionFly AI\n\n` +
    `Amount: ${amountText}\n` +
    `Plan: ${safePlan} (+${safeCredits} video credits)\n` +
    `Customer: ${safeName} (${params.userEmail || 'Unknown email'})\n` +
    (params.countryName ? `Country: ${params.countryName}\n` : '') +
    `Gateway: ${safeGateway}\n` +
    (params.paymentId ? `Payment ID: ${params.paymentId}\n` : '') +
    (params.orderId ? `Order ID: ${params.orderId}\n` : '') +
    `\nOpen Admin Panel: ${appUrl}/arman`;

  return sendEmailViaResend({
    to: adminRecipient,
    subject: `Congratulations! Sale Done — ${amountText} (${safePlan}) from ${safeName.slice(0, 40)}`.slice(0, 220),
    bodyText: textBody,
    html: buildSaleDoneAdminEmailHtml({
      userName: safeName,
      userEmail: params.userEmail,
      planName: safePlan,
      creditsGranted: safeCredits,
      amountInr: params.amountInr,
      currency: params.currency,
      countryName: params.countryName,
      gateway: safeGateway,
      paymentId: params.paymentId,
      orderId: params.orderId,
      appUrl,
    }),
    overrideFrom: updatesFrom,
    overrideFromName: cfg.updatesFromName || 'MotionFly AI',
    replyTo: params.userEmail && params.userEmail.includes('@') ? params.userEmail : SUPPORT_EMAIL,
    attachSignature: false,
    isAutomated: true,
  });
}

// 2. Automated Branded Email: Credits Added by Admin (or Bonus Trial Approved)
export function buildTrialCongratsEmailHtml(params: {
  userName: string;
  creditsAdded: number;
  newBalance: number;
  appUrl: string;
  isBonusTrial?: boolean;
  planName?: string;
  signatureHtml?: string;
}): string {
  const safeName = escapeHtml(params.userName || 'Creator');
  const safeCredits = Math.max(1, Math.round(params.creditsAdded));
  const safeBalance = Math.max(safeCredits, Math.round(params.newBalance));
  const safeHref = sanitizeWebsiteHref(params.appUrl) || DEFAULT_APP_URL;
  const creditWord = safeCredits === 1 ? 'Credit' : 'Credits';

  const badge = params.isBonusTrial ? '🎉 Bonus Trial Unlocked' : '✨ Credits Added';
  const title = params.isBonusTrial ? `Congratulations, ${params.userName || 'Creator'}!` : `Good News, ${params.userName || 'Creator'}!`;
  const subtitle = params.isBonusTrial
    ? 'Your bonus trial credit request has been approved by our team.'
    : 'Our team just added new video credits to your MotionFly AI account.';

  const bodyHtml = `
    <div style="background:#F0FDFA;border:1px solid #99F6E4;border-radius:16px;padding:20px;text-align:center;margin-bottom:22px;">
      <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.8px;color:#0F766E;margin-bottom:4px;">
        Added to Your Account
      </div>
      <div style="font-size:34px;font-weight:800;color:#3730A3;line-height:1.15;">
        +${safeCredits} Full HD Video ${creditWord}
      </div>
      <div style="font-size:13px;color:#475569;margin-top:6px;">
        Current Balance: <strong style="color:#0f172a;">${safeBalance} video credit${safeBalance === 1 ? '' : 's'}</strong>${params.planName ? ` · Plan: <strong>${escapeHtml(params.planName)}</strong>` : ''} · No Watermark
      </div>
    </div>

    <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#334155;">
      Hi <strong>${safeName}</strong>, we're excited to see what you create next! Use your credits across every MotionFly AI studio mode:
    </p>

    <table cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 24px;">
      <tr><td style="padding:6px 0;font-size:13.5px;color:#141624;">✅ <strong>Text to Video</strong> — AI voiceover + synced 3D scenes &amp; captions</td></tr>
      <tr><td style="padding:6px 0;font-size:13.5px;color:#141624;">✅ <strong>Voice to Video</strong> — Upload audio or record live voiceover (up to 40s)</td></tr>
      <tr><td style="padding:6px 0;font-size:13.5px;color:#141624;">✅ <strong>AI Raw Video Edit</strong> — Full HD 1080×1920 9:16 Reel polish</td></tr>
    </table>

    <div style="text-align:center;margin:8px 0 6px;">
      <a href="${escapeHtml(safeHref)}" style="display:inline-block;background:#3730A3;color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 32px;border-radius:12px;">
        Create Your Video Now →
      </a>
    </div>
    <p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#64748b;text-align:center;">
      Export in Full HD 1080×1920 · 30 FPS · Free Download · Zero Watermark
    </p>
  `;

  return wrapMotionFlyEmailTemplate({
    badge,
    title,
    subtitle,
    headerGradient: 'linear-gradient(135deg,#3730A3 0%,#0D9488 100%)',
    bodyHtml,
    signatureHtml: params.signatureHtml,
  });
}

export async function sendCreditsAddedEmailViaResend(params: {
  to: string;
  userName: string;
  creditsAdded: number;
  newBalance: number;
  planName?: string;
  isBonusTrial?: boolean;
  appUrl?: string;
}): Promise<{ ok: boolean; id?: string; error?: string; notConfigured?: boolean }> {
  const cfg = getEffectiveEmailConfig();
  const updatesFrom = (cfg.updatesFromEmail || NO_REPLY_EMAIL).trim();
  if (!cfg.apiKey || !updatesFrom) {
    return {
      ok: false,
      notConfigured: true,
      error: 'Resend API key is not configured yet.',
    };
  }

  const appUrl = params.appUrl || DEFAULT_APP_URL;
  const safeCredits = Math.max(1, Math.round(params.creditsAdded));
  const safeBalance = Math.max(safeCredits, Math.round(params.newBalance));
  const creditWord = safeCredits === 1 ? 'Credit' : 'Credits';
  const sigHtml = cfg.signature.enabled ? buildBrandedSignatureHtml(cfg.signature) : '';

  const textBody =
    `Congratulations, ${params.userName || 'Creator'}!\n\n` +
    `+${safeCredits} Full HD Video ${creditWord} has been added to your MotionFly AI account.\n` +
    `Current balance: ${safeBalance} video credit${safeBalance === 1 ? '' : 's'} (40s · Full HD 1080×1920 · No Watermark).\n\n` +
    `Create your next Reel right now:\n${appUrl}\n\n` +
    `Need help? Email us at ${SUPPORT_EMAIL}`;

  const subject = params.isBonusTrial
    ? `Update: +${safeCredits} trial video ${creditWord.toLowerCase()} added to your MotionFly AI account`
    : `Account update: +${safeCredits} video ${creditWord.toLowerCase()} added — MotionFly AI`;

  return sendEmailViaResend({
    to: params.to,
    subject,
    bodyText: textBody,
    html: buildTrialCongratsEmailHtml({
      userName: params.userName,
      creditsAdded: safeCredits,
      newBalance: safeBalance,
      planName: params.planName,
      isBonusTrial: params.isBonusTrial,
      appUrl,
      signatureHtml: sigHtml,
    }),
    overrideFrom: updatesFrom,
    overrideFromName: cfg.updatesFromName || 'MotionFly AI',
    replyTo: SUPPORT_EMAIL,
    attachSignature: false,
    isAutomated: true,
  });
}

export async function sendTrialCreditCongratsEmailViaResend(params: {
  to: string;
  userName: string;
  creditsAdded: number;
  newBalance: number;
  appUrl?: string;
}): Promise<{ ok: boolean; id?: string; error?: string; notConfigured?: boolean }> {
  return sendCreditsAddedEmailViaResend({ ...params, isBonusTrial: true });
}

// 3. Automated Professional Support Confirmation Email (User)
export function buildSupportAutoReplyEmailHtml(params: {
  userName: string;
  ticketRef: string;
  subject: string;
  message: string;
  signatureHtml?: string;
}): string {
  const safeName = escapeHtml(params.userName || 'Valued Customer');
  const safeRef = escapeHtml(params.ticketRef);
  const safeSubject = escapeHtml(params.subject);
  const safeMessage = escapeHtml(params.message).replace(/\r?\n/g, '<br />');

  const bodyHtml = `
    <p style="margin:0 0 14px;font-size:14.5px;line-height:1.65;color:#1e293b;">
      Dear <strong>${safeName}</strong>,
    </p>

    <p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#334155;">
      Thank you for contacting <strong>MotionFly AI Support</strong>. This is an <strong>automated confirmation email</strong> to let you know that we have successfully received your support request.
    </p>

    <p style="margin:0 0 18px;font-size:14px;line-height:1.65;color:#334155;">
      Our support team is reviewing your message and will reply shortly with a helpful update and resolution.
    </p>

    <table cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#f8f9fc;border:1px solid #e2e8f0;border-radius:14px;padding:16px;margin-bottom:20px;">
      <tr>
        <td style="font-size:12px;color:#64748b;padding-bottom:6px;">
          <strong style="color:#141624;">Reference ID:</strong>
          <span style="font-family:monospace;color:#3730A3;font-weight:700;">#${safeRef}</span>
        </td>
      </tr>
      <tr>
        <td style="font-size:13px;color:#141624;font-weight:700;padding-bottom:8px;border-bottom:1px solid #e2e8f0;">
          Subject: ${safeSubject}
        </td>
      </tr>
      <tr>
        <td style="font-size:13px;line-height:1.6;color:#475569;padding-top:10px;">
          ${safeMessage}
        </td>
      </tr>
    </table>

    <div style="background:#FFFBEB;border:1px solid #FDE68A;border-radius:12px;padding:12px 14px;font-size:12.5px;line-height:1.55;color:#92400E;">
      <strong>Please note:</strong> This is an automated acknowledgement email. If you have additional screenshots or details to share, simply reply to this email or write to
      <a href="mailto:${SUPPORT_EMAIL}" style="color:#92400E;font-weight:700;text-decoration:underline;">${SUPPORT_EMAIL}</a>.
    </div>
  `;

  return wrapMotionFlyEmailTemplate({
    badge: `Ticket #${params.ticketRef} Received`,
    title: 'We Have Received Your Request',
    subtitle: 'Our support team will get back to you shortly with a solution.',
    headerGradient: 'linear-gradient(135deg,#0F172A 0%,#3730A3 60%,#0D9488 100%)',
    bodyHtml,
    signatureHtml: params.signatureHtml,
  });
}

export async function sendSupportAutoReplyEmailViaResend(params: {
  to: string;
  userName: string;
  ticketRef: string;
  subject: string;
  message: string;
}): Promise<{ ok: boolean; id?: string; error?: string; notConfigured?: boolean }> {
  const cfg = getEffectiveEmailConfig();
  const updatesFrom = (cfg.updatesFromEmail || NO_REPLY_EMAIL).trim();
  if (!cfg.apiKey || !updatesFrom) {
    return { ok: false, notConfigured: true, error: 'Resend API key is not configured yet.' };
  }
  const sigHtml = cfg.signature.enabled ? buildBrandedSignatureHtml(cfg.signature) : '';
  const textBody =
    `Dear ${params.userName || 'Valued Customer'},\n\n` +
    `Thank you for contacting MotionFly AI Support. This is an automated confirmation email to let you know that we have received your request.\n\n` +
    `Our support team will review your message and reply shortly with a resolution.\n\n` +
    `Reference ID: #${params.ticketRef}\n` +
    `Subject: ${params.subject}\n` +
    `Your Message:\n${params.message}\n\n` +
    `If you need to add more details, simply reply to this email or reach us at ${SUPPORT_EMAIL}.\n\n` +
    `Best regards,\nMotionFly AI Support Team`;

  return sendEmailViaResend({
    to: params.to,
    subject: `[Ticket #${params.ticketRef}] We received your request — ${params.subject}`.slice(0, 220),
    bodyText: textBody,
    html: buildSupportAutoReplyEmailHtml({ ...params, signatureHtml: sigHtml }),
    overrideFrom: updatesFrom,
    overrideFromName: cfg.updatesFromName || 'MotionFly AI',
    replyTo: SUPPORT_EMAIL,
    attachSignature: false,
    isAutomated: true,
  });
}

// 4. Automated Support Forwarding Email (Sent to support@motionflyai.com from no-reply@motionflyai.com)
export async function sendSupportAdminAlertEmailViaResend(params: {
  ticketRef: string;
  userName: string;
  userEmail: string;
  subject: string;
  message: string;
}): Promise<{ ok: boolean; id?: string; error?: string; notConfigured?: boolean }> {
  const cfg = getEffectiveEmailConfig();
  const updatesFrom = (cfg.updatesFromEmail || NO_REPLY_EMAIL).trim();
  if (!cfg.apiKey || !updatesFrom) {
    return { ok: false, notConfigured: true, error: 'Resend API key is not configured yet.' };
  }

  const safeName = escapeHtml(params.userName || 'Creator');
  const safeEmail = escapeHtml(params.userEmail);
  const safeRef = escapeHtml(params.ticketRef);
  const safeSubject = escapeHtml(params.subject);
  const safeMsg = escapeHtml(params.message).replace(/\r?\n/g, '<br />');

  const html = wrapMotionFlyEmailTemplate({
    badge: `New Support Email · #${params.ticketRef}`,
    title: params.subject,
    subtitle: `Submitted by ${params.userName || 'Creator'} (${params.userEmail})`,
    headerGradient: 'linear-gradient(135deg,#1E1B4B 0%,#3730A3 100%)',
    bodyHtml: `
      <table cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#f8f9fc;border:1px solid #e2e8f0;border-radius:14px;padding:14px 16px;margin-bottom:18px;">
        <tr><td style="font-size:13px;padding:4px 0;"><strong>From:</strong> ${safeName} &lt;<a href="mailto:${safeEmail}" style="color:#3730A3;">${safeEmail}</a>&gt;</td></tr>
        <tr><td style="font-size:13px;padding:4px 0;"><strong>Ticket ID:</strong> <span style="font-family:monospace;">#${safeRef}</span></td></tr>
        <tr><td style="font-size:13px;padding:4px 0;"><strong>Subject:</strong> ${safeSubject}</td></tr>
      </table>
      <div style="font-size:14px;line-height:1.65;color:#1e293b;padding:14px 16px;border-left:3px solid #0D9488;background:#ffffff;">
        ${safeMsg}
      </div>
      <p style="margin:18px 0 0;font-size:12px;color:#64748b;">
        Hit <strong>Reply</strong> in your email client to respond directly to ${safeEmail}.
      </p>
    `,
  });

  const textBody =
    `New Support Request (#${params.ticketRef})\n\n` +
    `From: ${params.userName} <${params.userEmail}>\n` +
    `Subject: ${params.subject}\n\n` +
    `Message:\n${params.message}\n\n` +
    `Reply directly to respond to the user.`;

  const alertRecipient = getAdminAlertEmail();
  const recipients = Array.from(new Set([alertRecipient, SUPPORT_EMAIL]));

  return sendEmailViaResend({
    to: recipients,
    subject: `[Support #${params.ticketRef}] ${params.subject}`.slice(0, 220),
    bodyText: textBody,
    html,
    overrideFrom: updatesFrom,
    overrideFromName: cfg.updatesFromName || 'MotionFly AI',
    replyTo: params.userEmail,
    attachSignature: false,
    isAutomated: true,
  });
}

// 4b. Forward real inbound emails received at support@motionflyai.com to admin's real Gmail (loop-safe)
export async function sendInboundForwardAlertToAdmin(params: {
  fromEmail: string;
  fromName: string;
  toEmail: string;
  subject: string;
  bodyText: string;
}): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  const fromLower = (params.fromEmail || '').trim().toLowerCase();
  const alertEmail = getAdminAlertEmail().toLowerCase();
  // Prevent infinite forwarding loops
  if (
    !fromLower ||
    fromLower === NO_REPLY_EMAIL ||
    fromLower === SUPPORT_EMAIL ||
    fromLower === alertEmail ||
    fromLower.endsWith('@resend.dev')
  ) {
    return { ok: true, skipped: true };
  }
  const cfg = getEffectiveEmailConfig();
  const updatesFrom = (cfg.updatesFromEmail || NO_REPLY_EMAIL).trim();
  if (!cfg.apiKey || !updatesFrom) {
    return { ok: false, error: 'Resend API key missing.' };
  }
  const safeName = escapeHtml(params.fromName || fromLower);
  const safeFrom = escapeHtml(params.fromEmail);
  const safeTo = escapeHtml(params.toEmail || SUPPORT_EMAIL);
  const safeMsg = escapeHtml(params.bodyText || '').replace(/\r?\n/g, '<br />');

  const html = wrapMotionFlyEmailTemplate({
    badge: 'New Inbound Mail',
    title: params.subject || '(No subject)',
    subtitle: `New email from ${params.fromName || params.fromEmail} (${params.fromEmail})`,
    bodyHtml: `
      <p style="margin:0 0 12px;font-size:13px;color:#4b5563;">
        <strong>From:</strong> ${safeName} &lt;${safeFrom}&gt;<br />
        <strong>To:</strong> ${safeTo}
      </p>
      <div style="font-size:14px;line-height:1.6;color:#111827;padding:12px 14px;border-left:3px solid #3730A3;background:#f9fafb;">
        ${safeMsg}
      </div>
      <p style="margin:14px 0 0;font-size:12.5px;color:#4b5563;">
        Reply directly to this email or open <a href="${DEFAULT_APP_URL}/arman" style="color:#3730A3;">MotionFly AI Admin Mailbox</a>.
      </p>
    `,
  });

  const textBody =
    `New email received at ${params.toEmail || SUPPORT_EMAIL}\n\n` +
    `From: ${params.fromName || fromLower} <${params.fromEmail}>\n` +
    `Subject: ${params.subject || '(No subject)'}\n\n` +
    `${params.bodyText || ''}\n\n` +
    `Open Admin Mailbox: ${DEFAULT_APP_URL}/arman`;

  return sendEmailViaResend({
    to: alertEmail,
    subject: `[Inbox] ${params.subject || '(No subject)'}`.slice(0, 220),
    bodyText: textBody,
    html,
    overrideFrom: updatesFrom,
    overrideFromName: 'MotionFly AI Inbox',
    replyTo: params.fromEmail,
    attachSignature: false,
    isAutomated: true,
  });
}

// 5. Automated Branded Email: Video Ready Notification (with Download / Open App CTA)
export function buildVideoReadyEmailHtml(params: {
  userName: string;
  videoTitle: string;
  durationSec: number;
  format: string;
  modeLabel: string;
  appUrl: string;
  signatureHtml?: string;
}): string {
  const safeName = escapeHtml(params.userName || 'Creator');
  const safeTitle = escapeHtml(params.videoTitle || 'Your MotionFly AI Reel');
  const safeDur = Math.max(1, Number.isFinite(params.durationSec) ? params.durationSec : 15).toFixed(1);
  const safeFormat = escapeHtml((params.format || 'MP4').toUpperCase());
  const safeMode = escapeHtml(params.modeLabel || 'Full HD Reel');
  const baseHref = (sanitizeWebsiteHref(params.appUrl) || DEFAULT_APP_URL).replace(/\/+$/, '');
  const videosHref = `${baseHref}/videos`;

  const bodyHtml = `
    <div style="background:linear-gradient(135deg,#EEF2FF 0%,#F0FDFA 100%);border:1px solid #C7D2FE;border-radius:16px;padding:22px 20px;text-align:center;margin-bottom:22px;">
      <div style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.9px;color:#0F766E;margin-bottom:6px;">
        Render Complete · Zero Watermark
      </div>
      <div style="font-size:21px;font-weight:800;color:#141624;line-height:1.25;">
        ${safeTitle}
      </div>
      <div style="font-size:13px;color:#475569;margin-top:8px;">
        ${safeDur}s · Full HD 1080×1920 (9:16) · ${safeFormat}
      </div>
    </div>

    <p style="margin:0 0 14px;font-size:14.5px;line-height:1.65;color:#1e293b;">
      Hi <strong>${safeName}</strong>,
    </p>
    <p style="margin:0 0 18px;font-size:14px;line-height:1.65;color:#334155;">
      Good things take time — and your <strong>${safeMode}</strong> is now ready! Head back to MotionFly AI to preview and download your watermark-free Full HD video.
    </p>

    <table cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#f8f9fc;border:1px solid #e2e8f0;border-radius:14px;padding:8px 16px;margin-bottom:24px;">
      <tr>
        <td style="padding:8px 0;color:#64748b;font-size:13px;border-bottom:1px solid #f1f5f9;">Video</td>
        <td style="padding:8px 0;color:#141624;font-size:13px;font-weight:700;text-align:right;border-bottom:1px solid #f1f5f9;">${safeTitle}</td>
      </tr>
      <tr>
        <td style="padding:8px 0;color:#64748b;font-size:13px;border-bottom:1px solid #f1f5f9;">Quality</td>
        <td style="padding:8px 0;color:#0D9488;font-size:13px;font-weight:700;text-align:right;border-bottom:1px solid #f1f5f9;">Full HD 1080×1920 · 30 FPS</td>
      </tr>
      <tr>
        <td style="padding:8px 0;color:#64748b;font-size:13px;">Duration &amp; Format</td>
        <td style="padding:8px 0;color:#141624;font-size:13px;font-weight:700;text-align:right;">${safeDur}s · ${safeFormat}</td>
      </tr>
    </table>

    <div style="text-align:center;margin:10px 0 14px;">
      <a href="${escapeHtml(videosHref)}" style="display:inline-block;background:linear-gradient(135deg,#3730A3 0%,#0D9488 100%);color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 34px;border-radius:12px;">
        Download Your Video →
      </a>
    </div>
    <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;text-align:center;">
      Want to create another Reel? <a href="${escapeHtml(baseHref)}" style="color:#3730A3;font-weight:700;text-decoration:none;">Open MotionFly AI Studio</a>
    </p>
  `;

  return wrapMotionFlyEmailTemplate({
    badge: '🎬 Video Ready',
    title: 'Your Video Is Ready!',
    subtitle: 'Tap below to open MotionFly AI and download your Full HD Reel.',
    headerGradient: 'linear-gradient(135deg,#1E1B4B 0%,#3730A3 55%,#0D9488 100%)',
    bodyHtml,
    signatureHtml: params.signatureHtml,
  });
}

export async function sendVideoReadyEmailViaResend(params: {
  to: string;
  userName: string;
  videoTitle: string;
  durationMs: number;
  format?: string;
  isRawVideo?: boolean;
  appUrl?: string;
}): Promise<{ ok: boolean; id?: string; error?: string; notConfigured?: boolean }> {
  const cfg = getEffectiveEmailConfig();
  const updatesFrom = (cfg.updatesFromEmail || NO_REPLY_EMAIL).trim();
  if (!cfg.apiKey || !updatesFrom) {
    return { ok: false, notConfigured: true, error: 'Resend API key is not configured yet.' };
  }

  const appUrl = (sanitizeWebsiteHref(params.appUrl || '') || DEFAULT_APP_URL).replace(/\/+$/, '');
  const durationSec = Math.max(1, (Number(params.durationMs) || 15_000) / 1000);
  const format = (params.format || 'mp4').toUpperCase();
  const modeLabel = params.isRawVideo ? 'Edited Full HD Video' : 'AI Motion Video';
  const sigHtml = cfg.signature.enabled ? buildBrandedSignatureHtml(cfg.signature) : '';
  const safeTitle = (params.videoTitle || 'Your MotionFly AI Reel').trim().slice(0, 100);

  const textBody =
    `Hi ${params.userName || 'Creator'},\n\n` +
    `Good things take time — and your ${modeLabel} "${safeTitle}" is ready!\n` +
    `Duration: ${durationSec.toFixed(1)}s · Full HD 1080×1920 (9:16) · ${format} · No Watermark\n\n` +
    `Open MotionFly AI to download your video:\n${appUrl}/videos\n\n` +
    `Create another Reel: ${appUrl}\n\n` +
    `Need help? Write to ${SUPPORT_EMAIL}`;

  return sendEmailViaResend({
    to: params.to,
    subject: `Your video "${safeTitle.slice(0, 60)}" is ready to download — MotionFly AI`,
    bodyText: textBody,
    html: buildVideoReadyEmailHtml({
      userName: params.userName,
      videoTitle: safeTitle,
      durationSec,
      format,
      modeLabel,
      appUrl,
      signatureHtml: sigHtml,
    }),
    overrideFrom: updatesFrom,
    overrideFromName: cfg.updatesFromName || 'MotionFly AI',
    replyTo: SUPPORT_EMAIL,
    attachSignature: false,
    isAutomated: true,
  });
}

function buildFirstVideoClaimEmailHtml(params: {
  userName: string;
  userEmail: string;
  videoTitle: string;
  modeLabel: string;
  style: string;
  language: string;
  durationSec: number;
  format: string;
  musicEnabled: boolean;
  scriptPreview?: string;
  videoUrl?: string;
  appUrl: string;
}): string {
  const safeName = escapeHtml(params.userName || 'Creator');
  const safeEmail = escapeHtml(params.userEmail || 'Unknown email');
  const safeTitle = escapeHtml(params.videoTitle || 'MotionFly AI Video');
  const safeMode = escapeHtml(params.modeLabel || 'AI Video');
  const safeStyle = escapeHtml(params.style || 'auto');
  const safeLang = escapeHtml(params.language || 'auto');
  const safeFormat = escapeHtml((params.format || 'mp4').toUpperCase());
  const safeDur = params.durationSec.toFixed(1);
  const safeMusic = params.musicEnabled ? 'On' : 'Off';
  const adminHref = `${params.appUrl.replace(/\/+$/, '')}/arman`;
  const hasVideoLink = Boolean(params.videoUrl && /^https:\/\/res\.cloudinary\.com\//i.test(params.videoUrl));
  const safeVideoHref = hasVideoLink ? escapeHtml(params.videoUrl!) : '';
  const safeScript = params.scriptPreview?.trim()
    ? escapeHtml(params.scriptPreview.trim().slice(0, 420))
    : '';

  const videoActionBlock = hasVideoLink
    ? `
      <div style="text-align:center;margin:20px 0 14px;">
        <a href="${safeVideoHref}" target="_blank" rel="noopener noreferrer" style="display:inline-block;background:#3730A3;color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:13px 30px;border-radius:10px;">
          Watch User's First Video →
        </a>
      </div>
      <p style="margin:0 0 16px;font-size:12px;line-height:1.5;color:#64748b;text-align:center;word-break:break-all;">
        Direct link: <a href="${safeVideoHref}" style="color:#3730A3;text-decoration:underline;">${safeVideoHref}</a>
      </p>
    `
    : `
      <div style="margin:18px 0;padding:12px 14px;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;font-size:12.5px;color:#92400e;line-height:1.5;">
        Video preview link was not uploaded (Cloudinary may not be configured or the file exceeded the upload cap). Check Cloudinary env vars in Vercel to receive playable video links for future claims.
      </div>
    `;

  const scriptBlock = safeScript
    ? `
      <div style="margin:16px 0 0;padding:12px 14px;background:#f8f9fc;border:1px solid #e2e8f0;border-radius:10px;">
        <div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.05em;margin-bottom:6px;">Script / Transcript Preview</div>
        <div style="font-size:13px;line-height:1.55;color:#334155;white-space:pre-wrap;">${safeScript}</div>
      </div>
    `
    : '';

  const bodyHtml = `
    <p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#1e293b;">
      <strong>${safeName}</strong> (<a href="mailto:${safeEmail}" style="color:#3730A3;text-decoration:none;">${safeEmail}</a>) just claimed and generated their <strong>first free video</strong> on MotionFly AI.
    </p>

    <table cellpadding="0" cellspacing="0" border="0" width="100%" style="background:#f8f9fc;border:1px solid #e2e8f0;border-radius:12px;padding:8px 14px;margin-bottom:14px;">
      <tr>
        <td style="padding:7px 0;color:#64748b;font-size:13px;border-bottom:1px solid #f1f5f9;">Video Title</td>
        <td style="padding:7px 0;color:#141624;font-size:13px;font-weight:700;text-align:right;border-bottom:1px solid #f1f5f9;">${safeTitle}</td>
      </tr>
      <tr>
        <td style="padding:7px 0;color:#64748b;font-size:13px;border-bottom:1px solid #f1f5f9;">Mode</td>
        <td style="padding:7px 0;color:#3730A3;font-size:13px;font-weight:700;text-align:right;border-bottom:1px solid #f1f5f9;">${safeMode}</td>
      </tr>
      <tr>
        <td style="padding:7px 0;color:#64748b;font-size:13px;border-bottom:1px solid #f1f5f9;">Style / Language</td>
        <td style="padding:7px 0;color:#141624;font-size:13px;font-weight:600;text-align:right;border-bottom:1px solid #f1f5f9;text-transform:capitalize;">${safeStyle} · ${safeLang}</td>
      </tr>
      <tr>
        <td style="padding:7px 0;color:#64748b;font-size:13px;border-bottom:1px solid #f1f5f9;">Duration / Format</td>
        <td style="padding:7px 0;color:#141624;font-size:13px;font-weight:600;text-align:right;border-bottom:1px solid #f1f5f9;">${safeDur}s · ${safeFormat}</td>
      </tr>
      <tr>
        <td style="padding:7px 0;color:#64748b;font-size:13px;">Background Music</td>
        <td style="padding:7px 0;color:#0D9488;font-size:13px;font-weight:700;text-align:right;">${safeMusic}</td>
      </tr>
    </table>

    ${videoActionBlock}
    ${scriptBlock}

    <p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#64748b;text-align:center;">
      <a href="${escapeHtml(adminHref)}" style="color:#3730A3;font-weight:700;text-decoration:none;">Open Admin Panel →</a>
    </p>
  `;

  return wrapMotionFlyEmailTemplate({
    badge: 'First Video Claim',
    title: 'User Claimed Their First Video',
    subtitle: 'Review the output quality below to help improve MotionFly AI.',
    headerGradient: 'linear-gradient(135deg,#1E1B4B 0%,#3730A3 60%,#0D9488 100%)',
    bodyHtml,
    signatureHtml: '',
  });
}

export async function sendFirstVideoClaimAdminAlertViaResend(params: {
  userName: string;
  userEmail: string;
  videoTitle: string;
  modeLabel: string;
  style: string;
  language: string;
  durationMs: number;
  format: string;
  musicEnabled: boolean;
  scriptPreview?: string;
  videoUrl?: string;
  appUrl?: string;
}): Promise<{ ok: boolean; id?: string; error?: string; notConfigured?: boolean }> {
  const cfg = getEffectiveEmailConfig();
  const updatesFrom = (cfg.updatesFromEmail || NO_REPLY_EMAIL).trim();
  const adminRecipient = getAdminAlertEmail();
  if (!cfg.apiKey || !updatesFrom || !adminRecipient) {
    return { ok: false, notConfigured: true, error: 'Resend API key is not configured yet.' };
  }

  const appUrl = (sanitizeWebsiteHref(params.appUrl || '') || DEFAULT_APP_URL).replace(/\/+$/, '');
  const durationSec = Math.max(1, (Number(params.durationMs) || 15_000) / 1000);
  const format = (params.format || 'mp4').toUpperCase();
  const safeTitle = (params.videoTitle || 'MotionFly AI Video').trim().slice(0, 100);
  const safeUserName = (params.userName || params.userEmail || 'Creator').trim().slice(0, 80);

  const textBody =
    `First Video Claimed — MotionFly AI\n\n` +
    `User: ${safeUserName} (${params.userEmail})\n` +
    `Title: ${safeTitle}\n` +
    `Mode: ${params.modeLabel}\n` +
    `Style: ${params.style} · Language: ${params.language}\n` +
    `Duration: ${durationSec.toFixed(1)}s · Format: ${format} · Music: ${params.musicEnabled ? 'On' : 'Off'}\n` +
    (params.videoUrl ? `\nWatch Video:\n${params.videoUrl}\n` : `\n(Video link was not uploaded.)\n`) +
    (params.scriptPreview?.trim() ? `\nScript Preview:\n${params.scriptPreview.trim().slice(0, 420)}\n` : '') +
    `\nAdmin Panel: ${appUrl}/arman`;

  return sendEmailViaResend({
    to: adminRecipient,
    subject: `First Video Claimed: ${safeUserName.slice(0, 40)} — ${safeTitle.slice(0, 50)}`,
    bodyText: textBody,
    html: buildFirstVideoClaimEmailHtml({
      userName: safeUserName,
      userEmail: params.userEmail,
      videoTitle: safeTitle,
      modeLabel: params.modeLabel,
      style: params.style,
      language: params.language,
      durationSec,
      format,
      musicEnabled: params.musicEnabled,
      scriptPreview: params.scriptPreview,
      videoUrl: params.videoUrl,
      appUrl,
    }),
    overrideFrom: updatesFrom,
    overrideFromName: cfg.updatesFromName || 'MotionFly AI',
    replyTo: params.userEmail || SUPPORT_EMAIL,
    attachSignature: false,
    isAutomated: true,
  });
}

function timingSafeHexOrStrEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies Resend / Svix webhook signature headers (`svix-id`, `svix-timestamp`, `svix-signature`).
 */
export function verifyResendWebhookSignature(params: {
  rawBody: string;
  svixId?: string;
  svixTimestamp?: string;
  svixSignature?: string;
  secret: string;
}): boolean {
  const { rawBody, svixId, svixTimestamp, svixSignature, secret } = params;
  const cleanSecretRaw = cleanEnvVal(secret);
  const cleanId = String(svixId || '').trim();
  const cleanTs = String(svixTimestamp || '').trim();
  const cleanSig = String(svixSignature || '').trim();
  if (!cleanSecretRaw || !cleanId || !cleanTs || !cleanSig) return false;

  const tsNum = Number(cleanTs);
  if (!Number.isFinite(tsNum)) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsNum) > 300) return false;

  const cleanSecret = cleanSecretRaw.startsWith('whsec_') ? cleanSecretRaw.slice(6) : cleanSecretRaw;
  let secretBytes: Buffer;
  try {
    secretBytes = Buffer.from(cleanSecret, 'base64');
  } catch {
    return false;
  }

  const signedContent = `${cleanId}.${cleanTs}.${rawBody}`;
  const expectedBase64 = crypto
    .createHmac('sha256', secretBytes)
    .update(signedContent)
    .digest('base64');

  const parts = cleanSig.split(' ').map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    const [, sigValue] = part.split(',');
    if (sigValue && timingSafeHexOrStrEqual(sigValue.trim(), expectedBase64)) {
      return true;
    }
  }
  return false;
}

export function pushInboundEmail(msg: BufferedInboundEmail): void {
  if (inboundBuffer.some((m) => m.resendId && m.resendId === msg.resendId)) return;
  inboundBuffer.unshift(msg);
  if (inboundBuffer.length > MAX_INBOUND_BUFFER) {
    inboundBuffer.length = MAX_INBOUND_BUFFER;
  }
}

export function listBufferedInboundEmails(): BufferedInboundEmail[] {
  return [...inboundBuffer];
}

export function ackBufferedInboundEmails(ids: string[]): void {
  const idSet = new Set(ids);
  for (let i = inboundBuffer.length - 1; i >= 0; i--) {
    if (idSet.has(inboundBuffer[i].id) || idSet.has(inboundBuffer[i].resendId)) {
      inboundBuffer.splice(i, 1);
    }
  }
}

export interface ResendDomainStatus {
  id?: string;
  name: string;
  status: string;
  region?: string;
}

export async function verifyResendDomainsAndKey(overrideApiKey?: string): Promise<{
  ok: boolean;
  httpStatus?: number;
  message: string;
  domains: ResendDomainStatus[];
  fromDomain?: string;
  fromDomainVerified?: boolean;
  updatesDomain?: string;
  updatesDomainVerified?: boolean;
  receivingOk?: boolean;
  receivingMessage?: string;
}> {
  const cfg = getEffectiveEmailConfig();
  const apiKey = cleanEnvVal(overrideApiKey) || cfg.apiKey;
  const fromEmail = (cfg.fromEmail || SUPPORT_EMAIL).trim();
  const updatesEmail = (cfg.updatesFromEmail || NO_REPLY_EMAIL).trim();
  const fromDomain = fromEmail.split('@')[1]?.toLowerCase() || '';
  const updatesDomain = updatesEmail.split('@')[1]?.toLowerCase() || '';

  if (!apiKey) {
    return {
      ok: false,
      message: 'RESEND_API_KEY is missing. Add it in Vercel Environment Variables and redeploy.',
      domains: [],
      fromDomain,
      updatesDomain,
      receivingOk: false,
      receivingMessage: 'Missing RESEND_API_KEY.',
    };
  }

  try {
    const [res, rxRes] = await Promise.all([
      fetch('https://api.resend.com/domains', {
        headers: { Authorization: `Bearer ${apiKey}` },
      }),
      fetch('https://api.resend.com/emails/receiving?limit=5', {
        headers: { Authorization: `Bearer ${apiKey}` },
      }),
    ]);

    const payload = (await res.json().catch(() => ({}))) as {
      data?: Array<{ id?: string; name?: string; status?: string; region?: string }>;
      message?: string;
      name?: string;
    };
    const rxPayload = (await rxRes.json().catch(() => ({}))) as {
      data?: unknown[];
      message?: string;
      name?: string;
    };

    const receivingOk = rxRes.ok;
    const receivingCount = Array.isArray(rxPayload.data) ? rxPayload.data.length : 0;
    const receivingMessage = rxRes.ok
      ? receivingCount > 0
        ? `Inbound Receiving API OK (${receivingCount} recent email${receivingCount === 1 ? '' : 's'} found in Resend).`
        : 'Inbound Receiving API OK (0 emails received yet — ensure MX record for inbound mail points to Resend in your domain DNS).'
      : rxPayload.name === 'restricted_api_key' || /restricted/i.test(rxPayload.message || '')
      ? 'Inbound FAILED: API key is "Sending access" only! Create a "Full access" API key in Resend and update RESEND_API_KEY in Vercel.'
      : `Inbound check failed (HTTP ${rxRes.status}): ${rxPayload.message || 'Check Resend Receiving settings.'}`;

    if (!res.ok) {
      return {
        ok: false,
        httpStatus: res.status,
        message:
          payload.name === 'restricted_api_key' || /restricted/i.test(payload.message || '')
            ? 'API key is restricted to "Sending access" only. It can send mail, but cannot verify domain status or sync Inbox. Create a "Full access" key in Resend → API Keys and update RESEND_API_KEY in Vercel.'
            : payload.message || `Resend returned HTTP ${res.status} when checking API key.`,
        domains: [],
        fromDomain,
        updatesDomain,
        receivingOk,
        receivingMessage,
      };
    }

    const domains: ResendDomainStatus[] = (payload.data || []).map((d) => ({
      id: d.id,
      name: String(d.name || '').toLowerCase(),
      status: String(d.status || 'unknown'),
      region: d.region,
    }));

    const isVerified = (targetDomain: string) =>
      Boolean(
        targetDomain &&
          domains.some((d) => d.name === targetDomain && d.status.toLowerCase() === 'verified')
      );

    const fromDomainVerified = isVerified(fromDomain);
    const updatesDomainVerified = isVerified(updatesDomain);

    let message = 'Resend API key is valid!';
    if (domains.length === 0) {
      message = 'API key works, but NO sending domain is added in Resend → Domains yet. Add & verify motionflyai.com.';
    } else if (!fromDomainVerified || !updatesDomainVerified) {
      const missing = [
        !fromDomainVerified ? fromDomain : '',
        !updatesDomainVerified && updatesDomain !== fromDomain ? updatesDomain : '',
      ]
        .filter(Boolean)
        .join(', ');
      message = `API key works, but domain "${missing}" is NOT verified yet in Resend → Domains.`;
    } else if (!receivingOk) {
      message = `Outbound OK ("${fromDomain}" verified), but Inbound Receiving needs attention.`;
    } else {
      message = `Outbound & Inbound API OK! "${fromDomain}" is verified.`;
    }

    return {
      ok: Boolean(fromDomainVerified && updatesDomainVerified && receivingOk),
      httpStatus: res.status,
      message,
      domains,
      fromDomain,
      fromDomainVerified,
      updatesDomain,
      updatesDomainVerified,
      receivingOk,
      receivingMessage,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Network error connecting to Resend API.',
      domains: [],
      fromDomain,
      updatesDomain,
      receivingOk: false,
    };
  }
}

function htmlToPlainText(raw: string): string {
  return raw
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalizeResendFrom(raw: unknown): string {
  if (!raw) return 'unknown@sender';
  if (typeof raw === 'string') return raw;
  if (typeof raw === 'object' && raw !== null) {
    const obj = raw as { email?: string; name?: string };
    if (obj.email) {
      return `${obj.name || ''} <${obj.email}>`.trim();
    }
  }
  return String(raw);
}

async function fetchJsonWithRetry(
  url: string,
  apiKey: string,
  maxAttempts = 3
): Promise<Response> {
  let lastRes: Response | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    lastRes = res;
    if ((res.status === 429 || res.status >= 500) && attempt < maxAttempts) {
      const retryAfter = Number(res.headers.get('retry-after') || '');
      const waitMs =
        Number.isFinite(retryAfter) && retryAfter > 0
          ? Math.min(2000, retryAfter * 1000)
          : 550 * attempt;
      await sleepMs(waitMs);
      continue;
    }
    return res;
  }
  return lastRes!;
}

export async function fetchResendReceivedEmails(
  overrideApiKey?: string,
  limit = 25,
  skipIds?: Set<string>
): Promise<{ ok: boolean; messages: BufferedInboundEmail[]; hasMore?: boolean; error?: string }> {
  const cfg = getEffectiveEmailConfig();
  const apiKey = cleanEnvVal(overrideApiKey) || cfg.apiKey;
  if (!apiKey) {
    return { ok: false, messages: [], error: 'RESEND_API_KEY is missing in Vercel Environment Variables.' };
  }

  try {
    const listRes = await fetchJsonWithRetry(
      `https://api.resend.com/emails/receiving?limit=${Math.min(50, Math.max(1, limit))}`,
      apiKey,
      3
    );
    const listData = (await listRes.json().catch(() => ({}))) as {
      data?: Array<{
        id?: string;
        from?: string | { email?: string; name?: string };
        to?: string[] | string;
        subject?: string;
        created_at?: string;
        text?: string;
        html?: string;
      }>;
      message?: string;
      name?: string;
    };

    if (!listRes.ok) {
      const msg =
        listData.name === 'restricted_api_key' || /restricted/i.test(listData.message || '')
          ? 'Your RESEND_API_KEY is "Sending access" only! Replace it with a "Full access" API key from Resend → API Keys to receive/sync emails.'
          : listData.message || `Resend receiving API returned HTTP ${listRes.status}.`;
      return {
        ok: false,
        messages: [],
        error: msg,
      };
    }

    const rawItems = Array.isArray(listData.data) ? listData.data : [];
    const results: BufferedInboundEmail[] = [];
    let detailFetchesDone = 0;
    let hasMore = false;
    const MAX_DETAIL_FETCHES = 6;

    for (const item of rawItems.slice(0, 25)) {
      const emailId = String(item.id || '').trim();
      if (!emailId) continue;

      // Skip already-saved emails completely so Sync finishes in <1s without hitting Resend's 2 req/sec limit
      if (skipIds?.has(emailId)) {
        continue;
      }

      let bodyText =
        String(item.text || '').trim() ||
        (item.html ? htmlToPlainText(String(item.html)) : '');
      let fromRaw = normalizeResendFrom(item.from);
      let toRaw = Array.isArray(item.to) ? String(item.to[0] || '') : String(item.to || '');
      let subject = String(item.subject || '(No subject)');

      const cached = receivedDetailCache.get(emailId);
      if (!bodyText && cached) {
        bodyText = cached.bodyText;
        if (cached.fromRaw) fromRaw = cached.fromRaw;
        if (cached.toRaw) toRaw = cached.toRaw;
        if (cached.subject) subject = cached.subject;
      } else if (!bodyText) {
        if (detailFetchesDone >= MAX_DETAIL_FETCHES) {
          hasMore = true;
          continue;
        }
        if (detailFetchesDone > 0) {
          // Respect Resend 2 req/sec limit so every new email resolves on the VERY 1st click
          await sleepMs(550);
        }
        detailFetchesDone++;
        try {
          const detailRes = await fetchJsonWithRetry(
            `https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`,
            apiKey,
            3
          );
          if (detailRes.ok) {
            const detail = (await detailRes.json().catch(() => ({}))) as {
              text?: string;
              html?: string;
              from?: string | { email?: string; name?: string };
              to?: string[] | string;
              subject?: string;
            };
            bodyText =
              String(detail.text || '').trim() ||
              (detail.html ? htmlToPlainText(String(detail.html)) : '');
            if (detail.from) fromRaw = normalizeResendFrom(detail.from);
            if (detail.to) toRaw = Array.isArray(detail.to) ? String(detail.to[0] || '') : String(detail.to);
            if (detail.subject) subject = String(detail.subject);
            if (bodyText) {
              receivedDetailCache.set(emailId, { bodyText, fromRaw, toRaw, subject });
              if (receivedDetailCache.size > MAX_DETAIL_CACHE) {
                const oldestKey = receivedDetailCache.keys().next().value;
                if (oldestKey) receivedDetailCache.delete(oldestKey);
              }
            }
          }
        } catch {
          // Keep metadata even if body fetch failed
        }
      }

      const nameMatch = fromRaw.match(/^(.*?)<([^>]+)>/);
      const fromName = nameMatch ? nameMatch[1].trim().replace(/^"|"$/g, '') : fromRaw.split('@')[0];
      const fromEmail = nameMatch ? nameMatch[2].trim() : fromRaw.trim();

      results.push({
        id: `rx_${emailId}`,
        resendId: emailId.slice(0, 120),
        fromEmail: fromEmail.slice(0, 160),
        fromName: fromName.slice(0, 120),
        toEmail: (toRaw || cfg.fromEmail || SUPPORT_EMAIL).slice(0, 160),
        subject: subject.slice(0, 220),
        bodyText: (bodyText || '(No text body)').slice(0, 20_000),
        receivedAtIso: item.created_at || new Date().toISOString(),
      });
    }

    return { ok: true, messages: results, hasMore };
  } catch (err) {
    return {
      ok: false,
      messages: [],
      error: err instanceof Error ? err.message : 'Network error reading Resend received emails.',
    };
  }
}
