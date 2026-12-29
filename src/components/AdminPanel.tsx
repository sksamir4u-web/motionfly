import {TrainDirector} from './TrainDirector.tsx';
import { AdminGeoPricingCard } from './AdminGeoPricingCard.tsx';
import { AdminMediaLibrariesCard } from './AdminMediaLibrariesCard.tsx';
import { AdminPreApprovedProCard } from './AdminPreApprovedProCard.tsx';
import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  CloudUpload,
  CreditCard,
  Database,
  Eye,
  EyeOff,
  Film,
  Gift,
  HelpCircle,
  LifeBuoy,
  Lock,
  Mail,
  Plus,
  Settings2,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { ADMIN_BOOTSTRAP_EMAIL, db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { useFirebase } from '../lib/firebaseContext.tsx';
import {
  DEFAULT_EMAIL_SETTINGS,
  DEFAULT_FEATURE_VIDEOS,
  DEFAULT_PAYMENT_SETTINGS,
  DEFAULT_PLANS,
  formatTimestamp,
  type ContactMessage,
  type EmailRecord,
  type EmailSettingsPublic,
  type FeatureVideosSettings,
  type PaymentGatewayMode,
  type ReferralRecord,
  type SampleVideo,
  type SiteTrafficStats,
  type SubscriptionOrder,
  type SubscriptionPlan,
  type SupportTicket,
  type TrialRequest,
  type UserProfile,
  type WithdrawalRequest,
} from '../lib/defaults.ts';
import { playNotificationChime, showBrowserNotification } from '../lib/notify.ts';
import type { StylePreset } from '../shared/sceneSchema.ts';
import { AdminFaqsTab, AdminMailboxTab, AdminTicketsTab, isDeletedEmail } from './AdminMailAndSupport.tsx';
import { AdminReferralsTab } from './AdminReferralsTab.tsx';

function toCloudinaryFramePoster(url: string | undefined | null): string {
  if (!url) return '';
  const clean = url.trim();
  if (!clean.includes('res.cloudinary.com') || !clean.includes('/video/upload/')) return '';
  const withFrame = /\/video\/upload\/[^/]*so_[^/]+\//.test(clean)
    ? clean
    : clean.replace('/video/upload/', '/video/upload/so_2,f_jpg,q_auto:good,w_540/');
  return withFrame.replace(/\.(mp4|webm|mov|m4v)(\?.*)?$/i, '.jpg$2');
}

type AdminTab = 'director' | 'overview' | 'users' | 'referrals' | 'subscriptions' | 'payments' | 'plans' | 'samples' | 'messages' | 'tickets' | 'faqs';

function slugifyId(input: string, fallbackPrefix: string): string {
  const clean = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return clean || `${fallbackPrefix}-${Date.now()}`;
}

export function AdminPanel() {
  const {
    user,
    isAdmin,
    authReady,
    getIdToken,
    paymentSettings,
    setPaymentSettingsLocal,
    featureVideos,
    setFeatureVideosLocal,
    notificationPermission,
    enableNotifications,
  } = useFirebase();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [statusBanner, setStatusBanner] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Server-verified PIN lock state for /arman (persisted across refreshes via secure HttpOnly cookie)
  const [pinToken, setPinToken] = useState<string | null>(null);
  const [pinUnlocked, setPinUnlocked] = useState(false);
  const [pinChecking, setPinChecking] = useState(true);
  const [pinInput, setPinInput] = useState('');
  const [pinBusy, setPinBusy] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [dbError, setDbError] = useState<string | null>(null);

  const [users, setUsers] = useState<UserProfile[]>([]);
  const [orders, setOrders] = useState<SubscriptionOrder[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [samples, setSamples] = useState<SampleVideo[]>([]);
  const [messages, setMessages] = useState<ContactMessage[]>([]);
  const [trialRequests, setTrialRequests] = useState<TrialRequest[]>([]);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [ticketsError, setTicketsError] = useState<string | null>(null);
  const [emails, setEmails] = useState<EmailRecord[]>([]);
  const [emailsLoaded, setEmailsLoaded] = useState(false);
  const [traffic, setTraffic] = useState<SiteTrafficStats>({ totalVisits: 0, checkoutStarts: 0, paidConversions: 0 });
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [liveAdminAlert, setLiveAdminAlert] = useState<{
    tab: AdminTab;
    title: string;
    body: string;
    ticketId?: string;
  } | null>(null);
  const [focusTicketId, setFocusTicketId] = useState<string | null>(null);
  const [busyTrialId, setBusyTrialId] = useState<string | null>(null);
  const emailHydratedRef = useRef(false);
  const seenTicketUpdatesRef = useRef<Map<string, number>>(new Map());
  const ticketsInitRef = useRef(false);
  const seenEmailIdsRef = useRef<Set<string>>(new Set());
  const emailsInitRef = useRef(false);
  const seenTrialIdsRef = useRef<Set<string>>(new Set());
  const trialsInitRef = useRef(false);

  // Credit editor state
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editCredits, setEditCredits] = useState('45');
  const [editPlanId, setEditPlanId] = useState('pack45');
  const [editHasPaid, setEditHasPaid] = useState(false);
  const [userFilter, setUserFilter] = useState<'all' | 'paid' | 'legacy_free' | 'unpaid'>('all');
  const [confirmResetLegacy, setConfirmResetLegacy] = useState(false);
  const [resettingLegacy, setResettingLegacy] = useState(false);

  // Inline delete confirm & busy state for Users and Orders
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);
  const [deletingUserId, setDeletingUserId] = useState<string | null>(null);
  const [confirmDeleteOrderId, setConfirmDeleteOrderId] = useState<string | null>(null);
  const [deletingOrderId, setDeletingOrderId] = useState<string | null>(null);

  // Plan creator state
  const [planName, setPlanName] = useState('Creator Pack');
  const [planPrice, setPlanPrice] = useState('399');
  const [planCredits, setPlanCredits] = useState('45');
  const [planDesc, setPlanDesc] = useState('45 Full HD videos · ~₹9/Video · Credits never expire · No watermark');

  // Sample creator + Cloudinary upload state
  const [sampleTitle, setSampleTitle] = useState('');
  const [sampleCategory, setSampleCategory] = useState('Creator Tip');
  const [sampleDesc, setSampleDesc] = useState('');
  const [sampleScript, setSampleScript] = useState('');
  const [sampleStyle, setSampleStyle] = useState<StylePreset>('clean');
  const [sampleDuration, setSampleDuration] = useState('15');
  const [sampleVideoUrl, setSampleVideoUrl] = useState('');
  const [samplePublicId, setSamplePublicId] = useState('');
  const [sampleThumbUrl, setSampleThumbUrl] = useState('');
  const [uploadingVideo, setUploadingVideo] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const videoFileRef = useRef<HTMLInputElement | null>(null);
  const [seeding, setSeeding] = useState(false);

  // Single homepage auto-play video state (saved across all 3 spotlight slots for zero rule migration)
  const initialSingleVideo =
    featureVideos.scriptVideoUrl || featureVideos.audioVideoUrl || featureVideos.rawVideoUrl || '';
  const [featVideoUrl, setFeatVideoUrl] = useState(initialSingleVideo);
  const [savingFeatureVideos, setSavingFeatureVideos] = useState(false);
  const [uploadingFeatVideo, setUploadingFeatVideo] = useState(false);
  const [featUploadProgress, setFeatUploadProgress] = useState(0);
  const [featUploadNotice, setFeatUploadNotice] = useState<string | null>(null);
  const featLoadedRef = useRef(false);

  useEffect(() => {
    if (!authReady || !isAdmin || featLoadedRef.current) return;
    featLoadedRef.current = true;
    void getDoc(doc(db, 'settings', 'featureVideos'))
      .then((snap) => {
        if (snap.exists()) {
          const d = snap.data() as Partial<FeatureVideosSettings>;
          setFeatVideoUrl(String(d.scriptVideoUrl || d.audioVideoUrl || d.rawVideoUrl || ''));
        }
      })
      .catch(() => {});
  }, [authReady, isAdmin]);

  // Payment gateway configuration state (Razorpay / PayU / Cashfree)
  const [activeGateway, setActiveGateway] = useState<PaymentGatewayMode>(DEFAULT_PAYMENT_SETTINGS.activeGateway);
  const [razorpayEnabled, setRazorpayEnabled] = useState(false);
  const [razorpayKeyId, setRazorpayKeyId] = useState('');
  const [razorpayKeySecret, setRazorpayKeySecret] = useState('');
  const [payuEnabled, setPayuEnabled] = useState(false);
  const [payuMerchantKey, setPayuMerchantKey] = useState('');
  const [payuMerchantSalt, setPayuMerchantSalt] = useState('');
  const [payuMode, setPayuMode] = useState<'test' | 'live'>('test');
  const [cashfreeEnabled, setCashfreeEnabled] = useState(false);
  const [cashfreeAppId, setCashfreeAppId] = useState('');
  const [cashfreeSecretKey, setCashfreeSecretKey] = useState('');
  const [cashfreeMode, setCashfreeMode] = useState<'sandbox' | 'production'>('production');
  const [showRzpSecret, setShowRzpSecret] = useState(false);
  const [showPayuSalt, setShowPayuSalt] = useState(false);
  const [showCashfreeSecret, setShowCashfreeSecret] = useState(false);
  const [savingPayments, setSavingPayments] = useState(false);
  const [paymentLoaded, setPaymentLoaded] = useState(false);
  const [paymentNotice, setPaymentNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const flash = (kind: 'ok' | 'err', text: string) => {
    setStatusBanner({ kind, text });
    window.setTimeout(() => setStatusBanner(null), 5000);
  };

  // Check existing HttpOnly PIN session cookie on mount so refreshing /arman never re-prompts
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const res = await fetch('/api/admin/pin-session', {
          method: 'GET',
          credentials: 'same-origin',
        });
        const data = (await res.json().catch(() => ({}))) as { unlocked?: boolean };
        if (active && res.ok && data.unlocked) {
          setPinUnlocked(true);
        }
      } catch {
        // Leave locked if server check fails
      } finally {
        if (active) setPinChecking(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!authReady || !isAdmin) {
      setDbError(null);
      return;
    }

    const toMillis = (ts: { toMillis?: () => number } | null | undefined) =>
      ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;

    const unsubs = [
      onSnapshot(
        query(collection(db, 'users'), limit(200)),
        (snap) => {
          const rows = snap.docs.map((d) => d.data() as UserProfile);
          rows.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setUsers(rows);
          setDbError(null);
        },
        (err) => {
          console.error('Admin users error:', err);
          setDbError(`Could not read users from Firestore: ${err.message}`);
        }
      ),
      onSnapshot(
        query(collection(db, 'subscriptions'), limit(200)),
        (snap) => {
          const rows = snap.docs.map((d) => d.data() as SubscriptionOrder);
          rows.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setOrders(rows);
        },
        (err) => console.error('Admin orders error:', err)
      ),
      onSnapshot(
        query(collection(db, 'plans'), orderBy('sortOrder', 'asc'), limit(50)),
        (snap) => setPlans(snap.docs.map((d) => d.data() as SubscriptionPlan)),
        (err) => console.error('Admin plans error:', err)
      ),
      onSnapshot(
        query(collection(db, 'samples'), limit(50)),
        (snap) => {
          const rows = snap.docs.map((d) => d.data() as SampleVideo);
          rows.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setSamples(rows);
        },
        (err) => console.error('Admin samples error:', err)
      ),
      onSnapshot(
        query(collection(db, 'contactMessages'), limit(100)),
        (snap) => {
          const rows = snap.docs.map((d) => d.data() as ContactMessage);
          rows.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setMessages(rows);
        },
        (err) => console.error('Admin messages error:', err)
      ),
      onSnapshot(
        query(collection(db, 'trialRequests'), limit(100)),
        (snap) => {
          const rows = snap.docs.map((d) => d.data() as TrialRequest);
          rows.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setTrialRequests(rows);

          if (!trialsInitRef.current) {
            trialsInitRef.current = true;
            for (const r of rows) seenTrialIdsRef.current.add(r.id);
            return;
          }
          for (const r of rows) {
            if (!seenTrialIdsRef.current.has(r.id) && r.status === 'pending') {
              seenTrialIdsRef.current.add(r.id);
              const title = `New Trial Request from ${r.userName || r.userEmail}`;
              const body = r.note || r.userEmail;
              setLiveAdminAlert({ tab: 'users', title, body });
              playNotificationChime();
              showBrowserNotification(title, body, `trial-${r.id}`);
            }
          }
        },
        (err) => console.error('Admin trialRequests error:', err)
      ),
      onSnapshot(
        query(collection(db, 'supportTickets'), limit(100)),
        (snap) => {
          const rows = snap.docs.map((d) => d.data() as SupportTicket);
          rows.sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
          setTickets(rows);
          setTicketsError(null);

          if (!ticketsInitRef.current) {
            ticketsInitRef.current = true;
            for (const t of rows) seenTicketUpdatesRef.current.set(t.id, toMillis(t.updatedAt));
            return;
          }
          for (const t of rows) {
            const ms = toMillis(t.updatedAt);
            const prevMs = seenTicketUpdatesRef.current.get(t.id) ?? 0;
            if (ms > prevMs && t.unreadForAdmin && t.lastSender === 'user') {
              const title = `New Support Message: ${t.userName || t.userEmail}`;
              const body = `${t.subject} — ${t.lastMessagePreview}`;
              setLiveAdminAlert({ tab: 'tickets', title, body, ticketId: t.id });
              playNotificationChime();
              showBrowserNotification(title, body.slice(0, 140), `tkt-${t.id}`);
            }
            seenTicketUpdatesRef.current.set(t.id, ms);
          }
        },
        (err) => {
          console.error('Admin supportTickets error:', err);
          setTicketsError(`Could not load support emails: ${err.message}`);
        }
      ),
      onSnapshot(
        query(collection(db, 'emails'), limit(200)),
        (snap) => {
          const rows = snap.docs.map((d) => d.data() as EmailRecord);
          rows.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setEmails(rows);
          setEmailsLoaded(true);

          if (!emailsInitRef.current) {
            emailsInitRef.current = true;
            for (const m of rows) seenEmailIdsRef.current.add(m.id);
            return;
          }
          for (const m of rows) {
            if (!seenEmailIdsRef.current.has(m.id)) {
              seenEmailIdsRef.current.add(m.id);
              if (!isDeletedEmail(m) && m.folder === 'inbox' && !m.read) {
                const title = `New Inbox Email from ${m.fromName || m.fromEmail}`;
                const body = m.subject || m.bodyText.slice(0, 120);
                setLiveAdminAlert({ tab: 'messages', title, body });
                playNotificationChime();
                showBrowserNotification(title, body, `mail-${m.id}`);
              }
            }
          }
        },
        (err) => {
          console.error('Admin emails error:', err);
          setEmailsLoaded(true);
        }
      ),
      onSnapshot(
        doc(db, 'siteStats', 'traffic'),
        (snap) => {
          if (snap.exists()) {
            const d = snap.data() as Partial<SiteTrafficStats>;
            setTraffic({
              totalVisits: typeof d.totalVisits === 'number' ? d.totalVisits : 0,
              checkoutStarts: typeof d.checkoutStarts === 'number' ? d.checkoutStarts : 0,
              paidConversions: typeof d.paidConversions === 'number' ? d.paidConversions : 0,
              updatedAt: d.updatedAt ?? null,
            });
          }
        },
        (err) => console.error('Admin traffic error:', err)
      ),
      onSnapshot(
        query(collection(db, 'referrals'), limit(200)),
        (snap) => {
          const rows = snap.docs.map((d) => d.data() as ReferralRecord);
          rows.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setReferrals(rows);
        },
        (err) => console.error('Admin referrals error:', err)
      ),
      onSnapshot(
        query(collection(db, 'withdrawalRequests'), limit(200)),
        (snap) => {
          const rows = snap.docs.map((d) => d.data() as WithdrawalRequest);
          rows.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
          setWithdrawals(rows);
        },
        (err) => console.error('Admin withdrawals error:', err)
      ),
    ];

    return () => {
      for (const u of unsubs) u();
    };
  }, [authReady, isAdmin]);

  // Load public payment gateway settings + admin-only private secrets once when admin enters
  useEffect(() => {
    if (!authReady || !isAdmin || paymentLoaded) return;
    let active = true;
    void (async () => {
      try {
        const [pubSnap, secSnap] = await Promise.all([
          getDoc(doc(db, 'settings', 'paymentPublic')).catch(() => null),
          getDoc(doc(db, 'adminSecrets', 'payment')).catch(() => null),
        ]);
        if (!active) return;
        let loadedRzpId = '';
        let loadedRzpSecret = '';
        let loadedPayuKey = '';
        let loadedPayuSalt = '';
        let loadedPayuMode: 'test' | 'live' = 'test';
        let loadedCashfreeAppId = '';
        let loadedCashfreeSecret = '';
        let loadedCashfreeMode: 'sandbox' | 'production' = 'production';
        if (pubSnap?.exists()) {
          const data = pubSnap.data();
          const gw =
            data.activeGateway === 'razorpay' ||
            data.activeGateway === 'payu' ||
            data.activeGateway === 'cashfree'
              ? data.activeGateway
              : 'none';
          loadedRzpId = String(data.razorpayKeyId || '');
          loadedPayuKey = String(data.payuMerchantKey || '');
          loadedPayuMode = data.payuMode === 'live' ? 'live' : 'test';
          loadedCashfreeAppId = String(data.cashfreeAppId || '');
          loadedCashfreeMode = data.cashfreeMode === 'sandbox' ? 'sandbox' : 'production';
          setActiveGateway(gw);
          setRazorpayEnabled(Boolean(data.razorpayEnabled));
          setRazorpayKeyId(loadedRzpId);
          setPayuEnabled(Boolean(data.payuEnabled));
          setPayuMerchantKey(loadedPayuKey);
          setPayuMode(loadedPayuMode);
          setCashfreeEnabled(Boolean(data.cashfreeEnabled));
          setCashfreeAppId(loadedCashfreeAppId);
          setCashfreeMode(loadedCashfreeMode);
        }
        if (secSnap?.exists()) {
          const sec = secSnap.data();
          loadedRzpSecret = String(sec.razorpayKeySecret || '');
          loadedPayuSalt = String(sec.payuMerchantSalt || '');
          loadedCashfreeSecret = String(sec.cashfreeSecretKey || '');
          setRazorpayKeySecret(loadedRzpSecret);
          setPayuMerchantSalt(loadedPayuSalt);
          setCashfreeSecretKey(loadedCashfreeSecret);
        }
        // Hydrate server payment runtime cache so direct checkout verification works seamlessly
        const idToken = await getIdToken(false);
        const token = idToken || pinToken;
        if (
          loadedRzpId ||
          loadedRzpSecret ||
          loadedPayuKey ||
          loadedPayuSalt ||
          loadedCashfreeAppId ||
          loadedCashfreeSecret
        ) {
          void fetch('/api/admin/payments/config', {
            method: 'POST',
            credentials: 'same-origin',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
              razorpayKeyId: loadedRzpId,
              razorpayKeySecret: loadedRzpSecret,
              payuMerchantKey: loadedPayuKey,
              payuMerchantSalt: loadedPayuSalt,
              payuMode: loadedPayuMode,
              cashfreeAppId: loadedCashfreeAppId,
              cashfreeSecretKey: loadedCashfreeSecret,
              cashfreeMode: loadedCashfreeMode,
            }),
          }).catch(() => {});
        }
      } finally {
        if (active) setPaymentLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [authReady, isAdmin, paymentLoaded]);

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);
    const trimmed = pinInput.trim();
    if (!trimmed) {
      setPinError('Please enter your Admin PIN.');
      return;
    }
    setPinBusy(true);
    try {
      const res = await fetch('/api/admin/pin-verify', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; token?: string; message?: string };
      if (!res.ok || !data.ok) {
        setPinError(data.message || 'Incorrect Admin PIN.');
        return;
      }
      if (data.token) setPinToken(data.token);
      setPinUnlocked(true);
      setPinInput('');
    } catch {
      setPinError('Network error verifying PIN. Please try again.');
    } finally {
      setPinBusy(false);
    }
  };

  const handleLock = async () => {
    setPinUnlocked(false);
    setPinToken(null);
    await fetch('/api/admin/pin-logout', {
      method: 'POST',
      credentials: 'same-origin',
    }).catch(() => {});
  };

  if (pinChecking) {
    return (
      <div className="max-w-sm mx-auto px-4 py-20 text-center text-sm text-[#4E5369]">
        Checking admin session…
      </div>
    );
  }

  // Direct PIN Lock Screen — no setup option and no Google Sign-In button inside /arman
  if (!pinUnlocked) {
    return (
      <div className="max-w-sm mx-auto px-4 py-16 animate-fade-up">
        <form
          onSubmit={(e) => void handlePinSubmit(e)}
          className="bg-white rounded-3xl border border-[#141624]/10 p-7 shadow-[0_18px_45px_rgba(20,22,36,0.08)] space-y-5 text-center"
        >
          <div className="h-12 w-12 rounded-2xl bg-[#EEF2FF] text-[#3730A3] flex items-center justify-center mx-auto">
            <Lock className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h1 className="font-display text-2xl font-extrabold text-[#141624]">
              Admin PIN Lock
            </h1>
            <p className="text-xs text-[#4E5369] leading-relaxed">
              Enter your PIN to open the MotionFly AI management panel.
            </p>
          </div>

          <input
            type="password"
            inputMode="numeric"
            autoFocus
            required
            maxLength={32}
            placeholder="Enter PIN"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            className="w-full min-h-[48px] rounded-xl border border-[#141624]/15 bg-[#F8F9FC] px-4 text-center text-lg font-mono tracking-[0.25em] text-[#141624]"
          />

          {pinError && (
            <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-xs text-[#991B1B]">
              {pinError}
            </div>
          )}

          <button
            type="submit"
            disabled={pinBusy}
            className="w-full min-h-[46px] rounded-xl bg-[#3730A3] hover:bg-[#312E81] disabled:opacity-60 text-white text-sm font-bold cursor-pointer"
          >
            {pinBusy ? 'Verifying…' : 'Unlock Panel'}
          </button>
        </form>
      </div>
    );
  }

  const handleSeedDefaults = async () => {
    setSeeding(true);
    try {
      const batch = writeBatch(db);
      for (const legacyId of ['free', 'starter', 'pro', 'business']) {
        batch.delete(doc(db, 'plans', legacyId));
      }
      for (const p of DEFAULT_PLANS) {
        batch.set(
          doc(db, 'plans', p.id),
          { ...p, updatedAt: serverTimestamp() },
          { merge: true }
        );
      }
      await batch.commit();
      try {
        localStorage.removeItem('mf_plans_cache_v1');
        localStorage.removeItem('mf_plans_cache_v2');
        localStorage.removeItem('mf_samples_cache_v1');
        localStorage.removeItem('mf_samples_cache_v2');
      } catch {
        // ignore storage errors
      }
      flash('ok', 'Single ₹399 / 45 Videos (₹9/Video, No Expiry) plan synced and old plans removed.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'plans');
    } finally {
      setSeeding(false);
    }
  };

  const handleApproveOrder = async (order: SubscriptionOrder) => {
    const targetUser = users.find((u) => u.uid === order.userId);
    if (!targetUser) {
      flash('err', 'User profile not found for this order.');
      return;
    }
    try {
      const nextBalance = (targetUser.creditsRemaining || 0) + order.creditsGranted;
      const batch = writeBatch(db);
      batch.update(doc(db, 'subscriptions', order.id), {
        status: 'active',
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', targetUser.uid), {
        planId: order.planId,
        creditsRemaining: nextBalance,
        hasPaidPlan: order.priceInr > 0,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      const emailResult = await sendCongratsEmailWithHydration({
        kind: 'plan',
        toEmail: order.userEmail || targetUser.email,
        toName: targetUser.displayName || 'Creator',
        creditsAdded: order.creditsGranted,
        newBalance: nextBalance,
        planName: order.planName,
        amountInr: order.priceInr,
        orderId: order.id,
        paymentId: order.paymentRef || undefined,
        gateway:
          order.paymentGateway === 'razorpay'
            ? 'Razorpay'
            : order.paymentGateway === 'cashfree'
            ? 'Cashfree'
            : order.paymentGateway === 'payu'
            ? 'PayU'
            : 'Manual / UPI Approved',
      });

      flash(
        'ok',
        emailResult.emailed
          ? `Approved ${order.planName} for ${order.userEmail} (+${order.creditsGranted} credits) & sent branded confirmation email!`
          : `Approved ${order.planName} for ${order.userEmail} (+${order.creditsGranted} credits).`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `subscriptions/${order.id}`);
    }
  };

  const handleRejectOrder = async (order: SubscriptionOrder) => {
    try {
      await updateDoc(doc(db, 'subscriptions', order.id), {
        status: 'rejected',
        updatedAt: serverTimestamp(),
      });
      flash('ok', `Marked order for ${order.userEmail} as rejected.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `subscriptions/${order.id}`);
    }
  };

  const handleDeleteOrder = async (order: SubscriptionOrder) => {
    setDeletingOrderId(order.id);
    try {
      await deleteDoc(doc(db, 'subscriptions', order.id));
      setConfirmDeleteOrderId(null);
      flash('ok', `Deleted ${order.planName} order for ${order.userEmail}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `subscriptions/${order.id}`);
    } finally {
      setDeletingOrderId(null);
    }
  };

  const handleDeleteUser = async (target: UserProfile) => {
    const isProtectedAdmin =
      target.uid === user?.uid ||
      (target.email || '').toLowerCase() === ADMIN_BOOTSTRAP_EMAIL.toLowerCase();
    if (isProtectedAdmin) {
      flash('err', 'Cannot delete the active admin account.');
      setConfirmDeleteUserId(null);
      return;
    }
    setDeletingUserId(target.uid);
    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'users', target.uid));
      batch.delete(doc(db, 'trialRequests', target.uid));
      await batch.commit();
      setConfirmDeleteUserId(null);
      if (editingUserId === target.uid) setEditingUserId(null);
      flash('ok', `Deleted user ${target.email || target.displayName} from Admin Panel.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `users/${target.uid}`);
    } finally {
      setDeletingUserId(null);
    }
  };

  const sendCongratsEmailWithHydration = async (params: {
    kind?: 'credits' | 'trial' | 'plan';
    toEmail: string;
    toName: string;
    creditsAdded: number;
    newBalance: number;
    planName?: string;
    amountInr?: number;
    orderId?: string;
    paymentId?: string;
    gateway?: string;
  }): Promise<{ emailed: boolean; message?: string }> => {
    try {
      const idToken = await getIdToken(false);
      const token = idToken || pinToken;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      };

      // Hydrate Resend secrets from Firestore onto serverless runtime once per admin load
      if (!emailHydratedRef.current) {
        const [pubSnap, secSnap] = await Promise.all([
          getDoc(doc(db, 'settings', 'emailPublic')).catch(() => null),
          getDoc(doc(db, 'adminSecrets', 'email')).catch(() => null),
        ]);
        const pub = pubSnap?.exists()
          ? ({ ...DEFAULT_EMAIL_SETTINGS, ...pubSnap.data() } as Omit<EmailSettingsPublic, 'updatedAt'>)
          : { ...DEFAULT_EMAIL_SETTINGS };
        const sec = secSnap?.exists()
          ? (secSnap.data() as { resendApiKey?: string; resendWebhookSecret?: string })
          : {};
        await fetch('/api/admin/email/config', {
          method: 'POST',
          credentials: 'same-origin',
          headers,
          body: JSON.stringify({
            apiKey: String(sec.resendApiKey || ''),
            webhookSecret: String(sec.resendWebhookSecret || ''),
            fromName: pub.fromName,
            fromEmail: pub.fromEmail || 'support@motionflyai.com',
            updatesFromName: pub.updatesFromName || 'MotionFly AI',
            updatesFromEmail: pub.updatesFromEmail || 'no-reply@motionflyai.com',
            replyTo: pub.replyTo || 'support@motionflyai.com',
            inboundEnabled: pub.inboundEnabled,
            outboundEnabled: Boolean(pub.outboundEnabled || sec.resendApiKey),
            signature: {
              enabled: pub.signatureEnabled,
              layout:
                pub.signatureLayout === 'stacked' || pub.signatureLayout === 'minimal'
                  ? pub.signatureLayout
                  : 'side-by-side',
              color: pub.signatureColor,
              logoUrl: pub.signatureLogoUrl || '',
              businessName: pub.signatureBusinessName,
              tagline: pub.signatureTagline,
              phone: pub.signaturePhone,
              email: pub.signatureEmail || 'support@motionflyai.com',
              website: pub.signatureWebsite,
              address: pub.signatureAddress,
            },
          }),
        }).catch(() => {});
        emailHydratedRef.current = true;
      }

      const res = await fetch('/api/admin/email/credits-added', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          kind: params.kind || 'credits',
          toEmail: params.toEmail,
          toName: params.toName,
          creditsAdded: params.creditsAdded,
          newBalance: params.newBalance,
          planName: params.planName,
          amountInr: params.amountInr,
          orderId: params.orderId,
          paymentId: params.paymentId,
          appUrl: typeof window !== 'undefined' ? window.location.origin : 'https://motionfly-ten.vercel.app',
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; emailed?: boolean; message?: string };
      return { emailed: Boolean(res.ok && data.emailed), message: data.message };
    } catch {
      return { emailed: false, message: 'Network error sending automated email.' };
    }
  };

  const handleApproveTrialRequest = async (reqItem: TrialRequest) => {
    const targetUser = users.find((u) => u.uid === reqItem.userId);
    if (!targetUser) {
      flash('err', 'User profile not found for this trial request.');
      return;
    }
    setBusyTrialId(reqItem.id);
    try {
      const nextBalance = (targetUser.creditsRemaining || 0) + 1;
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', targetUser.uid), {
        creditsRemaining: nextBalance,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'trialRequests', reqItem.id), {
        status: 'approved',
        userNotified: false,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      const emailResult = await sendCongratsEmailWithHydration({
        kind: 'trial',
        toEmail: targetUser.email,
        toName: targetUser.displayName || reqItem.userName || 'Creator',
        creditsAdded: 1,
        newBalance: nextBalance,
      });

      if (emailResult.emailed) {
        await updateDoc(doc(db, 'trialRequests', reqItem.id), {
          congratsEmailed: true,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
        flash('ok', `Added +1 trial credit to ${targetUser.email} & sent congratulation email!`);
      } else {
        flash(
          'ok',
          `Added +1 trial credit to ${targetUser.email} (notification triggered). Email skipped: ${emailResult.message || 'Configure Resend in Mailbox tab.'}`
        );
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `trialRequests/${reqItem.id}`);
    } finally {
      setBusyTrialId(null);
    }
  };

  const handleDeclineTrialRequest = async (reqItem: TrialRequest) => {
    setBusyTrialId(reqItem.id);
    try {
      await updateDoc(doc(db, 'trialRequests', reqItem.id), {
        status: 'declined',
        updatedAt: serverTimestamp(),
      });
      flash('ok', `Declined bonus trial request from ${reqItem.userEmail}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `trialRequests/${reqItem.id}`);
    } finally {
      setBusyTrialId(null);
    }
  };

  const handleSaveUserEdit = async (u: UserProfile) => {
    const credits = Math.max(0, Math.min(100000, Math.round(Number(editCredits) || 0)));
    const safePlan = slugifyId(editPlanId || 'free', 'free');
    const added = credits - (u.creditsRemaining || 0);
    try {
      const pendingTrial = trialRequests.find((r) => r.userId === u.uid && r.status === 'pending');
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', u.uid), {
        creditsRemaining: credits,
        planId: safePlan,
        hasPaidPlan: editHasPaid,
        updatedAt: serverTimestamp(),
      });
      if (added > 0 && pendingTrial) {
        batch.update(doc(db, 'trialRequests', pendingTrial.id), {
          status: 'approved',
          userNotified: false,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setEditingUserId(null);

      // Auto-send branded congratulation email whenever admin adds credits (+1 or more)
      if (added > 0) {
        const emailResult = await sendCongratsEmailWithHydration({
          kind: pendingTrial ? 'trial' : 'credits',
          toEmail: u.email,
          toName: u.displayName || 'Creator',
          creditsAdded: added,
          newBalance: credits,
          planName: safePlan,
        });
        if (emailResult.emailed && pendingTrial) {
          await updateDoc(doc(db, 'trialRequests', pendingTrial.id), {
            congratsEmailed: true,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }
        flash(
          'ok',
          emailResult.emailed
            ? `Updated ${u.email}: +${added} credit${added === 1 ? '' : 's'} added & congratulation email sent!`
            : `Updated ${u.email}: ${credits} credits (${safePlan}). Notification sent; email skipped (${emailResult.message || 'set Resend API in Mailbox'}).`
        );
      } else {
        flash('ok', `Updated ${u.email}: ${credits} credits (${safePlan}).`);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${u.uid}`);
    }
  };

  const handleResetLegacyFreeCredits = async () => {
    const activePaidIds = new Set(orders.filter((o) => o.status === 'active' && o.priceInr > 0).map((o) => o.userId));
    const targets = users.filter((u) => {
      const isAdminRow =
        u.role === 'admin' || (u.email || '').toLowerCase() === ADMIN_BOOTSTRAP_EMAIL.toLowerCase();
      const isRealPaid = Boolean(u.hasPaidPlan) || activePaidIds.has(u.uid);
      return !isAdminRow && !isRealPaid && ((u.creditsRemaining || 0) > 0 || u.planId === 'pack45');
    });
    if (targets.length === 0) {
      setConfirmResetLegacy(false);
      flash('ok', 'No old free accounts need cleanup.');
      return;
    }
    setResettingLegacy(true);
    try {
      const chunkSize = 400;
      for (let i = 0; i < targets.length; i += chunkSize) {
        const batch = writeBatch(db);
        for (const u of targets.slice(i, i + chunkSize)) {
          batch.update(doc(db, 'users', u.uid), {
            creditsRemaining: 0,
            planId: 'free',
            hasPaidPlan: false,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      setConfirmResetLegacy(false);
      flash(
        'ok',
        `Cleaned ${targets.length} old free account${targets.length === 1 ? '' : 's'} (credits set to 0, marked unpaid).`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'users');
    } finally {
      setResettingLegacy(false);
    }
  };

  const handleAddPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      flash('err', 'Please sign in as motionflyai@gmail.com using the bottom-left sidebar button to save plans to Firestore.');
      return;
    }
    const trimmed = planName.trim();
    if (!trimmed) return;
    const id = slugifyId(trimmed, 'plan');
    try {
      await setDoc(doc(db, 'plans', id), {
        id,
        name: trimmed.slice(0, 40),
        priceInr: Math.max(0, Math.round(Number(planPrice) || 0)),
        videoCredits: Math.max(1, Math.round(Number(planCredits) || 1)),
        maxSeconds: 40,
        watermarkFree: true,
        description: (planDesc.trim() || `${planCredits} videos · Up to 40s · No watermark`).slice(0, 160),
        active: true,
        sortOrder: plans.length,
        updatedAt: serverTimestamp(),
      });
      try {
        localStorage.removeItem('mf_plans_cache_v1');
        localStorage.removeItem('mf_plans_cache_v2');
      } catch {
        // ignore
      }
      setPlanName('');
      setPlanDesc('');
      flash('ok', `Plan "${trimmed}" saved.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `plans/${id}`);
    }
  };

  const handleSavePaymentSettings = async (overrideGateway?: PaymentGatewayMode) => {
    setPaymentNotice(null);
    if (!isAdmin) {
      const msg = 'Please sign in as motionflyai@gmail.com using the bottom-left sidebar button to save payment settings.';
      setPaymentNotice({ kind: 'err', text: msg });
      flash('err', msg);
      return;
    }
    const nextActive = overrideGateway ?? activeGateway;
    const cleanRzpId = razorpayKeyId.trim().slice(0, 120);
    const cleanRzpSecret = razorpayKeySecret.trim().slice(0, 160);
    const cleanPayuKey = payuMerchantKey.trim().slice(0, 120);
    const cleanPayuSalt = payuMerchantSalt.trim().slice(0, 160);
    const cleanCashfreeAppId = cashfreeAppId.trim().slice(0, 120);
    const cleanCashfreeSecret = cashfreeSecretKey.trim().slice(0, 160);

    // Only block turning ON a gateway whose required keys haven't been entered yet (never block saving drafts)
    if (overrideGateway === 'cashfree' && (!cleanCashfreeAppId || !cleanCashfreeSecret)) {
      const msg = 'Enter Cashfree App ID & Secret Key below first, then tap Turn ON.';
      setPaymentNotice({ kind: 'err', text: msg });
      flash('err', msg);
      return;
    }
    if (overrideGateway === 'razorpay' && (!cleanRzpId || !cleanRzpSecret)) {
      const msg = 'Enter Razorpay Key ID & Key Secret below first, then tap Turn ON.';
      setPaymentNotice({ kind: 'err', text: msg });
      flash('err', msg);
      return;
    }
    if (overrideGateway === 'payu' && (!cleanPayuKey || !cleanPayuSalt)) {
      const msg = 'Enter PayU Merchant Key & Salt below first, then tap Turn ON.';
      setPaymentNotice({ kind: 'err', text: msg });
      flash('err', msg);
      return;
    }

    const nextRzpOn = nextActive === 'razorpay';
    const nextPayuOn = nextActive === 'payu';
    const nextCashfreeOn = nextActive === 'cashfree';

    const publicPayload = {
      activeGateway: nextActive,
      razorpayEnabled: nextRzpOn,
      razorpayKeyId: cleanRzpId,
      payuEnabled: nextPayuOn,
      payuMerchantKey: cleanPayuKey,
      payuMode,
      cashfreeEnabled: nextCashfreeOn,
      cashfreeAppId: cleanCashfreeAppId,
      cashfreeMode,
    };

    setSavingPayments(true);
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'settings', 'paymentPublic'), {
        ...publicPayload,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'adminSecrets', 'payment'), {
        razorpayKeySecret: cleanRzpSecret,
        payuMerchantSalt: cleanPayuSalt,
        cashfreeSecretKey: cleanCashfreeSecret,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      const idToken = await getIdToken(false);
      const token = idToken || pinToken;
      void fetch('/api/admin/payments/config', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          razorpayKeyId: cleanRzpId,
          razorpayKeySecret: cleanRzpSecret,
          payuMerchantKey: cleanPayuKey,
          payuMerchantSalt: cleanPayuSalt,
          payuMode,
          cashfreeAppId: cleanCashfreeAppId,
          cashfreeSecretKey: cleanCashfreeSecret,
          cashfreeMode,
        }),
      }).catch(() => {});

      setActiveGateway(nextActive);
      setRazorpayEnabled(nextRzpOn);
      setPayuEnabled(nextPayuOn);
      setCashfreeEnabled(nextCashfreeOn);
      setPaymentSettingsLocal(publicPayload);

      const label =
        nextActive === 'cashfree'
          ? `Cashfree (${cashfreeMode === 'sandbox' ? 'Sandbox' : 'Live'}) is now ON. All saved keys kept safe.`
          : nextActive === 'razorpay'
          ? 'Razorpay is now ON. All saved keys kept safe.'
          : nextActive === 'payu'
          ? 'PayU is now ON. All saved keys kept safe.'
          : 'Manual / UPI Note is now active. All saved keys kept safe.';
      setPaymentNotice({ kind: 'ok', text: label });
      flash('ok', label);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      const isPermissionError =
        rawMsg.toLowerCase().includes('permission') || rawMsg.toLowerCase().includes('insufficient');
      const friendly = isPermissionError
        ? 'Firestore blocked saving Cashfree! Update firestore.rules in Firebase Console (motionfly-render → Firestore Database → Rules → Publish), then click Turn ON again.'
        : `Could not save payment settings: ${rawMsg}`;
      setPaymentNotice({ kind: 'err', text: friendly });
      flash('err', friendly);
    } finally {
      setSavingPayments(false);
    }
  };

  const handleCloudinaryUpload = async (file: File) => {
    setUploadNotice(null);
    if (!file.type.startsWith('video/')) {
      setUploadNotice('Please select an MP4, WebM, or MOV video file.');
      return;
    }
    setUploadingVideo(true);
    setUploadProgress(0);
    try {
      // Use cached Firebase Admin token when signed in as motionflyai@gmail.com (avoids forced Auth refresh quota)
      const idToken = isAdmin ? await getIdToken(false) : null;
      const bearerToken = idToken || pinToken;

      const signRes = await fetch('/api/cloudinary/sign', {
        method: 'POST',
        credentials: 'same-origin',
        headers: bearerToken ? { Authorization: `Bearer ${bearerToken}` } : undefined,
      });
      const signData = (await signRes.json().catch(() => ({}))) as {
        ok?: boolean;
        cloudName?: string;
        apiKey?: string;
        timestamp?: number;
        folder?: string;
        signature?: string;
        message?: string;
        fix?: string;
      };

      if (!signRes.ok || !signData.ok || !signData.cloudName || !signData.signature) {
        setUploadNotice(
          `${signData.message || 'Cloudinary upload signature failed.'}${signData.fix ? ` ${signData.fix}` : ''}`
        );
        return;
      }

      const fd = new FormData();
      fd.append('file', file);
      fd.append('api_key', signData.apiKey || '');
      fd.append('timestamp', String(signData.timestamp || ''));
      fd.append('folder', signData.folder || 'aimotionfly/samples');
      fd.append('signature', signData.signature);

      const uploadUrl = `https://api.cloudinary.com/v1_1/${encodeURIComponent(signData.cloudName)}/video/upload`;

      const uploaded = await new Promise<{ secure_url?: string; public_id?: string; duration?: number }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', uploadUrl);
        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable) {
            setUploadProgress(Math.round((evt.loaded / evt.total) * 100));
          }
        };
        xhr.onload = () => {
          try {
            const parsed = JSON.parse(xhr.responseText || '{}') as {
              secure_url?: string;
              public_id?: string;
              duration?: number;
              error?: { message?: string };
            };
            if (xhr.status >= 200 && xhr.status < 300 && parsed.secure_url) {
              resolve(parsed);
            } else {
              reject(new Error(parsed.error?.message || `Cloudinary rejected upload (HTTP ${xhr.status}).`));
            }
          } catch {
            reject(new Error(`Unexpected response from Cloudinary (HTTP ${xhr.status}).`));
          }
        };
        xhr.onerror = () => reject(new Error('Network error while uploading to Cloudinary.'));
        xhr.send(fd);
      });

      setSampleVideoUrl(uploaded.secure_url || '');
      setSamplePublicId(uploaded.public_id || '');
      if (uploaded.duration && uploaded.duration >= 1) {
        setSampleDuration(String(Math.min(120, Math.round(uploaded.duration))));
      }
      if (uploaded.secure_url && uploaded.secure_url.includes('/video/upload/')) {
        const poster = toCloudinaryFramePoster(uploaded.secure_url);
        setSampleThumbUrl(poster || uploaded.secure_url.replace(/\.[a-z0-9]+(\?.*)?$/i, '.jpg'));
      }
      setUploadNotice('Video uploaded to Cloudinary! Fill title/script and click Save Sample Video.');
    } catch (err) {
      setUploadNotice(err instanceof Error ? err.message : 'Cloudinary upload failed.');
    } finally {
      setUploadingVideo(false);
      if (videoFileRef.current) videoFileRef.current.value = '';
    }
  };

  const handleUploadFeatureVideo = async (file: File) => {
    setFeatUploadNotice(null);
    if (!file.type.startsWith('video/')) {
      setFeatUploadNotice('Please select an MP4, WebM, or MOV video file.');
      return;
    }
    setUploadingFeatVideo(true);
    setFeatUploadProgress(0);
    try {
      const idToken = isAdmin ? await getIdToken(false) : null;
      const bearerToken = idToken || pinToken;

      const signRes = await fetch('/api/cloudinary/sign', {
        method: 'POST',
        credentials: 'same-origin',
        headers: bearerToken ? { Authorization: `Bearer ${bearerToken}` } : undefined,
      });
      const signData = (await signRes.json().catch(() => ({}))) as {
        ok?: boolean;
        cloudName?: string;
        apiKey?: string;
        timestamp?: number;
        folder?: string;
        signature?: string;
        message?: string;
        fix?: string;
      };

      if (!signRes.ok || !signData.ok || !signData.cloudName || !signData.signature) {
        setFeatUploadNotice(
          `${signData.message || 'Cloudinary upload signature failed.'}${signData.fix ? ` ${signData.fix}` : ''}`
        );
        return;
      }

      const fd = new FormData();
      fd.append('file', file);
      fd.append('api_key', signData.apiKey || '');
      fd.append('timestamp', String(signData.timestamp || ''));
      fd.append('folder', signData.folder || 'aimotionfly/samples');
      fd.append('signature', signData.signature);

      const uploadUrl = `https://api.cloudinary.com/v1_1/${encodeURIComponent(signData.cloudName)}/video/upload`;

      const uploaded = await new Promise<{ secure_url?: string }>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', uploadUrl);
        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable) {
            setFeatUploadProgress(Math.round((evt.loaded / evt.total) * 100));
          }
        };
        xhr.onload = () => {
          try {
            const parsed = JSON.parse(xhr.responseText || '{}') as {
              secure_url?: string;
              error?: { message?: string };
            };
            if (xhr.status >= 200 && xhr.status < 300 && parsed.secure_url) {
              resolve(parsed);
            } else {
              reject(new Error(parsed.error?.message || `Cloudinary rejected upload (HTTP ${xhr.status}).`));
            }
          } catch {
            reject(new Error(`Unexpected response from Cloudinary (HTTP ${xhr.status}).`));
          }
        };
        xhr.onerror = () => reject(new Error('Network error while uploading to Cloudinary.'));
        xhr.send(fd);
      });

      const url = (uploaded.secure_url || '').slice(0, 600);
      setFeatVideoUrl(url);
      setFeatUploadNotice('Uploaded! Click "Save Video" below to publish it live on the homepage.');
    } catch (err) {
      setFeatUploadNotice(err instanceof Error ? err.message : 'Cloudinary upload failed.');
    } finally {
      setUploadingFeatVideo(false);
    }
  };

  const handleSaveFeatureVideos = async () => {
    if (!isAdmin) {
      flash('err', 'Sign in as motionflyai@gmail.com in the bottom-left sidebar to save the homepage video.');
      return;
    }
    const cleanUrl = featVideoUrl.trim().slice(0, 600);
    const next = {
      scriptVideoUrl: cleanUrl,
      audioVideoUrl: cleanUrl,
      rawVideoUrl: cleanUrl,
    };
    setSavingFeatureVideos(true);
    try {
      await setDoc(doc(db, 'settings', 'featureVideos'), {
        ...next,
        updatedAt: serverTimestamp(),
      });
      setFeatureVideosLocal(next);
      flash('ok', cleanUrl ? 'Homepage auto-play video saved and live!' : 'Homepage video removed (showing animated preview).');
    } catch (err) {
      flash(
        'err',
        err instanceof Error
          ? `Could not save homepage video: ${err.message}`
          : 'Could not save homepage video.'
      );
    } finally {
      setSavingFeatureVideos(false);
    }
  };

  const handleSaveSample = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      flash('err', 'Video URL is ready — sign in as motionflyai@gmail.com using the bottom-left sidebar button to save this sample to Firestore.');
      return;
    }
    const title = sampleTitle.trim();
    if (!title) return;
    const id = `smp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const payload: Record<string, unknown> = {
      id,
      title: title.slice(0, 80),
      description: (sampleDesc.trim() || 'Sample vertical video made with MotionFly AI.').slice(0, 200),
      script: (sampleScript.trim() || title).slice(0, 1600),
      style: sampleStyle,
      durationSec: Math.max(1, Math.min(120, Math.round(Number(sampleDuration) || 15))),
      category: (sampleCategory.trim() || 'Showcase').slice(0, 40),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (sampleVideoUrl.trim()) payload.videoUrl = sampleVideoUrl.trim().slice(0, 600);
    if (samplePublicId.trim()) payload.cloudinaryPublicId = samplePublicId.trim().slice(0, 200);
    if (sampleThumbUrl.trim()) payload.thumbnailUrl = sampleThumbUrl.trim().slice(0, 600);

    try {
      await setDoc(doc(db, 'samples', id), payload);
      try {
        localStorage.removeItem('mf_samples_cache_v1');
        localStorage.removeItem('mf_samples_cache_v2');
      } catch {
        // ignore
      }
      setSampleTitle('');
      setSampleDesc('');
      setSampleScript('');
      setSampleVideoUrl('');
      setSamplePublicId('');
      setSampleThumbUrl('');
      setUploadNotice(null);
      flash('ok', `Sample video "${title}" added.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `samples/${id}`);
    }
  };

  const pendingOrdersCount = orders.filter((o) => o.status === 'pending').length;
  const activeOrders = orders.filter((o) => o.status === 'active' && (o.priceInr || 0) > 0);
  const paidUserIds = new Set(activeOrders.map((o) => o.userId));
  const classifyUser = (u: UserProfile): 'admin' | 'paid' | 'legacy_free' | 'unpaid' => {
    if (u.role === 'admin' || (u.email || '').toLowerCase() === ADMIN_BOOTSTRAP_EMAIL.toLowerCase()) {
      return 'admin';
    }
    if (Boolean(u.hasPaidPlan) || paidUserIds.has(u.uid)) {
      return 'paid';
    }
    if (
      u.planId === 'free' ||
      (u.creditsRemaining || 0) > 0 ||
      (u.totalVideosCreated || 0) > 0 ||
      Boolean(u.freeVideoUsed)
    ) {
      return 'legacy_free';
    }
    return 'unpaid';
  };
  const paidUsersCount = users.filter((u) => classifyUser(u) === 'paid').length;
  const legacyFreeUsersCount = users.filter((u) => classifyUser(u) === 'legacy_free').length;
  const legacyWithCreditsCount = users.filter(
    (u) => classifyUser(u) === 'legacy_free' && ((u.creditsRemaining || 0) > 0 || u.planId === 'pack45')
  ).length;
  const unpaidUsersCount = users.filter((u) => classifyUser(u) === 'unpaid').length;
  const nonAdminUsersCount = users.filter((u) => classifyUser(u) !== 'admin').length;
  const filteredUsers =
    userFilter === 'all' ? users : users.filter((u) => classifyUser(u) === userFilter);
  const totalVisits = Math.max(traffic.totalVisits, nonAdminUsersCount, paidUsersCount);
  const checkoutStarts = Math.max(traffic.checkoutStarts, paidUsersCount);
  const conversionRate = totalVisits > 0 ? ((paidUsersCount / totalVisits) * 100).toFixed(1) : '0.0';
  const totalRevenueInr = activeOrders.reduce((s, o) => s + (o.priceInr || 0), 0);
  const pendingWithdrawalsCount = withdrawals.filter((w) => w.status === 'pending').length;
  const pendingWithdrawalsSum = withdrawals
    .filter((w) => w.status === 'pending')
    .reduce((s, w) => s + (w.amountInr || 0), 0);
  const paidWithdrawalsSum = withdrawals
    .filter((w) => w.status === 'paid')
    .reduce((s, w) => s + (w.amountInr || 0), 0);
  const unreadTicketsCount = tickets.filter((t) => t.unreadForAdmin && t.lastSender === 'user').length;
  const unreadInboxCount = emails.filter((e) => !isDeletedEmail(e) && e.folder === 'inbox' && !e.read).length;

  const tabs: Array<{ id: AdminTab; label: string; icon: typeof Users }> = [
    { id: 'overview', label: 'Analytics', icon: Database },
    { id: 'users', label: `Users (${paidUsersCount} Paid · ${users.length})`, icon: Users },
    {
      id: 'referrals',
      label:
        pendingWithdrawalsCount > 0
          ? `Referrals & Wallet (${pendingWithdrawalsCount} Req)`
          : 'Referrals & Wallet',
      icon: Gift,
    },
    { id: 'subscriptions', label: `Orders (${activeOrders.length})`, icon: CreditCard },
    { id: 'payments', label: 'Payments', icon: Settings2 },
    { id: 'plans', label: `Plans (${plans.length})`, icon: ShieldCheck },
    { id: 'samples', label: `Samples (${samples.length})`, icon: Film },
    {
      id: 'messages',
      label: unreadInboxCount > 0 ? `Mailbox (${unreadInboxCount} New)` : 'Mailbox',
      icon: Mail,
    },
    {
      id: 'tickets',
      label:
        unreadTicketsCount > 0
          ? `Tickets (${unreadTicketsCount} New)`
          : `Tickets (${tickets.length})`,
      icon: LifeBuoy,
    },
    { id: 'director', label: 'Train AI', icon: Film },
    { id: 'faqs', label: 'FAQs', icon: HelpCircle },
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-[#0D9488]">Admin Console</p>
          <h1 className="font-display text-3xl font-extrabold text-[#141624]">MotionFly AI Management</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {notificationPermission !== 'unsupported' && (
            <button
              type="button"
              onClick={() => void enableNotifications()}
              className={`min-h-[42px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                notificationPermission === 'granted'
                  ? 'border-[#0D9488]/30 bg-[#F0FDFA] text-[#0F766E]'
                  : 'border-[#F59E0B]/40 bg-[#FFFBEB] hover:bg-[#FEF3C7] text-[#92400E]'
              }`}
            >
              <Bell className="h-3.5 w-3.5" />
              {notificationPermission === 'granted' ? 'Alerts ON' : 'Enable Alerts'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleLock()}
            className="min-h-[42px] px-3.5 rounded-xl border border-[#141624]/12 bg-white hover:bg-[#F8F9FC] text-[#141624] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Lock className="h-3.5 w-3.5" />
            Lock
          </button>
          <button
            type="button"
            disabled={seeding || !isAdmin}
            onClick={() => void handleSeedDefaults()}
            className="min-h-[42px] px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <Database className="h-4 w-4" />
            {seeding ? 'Syncing…' : 'Sync Plan (₹399 / 45)'}
          </button>
        </div>
      </div>

      {!isAdmin && (
        <div className="rounded-xl bg-[#FFFBEB] border border-[#FCD34D]/60 px-4 py-3 text-xs text-[#92400E] leading-relaxed">
          PIN unlocked. Database actions (viewing users, support emails, editing plans, saving Razorpay/PayU secrets, and uploading to Cloudinary) require your main browser session to be signed in as <strong className="font-semibold">motionflyai@gmail.com</strong>{user ? ` (currently: ${user.email})` : ' via the sidebar menu'}.
        </div>
      )}

      {dbError && (
        <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-xs text-[#991B1B] leading-relaxed">
          {dbError}
        </div>
      )}

      {liveAdminAlert && (
        <div className="rounded-xl px-4 py-3 text-xs bg-[#EEF2FF] border border-[#C7D2FE] text-[#1E1B4B] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Bell className="h-4 w-4 text-[#3730A3] shrink-0" />
            <div className="min-w-0">
              <p className="font-bold truncate">{liveAdminAlert.title}</p>
              <p className="text-[#4338CA] truncate">{liveAdminAlert.body}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setTab(liveAdminAlert.tab);
                if (liveAdminAlert.ticketId) setFocusTicketId(liveAdminAlert.ticketId);
                setLiveAdminAlert(null);
              }}
              className="min-h-[32px] px-3 rounded-lg bg-[#3730A3] text-white font-bold cursor-pointer"
            >
              Open
            </button>
            <button
              type="button"
              onClick={() => setLiveAdminAlert(null)}
              className="h-7 w-7 rounded-lg hover:bg-[#C7D2FE]/50 flex items-center justify-center cursor-pointer"
              aria-label="Dismiss alert"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {statusBanner && (
        <div
          className={`rounded-xl px-4 py-3 text-sm flex items-center gap-2 border ${
            statusBanner.kind === 'ok'
              ? 'bg-[#F0FDFA] border-[#0D9488]/25 text-[#0F766E]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
          }`}
        >
          {statusBanner.kind === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
          <span>{statusBanner.text}</span>
        </div>
      )}

      {/* Navigation tabs */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 border-b border-[#141624]/8">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`min-h-[42px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'bg-[#141624] text-white'
                  : 'text-[#4E5369] hover:text-[#141624] hover:bg-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'overview' && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
            {[
              { label: 'Website Visits', value: totalVisits.toLocaleString('en-IN'), sub: 'Unique sessions', color: 'text-[#141624]' },
              { label: 'Paid Users (Plans Sold)', value: paidUsersCount, sub: `${legacyFreeUsersCount} old free · ${nonAdminUsersCount} total`, color: 'text-[#3730A3]' },
              { label: 'Conversion Rate', value: `${conversionRate}%`, sub: 'Visits → Verified Paid', color: 'text-[#0D9488]' },
              { label: 'Total Revenue', value: `₹${totalRevenueInr.toLocaleString('en-IN')}`, sub: `${activeOrders.length} verified orders`, color: 'text-[#059669]' },
              { label: 'Referral Payouts', value: `₹${pendingWithdrawalsSum}`, sub: `Pending · ₹${paidWithdrawalsSum} paid`, color: 'text-[#B45309]' },
            ].map((stat) => (
              <div key={stat.label} className="bg-white rounded-2xl border border-[#141624]/10 p-4 sm:p-5">
                <p className="text-xs text-[#4E5369]">{stat.label}</p>
                <p className={`font-display text-2xl sm:text-3xl font-extrabold tabular-nums mt-1 ${stat.color}`}>
                  {stat.value}
                </p>
                <p className="text-[11px] text-[#737890] mt-1">{stat.sub}</p>
              </div>
            ))}
          </div>

          {/* Visual Conversion Funnel */}
          <div className="bg-white rounded-2xl border border-[#141624]/10 p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-extrabold text-[#141624]">
                  Sales Conversion Funnel
                </h2>
                <p className="text-xs text-[#4E5369]">
                  Website Visits → Checkout Started → Plan Purchased (₹399 Creator Pack)
                </p>
              </div>
              {pendingWithdrawalsCount > 0 && (
                <button
                  type="button"
                  onClick={() => setTab('referrals')}
                  className="min-h-[36px] px-3 rounded-xl bg-[#FFFBEB] border border-[#F59E0B]/40 text-[#92400E] text-xs font-bold cursor-pointer"
                >
                  {pendingWithdrawalsCount} Withdrawal Request{pendingWithdrawalsCount === 1 ? '' : 's'} →
                </button>
              )}
            </div>

            <div className="space-y-3">
              {[
                {
                  label: 'Website Visits',
                  count: totalVisits,
                  pct: 100,
                  barColor: 'from-[#2563EB] to-[#4F46E5]',
                },
                {
                  label: 'Checkout Started',
                  count: checkoutStarts,
                  pct: totalVisits > 0 ? Math.min(100, Math.round((checkoutStarts / totalVisits) * 100)) : 0,
                  barColor: 'from-[#6366F1] to-[#8B5CF6]',
                },
                {
                  label: 'Plan Purchased (₹399)',
                  count: paidUsersCount,
                  pct: totalVisits > 0 ? Math.min(100, Math.round((paidUsersCount / totalVisits) * 100)) : 0,
                  barColor: 'from-[#10B981] to-[#0D9488]',
                },
              ].map((step) => (
                <div key={step.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-[#141624]">{step.label}</span>
                    <span className="font-semibold text-[#4E5369] tabular-nums">
                      {step.count.toLocaleString('en-IN')} ({step.pct}%)
                    </span>
                  </div>
                  <div className="h-3 w-full rounded-full bg-[#F1F5F9] overflow-hidden">
                    <div
                      className={`h-full rounded-full bg-gradient-to-r ${step.barColor} transition-all duration-500`}
                      style={{ width: `${Math.max(step.count > 0 ? 4 : 0, step.pct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="grid sm:grid-cols-3 gap-3 pt-2 border-t border-[#141624]/8 text-xs text-[#4E5369]">
              <p>
                Total Videos Generated:{' '}
                <strong className="text-[#141624] tabular-nums">
                  {users.reduce((sum, u) => sum + (u.totalVideosCreated || 0), 0)}
                </strong>
              </p>
              <p>
                Total Referrals Credited:{' '}
                <strong className="text-[#059669] tabular-nums">{referrals.length}</strong>
              </p>
              <p>
                Pending Orders:{' '}
                <strong className="text-[#B45309] tabular-nums">{pendingOrdersCount}</strong>
              </p>
            </div>
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="space-y-4">
          <AdminPreApprovedProCard
            users={users}
            isAdmin={isAdmin}
            adminEmail={user?.email || ADMIN_BOOTSTRAP_EMAIL}
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${users.length})` },
                  { id: 'paid', label: `Paid ₹399 (${paidUsersCount})` },
                  { id: 'legacy_free', label: `Old Free (${legacyFreeUsersCount})` },
                  { id: 'unpaid', label: `Unpaid (${unpaidUsersCount})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setUserFilter(f.id)}
                  className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold cursor-pointer transition-colors ${
                    userFilter === f.id
                      ? 'bg-[#141624] text-white'
                      : 'bg-white border border-[#141624]/10 text-[#4E5369] hover:text-[#141624]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {isAdmin && legacyWithCreditsCount > 0 && (
              confirmResetLegacy ? (
                <div className="flex items-center gap-2 bg-[#FFFBEB] border border-[#F59E0B]/40 rounded-xl px-3 py-1.5">
                  <span className="text-xs font-semibold text-[#92400E]">
                    Zero credits for {legacyWithCreditsCount} old free user{legacyWithCreditsCount === 1 ? '' : 's'}?
                  </span>
                  <button
                    type="button"
                    disabled={resettingLegacy}
                    onClick={() => void handleResetLegacyFreeCredits()}
                    className="min-h-[30px] px-2.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                  >
                    {resettingLegacy ? 'Cleaning…' : 'Confirm Reset'}
                  </button>
                  <button
                    type="button"
                    disabled={resettingLegacy}
                    onClick={() => setConfirmResetLegacy(false)}
                    className="min-h-[30px] px-2 rounded-lg text-[#737890] text-xs font-semibold hover:bg-white cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmResetLegacy(true)}
                  className="min-h-[34px] px-3 rounded-xl border border-[#F59E0B]/40 bg-[#FFFBEB] hover:bg-[#FEF3C7] text-[#92400E] text-xs font-semibold cursor-pointer"
                >
                  Reset Old Free Credits ({legacyWithCreditsCount})
                </button>
              )
            )}
          </div>

          <div className="bg-white rounded-2xl border border-[#141624]/10 overflow-x-auto">
            <table className="w-full text-sm text-left min-w-[780px]">
              <thead>
                <tr className="border-b border-[#141624]/8 text-xs text-[#737890]">
                  <th className="py-3 px-4 font-medium">User</th>
                  <th className="py-3 px-4 font-medium">Plan Status</th>
                  <th className="py-3 px-4 font-medium">Videos (Left / Made)</th>
                  <th className="py-3 px-4 font-medium">Wallet</th>
                  <th className="py-3 px-4 font-medium">Referrals</th>
                  <th className="py-3 px-4 font-medium">Joined</th>
                  <th className="py-3 px-4 font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#141624]/6">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-sm text-[#4E5369]">
                      {isAdmin
                        ? 'No users match this filter.'
                        : 'Sign in as motionflyai@gmail.com in the bottom-left sidebar to load registered users.'}
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => {
                    const isEditing = editingUserId === u.uid;
                    const userTier = classifyUser(u);
                    const badgeClass =
                      userTier === 'admin'
                        ? 'bg-[#EEF2FF] text-[#3730A3]'
                        : userTier === 'paid'
                        ? 'bg-[#ECFDF5] text-[#059669]'
                        : userTier === 'legacy_free'
                        ? 'bg-[#FFFBEB] text-[#B45309]'
                        : 'bg-[#F1F5F9] text-[#64748B]';
                    const badgeLabel =
                      userTier === 'admin'
                        ? 'Admin'
                        : u.proSource === 'admin_grant' && u.hasPaidPlan
                        ? 'Pro (Granted)'
                        : userTier === 'paid'
                        ? 'Paid ₹399'
                        : userTier === 'legacy_free'
                        ? 'Old Free'
                        : 'Unpaid';
                    return (
                      <tr key={u.uid}>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            {u.photoURL ? (
                              <img
                                src={u.photoURL}
                                alt={u.displayName}
                                referrerPolicy="no-referrer"
                                className="h-8 w-8 rounded-full object-cover border border-[#141624]/10 shrink-0"
                              />
                            ) : (
                              <div className="h-8 w-8 rounded-full bg-[#EEF2FF] text-[#3730A3] text-xs font-bold flex items-center justify-center shrink-0">
                                {(u.displayName || u.email || 'U')[0].toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="font-semibold text-[#141624] truncate">{u.displayName}</p>
                              <p className="text-xs text-[#737890] truncate">{u.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          {isEditing ? (
                            <div className="flex flex-col gap-1.5">
                              <select
                                value={editHasPaid ? 'paid' : 'unpaid'}
                                onChange={(e) => {
                                  const nextPaid = e.target.value === 'paid';
                                  setEditHasPaid(nextPaid);
                                  setEditPlanId(nextPaid ? 'pack45' : 'free');
                                }}
                                className="w-28 min-h-[32px] rounded-lg border border-[#141624]/15 px-2 text-xs bg-white"
                              >
                                <option value="unpaid">Unpaid / Free</option>
                                <option value="paid">Paid ₹399</option>
                              </select>
                              <input
                                type="text"
                                value={editPlanId}
                                onChange={(e) => setEditPlanId(e.target.value)}
                                className="w-28 min-h-[30px] rounded-lg border border-[#141624]/15 px-2 text-[11px]"
                              />
                            </div>
                          ) : (
                            <div className="space-y-0.5">
                              <span className={`inline-block text-xs font-bold px-2.5 py-1 rounded-full whitespace-nowrap ${badgeClass}`}>
                                {badgeLabel}
                              </span>
                              {u.proExpiresAt && typeof u.proExpiresAt.toMillis === 'function' && (
                                <p
                                  className={`text-[10px] font-medium whitespace-nowrap ${
                                    u.proExpiresAt.toMillis() < Date.now() ? 'text-[#B91C1C]' : 'text-[#737890]'
                                  }`}
                                >
                                  {u.proExpiresAt.toMillis() < Date.now() ? 'Expired ' : 'Till '}
                                  {formatTimestamp(u.proExpiresAt)}
                                </p>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 tabular-nums">
                          {isEditing ? (
                            <input
                              type="number"
                              min={0}
                              value={editCredits}
                              onChange={(e) => setEditCredits(e.target.value)}
                              className="w-20 min-h-[36px] rounded-lg border border-[#141624]/15 px-2 text-xs"
                            />
                          ) : (
                            <span className="text-xs font-semibold text-[#141624]">
                              {u.creditsRemaining} left ·{' '}
                              <span className="text-[#4E5369]">{u.totalVideosCreated} made</span>
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 tabular-nums font-semibold text-[#059669]">
                          ₹{u.walletBalanceInr || 0}
                        </td>
                        <td className="py-3 px-4 tabular-nums text-[#3730A3] font-semibold">
                          {u.totalReferrals || 0}
                        </td>
                        <td className="py-3 px-4 text-xs text-[#737890] whitespace-nowrap">
                          {formatTimestamp(u.createdAt)}
                        </td>
                        <td className="py-3 px-4">
                          {isEditing ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleSaveUserEdit(u)}
                                className="min-h-[34px] px-3 rounded-lg bg-[#0D9488] text-white text-xs font-semibold cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingUserId(null)}
                                aria-label="Cancel edit"
                                className="min-h-[34px] px-2 rounded-lg text-[#737890] cursor-pointer"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>
                          ) : confirmDeleteUserId === u.uid ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={deletingUserId === u.uid}
                                onClick={() => void handleDeleteUser(u)}
                                className="min-h-[32px] px-2.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                              >
                                {deletingUserId === u.uid ? 'Deleting…' : 'Delete'}
                              </button>
                              <button
                                type="button"
                                disabled={deletingUserId === u.uid}
                                onClick={() => setConfirmDeleteUserId(null)}
                                aria-label="Cancel delete user"
                                className="h-8 w-8 rounded-lg flex items-center justify-center text-[#737890] hover:bg-[#F1F5F9] cursor-pointer"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmDeleteUserId(null);
                                  setEditingUserId(u.uid);
                                  setEditCredits(String(u.creditsRemaining));
                                  setEditPlanId(u.planId);
                                  setEditHasPaid(userTier === 'paid');
                                }}
                                className="text-xs font-semibold text-[#3730A3] hover:underline cursor-pointer whitespace-nowrap"
                              >
                                Edit Plan
                              </button>
                              {u.uid !== user?.uid &&
                                (u.email || '').toLowerCase() !== ADMIN_BOOTSTRAP_EMAIL.toLowerCase() && (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteUserId(u.uid)}
                                    aria-label={`Delete user ${u.email}`}
                                    title="Delete user"
                                    className="h-8 w-8 rounded-lg flex items-center justify-center text-[#737890] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition-colors cursor-pointer shrink-0"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'referrals' && (
        <AdminReferralsTab
          referrals={referrals}
          withdrawals={withdrawals}
          users={users}
          flash={flash}
        />
      )}

      {tab === 'subscriptions' && (
        <div className="bg-white rounded-2xl border border-[#141624]/10 overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[680px]">
            <thead>
              <tr className="border-b border-[#141624]/8 text-xs text-[#737890]">
                <th className="py-3 px-4 font-medium">User</th>
                <th className="py-3 px-4 font-medium">Plan</th>
                <th className="py-3 px-4 font-medium">Amount / Credits</th>
                <th className="py-3 px-4 font-medium">Note</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#141624]/6">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-[#4E5369]">
                    No subscription orders yet.
                  </td>
                </tr>
              ) : (
                orders.map((o) => (
                  <tr key={o.id}>
                    <td className="py-3 px-4 text-xs font-medium text-[#141624]">{o.userEmail}</td>
                    <td className="py-3 px-4 font-semibold">{o.planName}</td>
                    <td className="py-3 px-4 tabular-nums text-xs">
                      ₹{o.priceInr} · +{o.creditsGranted} videos
                    </td>
                    <td className="py-3 px-4 text-xs text-[#4E5369] max-w-[200px] truncate">
                      {o.paymentRef ? `${(o.paymentGateway || 'paid').toUpperCase()} · ${o.paymentRef}` : o.paymentNote || '—'}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`text-xs font-bold capitalize ${
                          o.status === 'active'
                            ? 'text-[#0D9488]'
                            : o.status === 'pending'
                            ? 'text-[#B45309]'
                            : 'text-[#B91C1C]'
                        }`}
                      >
                        {o.status}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      {confirmDeleteOrderId === o.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={deletingOrderId === o.id}
                            onClick={() => void handleDeleteOrder(o)}
                            className="min-h-[32px] px-2.5 rounded-lg bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-60 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                          >
                            {deletingOrderId === o.id ? 'Deleting…' : 'Delete'}
                          </button>
                          <button
                            type="button"
                            disabled={deletingOrderId === o.id}
                            onClick={() => setConfirmDeleteOrderId(null)}
                            aria-label="Cancel delete order"
                            className="h-8 w-8 rounded-lg flex items-center justify-center text-[#737890] hover:bg-[#F1F5F9] cursor-pointer"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      ) : o.status === 'pending' ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleApproveOrder(o)}
                            className="min-h-[34px] px-3 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRejectOrder(o)}
                            className="min-h-[34px] px-2.5 rounded-lg border border-[#FECACA] text-[#B91C1C] text-xs font-semibold cursor-pointer"
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteOrderId(o.id)}
                            aria-label={`Delete order for ${o.userEmail}`}
                            title="Delete order"
                            className="h-8 w-8 rounded-lg flex items-center justify-center text-[#737890] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition-colors cursor-pointer shrink-0"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs text-[#737890] whitespace-nowrap">
                            {formatTimestamp(o.updatedAt)}
                          </span>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteOrderId(o.id)}
                            aria-label={`Delete order for ${o.userEmail}`}
                            title="Delete order"
                            className="h-8 w-8 rounded-lg flex items-center justify-center text-[#737890] hover:text-[#DC2626] hover:bg-[#FEF2F2] transition-colors cursor-pointer shrink-0"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'payments' && (
        <div className="space-y-6">
          {/* Active Gateway Switcher */}
          <div className="bg-white rounded-2xl border border-[#141624]/10 p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-extrabold text-[#141624]">
                  Active Payment Gateway
                </h2>
                <p className="text-xs text-[#4E5369] mt-0.5">
                  Save keys once in any gateway below — tap whichever gateway you want ON. Saved keys never erase when switching.
                </p>
              </div>
              <span className="text-xs font-bold px-3 py-1 rounded-full bg-[#ECFDF5] text-[#059669] uppercase tracking-wider">
                Live: {paymentSettings.activeGateway === 'none' ? 'Manual / UPI' : paymentSettings.activeGateway}
              </span>
            </div>

            {paymentNotice && (
              <div
                className={`rounded-xl px-4 py-3 text-xs font-semibold flex items-start gap-2 border ${
                  paymentNotice.kind === 'ok'
                    ? 'bg-[#F0FDFA] border-[#0D9488]/30 text-[#0F766E]'
                    : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                }`}
              >
                {paymentNotice.kind === 'ok' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <span>{paymentNotice.text}</span>
              </div>
            )}

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                {
                  id: 'cashfree' as PaymentGatewayMode,
                  title: 'Cashfree',
                  desc: 'UPI, Cards, Netbanking modal checkout',
                  saved: Boolean(cashfreeAppId.trim() && cashfreeSecretKey.trim()),
                },
                {
                  id: 'razorpay' as PaymentGatewayMode,
                  title: 'Razorpay',
                  desc: 'UPI, Cards, Netbanking popup checkout',
                  saved: Boolean(razorpayKeyId.trim() && razorpayKeySecret.trim()),
                },
                {
                  id: 'payu' as PaymentGatewayMode,
                  title: 'PayU',
                  desc: 'PayU India hosted checkout',
                  saved: Boolean(payuMerchantKey.trim() && payuMerchantSalt.trim()),
                },
                {
                  id: 'none' as PaymentGatewayMode,
                  title: 'Manual / UPI Note',
                  desc: 'Users submit UPI ref for approval',
                  saved: true,
                },
              ].map((opt) => {
                const isOn = activeGateway === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={savingPayments}
                    onClick={() => void handleSavePaymentSettings(opt.id)}
                    className={`rounded-2xl p-4 text-left border transition-all cursor-pointer disabled:opacity-60 space-y-1.5 ${
                      isOn
                        ? 'border-[#0D9488] bg-[#F0FDFA] ring-2 ring-[#0D9488]/20'
                        : 'border-[#141624]/12 bg-[#F8F9FC]/60 hover:border-[#3730A3]/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-sm font-extrabold text-[#141624]">
                        {opt.title}
                      </span>
                      <span
                        className={`text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${
                          isOn
                            ? 'bg-[#0D9488] text-white'
                            : opt.saved && opt.id !== 'none'
                            ? 'bg-[#EEF2FF] text-[#3730A3]'
                            : 'text-[#737890]'
                        }`}
                      >
                        {isOn ? 'ON' : opt.saved && opt.id !== 'none' ? 'Ready' : 'OFF'}
                      </span>
                    </div>
                    <p className="text-xs text-[#4E5369] leading-relaxed">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Uniform Gateway Key Cards (keys stay saved permanently) */}
          <div className="grid lg:grid-cols-3 gap-5">
            {/* Cashfree Config */}
            <div
              className={`bg-white rounded-2xl border p-5 space-y-4 ${
                activeGateway === 'cashfree'
                  ? 'border-[#0D9488]/50 ring-2 ring-[#0D9488]/15'
                  : 'border-[#141624]/10'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-extrabold text-[#141624]">Cashfree</h3>
                  <p className="text-[11px] text-[#4E5369]">App ID &amp; Secret Key</p>
                </div>
                {activeGateway === 'cashfree' ? (
                  <span className="min-h-[34px] px-3 rounded-lg bg-[#0D9488] text-white text-xs font-bold inline-flex items-center">
                    ON
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={savingPayments}
                    onClick={() => void handleSavePaymentSettings('cashfree')}
                    className="min-h-[34px] px-3 rounded-lg bg-[#F8F9FC] border border-[#141624]/15 hover:border-[#0D9488] hover:text-[#0D9488] text-[#141624] text-xs font-bold cursor-pointer whitespace-nowrap disabled:opacity-60"
                  >
                    Turn ON
                  </button>
                )}
              </div>

              <div className="space-y-3">
                <div className="space-y-1">
                  <label htmlFor="cf-app-id" className="block text-xs font-semibold text-[#141624]">
                    Cashfree App ID
                  </label>
                  <input
                    id="cf-app-id"
                    type="text"
                    maxLength={120}
                    placeholder="Enter App ID"
                    value={cashfreeAppId}
                    onChange={(e) => setCashfreeAppId(e.target.value)}
                    className="w-full min-h-[40px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3 text-sm font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="cf-secret-key" className="block text-xs font-semibold text-[#141624]">
                    Cashfree Secret Key
                  </label>
                  <div className="relative">
                    <input
                      id="cf-secret-key"
                      type={showCashfreeSecret ? 'text' : 'password'}
                      maxLength={160}
                      placeholder="cfsk_ma_prod_..."
                      value={cashfreeSecretKey}
                      onChange={(e) => setCashfreeSecretKey(e.target.value)}
                      className="w-full min-h-[40px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] pl-3 pr-10 text-sm font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowCashfreeSecret((v) => !v)}
                      aria-label={showCashfreeSecret ? 'Hide Cashfree secret key' : 'Show Cashfree secret key'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#737890] hover:text-[#141624] cursor-pointer"
                    >
                      {showCashfreeSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="cf-mode" className="block text-xs font-semibold text-[#141624]">
                    Mode
                  </label>
                  <select
                    id="cf-mode"
                    value={cashfreeMode}
                    onChange={(e) =>
                      setCashfreeMode(e.target.value === 'sandbox' ? 'sandbox' : 'production')
                    }
                    className="w-full min-h-[40px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3 text-sm"
                  >
                    <option value="production">Live Production</option>
                    <option value="sandbox">Sandbox / Test</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Razorpay Config */}
            <div
              className={`bg-white rounded-2xl border p-5 space-y-4 ${
                activeGateway === 'razorpay'
                  ? 'border-[#0D9488]/50 ring-2 ring-[#0D9488]/15'
                  : 'border-[#141624]/10'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-extrabold text-[#141624]">Razorpay</h3>
                  <p className="text-[11px] text-[#4E5369]">Key ID &amp; Key Secret</p>
                </div>
                {activeGateway === 'razorpay' ? (
                  <span className="min-h-[34px] px-3 rounded-lg bg-[#0D9488] text-white text-xs font-bold inline-flex items-center">
                    ON
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={savingPayments}
                    onClick={() => void handleSavePaymentSettings('razorpay')}
                    className="min-h-[34px] px-3 rounded-lg bg-[#F8F9FC] border border-[#141624]/15 hover:border-[#0D9488] hover:text-[#0D9488] text-[#141624] text-xs font-bold cursor-pointer whitespace-nowrap disabled:opacity-60"
                  >
                    Turn ON
                  </button>
                )}
              </div>

              <div className="space-y-3">
                <div className="space-y-1">
                  <label htmlFor="rzp-key-id" className="block text-xs font-semibold text-[#141624]">
                    Razorpay Key ID (public)
                  </label>
                  <input
                    id="rzp-key-id"
                    type="text"
                    maxLength={120}
                    placeholder="rzp_live_xxxxxxxx or rzp_test_xxxxxxxx"
                    value={razorpayKeyId}
                    onChange={(e) => setRazorpayKeyId(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="rzp-key-secret" className="block text-xs font-semibold text-[#141624]">
                    Razorpay Key Secret (admin-only)
                  </label>
                  <div className="relative">
                    <input
                      id="rzp-key-secret"
                      type={showRzpSecret ? 'text' : 'password'}
                      maxLength={160}
                      placeholder="Stored in admin-only collection"
                      value={razorpayKeySecret}
                      onChange={(e) => setRazorpayKeySecret(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] pl-3.5 pr-10 text-sm font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowRzpSecret((v) => !v)}
                      aria-label={showRzpSecret ? 'Hide Razorpay secret' : 'Show Razorpay secret'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#737890] hover:text-[#141624] cursor-pointer"
                    >
                      {showRzpSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* PayU Config */}
            <div
              className={`bg-white rounded-2xl border p-5 space-y-4 ${
                activeGateway === 'payu'
                  ? 'border-[#0D9488]/50 ring-2 ring-[#0D9488]/15'
                  : 'border-[#141624]/10'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-extrabold text-[#141624]">PayU</h3>
                  <p className="text-[11px] text-[#4E5369]">Merchant Key &amp; Salt</p>
                </div>
                {activeGateway === 'payu' ? (
                  <span className="min-h-[34px] px-3 rounded-lg bg-[#0D9488] text-white text-xs font-bold inline-flex items-center">
                    ON
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={savingPayments}
                    onClick={() => void handleSavePaymentSettings('payu')}
                    className="min-h-[34px] px-3 rounded-lg bg-[#F8F9FC] border border-[#141624]/15 hover:border-[#0D9488] hover:text-[#0D9488] text-[#141624] text-xs font-bold cursor-pointer whitespace-nowrap disabled:opacity-60"
                  >
                    Turn ON
                  </button>
                )}
              </div>

              <div className="space-y-3">
                <div className="space-y-1">
                  <label htmlFor="payu-key" className="block text-xs font-semibold text-[#141624]">
                    PayU Merchant Key (public)
                  </label>
                  <input
                    id="payu-key"
                    type="text"
                    maxLength={120}
                    placeholder="Enter PayU merchant key"
                    value={payuMerchantKey}
                    onChange={(e) => setPayuMerchantKey(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="payu-salt" className="block text-xs font-semibold text-[#141624]">
                    PayU Merchant Salt (admin-only)
                  </label>
                  <div className="relative">
                    <input
                      id="payu-salt"
                      type={showPayuSalt ? 'text' : 'password'}
                      maxLength={160}
                      placeholder="Stored in admin-only collection"
                      value={payuMerchantSalt}
                      onChange={(e) => setPayuMerchantSalt(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] pl-3.5 pr-10 text-sm font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPayuSalt((v) => !v)}
                      aria-label={showPayuSalt ? 'Hide PayU salt' : 'Show PayU salt'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#737890] hover:text-[#141624] cursor-pointer"
                    >
                      {showPayuSalt ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="payu-mode" className="block text-xs font-semibold text-[#141624]">
                    Environment Mode
                  </label>
                  <select
                    id="payu-mode"
                    value={payuMode}
                    onChange={(e) => setPayuMode(e.target.value === 'live' ? 'live' : 'test')}
                    className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
                  >
                    <option value="test">Test / Sandbox</option>
                    <option value="live">Live Production</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          <div className="bg-[#F8F9FC] rounded-2xl border border-[#141624]/10 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-xs text-[#4E5369] leading-relaxed max-w-2xl">
              Private secrets (<span className="font-mono">Key Secret</span> / <span className="font-mono">Merchant Salt</span> / <span className="font-mono">Cashfree Secret Key</span>) are isolated inside an admin-only Firestore document and never exposed to users. For automated server-side verification on Vercel, also set <span className="font-mono">CASHFREE_SECRET_KEY</span>, <span className="font-mono">RAZORPAY_KEY_SECRET</span>, or <span className="font-mono">PAYU_MERCHANT_SALT</span> in your Vercel Environment Variables.
            </p>
            <button
              type="button"
              disabled={savingPayments}
              onClick={() => void handleSavePaymentSettings()}
              className="min-h-[44px] px-6 rounded-xl bg-[#3730A3] hover:bg-[#312E81] disabled:opacity-60 text-white text-sm font-bold cursor-pointer whitespace-nowrap shrink-0"
            >
              {savingPayments ? 'Saving…' : 'Save All Keys'}
            </button>
          </div>

          <AdminGeoPricingCard pinToken={pinToken} />
          <AdminMediaLibrariesCard pinToken={pinToken} />
        </div>
      )}

      {tab === 'plans' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form onSubmit={(e) => void handleAddPlan(e)} className="lg:col-span-5 bg-white rounded-2xl border border-[#141624]/10 p-5 space-y-3 h-fit">
            <h2 className="font-display text-lg font-bold text-[#141624]">Create / Update Plan</h2>
            <input
              type="text"
              required
              placeholder="Plan name (e.g. Agency)"
              value={planName}
              onChange={(e) => setPlanName(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                min={0}
                required
                placeholder="Price INR"
                value={planPrice}
                onChange={(e) => setPlanPrice(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
              />
              <input
                type="number"
                min={1}
                required
                placeholder="Video credits"
                value={planCredits}
                onChange={(e) => setPlanCredits(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
              />
            </div>
            <input
              type="text"
              maxLength={160}
              placeholder="Short description"
              value={planDesc}
              onChange={(e) => setPlanDesc(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
            />
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Save Plan
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {plans.map((p) => (
              <div key={p.id} className="bg-white rounded-2xl border border-[#141624]/10 p-4 flex items-center justify-between gap-4">
                <div>
                  <p className="font-display text-base font-bold text-[#141624]">
                    {p.name} <span className="text-[#3730A3] tabular-nums ml-1">₹{p.priceInr}</span>
                  </p>
                  <p className="text-xs text-[#4E5369] tabular-nums">
                    {p.videoCredits} videos · Max {p.maxSeconds}s · ID: {p.id}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void deleteDoc(doc(db, 'plans', p.id))}
                  aria-label={`Delete ${p.name}`}
                  className="h-9 w-9 rounded-lg flex items-center justify-center text-[#737890] hover:text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'samples' && (
        <div className="space-y-6">
          {/* Single Homepage Auto-Play Video */}
          <div className="bg-white rounded-2xl border border-[#141624]/10 p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-extrabold text-[#141624]">
                  Homepage Auto-Play Video (Landscape 16:9)
                </h2>
                <p className="text-xs text-[#4E5369] mt-0.5">
                  Upload or paste 1 landscape (16:9) MP4/WebM video. It auto-plays muted on loop with a Sound On/Off button for users.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {featVideoUrl && (
                  <button
                    type="button"
                    onClick={() => setFeatVideoUrl('')}
                    className="min-h-[42px] px-4 rounded-xl border border-[#FECACA] text-[#B91C1C] hover:bg-[#FEF2F2] text-xs font-bold cursor-pointer"
                  >
                    Remove
                  </button>
                )}
                <button
                  type="button"
                  disabled={savingFeatureVideos}
                  onClick={() => void handleSaveFeatureVideos()}
                  className="min-h-[42px] px-5 rounded-xl bg-[#3730A3] hover:bg-[#312E81] disabled:opacity-60 text-white text-xs font-bold cursor-pointer whitespace-nowrap shrink-0"
                >
                  {savingFeatureVideos ? 'Saving…' : 'Save Video'}
                </button>
              </div>
            </div>

            {featUploadNotice && (
              <p className="text-xs text-[#141624] bg-[#F8F9FC] rounded-xl border border-[#141624]/10 px-3.5 py-2.5">
                {featUploadNotice}
              </p>
            )}

            <div className="grid sm:grid-cols-12 gap-5 items-center">
              <div className="sm:col-span-5 flex justify-center">
                {featVideoUrl && /^https?:\/\//i.test(featVideoUrl.trim()) ? (
                  <div className="aspect-video w-full rounded-2xl overflow-hidden bg-[#0B0E1D] border border-[#141624]/10 shadow-md">
                    <video
                      key={featVideoUrl.trim()}
                      src={featVideoUrl.trim()}
                      autoPlay
                      muted
                      loop
                      playsInline
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <div className="aspect-video w-full rounded-2xl border border-dashed border-[#141624]/15 bg-[#F8F9FC] flex items-center justify-center text-xs text-[#737890] px-4 text-center">
                    No landscape video set yet — upload 16:9 MP4/WebM
                  </div>
                )}
              </div>

              <div className="sm:col-span-7 space-y-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#141624]">
                    Video URL (auto-filled after upload or paste direct MP4/WebM link)
                  </label>
                  <input
                    type="url"
                    placeholder="https://res.cloudinary.com/.../video.mp4"
                    value={featVideoUrl}
                    onChange={(e) => setFeatVideoUrl(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-xs"
                  />
                </div>

                <label className="min-h-[42px] px-5 rounded-xl bg-[#141624] hover:bg-[#1E2238] text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer">
                  <CloudUpload className="h-4 w-4" />
                  {uploadingFeatVideo ? `Uploading ${featUploadProgress}%…` : 'Upload Video to Cloudinary'}
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                    disabled={uploadingFeatVideo}
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleUploadFeatureVideo(f);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="grid lg:grid-cols-12 gap-6">
          <form onSubmit={(e) => void handleSaveSample(e)} className="lg:col-span-5 bg-white rounded-2xl border border-[#141624]/10 p-5 space-y-3.5 h-fit">
            <h2 className="font-display text-lg font-bold text-[#141624]">Add Sample Video</h2>

            {/* Direct Cloudinary Upload button */}
            <input
              ref={videoFileRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleCloudinaryUpload(file);
              }}
            />
            <div className="rounded-xl border border-dashed border-[#3730A3]/35 bg-[#3730A3]/[0.03] p-4 space-y-2 text-center">
              <button
                type="button"
                disabled={uploadingVideo}
                onClick={() => videoFileRef.current?.click()}
                className="min-h-[44px] px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <CloudUpload className="h-4 w-4" />
                {uploadingVideo ? `Uploading ${uploadProgress}%…` : 'Upload Video to Cloudinary'}
              </button>
              <p className="text-[11px] text-[#4E5369]">
                Direct signed upload (bypasses Vercel 4.5 MB limit)
              </p>
              {uploadingVideo && (
                <div className="h-1.5 w-full rounded-full bg-[#141624]/10 overflow-hidden">
                  <div
                    className="h-full bg-[#0D9488] transition-all"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              )}
              {uploadNotice && (
                <p className="text-xs text-[#141624] bg-white rounded-lg border border-[#141624]/10 p-2 text-left leading-relaxed">
                  {uploadNotice}
                </p>
              )}
            </div>

            <input
              type="text"
              required
              maxLength={80}
              placeholder="Sample title"
              value={sampleTitle}
              onChange={(e) => setSampleTitle(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                maxLength={40}
                placeholder="Category"
                value={sampleCategory}
                onChange={(e) => setSampleCategory(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
              />
              <input
                type="number"
                min={1}
                max={120}
                placeholder="Seconds"
                value={sampleDuration}
                onChange={(e) => setSampleDuration(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
              />
            </div>
            <select
              value={sampleStyle}
              onChange={(e) => setSampleStyle(e.target.value as StylePreset)}
              className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
            >
              <option value="clean">Style: Clean</option>
              <option value="bold">Style: Bold</option>
              <option value="infographic">Style: Infographic</option>
              <option value="auto">Style: Auto</option>
            </select>
            <input
              type="url"
              placeholder="Video URL (auto-filled after Cloudinary upload)"
              value={sampleVideoUrl}
              onChange={(e) => setSampleVideoUrl(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-xs"
            />
            <textarea
              rows={2}
              maxLength={200}
              placeholder="Short description"
              value={sampleDesc}
              onChange={(e) => setSampleDesc(e.target.value)}
              className="w-full rounded-xl border border-[#141624]/14 bg-[#F8F9FC] p-3 text-sm resize-none"
            />
            <textarea
              rows={3}
              maxLength={1600}
              placeholder="Script shown when users click 'Try this script'"
              value={sampleScript}
              onChange={(e) => setSampleScript(e.target.value)}
              className="w-full rounded-xl border border-[#141624]/14 bg-[#F8F9FC] p-3 text-sm resize-none"
            />
            <button
              type="submit"
              className="w-full min-h-[44px] rounded-xl bg-[#0D9488] hover:bg-[#0F766E] text-white text-sm font-semibold cursor-pointer"
            >
              Save Sample Video
            </button>
          </form>

          <div className="lg:col-span-7 grid sm:grid-cols-2 gap-4 h-fit">
            {samples.map((s) => {
              const adminPoster = toCloudinaryFramePoster(s.thumbnailUrl) || toCloudinaryFramePoster(s.videoUrl) || s.thumbnailUrl || undefined;
              return (
              <div key={s.id} className="bg-white rounded-2xl border border-[#141624]/10 overflow-hidden flex flex-col">
                {s.videoUrl ? (
                  <video src={s.videoUrl} poster={adminPoster} controls preload="metadata" className="w-full aspect-video bg-[#141624] object-cover" />
                ) : adminPoster ? (
                  <img src={adminPoster} alt={s.title} referrerPolicy="no-referrer" className="w-full aspect-video object-cover" />
                ) : null}
                <div className="p-4 flex items-start justify-between gap-2 flex-1">
                  <div className="min-w-0">
                    <p className="font-display text-sm font-bold text-[#141624] truncate">{s.title}</p>
                    <p className="text-xs text-[#4E5369] tabular-nums">
                      {s.category} · {s.durationSec}s · {s.style}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void deleteDoc(doc(db, 'samples', s.id))
                        .then(() => {
                          try {
                            localStorage.removeItem('mf_samples_cache_v1');
                            localStorage.removeItem('mf_samples_cache_v2');
                          } catch {
                            // ignore
                          }
                          flash('ok', `Sample video "${s.title}" deleted.`);
                        })
                        .catch(() => flash('err', `Could not delete "${s.title}".`));
                    }}
                    aria-label={`Delete ${s.title}`}
                    className="h-9 w-9 rounded-lg flex items-center justify-center text-[#737890] hover:text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer shrink-0"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
              );
            })}
          </div>
        </div>
        </div>
      )}

      {tab === 'messages' && (
        <div className="space-y-6">
          <AdminMailboxTab
            pinToken={pinToken}
            flash={flash}
            emails={emails}
            emailsLoaded={emailsLoaded}
            tickets={tickets}
          />

          {messages.length > 0 && (
            <div className="space-y-2.5 pt-2 border-t border-[#141624]/10">
              <p className="text-xs font-bold uppercase tracking-wider text-[#737890]">
                Contact Form Submissions ({messages.length})
              </p>
              {messages.map((m) => (
                <div key={m.id} className="bg-white rounded-2xl border border-[#141624]/10 p-4 flex items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="font-semibold text-sm text-[#141624]">
                      {m.name} <span className="font-normal text-[#737890]">· {m.email}</span>
                    </p>
                    <p className="text-sm text-[#4E5369] leading-relaxed">{m.message}</p>
                    <p className="text-[11px] text-[#737890]">{formatTimestamp(m.createdAt)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void deleteDoc(doc(db, 'contactMessages', m.id))}
                    aria-label="Delete message"
                    className="h-9 w-9 rounded-lg flex items-center justify-center text-[#737890] hover:text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer shrink-0"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'tickets' && (
        <AdminTicketsTab
          pinToken={pinToken}
          flash={flash}
          tickets={tickets}
          ticketsError={ticketsError}
          focusTicketId={focusTicketId}
          onClearFocusTicket={() => setFocusTicketId(null)}
        />
      )}

      {tab==='director' && <TrainDirector />}
      {tab === 'faqs' && <AdminFaqsTab flash={flash} />}
    </div>
  );
}
