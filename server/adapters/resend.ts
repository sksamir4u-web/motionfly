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

export function buildTrialCongratsEmailHtml(params: {
  userName: string;
  creditsAdded: number;
  newBalance: number;
  appUrl: string;
  signatureHtml?: string;
}): string {
  const safeName = escapeHtml(params.userName || 'Creator');
  const safeCredits = Math.max(1, Math.round(params.creditsAdded));
  const safeBalance = Math.max(safeCredits, Math.round(params.newBalance));
  const safeHref = sanitizeWebsiteHref(params.appUrl) || 'https://motionfly-ten.vercel.app';
  const creditWord = safeCredits === 1 ? 'Credit' : 'Credits';

  return `
    <div style="margin:0;padding:24px 12px;background:#f4f5fb;font-family:Arial,Helvetica,sans-serif;color:#141624;">
      <table cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:580px;margin:0 auto;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 12px 32px rgba(20,22,36,0.08);">
        <tr>
          <td style="background:linear-gradient(135deg,#3730A3 0%,#0D9488 100%);padding:34px 28px;text-align:center;color:#ffffff;">
            <div style="display:inline-block;padding:6px 14px;border-radius:999px;background:rgba(255,255,255,0.18);font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;margin-bottom:14px;">
              🎉 Bonus Credit Unlocked
            </div>
            <h1 style="margin:0;font-size:26px;line-height:1.2;font-weight:800;color:#ffffff;">
              Congratulations, ${safeName}!
            </h1>
            <p style="margin:10px 0 0;font-size:14px;line-height:1.5;color:rgba(255,255,255,0.92);">
              Your bonus trial credit request has been approved by our team.
            </p>
          </td>
        </tr>
        <tr>
          <td style="padding:28px;">
            <div style="background:#F0FDFA;border:1px solid #99F6E4;border-radius:16px;padding:20px;text-align:center;margin-bottom:22px;">
              <div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.8px;color:#0F766E;margin-bottom:4px;">
                Added to Your Account
              </div>
              <div style="font-size:34px;font-weight:800;color:#3730A3;line-height:1.15;">
                +${safeCredits} Full HD Video ${creditWord}
              </div>
              <div style="font-size:13px;color:#475569;margin-top:6px;">
                Current Balance: <strong style="color:#0f172a;">${safeBalance} video credit${safeBalance === 1 ? '' : 's'}</strong> · No Watermark
              </div>
            </div>

            <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#334155;">
              We're excited to see what you create next! Use your bonus credit on any MotionFly AI studio feature:
            </p>

            <table cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:0 0 24px;">
              <tr>
                <td style="padding:6px 0;font-size:13.5px;color:#141624;">✅ <strong>Text to Video</strong> — AI voiceover + synced 3D scenes &amp; captions</td>
              </tr>
              <tr>
                <td style="padding:6px 0;font-size:13.5px;color:#141624;">✅ <strong>Voice to Video</strong> — Upload audio or record live voiceover (up to 40s)</td>
              </tr>
              <tr>
                <td style="padding:6px 0;font-size:13.5px;color:#141624;">✅ <strong>AI Raw Video Edit</strong> — Full HD 1080×1920 9:16 Reel polish</td>
              </tr>
            </table>

            <div style="text-align:center;margin:8px 0 6px;">
              <a href="${escapeHtml(safeHref)}" style="display:inline-block;background:#3730A3;color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 32px;border-radius:12px;">
                Create Your Video Now →
              </a>
            </div>

            <p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#64748b;text-align:center;">
              Export in Full HD 1080×1920 · 30 FPS · Free Download · Zero Watermark
            </p>

            ${params.signatureHtml || ''}
          </td>
        </tr>
        <tr>
          <td style="background:#f8f9fc;padding:14px 24px;text-align:center;font-size:11px;color:#737890;border-top:1px solid #e2e8f0;">
            Sent by MotionFly AI · Powered by OpenAI
          </td>
        </tr>
      </table>
    </div>
  `.trim();
}

export async function sendTrialCreditCongratsEmailViaResend(params: {
  to: string;
  userName: string;
  creditsAdded: number;
  newBalance: number;
  appUrl?: string;
}): Promise<{ ok: boolean; id?: string; error?: string; notConfigured?: boolean }> {
  const cfg = getEffectiveEmailConfig();
  const apiKey = cfg.apiKey.trim();
  const fromEmail = cfg.fromEmail.trim();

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

  const appUrl = params.appUrl || 'https://motionfly-ten.vercel.app';
  const safeCredits = Math.max(1, Math.round(params.creditsAdded));
  const safeBalance = Math.max(safeCredits, Math.round(params.newBalance));
  const creditWord = safeCredits === 1 ? 'Credit' : 'Credits';
  const sigHtml = cfg.signature.enabled ? buildBrandedSignatureHtml(cfg.signature) : '';

  const textBody =
    `🎉 Congratulations, ${params.userName || 'Creator'}!\n\n` +
    `Your request for a bonus trial video has been approved!\n` +
    `+${safeCredits} Full HD Video ${creditWord} added to your MotionFly AI account.\n` +
    `Current balance: ${safeBalance} video credit${safeBalance === 1 ? '' : 's'} (40s · Full HD 1080×1920 · No Watermark).\n\n` +
    `Create your next Reel right now:\n${appUrl}\n\n` +
    `Thanks & regards,\n${cfg.signature.businessName || 'MotionFly AI'}`;

  const payload: Record<string, unknown> = {
    from: fromHeader,
    to: [params.to.trim()],
    subject: `🎉 Congratulations! +${safeCredits} Bonus Video ${creditWord} Added — MotionFly AI`,
    text: textBody,
    html: buildTrialCongratsEmailHtml({
      userName: params.userName,
      creditsAdded: safeCredits,
      newBalance: safeBalance,
      appUrl,
      signatureHtml: sigHtml,
    }),
  };
  if (cfg.replyTo && cfg.replyTo.includes('@')) {
    payload.reply_to = cfg.replyTo.trim();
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
    const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string };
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
