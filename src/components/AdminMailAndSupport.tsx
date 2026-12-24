import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  FileText,
  HelpCircle,
  ImagePlus,
  Inbox,
  LifeBuoy,
  Mail,
  MessageSquare,
  PenLine,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase.ts';
import { useFirebase } from '../lib/firebaseContext.tsx';
import {
  DEFAULT_EMAIL_SETTINGS,
  DEFAULT_FAQS,
  formatTimestamp,
  type EmailRecord,
  type EmailSettingsPublic,
  type FaqItem,
  type SignatureLayout,
  type SupportTicket,
  type TicketMessage,
} from '../lib/defaults.ts';
import { ORIGINAL_LOGO_SRC } from './MotionMark.tsx';

const SIGNATURE_COLORS = ['#0F172A', '#059669', '#2563EB', '#B45309', '#475569'];
const EMAIL_DRAFTS_KEY = 'mf_admin_email_drafts_v1';
const DELETED_RESEND_IDS_KEY = 'mf_deleted_email_resend_ids_v1';
export const DELETED_EMAIL_TOMBSTONE = '__mf_deleted__';

export function isDeletedEmail(item: EmailRecord): boolean {
  return item.errorMessage === DELETED_EMAIL_TOMBSTONE;
}

function readDeletedResendIds(): string[] {
  try {
    const raw = localStorage.getItem(DELETED_RESEND_IDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
  } catch {
    return [];
  }
}

function addDeletedResendId(resendId?: string): void {
  if (!resendId || !resendId.trim()) return;
  try {
    const existing = readDeletedResendIds();
    const next = Array.from(new Set([resendId.trim(), ...existing])).slice(0, 300);
    localStorage.setItem(DELETED_RESEND_IDS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

interface EmailDraft {
  id: string;
  to: string;
  subject: string;
  bodyText: string;
  attachSig: boolean;
  updatedAt: number;
}

function readLocalDrafts(): EmailDraft[] {
  try {
    const raw = localStorage.getItem(EMAIL_DRAFTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((d): d is EmailDraft => Boolean(d && typeof d === 'object' && typeof (d as EmailDraft).id === 'string'))
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  } catch {
    return [];
  }
}

function writeLocalDrafts(items: EmailDraft[]): void {
  try {
    localStorage.setItem(EMAIL_DRAFTS_KEY, JSON.stringify(items.slice(0, 50)));
  } catch {
    // Ignore storage quota errors
  }
}

function formatDraftTime(ms: number): string {
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function toMillis(ts: { toMillis?: () => number } | null | undefined): number {
  return ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

async function compressLogoFileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read logo image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxW = 280;
        const maxH = 120;
        const scale = Math.min(1, maxW / img.width, maxH / img.height);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const out = canvas.toDataURL('image/png', 0.9);
        if (out.length > 200_000) {
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        } else {
          resolve(out);
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function BrandedSignaturePreview({
  settings,
  logoPreviewSrc,
}: {
  settings: Omit<EmailSettingsPublic, 'updatedAt'>;
  logoPreviewSrc: string;
}) {
  const accent = /^#[0-9a-fA-F]{6}$/.test(settings.signatureColor) ? settings.signatureColor : '#0D9488';
  const websiteLabel = settings.signatureWebsite.replace(/^https?:\/\//i, '');

  const contactLines = (
    <div className="space-y-1 text-[13px] text-[#334155]">
      {settings.signaturePhone && <p>📞 {settings.signaturePhone}</p>}
      {settings.signatureEmail && <p>✉️ {settings.signatureEmail}</p>}
      {websiteLabel && (
        <p style={{ color: accent }} className="font-medium">
          🌐 {websiteLabel}
        </p>
      )}
      {settings.signatureAddress && (
        <p className="text-xs text-[#475569] leading-relaxed">📍 {settings.signatureAddress}</p>
      )}
    </div>
  );

  return (
    <div className="space-y-3 font-sans">
      <p className="text-[13px] italic text-[#64748B] border-b border-[#141624]/8 pb-2">
        Thanks &amp; regards,
      </p>

      {settings.signatureLayout === 'minimal' && (
        <div className="space-y-1">
          <p className="text-base font-bold" style={{ color: accent }}>
            {settings.signatureBusinessName || 'MotionFly AI'}
          </p>
          {settings.signatureTagline && (
            <p className="text-xs text-[#64748B] pb-1">{settings.signatureTagline}</p>
          )}
          {contactLines}
        </div>
      )}

      {settings.signatureLayout === 'stacked' && (
        <div className="space-y-3">
          {logoPreviewSrc && (
            <div className="inline-block rounded-xl border border-[#141624]/10 bg-white p-2.5 shadow-sm">
              <img
                src={logoPreviewSrc}
                alt={settings.signatureBusinessName || 'Logo'}
                className="max-h-12 max-w-[160px] object-contain"
              />
            </div>
          )}
          <div className="pl-3.5 space-y-1" style={{ borderLeft: `3px solid ${accent}` }}>
            <p className="text-base font-bold" style={{ color: accent }}>
              {settings.signatureBusinessName || 'MotionFly AI'}
            </p>
            {settings.signatureTagline && (
              <p className="text-xs text-[#64748B] pb-0.5">{settings.signatureTagline}</p>
            )}
            {contactLines}
          </div>
        </div>
      )}

      {settings.signatureLayout === 'side-by-side' && (
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-4">
          {logoPreviewSrc && (
            <div className="rounded-xl border border-[#141624]/10 bg-white px-3.5 py-2.5 shadow-sm shrink-0">
              <img
                src={logoPreviewSrc}
                alt={settings.signatureBusinessName || 'Logo'}
                className="max-h-12 max-w-[128px] object-contain"
              />
            </div>
          )}
          <div className="pl-3.5 space-y-1 min-w-0" style={{ borderLeft: `3px solid ${accent}` }}>
            <p className="text-base font-bold leading-snug" style={{ color: accent }}>
              {settings.signatureBusinessName || 'MotionFly AI'}
            </p>
            {settings.signatureTagline && (
              <p className="text-xs text-[#64748B] pb-0.5">{settings.signatureTagline}</p>
            )}
            {contactLines}
          </div>
        </div>
      )}
    </div>
  );
}

interface AdminMailboxTabProps {
  pinToken: string | null;
  flash: (kind: 'ok' | 'err', text: string) => void;
  emails?: EmailRecord[];
  emailsLoaded?: boolean;
  tickets?: SupportTicket[];
}

export function AdminMailboxTab({
  pinToken,
  flash,
  emails: liftedEmails,
  emailsLoaded: liftedEmailsLoaded,
  tickets: liftedTickets,
}: AdminMailboxTabProps) {
  const { isAdmin, getIdToken } = useFirebase();
  const [view, setView] = useState<'inbox' | 'sent' | 'drafts' | 'compose' | 'settings'>('inbox');
  const [localEmails, setLocalEmails] = useState<EmailRecord[]>([]);
  const [localEmailsLoaded, setLocalEmailsLoaded] = useState(false);
  const emails = liftedEmails ?? localEmails;
  const emailsLoaded = liftedEmailsLoaded ?? localEmailsLoaded;
  const emailsRef = useRef<EmailRecord[]>(emails);
  useEffect(() => {
    emailsRef.current = emails;
  }, [emails]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [syncingInbound, setSyncingInbound] = useState(false);

  // Local Gmail-style Drafts state (auto-saved, survives refresh, zero extra Firestore rules/writes)
  const [drafts, setDrafts] = useState<EmailDraft[]>(() => readLocalDrafts());
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [draftStatus, setDraftStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const draftTimerRef = useRef<number | null>(null);

  // Compose & reply state
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [attachSig, setAttachSig] = useState(true);
  const [sendingMail, setSendingMail] = useState(false);
  const [replyBody, setReplyBody] = useState('');

  // Resend settings & signature state
  const [settings, setSettings] = useState<Omit<EmailSettingsPublic, 'updatedAt'>>({
    ...DEFAULT_EMAIL_SETTINGS,
  });
  const [resendApiKey, setResendApiKey] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [showWhSecret, setShowWhSecret] = useState(false);
  const [webhookUrl, setWebhookUrl] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [testToEmail, setTestToEmail] = useState('support@motionflyai.com');
  const [sendingTest, setSendingTest] = useState(false);
  const [serverKeyStatus, setServerKeyStatus] = useState<{
    apiKeySource?: 'env' | 'runtime' | 'missing';
    webhookSecretSource?: 'env' | 'runtime' | 'missing';
    isServerless?: boolean;
  }>({});
  const [verifyingResend, setVerifyingResend] = useState(false);
  const [verifyReport, setVerifyReport] = useState<{
    ok: boolean;
    message: string;
    domains?: Array<{ name: string; status: string }>;
    receivingOk?: boolean;
    receivingMessage?: string;
  } | null>(null);
  const [inboxDiag, setInboxDiag] = useState<{ ok: boolean; text: string } | null>(null);
  const inboxAutoSyncedRef = useRef(false);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  const authHeaders = async (): Promise<HeadersInit> => {
    const idToken = isAdmin ? await getIdToken(false) : null;
    const token = idToken || pinToken;
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  };

  useEffect(() => {
    if (liftedEmails !== undefined || !isAdmin) return;
    const unsub = onSnapshot(
      query(collection(db, 'emails'), limit(200)),
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as EmailRecord);
        rows.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
        setLocalEmails(rows);
        setLocalEmailsLoaded(true);
      },
      (err) => {
        console.error('Emails snapshot error:', err);
        setLocalEmailsLoaded(true);
      }
    );
    return () => unsub();
  }, [isAdmin, liftedEmails]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const headers = await authHeaders();
        const statusRes = await fetch('/api/admin/email/status', {
          credentials: 'same-origin',
          headers,
        });
        const statusData = (await statusRes.json().catch(() => ({}))) as {
          webhookUrl?: string;
          apiKeySource?: 'env' | 'runtime' | 'missing';
          webhookSecretSource?: 'env' | 'runtime' | 'missing';
          isServerless?: boolean;
        };
        if (active) {
          if (statusData.webhookUrl) setWebhookUrl(statusData.webhookUrl);
          setServerKeyStatus({
            apiKeySource: statusData.apiKeySource,
            webhookSecretSource: statusData.webhookSecretSource,
            isServerless: statusData.isServerless,
          });
        }
      } catch {
        // Fallback webhook URL from window origin
      }

      if (!isAdmin) return;
      try {
        const [pubSnap, secSnap] = await Promise.all([
          getDoc(doc(db, 'settings', 'emailPublic')).catch(() => null),
          getDoc(doc(db, 'adminSecrets', 'email')).catch(() => null),
        ]);
        if (!active) return;
        let loadedSettings: Omit<EmailSettingsPublic, 'updatedAt'> = { ...DEFAULT_EMAIL_SETTINGS };
        let loadedKey = '';
        let loadedWh = '';
        if (pubSnap?.exists()) {
          const d = pubSnap.data() as Partial<EmailSettingsPublic>;
          loadedSettings = {
            ...DEFAULT_EMAIL_SETTINGS,
            ...d,
            signatureLayout:
              d.signatureLayout === 'stacked' || d.signatureLayout === 'minimal' ? d.signatureLayout : 'side-by-side',
          };
          setSettings(loadedSettings);
          setAttachSig(loadedSettings.signatureEnabled);
        }
        if (secSnap?.exists()) {
          const s = secSnap.data() as { resendApiKey?: string; resendWebhookSecret?: string };
          loadedKey = String(s.resendApiKey || '');
          loadedWh = String(s.resendWebhookSecret || '');
          setResendApiKey(loadedKey);
          setWebhookSecret(loadedWh);
        }

        // Hydrate server runtime cache so outbound replies & webhooks work immediately
        const headers = await authHeaders();
        await fetch('/api/admin/email/config', {
          method: 'POST',
          credentials: 'same-origin',
          headers,
          body: JSON.stringify({
            ...(loadedKey.trim() ? { apiKey: loadedKey.trim() } : {}),
            ...(loadedWh.trim() ? { webhookSecret: loadedWh.trim() } : {}),
            fromName: loadedSettings.fromName,
            fromEmail: loadedSettings.fromEmail,
            updatesFromName: loadedSettings.updatesFromName,
            updatesFromEmail: loadedSettings.updatesFromEmail,
            replyTo: loadedSettings.replyTo,
            inboundEnabled: loadedSettings.inboundEnabled,
            outboundEnabled: loadedSettings.outboundEnabled,
            signature: {
              enabled: loadedSettings.signatureEnabled,
              layout: loadedSettings.signatureLayout,
              color: loadedSettings.signatureColor,
              logoUrl: loadedSettings.signatureLogoUrl || '',
              businessName: loadedSettings.signatureBusinessName,
              tagline: loadedSettings.signatureTagline,
              phone: loadedSettings.signaturePhone,
              email: loadedSettings.signatureEmail,
              website: loadedSettings.signatureWebsite,
              address: loadedSettings.signatureAddress,
            },
          }),
        }).catch(() => {});
      } catch {
        // Ignore initial load error gracefully
      }
    })();
    return () => {
      active = false;
    };
  }, [isAdmin]);

  const computedWebhookUrl =
    webhookUrl ||
    (typeof window !== 'undefined' ? `${window.location.origin}/api/webhooks/resend` : '/api/webhooks/resend');

  const syncInboundEmails = async (opts?: { silentIfEmpty?: boolean; pass?: number }) => {
    const silent = Boolean(opts?.silentIfEmpty);
    const pass = opts?.pass ?? 1;
    setSyncingInbound(true);
    try {
      const headers = await authHeaders();
      const deletedLocal = readDeletedResendIds();
      const knownIdSet = new Set<string>(deletedLocal);
      for (const e of emailsRef.current) {
        if (e.resendId) knownIdSet.add(e.resendId);
      }
      const knownIds = Array.from(knownIdSet);
      const res = await fetch('/api/admin/email/inbound/sync', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          apiKey: resendApiKey.trim() || undefined,
          knownIds: knownIds.slice(0, 300),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        hasMore?: boolean;
        message?: string;
        receivingError?: string;
        messages?: Array<{
          id: string;
          resendId: string;
          fromEmail: string;
          fromName: string;
          toEmail: string;
          subject: string;
          bodyText: string;
        }>;
      };
      if (!res.ok) {
        const errMsg = data.message || `Could not sync incoming emails (HTTP ${res.status}).`;
        setInboxDiag({ ok: false, text: errMsg });
        flash('err', errMsg);
        return;
      }
      if (data.receivingError) {
        setInboxDiag({ ok: false, text: data.receivingError });
      }
      const items = data.messages || [];
      if (!items.length) {
        if (data.receivingError) {
          flash('err', `Resend Inbox check: ${data.receivingError}`);
        } else {
          setInboxDiag({
            ok: true,
            text: 'Resend Receiving API connected — no new inbound emails waiting.',
          });
          if (!silent) {
            flash('ok', 'Inbox is up to date — no new received emails waiting.');
          }
        }
        return;
      }
      if (!isAdmin) {
        const msg = 'Sign in as motionflyai@gmail.com in sidebar to save incoming emails to Inbox.';
        setInboxDiag({ ok: false, text: msg });
        flash('err', msg);
        return;
      }

      const existingResendIds = new Set<string>(deletedLocal);
      for (const e of emailsRef.current) {
        if (e.resendId) existingResendIds.add(e.resendId);
      }
      const newItems = items.filter((m) => !m.resendId || !existingResendIds.has(m.resendId));
      if (!newItems.length) {
        if (!data.receivingError) {
          setInboxDiag({
            ok: true,
            text: 'Resend Receiving API connected — Inbox is up to date.',
          });
        }
        if (!silent) {
          flash('ok', 'Inbox is up to date — no new mail.');
        }
        return;
      }

      const batch = writeBatch(db);
      const ackIds: string[] = [];
      for (const m of newItems) {
        const emailId = `in_${m.resendId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || Date.now()}`;
        batch.set(doc(db, 'emails', emailId), {
          id: emailId,
          direction: 'inbound',
          folder: 'inbox',
          fromEmail: m.fromEmail.slice(0, 160),
          fromName: (m.fromName || m.fromEmail).slice(0, 120),
          toEmail: m.toEmail.slice(0, 160),
          subject: (m.subject || '(No subject)').slice(0, 220),
          bodyText: (m.bodyText || '').slice(0, 20000),
          resendId: m.resendId.slice(0, 120),
          read: false,
          status: 'received',
          createdAt: serverTimestamp(),
        });
        ackIds.push(m.id);
      }
      await batch.commit();
      // Update ref immediately so chained passes never re-fetch the same IDs
      emailsRef.current = [
        ...emailsRef.current,
        ...newItems.map((m) => ({
          id: `in_${m.resendId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)}`,
          direction: 'inbound' as const,
          folder: 'inbox' as const,
          fromEmail: m.fromEmail,
          fromName: m.fromName,
          toEmail: m.toEmail,
          subject: m.subject,
          bodyText: m.bodyText,
          resendId: m.resendId,
          read: false,
          status: 'received' as const,
          createdAt: null,
        })),
      ];
      await fetch('/api/admin/email/inbound/ack', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({ ids: ackIds }),
      }).catch(() => {});
      const okMsg = `Synced ${newItems.length} new email${newItems.length === 1 ? '' : 's'} into Inbox.`;
      setInboxDiag({ ok: true, text: okMsg });
      flash('ok', okMsg);

      // Automatically fetch remaining batch if >6 brand-new emails arrived at once (max 3 passes)
      if (data.hasMore && pass < 3) {
        await syncInboundEmails({ silentIfEmpty: true, pass: pass + 1 });
      }
    } catch {
      const msg = 'Failed to sync incoming emails. Check server connection and try again.';
      setInboxDiag({ ok: false, text: msg });
      flash('err', msg);
    } finally {
      if (pass === 1) {
        setSyncingInbound(false);
      }
    }
  };

  // Auto-sync Inbox once AFTER Firestore emails snapshot finishes loading (prevents stale closure / duplicate fetches)
  useEffect(() => {
    if (view !== 'inbox') return;
    if (!isAdmin && !pinToken) return;
    if (isAdmin && !emailsLoaded) return;
    if (inboxAutoSyncedRef.current) return;
    inboxAutoSyncedRef.current = true;
    void syncInboundEmails({ silentIfEmpty: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, isAdmin, pinToken, emailsLoaded]);

  const handleVerifyResend = async () => {
    setVerifyingResend(true);
    setVerifyReport(null);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/admin/email/verify', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({ apiKey: resendApiKey.trim() || undefined }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        message?: string;
        domains?: Array<{ name: string; status: string }>;
        receivingOk?: boolean;
        receivingMessage?: string;
        apiKeySource?: 'env' | 'runtime' | 'missing';
        webhookSecretSource?: 'env' | 'runtime' | 'missing';
        isServerless?: boolean;
      };
      setServerKeyStatus({
        apiKeySource: data.apiKeySource,
        webhookSecretSource: data.webhookSecretSource,
        isServerless: data.isServerless,
      });
      setVerifyReport({
        ok: Boolean(res.ok && data.ok),
        message: data.message || `Server returned HTTP ${res.status}.`,
        domains: data.domains,
        receivingOk: data.receivingOk,
        receivingMessage: data.receivingMessage,
      });
      if (data.receivingMessage) {
        setInboxDiag({ ok: Boolean(data.receivingOk), text: data.receivingMessage });
      }
    } catch {
      setVerifyReport({ ok: false, message: 'Network error while verifying Resend connection.' });
    } finally {
      setVerifyingResend(false);
    }
  };

  const handleSaveSettings = async (override?: Partial<Omit<EmailSettingsPublic, 'updatedAt'>>) => {
    const baseMerged = { ...settings, ...(override || {}) };
    const autoOutbound =
      override?.outboundEnabled === undefined && resendApiKey.trim().length > 0
        ? true
        : baseMerged.outboundEnabled;
    const merged = {
      ...baseMerged,
      fromEmail: (baseMerged.fromEmail || 'support@motionflyai.com').trim(),
      updatesFromName: (baseMerged.updatesFromName || 'MotionFly AI').trim(),
      updatesFromEmail: (baseMerged.updatesFromEmail || 'no-reply@motionflyai.com').trim(),
      replyTo: (baseMerged.replyTo || 'support@motionflyai.com').trim(),
      outboundEnabled: autoOutbound,
    };
    setSavingSettings(true);
    try {
      const headers = await authHeaders();
      const apiRes = await fetch('/api/admin/email/config', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          ...(resendApiKey.trim() ? { apiKey: resendApiKey.trim() } : {}),
          ...(webhookSecret.trim() ? { webhookSecret: webhookSecret.trim() } : {}),
          fromName: merged.fromName.trim(),
          fromEmail: merged.fromEmail.trim(),
          updatesFromName: merged.updatesFromName.trim(),
          updatesFromEmail: merged.updatesFromEmail.trim(),
          replyTo: merged.replyTo.trim(),
          inboundEnabled: merged.inboundEnabled,
          outboundEnabled: merged.outboundEnabled,
          signature: {
            enabled: merged.signatureEnabled,
            layout: merged.signatureLayout,
            color: merged.signatureColor,
            logoUrl: merged.signatureLogoUrl || '',
            businessName: merged.signatureBusinessName,
            tagline: merged.signatureTagline,
            phone: merged.signaturePhone,
            email: merged.signatureEmail,
            website: merged.signatureWebsite,
            address: merged.signatureAddress,
          },
        }),
      });
      const apiData = (await apiRes.json().catch(() => ({}))) as {
        webhookUrl?: string;
        message?: string;
        apiKeySource?: 'env' | 'runtime' | 'missing';
        webhookSecretSource?: 'env' | 'runtime' | 'missing';
        isServerless?: boolean;
      };
      if (apiData.webhookUrl) setWebhookUrl(apiData.webhookUrl);
      setServerKeyStatus({
        apiKeySource: apiData.apiKeySource,
        webhookSecretSource: apiData.webhookSecretSource,
        isServerless: apiData.isServerless,
      });
      if (!apiRes.ok) {
        flash('err', apiData.message || `Server rejected email config (HTTP ${apiRes.status}).`);
        return;
      }

      if (isAdmin) {
        const batch = writeBatch(db);
        const pubPayload: Record<string, unknown> = {
          fromName: merged.fromName.trim().slice(0, 80),
          fromEmail: merged.fromEmail.trim().slice(0, 120),
          updatesFromName: merged.updatesFromName.trim().slice(0, 80),
          updatesFromEmail: merged.updatesFromEmail.trim().slice(0, 120),
          replyTo: merged.replyTo.trim().slice(0, 120),
          inboundEnabled: Boolean(merged.inboundEnabled),
          outboundEnabled: Boolean(merged.outboundEnabled),
          signatureEnabled: Boolean(merged.signatureEnabled),
          signatureLayout: merged.signatureLayout,
          signatureColor: merged.signatureColor.slice(0, 16),
          signatureBusinessName: merged.signatureBusinessName.slice(0, 100),
          signatureTagline: merged.signatureTagline.slice(0, 120),
          signaturePhone: merged.signaturePhone.slice(0, 40),
          signatureEmail: merged.signatureEmail.slice(0, 120),
          signatureWebsite: merged.signatureWebsite.slice(0, 120),
          signatureAddress: merged.signatureAddress.slice(0, 260),
          updatedAt: serverTimestamp(),
        };
        if (merged.signatureLogoUrl) {
          pubPayload.signatureLogoUrl = merged.signatureLogoUrl;
        }
        batch.set(doc(db, 'settings', 'emailPublic'), pubPayload);
        if (resendApiKey.trim() || webhookSecret.trim()) {
          batch.set(doc(db, 'adminSecrets', 'email'), {
            resendApiKey: resendApiKey.trim().slice(0, 200),
            resendWebhookSecret: webhookSecret.trim().slice(0, 200),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }

      setSettings(merged);
      flash(
        'ok',
        resendApiKey.trim()
          ? 'Email settings saved — all branded email templates & automations are now active!'
          : 'Email settings & branded signature saved!'
      );
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not save email settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSendEmail = async (params: {
    to: string;
    subject: string;
    bodyText: string;
    attachSignature: boolean;
    ticketId?: string;
    clearCompose?: boolean;
  }) => {
    setSendingMail(true);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/admin/email/send', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          to: params.to.trim(),
          subject: params.subject.trim(),
          bodyText: params.bodyText.trim(),
          attachSignature: params.attachSignature,
          replyTo: settings.replyTo || undefined,
          overrideApiKey: resendApiKey.trim() || undefined,
          overrideFrom: settings.fromEmail.trim() || undefined,
          overrideFromName: settings.fromName.trim() || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; id?: string; message?: string };

      const emailId = makeId('out');
      if (isAdmin) {
        const rec: Record<string, unknown> = {
          id: emailId,
          direction: 'outbound',
          folder: 'sent',
          fromEmail: (settings.fromEmail || 'support@motionflyai.com').slice(0, 160),
          fromName: (settings.fromName || 'MotionFly AI Support').slice(0, 120),
          toEmail: params.to.trim().slice(0, 160),
          subject: params.subject.trim().slice(0, 220),
          bodyText: params.bodyText.trim().slice(0, 20000),
          read: true,
          status: res.ok && data.ok ? 'sent' : 'failed',
          createdAt: serverTimestamp(),
        };
        if (data.id) rec.resendId = data.id.slice(0, 120);
        if (params.ticketId) rec.ticketId = params.ticketId.slice(0, 128);
        if (!res.ok && data.message) rec.errorMessage = data.message.slice(0, 400);
        await setDoc(doc(db, 'emails', emailId), rec);
      }

      if (!res.ok || !data.ok) {
        flash('err', data.message || 'Could not send email via Resend. Check Email Settings.');
        return;
      }

      // If recipient matches an existing user support ticket, notify the user immediately in-app + push + chime
      let notifiedInApp = false;
      if (isAdmin && liftedTickets && liftedTickets.length > 0) {
        const targetLower = params.to.trim().toLowerCase();
        const matchTicket = params.ticketId
          ? liftedTickets.find((t) => t.id === params.ticketId)
          : liftedTickets.find((t) => (t.userEmail || '').trim().toLowerCase() === targetLower);
        if (matchTicket) {
          const tMsgId = makeId('tmsg');
          const tBatch = writeBatch(db);
          tBatch.set(doc(db, 'supportTickets', matchTicket.id, 'messages', tMsgId), {
            id: tMsgId,
            ticketId: matchTicket.id,
            senderRole: 'admin',
            senderEmail: (settings.fromEmail || 'support@motionflyai.com').slice(0, 120),
            senderName: (settings.fromName || 'MotionFly AI Support').slice(0, 100),
            body: params.bodyText.trim().slice(0, 4000),
            emailed: true,
            createdAt: serverTimestamp(),
          });
          tBatch.update(doc(db, 'supportTickets', matchTicket.id), {
            status: 'replied',
            lastMessagePreview: params.bodyText.trim().slice(0, 220),
            lastSender: 'admin',
            unreadForAdmin: false,
            unreadForUser: true,
            updatedAt: serverTimestamp(),
          });
          await tBatch.commit().then(() => { notifiedInApp = true; }).catch(() => {});
        }
      }

      flash(
        'ok',
        notifiedInApp
          ? `Email sent to ${params.to} and user notified in-app!`
          : `Email sent to ${params.to}!`
      );
      if (params.clearCompose) {
        if (activeDraftId) {
          setDrafts((prev) => {
            const next = prev.filter((d) => d.id !== activeDraftId);
            writeLocalDrafts(next);
            return next;
          });
          setActiveDraftId(null);
        }
        setDraftStatus('idle');
        setComposeTo('');
        setComposeSubject('');
        setComposeBody('');
        setView('sent');
        setSelectedId(emailId);
      } else {
        setReplyBody('');
      }
    } catch {
      flash('err', 'Network error while sending email.');
    } finally {
      setSendingMail(false);
    }
  };

  const persistCurrentDraft = (explicit?: boolean) => {
    const hasContent =
      composeTo.trim().length > 0 ||
      composeSubject.trim().length > 0 ||
      composeBody.trim().length > 0;
    if (!hasContent) {
      if (explicit) flash('err', 'Type a recipient, subject, or message before saving a draft.');
      return;
    }
    const id = activeDraftId || makeId('drf');
    const record: EmailDraft = {
      id,
      to: composeTo.trim().slice(0, 160),
      subject: composeSubject.trim().slice(0, 220),
      bodyText: composeBody.slice(0, 20000),
      attachSig,
      updatedAt: Date.now(),
    };
    setDrafts((prev) => {
      const next = [record, ...prev.filter((d) => d.id !== id)].sort((a, b) => b.updatedAt - a.updatedAt);
      writeLocalDrafts(next);
      return next;
    });
    if (!activeDraftId) setActiveDraftId(id);
    setDraftStatus('saved');
    if (explicit) flash('ok', 'Draft saved.');
  };

  const deleteDraft = (id: string) => {
    setDrafts((prev) => {
      const next = prev.filter((d) => d.id !== id);
      writeLocalDrafts(next);
      return next;
    });
    if (activeDraftId === id) {
      setActiveDraftId(null);
      setComposeTo('');
      setComposeSubject('');
      setComposeBody('');
      setDraftStatus('idle');
    }
  };

  const openDraftInCompose = (draft: EmailDraft) => {
    setActiveDraftId(draft.id);
    setComposeTo(draft.to);
    setComposeSubject(draft.subject);
    setComposeBody(draft.bodyText);
    setAttachSig(draft.attachSig);
    setDraftStatus('saved');
    setView('compose');
  };

  const startFreshCompose = () => {
    // Save existing non-empty compose as draft automatically before starting a fresh one
    if (
      view === 'compose' &&
      (composeTo.trim() || composeSubject.trim() || composeBody.trim())
    ) {
      persistCurrentDraft(false);
    }
    setActiveDraftId(null);
    setComposeTo('');
    setComposeSubject('');
    setComposeBody('');
    setDraftStatus('idle');
    setSelectedId(null);
    setView('compose');
  };

  // Auto-save draft while composing (debounced 650ms)
  useEffect(() => {
    if (view !== 'compose') return;
    const hasContent =
      composeTo.trim().length > 0 ||
      composeSubject.trim().length > 0 ||
      composeBody.trim().length > 0;
    if (!hasContent) {
      setDraftStatus('idle');
      return;
    }
    setDraftStatus('saving');
    if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current);
    draftTimerRef.current = window.setTimeout(() => {
      persistCurrentDraft(false);
    }, 650);
    return () => {
      if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, composeTo, composeSubject, composeBody, attachSig]);

  const handleSendTest = async () => {
    if (!testToEmail.includes('@')) {
      flash('err', 'Enter a valid test recipient email.');
      return;
    }
    setSendingTest(true);
    try {
      await handleSaveSettings();
      await handleSendEmail({
        to: testToEmail.trim(),
        subject: 'MotionFly AI — Resend Test Email',
        bodyText: 'Your Resend outbound email integration and branded signature are working properly!',
        attachSignature: settings.signatureEnabled,
      });
    } finally {
      setSendingTest(false);
    }
  };

  const folderEmails = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return emails.filter((e) => {
      if (isDeletedEmail(e)) return false;
      if (view === 'inbox' && e.folder !== 'inbox') return false;
      if (view === 'sent' && e.folder !== 'sent') return false;
      if (!q) return true;
      return (
        e.subject.toLowerCase().includes(q) ||
        e.fromEmail.toLowerCase().includes(q) ||
        e.toEmail.toLowerCase().includes(q) ||
        e.bodyText.toLowerCase().includes(q)
      );
    });
  }, [emails, view, searchTerm]);

  const unreadInbox = emails.filter((e) => !isDeletedEmail(e) && e.folder === 'inbox' && !e.read).length;
  const sentCount = emails.filter((e) => !isDeletedEmail(e) && e.folder === 'sent').length;
  const filteredDrafts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return drafts;
    return drafts.filter(
      (d) =>
        d.to.toLowerCase().includes(q) ||
        d.subject.toLowerCase().includes(q) ||
        d.bodyText.toLowerCase().includes(q)
    );
  }, [drafts, searchTerm]);

  const selectedEmail = emails.find((e) => e.id === selectedId && !isDeletedEmail(e)) || null;

  const handleDeleteEmail = async (target: EmailRecord) => {
    if (selectedId === target.id) setSelectedId(null);
    if (!isAdmin) return;

    const ackIds = [target.id];
    if (target.resendId) {
      addDeletedResendId(target.resendId);
      ackIds.push(target.resendId);
    }

    try {
      if (target.direction === 'inbound' && target.resendId) {
        // Keep a tiny content-wiped tombstone doc in Firestore so Resend Sync never re-imports this message on any device
        emailsRef.current = emailsRef.current.map((e) =>
          e.id === target.id
            ? { ...e, subject: '(Deleted)', bodyText: '', fromName: '', read: true, errorMessage: DELETED_EMAIL_TOMBSTONE }
            : e
        );
        await updateDoc(doc(db, 'emails', target.id), {
          subject: '(Deleted)',
          bodyText: '',
          fromName: '',
          read: true,
          errorMessage: DELETED_EMAIL_TOMBSTONE,
        });
        const headers = await authHeaders();
        await fetch('/api/admin/email/inbound/ack', {
          method: 'POST',
          credentials: 'same-origin',
          headers,
          body: JSON.stringify({ ids: ackIds }),
        }).catch(() => {});
      } else {
        await deleteDoc(doc(db, 'emails', target.id));
      }
      flash('ok', 'Email deleted permanently.');
    } catch {
      flash('err', 'Could not delete email. Please try again.');
    }
  };

  const openEmail = (item: EmailRecord) => {
    setSelectedId(item.id);
    if (!item.read && isAdmin) {
      void updateDoc(doc(db, 'emails', item.id), { read: true }).catch(() => {});
    }
  };

  const switchFolder = (next: 'inbox' | 'sent' | 'drafts' | 'settings') => {
    setView(next);
    setSelectedId(null);
  };

  const effectiveLogoPreview = settings.signatureLogoUrl || ORIGINAL_LOGO_SRC;

  const navButtons: Array<{
    id: 'inbox' | 'drafts' | 'sent' | 'settings';
    label: string;
    shortLabel: string;
    icon: typeof Inbox;
    count?: number;
    highlight?: boolean;
  }> = [
    { id: 'inbox', label: 'Inbox', shortLabel: 'Inbox', icon: Inbox, count: unreadInbox, highlight: unreadInbox > 0 },
    { id: 'drafts', label: 'Drafts', shortLabel: 'Drafts', icon: FileText, count: drafts.length },
    { id: 'sent', label: 'Sent', shortLabel: 'Sent', icon: Send, count: sentCount },
    { id: 'settings', label: 'Email Settings', shortLabel: 'Settings', icon: Settings2 },
  ];

  return (
    <div className="w-full max-w-full min-w-0 overflow-x-clip space-y-3">
      {/* Mobile / Tablet Compact Gmail Toolbar (< lg) */}
      <div className="lg:hidden bg-white rounded-2xl border border-[#141624]/10 p-2.5 space-y-2.5 min-w-0">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={startFreshCompose}
            className="min-h-[36px] px-3 rounded-xl bg-[#3730A3] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <PenLine className="h-3.5 w-3.5" />
            Compose
          </button>
          {navButtons.map((btn) => {
            const Icon = btn.icon;
            const active = view === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => switchFolder(btn.id)}
                className={`min-h-[36px] px-2.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
                  active
                    ? btn.id === 'settings'
                      ? 'bg-[#0D9488] text-white'
                      : 'bg-[#141624] text-white'
                    : 'text-[#4E5369] bg-[#F8F9FC]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{btn.shortLabel}</span>
                {typeof btn.count === 'number' && btn.count > 0 && (
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full leading-none tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : btn.highlight
                        ? 'bg-[#3730A3] text-white'
                        : 'bg-[#141624]/8 text-[#4E5369]'
                    }`}
                  >
                    {btn.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {(view === 'inbox' || view === 'sent' || view === 'drafts') && !selectedEmail && (
          <div className="flex items-center gap-2 min-w-0">
            <div className="relative flex-1 min-w-0">
              <Search className="h-3.5 w-3.5 text-[#737890] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder={`Search ${view}…`}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full min-w-0 min-h-[38px] pl-8 pr-3 rounded-xl border border-[#141624]/12 bg-[#F8F9FC] text-base sm:text-xs"
              />
            </div>
            {view !== 'drafts' && (
              <button
                type="button"
                disabled={syncingInbound}
                onClick={() => void syncInboundEmails()}
                aria-label="Sync emails"
                className="min-h-[38px] px-3 rounded-xl border border-[#141624]/12 bg-white text-xs font-semibold text-[#141624] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingInbound ? 'animate-spin' : ''}`} />
                Sync
              </button>
            )}
          </div>
        )}
      </div>

      {/* Gmail-Style Main Shell: Desktop 3-Pane / Mobile Full-Screen Master-Detail */}
      <div className="flex flex-col lg:flex-row gap-3.5 min-w-0 max-w-full lg:min-h-[580px]">
        {/* Desktop Left Folder Rail (lg+) */}
        <aside className="hidden lg:flex lg:flex-col w-[200px] shrink-0 bg-white rounded-2xl border border-[#141624]/10 p-3 gap-1.5">
          <button
            type="button"
            onClick={startFreshCompose}
            className="w-full min-h-[44px] px-4 rounded-2xl bg-[#3730A3] hover:bg-[#312E81] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-[0_6px_16px_rgba(55,48,163,0.22)] cursor-pointer mb-1.5"
          >
            <PenLine className="h-4 w-4" />
            Compose
          </button>
          {navButtons.map((btn) => {
            const Icon = btn.icon;
            const active = view === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => switchFolder(btn.id)}
                className={`w-full min-h-[40px] px-3 rounded-xl text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                  active
                    ? btn.id === 'settings'
                      ? 'bg-[#0D9488] text-white'
                      : 'bg-[#EEF2FF] text-[#3730A3] font-bold'
                    : 'text-[#4E5369] hover:bg-[#F8F9FC] hover:text-[#141624]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0 truncate">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{btn.label}</span>
                </span>
                {typeof btn.count === 'number' && btn.count > 0 && (
                  <span
                    className={`text-[11px] font-bold tabular-nums shrink-0 ${
                      active
                        ? btn.id === 'settings'
                          ? 'text-white'
                          : 'text-[#3730A3]'
                        : btn.highlight
                        ? 'text-[#3730A3]'
                        : 'text-[#737890]'
                    }`}
                  >
                    {btn.count}
                  </span>
                )}
              </button>
            );
          })}
        </aside>

        {/* Inbox / Sent View */}
        {(view === 'inbox' || view === 'sent') && (
          <div className="flex-1 min-w-0 max-w-full grid grid-cols-1 lg:grid-cols-12 gap-3.5">
            {/* Message List Pane (hidden on mobile when an email is open) */}
            <div
              className={`${
                selectedEmail ? 'hidden lg:flex' : 'flex'
              } lg:col-span-5 min-w-0 bg-white rounded-2xl border border-[#141624]/10 overflow-hidden flex-col`}
            >
              <div className="px-3.5 py-2.5 border-b border-[#141624]/8 flex items-center justify-between gap-2 min-w-0">
                <span className="text-xs font-bold uppercase tracking-wider text-[#737890] shrink-0">
                  {view === 'inbox' ? 'Inbox' : 'Sent Mail'}
                </span>
                <div className="hidden lg:flex items-center gap-1.5 flex-1 justify-end min-w-0">
                  <div className="relative flex-1 max-w-[180px] min-w-0">
                    <Search className="h-3.5 w-3.5 text-[#737890] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Search…"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      className="w-full min-w-0 min-h-[32px] pl-7 pr-2 rounded-lg border border-[#141624]/12 bg-[#F8F9FC] text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={syncingInbound}
                    onClick={() => void syncInboundEmails()}
                    title="Sync incoming emails"
                    className="min-h-[32px] px-2.5 rounded-lg border border-[#141624]/12 bg-white hover:bg-[#F8F9FC] text-xs font-semibold text-[#141624] inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${syncingInbound ? 'animate-spin' : ''}`} />
                    Sync
                  </button>
                </div>
              </div>

              {view === 'inbox' && inboxDiag && (
                <div
                  className={`px-3.5 py-2 border-b text-xs leading-relaxed flex items-start gap-2 min-w-0 ${
                    inboxDiag.ok
                      ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
                      : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                  }`}
                >
                  {inboxDiag.ok ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  )}
                  <span className="min-w-0 break-words [overflow-wrap:anywhere]">{inboxDiag.text}</span>
                </div>
              )}

              <div className="divide-y divide-[#141624]/6 overflow-y-auto lg:max-h-[540px] flex-1 min-w-0">
                {folderEmails.length === 0 ? (
                  <div className="p-8 sm:p-10 text-center space-y-2">
                    <Mail className="h-7 w-7 text-[#737890] mx-auto" />
                    <p className="text-sm font-semibold text-[#141624]">
                      {view === 'inbox' ? 'No emails in Inbox' : 'No sent emails yet'}
                    </p>
                    <p className="text-xs text-[#737890] leading-relaxed">
                      {view === 'inbox'
                        ? 'Go to Email Settings → Check Key & Domain to verify Full Access API key and MX receiving.'
                        : 'Tap Compose to send your first email via Resend.'}
                    </p>
                  </div>
                ) : (
                  folderEmails.map((m) => {
                    const active = selectedId === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => openEmail(m)}
                        className={`w-full min-w-0 text-left px-3.5 py-3 hover:bg-[#F8F9FC] transition-colors cursor-pointer space-y-0.5 ${
                          active ? 'bg-[#EEF2FF]/75 border-l-3 border-l-[#3730A3]' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <span
                            className={`text-xs truncate min-w-0 ${
                              !m.read ? 'font-extrabold text-[#141624]' : 'font-semibold text-[#4E5369]'
                            }`}
                          >
                            {view === 'inbox' ? m.fromName || m.fromEmail : `To: ${m.toEmail}`}
                          </span>
                          <span className="flex items-center gap-1.5 shrink-0">
                            {view === 'sent' && m.status === 'failed' && (
                              <span className="text-[10px] font-bold uppercase tracking-wide text-[#B91C1C]">
                                Failed
                              </span>
                            )}
                            <span className="text-[11px] text-[#737890] whitespace-nowrap">
                              {formatTimestamp(m.createdAt)}
                            </span>
                          </span>
                        </div>
                        <p
                          className={`text-xs truncate min-w-0 ${
                            !m.read ? 'font-bold text-[#141624]' : 'font-medium text-[#141624]'
                          }`}
                        >
                          {m.subject}
                        </p>
                        <p className="text-[11px] text-[#737890] truncate min-w-0">{m.bodyText}</p>
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Email Detail Pane (full-screen on mobile when selected, split right on desktop) */}
            <div
              className={`${
                selectedEmail ? 'flex' : 'hidden lg:flex'
              } lg:col-span-7 min-w-0 max-w-full bg-white rounded-2xl border border-[#141624]/10 p-3.5 sm:p-5 flex-col overflow-hidden`}
            >
              {!selectedEmail ? (
                <div className="flex-1 flex flex-col items-center justify-center text-center py-14 text-sm text-[#737890]">
                  <Mail className="h-8 w-8 mb-2 opacity-50" />
                  Select an email from the list to read or reply.
                </div>
              ) : (
                <div className="flex flex-col h-full space-y-3.5 min-w-0 max-w-full">
                  <div className="flex items-start justify-between gap-2 border-b border-[#141624]/8 pb-3 min-w-0">
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <button
                        type="button"
                        onClick={() => setSelectedId(null)}
                        className="lg:hidden inline-flex items-center gap-1.5 text-xs font-bold text-[#3730A3] hover:text-[#312E81] mb-1 cursor-pointer"
                      >
                        <ArrowLeft className="h-4 w-4" />
                        Back to {view === 'inbox' ? 'Inbox' : 'Sent'}
                      </button>
                      <h3 className="font-display text-base sm:text-lg font-extrabold text-[#141624] break-words [overflow-wrap:anywhere] leading-snug">
                        {selectedEmail.subject}
                      </h3>
                      <div className="text-xs text-[#4E5369] space-y-0.5 min-w-0">
                        <p className="break-all [overflow-wrap:anywhere]">
                          <span className="font-semibold text-[#141624]">From:</span> {selectedEmail.fromEmail}
                        </p>
                        <p className="break-all [overflow-wrap:anywhere]">
                          <span className="font-semibold text-[#141624]">To:</span> {selectedEmail.toEmail}
                        </p>
                      </div>
                      {selectedEmail.status === 'failed' && selectedEmail.errorMessage && (
                        <p className="text-xs text-[#B91C1C] break-words [overflow-wrap:anywhere]">
                          Delivery failed: {selectedEmail.errorMessage}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void handleDeleteEmail(selectedEmail);
                      }}
                      aria-label="Delete email"
                      title="Delete email"
                      className="h-9 w-9 rounded-lg flex items-center justify-center text-[#737890] hover:text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer shrink-0"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex-1 min-w-0 whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-sm text-[#141624] leading-relaxed overflow-y-auto lg:max-h-[300px] pr-1">
                    {selectedEmail.bodyText}
                  </div>

                  {/* Inline Reply box */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!replyBody.trim()) return;
                      const target =
                        selectedEmail.direction === 'inbound' ? selectedEmail.fromEmail : selectedEmail.toEmail;
                      const subj = selectedEmail.subject.startsWith('Re:')
                        ? selectedEmail.subject
                        : `Re: ${selectedEmail.subject}`;
                      void handleSendEmail({
                        to: target,
                        subject: subj,
                        bodyText: replyBody,
                        attachSignature: attachSig,
                      });
                    }}
                    className="border-t border-[#141624]/8 pt-3 space-y-2.5 min-w-0"
                  >
                    <textarea
                      rows={3}
                      placeholder={`Reply to ${
                        selectedEmail.direction === 'inbound' ? selectedEmail.fromEmail : selectedEmail.toEmail
                      }…`}
                      value={replyBody}
                      onChange={(e) => setReplyBody(e.target.value)}
                      className="w-full min-w-0 rounded-xl border border-[#141624]/14 bg-[#F8F9FC] p-3 text-base sm:text-sm resize-y"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="inline-flex items-center gap-2 text-xs text-[#4E5369] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={attachSig}
                          onChange={(e) => setAttachSig(e.target.checked)}
                          className="accent-[#0D9488]"
                        />
                        Attach signature
                      </label>
                      <button
                        type="submit"
                        disabled={sendingMail || !replyBody.trim()}
                        className="w-full sm:w-auto min-h-[40px] px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Send className="h-3.5 w-3.5" />
                        {sendingMail ? 'Sending…' : 'Send Reply'}
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Drafts Folder View */}
        {view === 'drafts' && (
          <div className="flex-1 min-w-0 max-w-full bg-white rounded-2xl border border-[#141624]/10 overflow-hidden flex flex-col">
            <div className="px-4 py-3 border-b border-[#141624]/8 flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#737890]">
                Drafts ({filteredDrafts.length})
              </span>
              <span className="text-[11px] text-[#737890]">Auto-saved on this device</span>
            </div>
            <div className="divide-y divide-[#141624]/6 flex-1 min-w-0">
              {filteredDrafts.length === 0 ? (
                <div className="p-10 text-center space-y-2">
                  <FileText className="h-7 w-7 text-[#737890] mx-auto" />
                  <p className="text-sm font-semibold text-[#141624]">No saved drafts</p>
                  <p className="text-xs text-[#737890]">
                    Start typing in Compose and your message is saved automatically as a draft.
                  </p>
                </div>
              ) : (
                filteredDrafts.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-start justify-between gap-2 px-4 py-3.5 hover:bg-[#F8F9FC] transition-colors min-w-0"
                  >
                    <button
                      type="button"
                      onClick={() => openDraftInCompose(d)}
                      className="flex-1 min-w-0 text-left space-y-0.5 cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="text-xs font-bold text-[#DC2626] shrink-0">Draft</span>
                        <span className="text-[11px] text-[#737890] whitespace-nowrap">
                          {formatDraftTime(d.updatedAt)}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-[#141624] truncate">
                        {d.subject || '(No subject)'}
                      </p>
                      <p className="text-[11px] text-[#4E5369] truncate">
                        To: {d.to || '(No recipient)'}
                      </p>
                      {d.bodyText && (
                        <p className="text-[11px] text-[#737890] truncate">{d.bodyText}</p>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteDraft(d.id)}
                      aria-label="Delete draft"
                      title="Delete draft"
                      className="h-8 w-8 rounded-lg flex items-center justify-center text-[#737890] hover:text-[#DC2626] hover:bg-[#FEF2F2] shrink-0 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Compose Mail View (full-width Gmail composer, zero overflow on mobile) */}
        {view === 'compose' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!composeTo.includes('@') || !composeSubject.trim() || !composeBody.trim()) return;
              void handleSendEmail({
                to: composeTo,
                subject: composeSubject,
                bodyText: composeBody,
                attachSignature: attachSig,
                clearCompose: true,
              });
            }}
            className="flex-1 min-w-0 max-w-full bg-white rounded-2xl border border-[#141624]/10 p-4 sm:p-6 space-y-3.5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#141624]/8 pb-3">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="font-display text-base sm:text-lg font-extrabold text-[#141624]">
                  {activeDraftId ? 'Edit Draft' : 'New Message'}
                </h2>
                {draftStatus === 'saving' && (
                  <span className="text-[11px] font-medium text-[#737890]">Saving draft…</span>
                )}
                {draftStatus === 'saved' && (
                  <span className="text-[11px] font-semibold text-[#0D9488]">Draft saved</span>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  if (activeDraftId) deleteDraft(activeDraftId);
                  else {
                    setComposeTo('');
                    setComposeSubject('');
                    setComposeBody('');
                    setDraftStatus('idle');
                  }
                  setView('drafts');
                }}
                aria-label="Discard draft"
                title="Discard draft"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#737890] hover:text-[#DC2626] px-2.5 py-1.5 rounded-lg hover:bg-[#FEF2F2] cursor-pointer shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Discard
              </button>
            </div>

            <div className="space-y-3 min-w-0">
              <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3 border-b border-[#141624]/8 pb-2.5 min-w-0">
                <label htmlFor="compose-to" className="text-xs font-semibold text-[#737890] sm:w-16 shrink-0">
                  To
                </label>
                <input
                  id="compose-to"
                  type="email"
                  required
                  placeholder="recipient@example.com"
                  value={composeTo}
                  onChange={(e) => setComposeTo(e.target.value)}
                  className="flex-1 min-w-0 w-full min-h-[40px] rounded-xl border border-[#141624]/12 bg-[#F8F9FC] px-3 text-base sm:text-sm focus:bg-white focus:border-[#3730A3] outline-none"
                />
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3 border-b border-[#141624]/8 pb-2.5 min-w-0">
                <label htmlFor="compose-subject" className="text-xs font-semibold text-[#737890] sm:w-16 shrink-0">
                  Subject
                </label>
                <input
                  id="compose-subject"
                  type="text"
                  required
                  maxLength={220}
                  placeholder="Email subject"
                  value={composeSubject}
                  onChange={(e) => setComposeSubject(e.target.value)}
                  className="flex-1 min-w-0 w-full min-h-[40px] rounded-xl border border-[#141624]/12 bg-[#F8F9FC] px-3 text-base sm:text-sm focus:bg-white focus:border-[#3730A3] outline-none"
                />
              </div>
              <textarea
                rows={8}
                required
                placeholder="Write your message…"
                value={composeBody}
                onChange={(e) => setComposeBody(e.target.value)}
                className="w-full min-w-0 rounded-xl border border-[#141624]/12 bg-[#F8F9FC] p-3.5 text-base sm:text-sm leading-relaxed resize-y focus:bg-white focus:border-[#3730A3] outline-none"
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#4E5369] cursor-pointer">
                <input
                  type="checkbox"
                  checked={attachSig}
                  onChange={(e) => setAttachSig(e.target.checked)}
                  className="accent-[#0D9488]"
                />
                Auto-attach branded signature
              </label>
              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => persistCurrentDraft(true)}
                  className="flex-1 sm:flex-none min-h-[42px] px-4 rounded-xl border border-[#141624]/14 bg-white hover:bg-[#F8F9FC] text-[#141624] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save Draft
                </button>
                <button
                  type="submit"
                  disabled={sendingMail}
                  className="flex-1 sm:flex-none min-h-[42px] px-5 rounded-xl bg-[#3730A3] hover:bg-[#312E81] disabled:opacity-60 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Send className="h-4 w-4" />
                  {sendingMail ? 'Sending…' : 'Send Email'}
                </button>
              </div>
            </div>
          </form>
        )}

      {/* Email Settings (Resend API + Webhook + Branded Signature) */}
      {view === 'settings' && (
        <div className="flex-1 min-w-0 max-w-full space-y-6">
          {/* Resend Connection Card */}
          <div className="bg-white rounded-2xl border border-[#141624]/10 p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-extrabold text-[#141624]">
                  Resend Email Integration
                </h2>
                <p className="text-xs text-[#4E5369] mt-0.5">
                  Paste your Resend API Key and click Save — all branded email templates and automations turn on immediately.
                </p>
              </div>
              <div className="w-full rounded-xl bg-[#F0FDFA] border border-[#0D9488]/25 px-4 py-3 text-xs text-[#0F766E] flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <strong className="font-extrabold">
                  Auto-Emails Wired ({serverKeyStatus.apiKeySource === 'env' ? 'Live via Vercel Env' : resendApiKey.trim() ? 'Saved in Admin (add to Vercel Env for cold starts)' : 'Waiting for API Key'}) — Sent from {settings.updatesFromEmail || 'no-reply@motionflyai.com'}:
                </strong>
                <span>✓ Video Ready (with Download CTA)</span>
                <span>✓ Plan Purchase Confirmation</span>
                <span>✓ Credits Added by Admin</span>
                <span>✓ Bonus Trial Congratulations</span>
                <span>✓ Support Auto-Reply + Alert to support@motionflyai.com</span>
              </div>

              {(serverKeyStatus.apiKeySource !== 'env' || serverKeyStatus.webhookSecretSource !== 'env') && (
                <div className="w-full rounded-xl bg-[#FFFBEB] border border-[#F59E0B]/40 px-4 py-3 text-xs text-[#92400E] space-y-1">
                  <p className="font-extrabold">
                    Permanent Fix Required on Vercel (Serverless Cold-Start Warning):
                  </p>
                  <p className="leading-relaxed">
                    Background emails (Video Ready, Support Auto-Reply) and Resend Webhooks run on separate serverless instances.
                    Add these Environment Variables in <strong>Vercel → Project Settings → Environment Variables</strong> and redeploy:
                    {' '}
                    <span className="font-mono font-bold break-all">
                      {serverKeyStatus.apiKeySource !== 'env' ? 'RESEND_API_KEY ' : ''}
                      {serverKeyStatus.webhookSecretSource !== 'env' ? 'RESEND_WEBHOOK_SECRET ' : ''}
                      RESEND_FROM_EMAIL=support@motionflyai.com RESEND_UPDATES_FROM_EMAIL=no-reply@motionflyai.com
                    </span>
                  </p>
                </div>
              )}

              {verifyReport && (
                <div
                  className={`w-full rounded-xl border px-4 py-3 text-xs space-y-2 ${
                    verifyReport.ok
                      ? 'bg-[#ECFDF5] border-[#6EE7B7] text-[#065F46]'
                      : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                  }`}
                >
                  <p className="font-bold">{verifyReport.message}</p>
                  {verifyReport.receivingMessage && (
                    <p
                      className={`text-[11px] font-semibold flex items-start gap-1.5 ${
                        verifyReport.receivingOk ? 'text-[#065F46]' : 'text-[#991B1B]'
                      }`}
                    >
                      {verifyReport.receivingOk ? (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                      )}
                      <span>Inbound Receiving API: {verifyReport.receivingMessage}</span>
                    </p>
                  )}
                  {verifyReport.domains && verifyReport.domains.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {verifyReport.domains.map((d) => (
                        <span
                          key={d.name}
                          className="inline-flex items-center gap-1 rounded-md bg-white/80 border border-current/20 px-2 py-0.5 font-mono text-[11px]"
                        >
                          {d.name}: <strong>{d.status}</strong>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleSaveSettings({ inboundEnabled: !settings.inboundEnabled })}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
                    settings.inboundEnabled
                      ? 'bg-[#0D9488] text-white'
                      : 'bg-[#F8F9FC] border border-[#141624]/12 text-[#4E5369]'
                  }`}
                >
                  Inbound: {settings.inboundEnabled ? 'ON' : 'OFF'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveSettings({ outboundEnabled: !settings.outboundEnabled })}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
                    settings.outboundEnabled
                      ? 'bg-[#3730A3] text-white'
                      : 'bg-[#F8F9FC] border border-[#141624]/12 text-[#4E5369]'
                  }`}
                >
                  Outbound: {settings.outboundEnabled ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#141624]">Resend API Key (admin-only)</label>
                <div className="relative">
                  <input
                    type={showApiKey ? 'text' : 'password'}
                    placeholder="re_xxxxxxxxxxxxxxxxxxxx"
                    value={resendApiKey}
                    onChange={(e) => setResendApiKey(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] pl-3.5 pr-10 text-sm font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#737890] cursor-pointer"
                  >
                    {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#141624]">Webhook Secret (whsec_...)</label>
                <div className="relative">
                  <input
                    type={showWhSecret ? 'text' : 'password'}
                    placeholder="whsec_xxxxxxxxxxxxxxxx"
                    value={webhookSecret}
                    onChange={(e) => setWebhookSecret(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] pl-3.5 pr-10 text-sm font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowWhSecret((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#737890] cursor-pointer"
                  >
                    {showWhSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#141624]">Support / Mailbox From Name</label>
                <input
                  type="text"
                  maxLength={80}
                  placeholder="MotionFly AI Support"
                  value={settings.fromName}
                  onChange={(e) => setSettings((s) => ({ ...s, fromName: e.target.value }))}
                  className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#141624]">Support / Mailbox Email (manual replies)</label>
                <input
                  type="email"
                  maxLength={120}
                  placeholder="support@motionflyai.com"
                  value={settings.fromEmail}
                  onChange={(e) => setSettings((s) => ({ ...s, fromEmail: e.target.value }))}
                  className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#141624]">Updates &amp; Notifications Sender Name</label>
                <input
                  type="text"
                  maxLength={80}
                  placeholder="MotionFly AI"
                  value={settings.updatesFromName}
                  onChange={(e) => setSettings((s) => ({ ...s, updatesFromName: e.target.value }))}
                  className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#141624]">Updates &amp; Notifications Email (automated)</label>
                <input
                  type="email"
                  maxLength={120}
                  placeholder="no-reply@motionflyai.com"
                  value={settings.updatesFromEmail}
                  onChange={(e) => setSettings((s) => ({ ...s, updatesFromEmail: e.target.value }))}
                  className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#141624]">Reply-To Email</label>
                <input
                  type="email"
                  maxLength={120}
                  placeholder="support@motionflyai.com"
                  value={settings.replyTo}
                  onChange={(e) => setSettings((s) => ({ ...s, replyTo: e.target.value }))}
                  className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#141624]">Inbound Webhook URL (paste in Resend)</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    readOnly
                    value={computedWebhookUrl}
                    className="flex-1 min-w-0 min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#EEF2FF]/60 px-3 text-xs font-mono text-[#141624]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(computedWebhookUrl);
                      setCopiedWebhook(true);
                      window.setTimeout(() => setCopiedWebhook(false), 2000);
                    }}
                    className="min-h-[42px] px-3 rounded-xl bg-[#141624] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    {copiedWebhook ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedWebhook ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 pt-2 border-t border-[#141624]/8">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <input
                  type="email"
                  placeholder="Test recipient email"
                  value={testToEmail}
                  onChange={(e) => setTestToEmail(e.target.value)}
                  className="min-h-[40px] w-full sm:w-56 min-w-0 rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3 text-base sm:text-xs"
                />
                <button
                  type="button"
                  disabled={sendingTest || savingSettings}
                  onClick={() => void handleSendTest()}
                  className="min-h-[40px] px-3.5 rounded-xl border border-[#3730A3]/30 text-[#3730A3] hover:bg-[#EEF2FF] text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  {sendingTest ? 'Sending…' : 'Send Test'}
                </button>
                <button
                  type="button"
                  disabled={verifyingResend}
                  onClick={() => void handleVerifyResend()}
                  className="min-h-[40px] px-3.5 rounded-xl border border-[#0D9488]/40 text-[#0F766E] hover:bg-[#F0FDFA] text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  {verifyingResend ? 'Checking…' : 'Check Key & Domain'}
                </button>
              </div>
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => void handleSaveSettings()}
                className="w-full sm:w-auto min-h-[42px] px-5 rounded-xl bg-[#3730A3] hover:bg-[#312E81] disabled:opacity-60 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                {savingSettings ? 'Saving…' : 'Save Resend Settings'}
              </button>
            </div>
          </div>

          {/* Branded Email Signature Builder (matching user reference) */}
          <div className="bg-white rounded-2xl border border-[#141624]/10 p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-extrabold text-[#141624]">
                  Email Signature
                </h2>
                <p className="text-xs text-[#4E5369] mt-0.5">
                  Branded signature attached to replies and outbound emails. Edit any field anytime.
                </p>
              </div>
              <div className="inline-flex rounded-xl border border-[#141624]/10 bg-[#F8F9FC] p-1 gap-1">
                {(
                  [
                    { id: 'side-by-side', label: 'Side-by-Side' },
                    { id: 'stacked', label: 'Stacked' },
                    { id: 'minimal', label: 'Minimal' },
                  ] as Array<{ id: SignatureLayout; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSettings((s) => ({ ...s, signatureLayout: opt.id }))}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                      settings.signatureLayout === opt.id
                        ? 'bg-[#0F172A] text-white'
                        : 'text-[#4E5369] hover:text-[#141624]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid lg:grid-cols-12 gap-5">
              {/* Editor column */}
              <div className="lg:col-span-6 rounded-2xl border border-[#141624]/10 p-4 space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="h-14 w-24 rounded-xl border border-[#141624]/10 bg-white p-1.5 flex items-center justify-center">
                    <img
                      src={effectiveLogoPreview}
                      alt="Signature logo"
                      className="max-h-full max-w-full object-contain"
                    />
                  </div>
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      void compressLogoFileToDataUrl(file)
                        .then((url) => setSettings((s) => ({ ...s, signatureLogoUrl: url })))
                        .catch((err) => flash('err', err instanceof Error ? err.message : 'Logo upload failed.'));
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="min-h-[38px] px-3.5 rounded-xl bg-[#0F172A] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    Change Logo
                  </button>
                  {settings.signatureLogoUrl && (
                    <button
                      type="button"
                      onClick={() => setSettings((s) => ({ ...s, signatureLogoUrl: '' }))}
                      aria-label="Reset logo"
                      className="h-9 w-9 rounded-lg border border-[#141624]/12 flex items-center justify-center text-[#737890] hover:text-[#B91C1C] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      setSettings((s) => ({
                        ...s,
                        signatureBusinessName: 'MotionFly AI',
                        signatureTagline: 'All-in-One AI Video Studio',
                        signatureEmail: 'support@motionflyai.com',
                        signatureWebsite: 'https://motionfly-ten.vercel.app',
                        signatureLogoUrl: '',
                      }))
                    }
                    className="ml-auto min-h-[34px] px-3 rounded-lg border border-[#141624]/12 text-xs font-semibold text-[#4E5369] hover:text-[#141624] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Use MotionFly Info
                  </button>
                </div>

                {/* Color swatches */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-[#4E5369] mr-1">Color</span>
                  {SIGNATURE_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setSettings((s) => ({ ...s, signatureColor: hex }))}
                      style={{ backgroundColor: hex }}
                      aria-label={`Color ${hex}`}
                      className={`h-7 w-7 rounded-full cursor-pointer transition-transform ${
                        settings.signatureColor.toLowerCase() === hex.toLowerCase()
                          ? 'ring-2 ring-offset-2 ring-[#0D9488] scale-110'
                          : ''
                      }`}
                    />
                  ))}
                  <input
                    type="color"
                    value={settings.signatureColor}
                    onChange={(e) => setSettings((s) => ({ ...s, signatureColor: e.target.value }))}
                    aria-label="Custom signature color"
                    className="h-7 w-9 rounded border border-[#141624]/15 cursor-pointer bg-white"
                  />
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#4E5369]">Name / Business Name</label>
                    <input
                      type="text"
                      maxLength={100}
                      value={settings.signatureBusinessName}
                      onChange={(e) => setSettings((s) => ({ ...s, signatureBusinessName: e.target.value }))}
                      className="w-full min-h-[40px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#4E5369]">Role / Tagline</label>
                    <input
                      type="text"
                      maxLength={120}
                      placeholder="e.g. All-in-One AI Video Studio"
                      value={settings.signatureTagline}
                      onChange={(e) => setSettings((s) => ({ ...s, signatureTagline: e.target.value }))}
                      className="w-full min-h-[40px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#4E5369]">Support Phone / WhatsApp</label>
                    <input
                      type="text"
                      maxLength={40}
                      value={settings.signaturePhone}
                      onChange={(e) => setSettings((s) => ({ ...s, signaturePhone: e.target.value }))}
                      className="w-full min-h-[40px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#4E5369]">Email (Optional)</label>
                    <input
                      type="text"
                      maxLength={120}
                      value={settings.signatureEmail}
                      onChange={(e) => setSettings((s) => ({ ...s, signatureEmail: e.target.value }))}
                      className="w-full min-h-[40px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#4E5369]">Website (Optional)</label>
                    <input
                      type="text"
                      maxLength={120}
                      value={settings.signatureWebsite}
                      onChange={(e) => setSettings((s) => ({ ...s, signatureWebsite: e.target.value }))}
                      className="w-full min-h-[40px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[#4E5369]">Address, City &amp; PIN</label>
                    <input
                      type="text"
                      maxLength={260}
                      value={settings.signatureAddress}
                      onChange={(e) => setSettings((s) => ({ ...s, signatureAddress: e.target.value }))}
                      className="w-full min-h-[40px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3 text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Live preview column */}
              <div className="lg:col-span-6 flex flex-col justify-between gap-4">
                <div className="rounded-2xl border border-[#141624]/10 bg-[#FAFBFD] p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-extrabold text-[#141624]">Live Signature Preview</p>
                    <span className="text-[11px] font-bold text-[#0D9488]">Live updates</span>
                  </div>
                  <div className="rounded-xl bg-white border border-[#141624]/8 p-5">
                    <BrandedSignaturePreview settings={settings} logoPreviewSrc={effectiveLogoPreview} />
                  </div>
                  <p className="text-[11px] text-[#737890]">
                    Automatically added at the bottom of emails sent from MotionFly AI.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#141624] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.signatureEnabled}
                      onChange={(e) => setSettings((s) => ({ ...s, signatureEnabled: e.target.checked }))}
                      className="h-4 w-4 accent-[#059669]"
                    />
                    Auto-attach signature to sent emails
                  </label>
                  <button
                    type="button"
                    disabled={savingSettings}
                    onClick={() => void handleSaveSettings()}
                    className="min-h-[44px] px-6 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer shadow-sm"
                  >
                    <Check className="h-4 w-4" />
                    {savingSettings ? 'Saving…' : 'Save Email Signature'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
}

interface AdminTicketsTabProps {
  pinToken: string | null;
  flash: (kind: 'ok' | 'err', text: string) => void;
  tickets?: SupportTicket[];
  ticketsError?: string | null;
  focusTicketId?: string | null;
  onClearFocusTicket?: () => void;
}

export function AdminTicketsTab({
  pinToken,
  flash,
  tickets: liftedTickets,
  ticketsError: liftedError,
  focusTicketId,
  onClearFocusTicket,
}: AdminTicketsTabProps) {
  const { user, isAdmin, getIdToken } = useFirebase();
  const [localTickets, setLocalTickets] = useState<SupportTicket[]>([]);
  const [localError, setLocalError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'open' | 'replied' | 'closed'>('all');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [messages, setMessages] = useState<TicketMessage[]>([]);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);

  const tickets = liftedTickets ?? localTickets;
  const ticketsError = liftedError ?? localError;

  useEffect(() => {
    if (liftedTickets !== undefined || !isAdmin) return;
    const unsub = onSnapshot(
      query(collection(db, 'supportTickets'), limit(100)),
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as SupportTicket);
        rows.sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
        setLocalTickets(rows);
        setLocalError(null);
      },
      (err) => {
        console.error('Admin tickets error:', err);
        setLocalError(`Could not load support tickets: ${err.message}`);
      }
    );
    return () => unsub();
  }, [isAdmin, liftedTickets]);

  // Auto-open ticket clicked from the live admin notification banner
  useEffect(() => {
    if (!focusTicketId) return;
    setSelectedTicketId(focusTicketId);
    setFilter('all');
    if (isAdmin) {
      void updateDoc(doc(db, 'supportTickets', focusTicketId), {
        unreadForAdmin: false,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
    onClearFocusTicket?.();
  }, [focusTicketId, isAdmin, onClearFocusTicket]);

  useEffect(() => {
    if (!isAdmin || !selectedTicketId) {
      setMessages([]);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, 'supportTickets', selectedTicketId, 'messages'), limit(100)),
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as TicketMessage);
        rows.sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
        setMessages(rows);
      },
      (err) => console.error('Ticket messages error:', err)
    );
    return () => unsub();
  }, [isAdmin, selectedTicketId]);

  const filtered = tickets.filter((t) => (filter === 'all' ? true : t.status === filter));
  const selectedTicket = tickets.find((t) => t.id === selectedTicketId) || null;

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !replyText.trim() || !isAdmin) return;
    setSending(true);
    const body = replyText.trim().slice(0, 4000);
    const msgId = makeId('tmsg');
    let emailed = false;

    try {
      // Send Resend email reply to user if configured (reuses cached ID token)
      const idToken = await getIdToken(false);
      const token = idToken || pinToken;
      const emailRes = await fetch('/api/admin/email/send', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          to: selectedTicket.userEmail,
          subject: `[Support Reply] ${selectedTicket.subject}`,
          bodyText:
            `Hi ${selectedTicket.userName},\n\n` +
            `${body}\n\n` +
            `Reference ID: #${selectedTicket.id.slice(-6).toUpperCase()}\n` +
            `If you need further help, simply reply to this email or write to support@motionflyai.com.`,
          attachSignature: true,
        }),
      });
      emailed = emailRes.ok;

      // Save email copy in Sent folder when Resend sent successfully
      if (emailed) {
        const mailId = makeId('out');
        await setDoc(doc(db, 'emails', mailId), {
          id: mailId,
          direction: 'outbound',
          folder: 'sent',
          fromEmail: 'support@motionflyai.com',
          fromName: 'MotionFly AI Support',
          toEmail: selectedTicket.userEmail,
          subject: `[Support Reply] ${selectedTicket.subject}`.slice(0, 220),
          bodyText: body,
          ticketId: selectedTicket.id,
          read: true,
          status: 'sent',
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }

      const batch = writeBatch(db);
      batch.set(doc(db, 'supportTickets', selectedTicket.id, 'messages', msgId), {
        id: msgId,
        ticketId: selectedTicket.id,
        senderRole: 'admin',
        senderEmail: 'support@motionflyai.com',
        senderName: 'MotionFly AI Support',
        body,
        emailed,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'supportTickets', selectedTicket.id), {
        status: 'replied',
        lastMessagePreview: body.slice(0, 220),
        lastSender: 'admin',
        unreadForAdmin: false,
        unreadForUser: true,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setReplyText('');
      flash(
        'ok',
        emailed
          ? `Email reply sent to ${selectedTicket.userEmail} from support@motionflyai.com!`
          : 'Reply saved to ticket log. (Add Resend API key in Mailbox → Email Settings to deliver emails automatically.)'
      );
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not send reply.');
    } finally {
      setSending(false);
    }
  };

  const handleToggleStatus = async (ticket: SupportTicket, nextStatus: 'closed' | 'open') => {
    try {
      await updateDoc(doc(db, 'supportTickets', ticket.id), {
        status: nextStatus,
        unreadForAdmin: false,
        updatedAt: serverTimestamp(),
      });
      flash('ok', `Ticket ${nextStatus === 'closed' ? 'closed' : 'reopened'}.`);
    } catch {
      flash('err', 'Could not update ticket status.');
    }
  };

  return (
    <div className="space-y-4">
      {!isAdmin && (
        <div className="rounded-xl bg-[#FFFBEB] border border-[#FCD34D]/70 px-4 py-3 text-xs text-[#92400E] flex items-start gap-2 leading-relaxed">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#D97706]" />
          <span>
            Sign in as <strong className="font-semibold">motionflyai@gmail.com</strong> in the bottom-left sidebar to load live user support chats and send replies{user?.email ? ` (currently signed in as ${user.email})` : ''}.
          </span>
        </div>
      )}

      {ticketsError && (
        <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-xs text-[#991B1B] flex items-start gap-2 leading-relaxed">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{ticketsError}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {(['all', 'open', 'replied', 'closed'] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`min-h-[36px] px-3.5 rounded-xl text-xs font-semibold capitalize cursor-pointer ${
              filter === f
                ? 'bg-[#141624] text-white'
                : 'bg-white border border-[#141624]/10 text-[#4E5369] hover:text-[#141624]'
            }`}
          >
            {f} ({f === 'all' ? tickets.length : tickets.filter((t) => t.status === f).length})
          </button>
        ))}
      </div>

      <div className="grid lg:grid-cols-12 gap-4 min-h-[420px]">
        <div className="lg:col-span-5 bg-white rounded-2xl border border-[#141624]/10 overflow-hidden flex flex-col">
          <div className="divide-y divide-[#141624]/6 overflow-y-auto max-h-[540px]">
            {filtered.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#4E5369] space-y-2">
                <LifeBuoy className="h-7 w-7 text-[#737890] mx-auto" />
                <p>No support tickets in this view.</p>
              </div>
            ) : (
              filtered.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setSelectedTicketId(t.id);
                    if (t.unreadForAdmin && isAdmin) {
                      void updateDoc(doc(db, 'supportTickets', t.id), {
                        unreadForAdmin: false,
                        updatedAt: serverTimestamp(),
                      }).catch(() => {});
                    }
                  }}
                  className={`w-full text-left px-4 py-3.5 hover:bg-[#F8F9FC] cursor-pointer space-y-1 ${
                    selectedTicketId === t.id ? 'bg-[#EEF2FF]/70 border-l-3 border-l-[#3730A3]' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#141624] truncate">
                      {t.userName} {t.unreadForAdmin ? '•' : ''}
                    </span>
                    <span
                      className={`text-[11px] font-bold capitalize ${
                        t.status === 'closed'
                          ? 'text-[#737890]'
                          : t.status === 'replied'
                          ? 'text-[#0D9488]'
                          : 'text-[#B45309]'
                      }`}
                    >
                      {t.status}
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-[#141624] truncate">{t.subject}</p>
                  <p className="text-[11px] text-[#737890] truncate">{t.category} · {t.lastMessagePreview}</p>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="lg:col-span-7 bg-white rounded-2xl border border-[#141624]/10 p-5 flex flex-col">
          {!selectedTicket ? (
            <div className="flex-1 flex flex-col items-center justify-center text-sm text-[#737890] py-14">
              <MessageSquare className="h-8 w-8 mb-2 opacity-50" />
              Select a support email request to view details and send an email reply.
            </div>
          ) : (
            <div className="flex flex-col h-full space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#141624]/8 pb-3">
                <div className="min-w-0 space-y-0.5">
                  <h3 className="font-display text-lg font-extrabold text-[#141624]">
                    {selectedTicket.subject}
                  </h3>
                  <p className="text-xs text-[#4E5369]">
                    {selectedTicket.userName} ({selectedTicket.userEmail}) · {selectedTicket.category}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {selectedTicket.status !== 'closed' ? (
                    <button
                      type="button"
                      onClick={() => void handleToggleStatus(selectedTicket, 'closed')}
                      className="min-h-[36px] px-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-[#B91C1C] text-xs font-bold cursor-pointer"
                    >
                      Close Ticket
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void handleToggleStatus(selectedTicket, 'open')}
                      className="min-h-[36px] px-3 rounded-xl bg-[#F0FDFA] border border-[#0D9488]/30 text-[#0F766E] text-xs font-bold cursor-pointer"
                    >
                      Reopen Ticket
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 space-y-3 overflow-y-auto max-h-[320px] pr-1">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-2xl px-4 py-3 text-sm max-w-[88%] ${
                      m.senderRole === 'admin'
                        ? 'ml-auto bg-[#3730A3] text-white'
                        : 'bg-[#F8F9FC] border border-[#141624]/10 text-[#141624]'
                    }`}
                  >
                    <p className="whitespace-pre-wrap leading-relaxed">{m.body}</p>
                    <p
                      className={`text-[10px] mt-1.5 ${
                        m.senderRole === 'admin' ? 'text-white/75' : 'text-[#737890]'
                      }`}
                    >
                      {m.senderName} · {formatTimestamp(m.createdAt)}
                      {m.emailed ? ' · Emailed' : ''}
                    </p>
                  </div>
                ))}
              </div>

              {selectedTicket.status !== 'closed' ? (
                <form onSubmit={(e) => void handleReply(e)} className="border-t border-[#141624]/8 pt-3 space-y-2.5">
                  <textarea
                    rows={3}
                    placeholder="Type your reply (sent directly via Resend email from support@motionflyai.com)…"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    className="w-full rounded-xl border border-[#141624]/14 bg-[#F8F9FC] p-3 text-sm resize-none"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={sending || !replyText.trim()}
                      className="min-h-[40px] px-5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {sending ? 'Replying…' : 'Send Reply + Email'}
                    </button>
                  </div>
                </form>
              ) : (
                <p className="text-xs text-[#737890] text-center border-t border-[#141624]/8 pt-3">
                  This ticket is closed. Reopen it to send another reply.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function AdminFaqsTab({ flash }: { flash: (kind: 'ok' | 'err', text: string) => void }) {
  const { isAdmin } = useFirebase();
  const [faqs, setFaqs] = useState<FaqItem[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [category, setCategory] = useState('General');
  const [questionEn, setQuestionEn] = useState('');
  const [answerEn, setAnswerEn] = useState('');
  const [questionHinglish, setQuestionHinglish] = useState('');
  const [answerHinglish, setAnswerHinglish] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'faqs'), limit(100)),
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as FaqItem);
        rows.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
        setFaqs(rows);
      },
      (err) => console.error('Admin FAQs error:', err)
    );
    return () => unsub();
  }, []);

  const resetForm = () => {
    setEditingId(null);
    setCategory('General');
    setQuestionEn('');
    setAnswerEn('');
    setQuestionHinglish('');
    setAnswerHinglish('');
  };

  const handleSaveFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      flash('err', 'Sign in as motionflyai@gmail.com in sidebar to manage FAQs.');
      return;
    }
    setSaving(true);
    const id = editingId || makeId('faq');
    try {
      await setDoc(doc(db, 'faqs', id), {
        id,
        category: (category.trim() || 'General').slice(0, 50),
        questionEn: questionEn.trim().slice(0, 240),
        answerEn: answerEn.trim().slice(0, 1600),
        questionHinglish: questionHinglish.trim().slice(0, 240),
        answerHinglish: answerHinglish.trim().slice(0, 1600),
        sortOrder: editingId
          ? faqs.find((f) => f.id === editingId)?.sortOrder ?? faqs.length
          : faqs.length,
        active: true,
        updatedAt: serverTimestamp(),
      });
      try {
        localStorage.removeItem('mf_faqs_cache_v1');
      } catch {
        // ignore
      }
      resetForm();
      flash('ok', editingId ? 'FAQ updated!' : 'FAQ added to Support page!');
    } catch {
      flash('err', 'Could not save FAQ. Check Firestore rules.');
    } finally {
      setSaving(false);
    }
  };

  const handleSeedFaqs = async () => {
    if (!isAdmin) return;
    setSaving(true);
    try {
      const batch = writeBatch(db);
      for (const f of DEFAULT_FAQS) {
        batch.set(doc(db, 'faqs', f.id), { ...f, updatedAt: serverTimestamp() });
      }
      await batch.commit();
      try {
        localStorage.removeItem('mf_faqs_cache_v1');
      } catch {
        // ignore
      }
      flash('ok', 'Default bilingual FAQs (English + Hinglish) added!');
    } catch {
      flash('err', 'Could not seed FAQs.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid lg:grid-cols-12 gap-6">
      <form onSubmit={(e) => void handleSaveFaq(e)} className="lg:col-span-5 bg-white rounded-2xl border border-[#141624]/10 p-5 space-y-3 h-fit">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-extrabold text-[#141624]">
            {editingId ? 'Edit FAQ' : 'Add Bilingual FAQ'}
          </h2>
          {editingId && (
            <button type="button" onClick={resetForm} className="text-xs text-[#737890] cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <input
          type="text"
          required
          maxLength={50}
          placeholder="Category (e.g. Credits & Plans)"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="w-full min-h-[40px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
        />
        <input
          type="text"
          required
          maxLength={240}
          placeholder="Question (English)"
          value={questionEn}
          onChange={(e) => setQuestionEn(e.target.value)}
          className="w-full min-h-[40px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
        />
        <textarea
          rows={2}
          required
          maxLength={1600}
          placeholder="Answer (English)"
          value={answerEn}
          onChange={(e) => setAnswerEn(e.target.value)}
          className="w-full rounded-xl border border-[#141624]/14 bg-[#F8F9FC] p-3 text-sm resize-none"
        />
        <input
          type="text"
          required
          maxLength={240}
          placeholder="Question (Hinglish)"
          value={questionHinglish}
          onChange={(e) => setQuestionHinglish(e.target.value)}
          className="w-full min-h-[40px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
        />
        <textarea
          rows={2}
          required
          maxLength={1600}
          placeholder="Answer (Hinglish)"
          value={answerHinglish}
          onChange={(e) => setAnswerHinglish(e.target.value)}
          className="w-full rounded-xl border border-[#141624]/14 bg-[#F8F9FC] p-3 text-sm resize-none"
        />

        <div className="flex gap-2">
          <button
            type="submit"
            disabled={saving}
            className="flex-1 min-h-[42px] rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            {editingId ? 'Update FAQ' : 'Add FAQ'}
          </button>
          <button
            type="button"
            disabled={saving || !isAdmin}
            onClick={() => void handleSeedFaqs()}
            className="min-h-[42px] px-3.5 rounded-xl border border-[#141624]/12 text-[#141624] text-xs font-semibold cursor-pointer hover:bg-[#F8F9FC]"
          >
            Seed Defaults
          </button>
        </div>
      </form>

      <div className="lg:col-span-7 space-y-3">
        {faqs.length === 0 ? (
          <div className="bg-white rounded-2xl border border-[#141624]/10 p-8 text-center space-y-2 text-sm text-[#4E5369]">
            <HelpCircle className="h-7 w-7 text-[#737890] mx-auto" />
            <p>No custom FAQs yet. Click &ldquo;Seed Defaults&rdquo; or add a new FAQ on the left.</p>
          </div>
        ) : (
          faqs.map((f) => (
            <div key={f.id} className="bg-white rounded-2xl border border-[#141624]/10 p-4 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#0D9488]">{f.category}</p>
                  <p className="font-display text-sm font-bold text-[#141624]">{f.questionEn}</p>
                  <p className="text-xs text-[#4E5369] mt-0.5">{f.answerEn}</p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(f.id);
                      setCategory(f.category);
                      setQuestionEn(f.questionEn);
                      setAnswerEn(f.answerEn);
                      setQuestionHinglish(f.questionHinglish);
                      setAnswerHinglish(f.answerHinglish);
                    }}
                    className="min-h-[32px] px-2.5 rounded-lg text-xs font-semibold text-[#3730A3] hover:bg-[#EEF2FF] cursor-pointer"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (isAdmin) void deleteDoc(doc(db, 'faqs', f.id));
                    }}
                    aria-label="Delete FAQ"
                    className="h-8 w-8 rounded-lg flex items-center justify-center text-[#737890] hover:text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <div className="border-t border-[#141624]/6 pt-2 text-xs text-[#4E5369]">
                <span className="font-semibold text-[#141624]">Hinglish:</span> {f.questionHinglish} — {f.answerHinglish}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

// Re-export unused icon warning safe guard
export { AlertCircle, CheckCircle2 };
