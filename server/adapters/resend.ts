import crypto from 'node:crypto';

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
  email: 'motionflyai@gmail.com',
  website: 'https://motionfly-ten.vercel.app',
  address: '',
};

let runtimeConfig: RuntimeEmailConfig = {
  apiKey: '',
  webhookSecret: '',
  fromName: 'MotionFly AI Support',
  fromEmail: '',
  replyTo: 'motionflyai@gmail.com',
  inboundEnabled: false,
  outboundEnabled: false,
  signature: { ...DEFAULT_SIGNATURE },
};

const inboundBuffer: BufferedInboundEmail[] = [];
const MAX_INBOUND_BUFFER = 100;

export function setRuntimeEmailConfig(partial: Partial<RuntimeEmailConfig>): RuntimeEmailConfig {
  runtimeConfig = {
    ...runtimeConfig,
    ...partial,
    apiKey: partial.apiKey !== undefined ? partial.apiKey.trim() : runtimeConfig.apiKey,
    webhookSecret:
      partial.webhookSecret !== undefined ? partial.webhookSecret.trim() : runtimeConfig.webhookSecret,
    fromName: partial.fromName !== undefined ? partial.fromName.trim().slice(0, 80) : runtimeConfig.fromName,
    fromEmail: partial.fromEmail !== undefined ? partial.fromEmail.trim().slice(0, 120) : runtimeConfig.fromEmail,
    replyTo: partial.replyTo !== undefined ? partial.replyTo.trim().slice(0, 120) : runtimeConfig.replyTo,
    signature: partial.signature ? { ...runtimeConfig.signature, ...partial.signature } : runtimeConfig.signature,
  };
  return getEffectiveEmailConfig();
}

export function getEffectiveEmailConfig(): RuntimeEmailConfig {
  const apiKey = runtimeConfig.apiKey || String(process.env.RESEND_API_KEY || '').trim();
  const webhookSecret =
    runtimeConfig.webhookSecret || String(process.env.RESEND_WEBHOOK_SECRET || '').trim();
  const fromEmail =
    runtimeConfig.fromEmail || String(process.env.RESEND_FROM_EMAIL || '').trim();
  return {
    ...runtimeConfig,
    apiKey,
    webhookSecret,
    fromEmail,
    signature: { ...runtimeConfig.signature },
  };
}

export function getPublicEmailStatus() {
  const cfg = getEffectiveEmailConfig();
  return {
    configured: Boolean(cfg.apiKey && cfg.fromEmail),
    apiKeyConfigured: Boolean(cfg.apiKey),
    webhookSecretConfigured: Boolean(cfg.webhookSecret),
    fromName: cfg.fromName,
    fromEmail: cfg.fromEmail,
    replyTo: cfg.replyTo,
    inboundEnabled: cfg.inboundEnabled,
    outboundEnabled: cfg.outboundEnabled,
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

function sanitizeSafeLogoUrl(raw: string | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (trimmed.length > 220_000) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[a-zA-Z0-9+/=]+$/i.test(trimmed)) return trimmed;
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
  const logoSrc = sanitizeSafeLogoUrl(sig.logoUrl);
  const name = escapeHtml(sig.businessName || 'MotionFly AI');
  const tagline = escapeHtml(sig.tagline || '');
  const phone = escapeHtml(sig.phone || '');
  const email = escapeHtml(sig.email || '');
  const websiteLabel = escapeHtml(sig.website.replace(/^https?:\/\//i, '') || '');
  const websiteHref = sanitizeWebsiteHref(sig.website || '');
  const address = escapeHtml(sig.address || '');

  const lines: string[] = [];
  if (phone) lines.push(`<div style="margin:2px 0;color:#334155;font-size:13px;">📞 ${phone}</div>`);
  if (email) {
    lines.push(
      `<div style="margin:2px 0;color:#334155;font-size:13px;">✉️ <a href="mailto:${email}" style="color:#334155;text-decoration:none;">${email}</a></div>`
    );
  }
  if (websiteLabel && websiteHref) {
    lines.push(
      `<div style="margin:2px 0;color:#334155;font-size:13px;">🌐 <a href="${escapeHtml(websiteHref)}" style="color:${accent};text-decoration:none;">${websiteLabel}</a></div>`
    );
  }
  if (address) {
    lines.push(`<div style="margin:3px 0 0;color:#475569;font-size:12px;line-height:1.45;">📍 ${address}</div>`);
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

  // Default: Side-by-Side (matches branded reference card)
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

export function buildEmailHtml(bodyText: string, signatureHtml?: string): string {
  const safeBody = escapeHtml(bodyText).replace(/\r?\n/g, '<br />');
  return `
    <div style="font-family:Arial,Helvetica,sans-serif;color:#0f172a;font-size:14px;line-height:1.6;max-width:600px;">
      <div>${safeBody}</div>
      ${signatureHtml || ''}
    </div>
  `.trim();
}

export async function sendEmailViaResend(params: {
  to: string;
  subject: string;
  bodyText: string;
  replyTo?: string;
  attachSignature?: boolean;
  overrideApiKey?: string;
  overrideFrom?: string;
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

  const fromHeader = fromEmail.includes('<')
    ? fromEmail
    : `${cfg.fromName || 'MotionFly AI Support'} <${fromEmail}>`;

  const sig = params.overrideSignature || cfg.signature;
  const sigHtml =
    params.attachSignature === false
      ? ''
      : params.attachSignature === true || sig.enabled
      ? buildBrandedSignatureHtml(sig)
      : '';

  const payload: Record<string, unknown> = {
    from: fromHeader,
    to: [params.to.trim()],
    subject: params.subject.trim().slice(0, 220),
    text: params.bodyText,
    html: buildEmailHtml(params.bodyText, sigHtml),
  };
  const replyTo = (params.replyTo || cfg.replyTo || '').trim();
  if (replyTo && replyTo.includes('@')) {
    payload.reply_to = replyTo;
  }

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
    if (!res.ok) {
      return {
        ok: false,
        error: data.message || `Resend returned HTTP ${res.status}.`,
      };
    }
    return { ok: true, id: data.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error calling Resend API.',
    };
  }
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
  if (!secret || !svixId || !svixTimestamp || !svixSignature) return false;

  const tsNum = Number(svixTimestamp);
  if (!Number.isFinite(tsNum)) return false;
  const nowSec = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSec - tsNum) > 300) return false; // 5-minute replay tolerance

  const cleanSecret = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  let secretBytes: Buffer;
  try {
    secretBytes = Buffer.from(cleanSecret, 'base64');
  } catch {
    return false;
  }

  const signedContent = `${svixId}.${svixTimestamp}.${rawBody}`;
  const expectedBase64 = crypto
    .createHmac('sha256', secretBytes)
    .update(signedContent)
    .digest('base64');

  const parts = svixSignature.split(' ').map((p) => p.trim()).filter(Boolean);
  for (const part of parts) {
    const [, sigValue] = part.split(',');
    if (sigValue && timingSafeHexOrStrEqual(sigValue, expectedBase64)) {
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
