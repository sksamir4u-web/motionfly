import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  browserLocalPersistence,
  inMemoryPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  runTransaction,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  testFirestoreConnection,
} from './firebase.ts';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  DEFAULT_FEATURE_VIDEOS,
  DEFAULT_PAYMENT_SETTINGS,
  DEFAULT_PLANS,
  type FeatureVideosSettings,
  type PaymentSettingsPublic,
  type SampleVideo,
  type SubscriptionPlan,
  type SupportTicket,
  type UserProfile,
  type VideoRecord,
} from './defaults.ts';
import {
  getNotificationPermissionState,
  playNotificationChime,
  requestBrowserNotificationPermission,
  showBrowserNotification,
} from './notify.ts';
import { trackMetaCustomEvent, trackMetaEvent } from './metaPixel.ts';

interface FirebaseContextValue {
  user: User | null;
  profile: UserProfile | null;
  authReady: boolean;
  isAdmin: boolean;
  firestoreOnline: boolean;
  authBusy: boolean;
  authError: string | null;
  plans: SubscriptionPlan[];
  samples: SampleVideo[];
  featureVideos: FeatureVideosSettings;
  setFeatureVideosLocal: (next: Omit<FeatureVideosSettings, 'updatedAt'>) => void;
  paymentSettings: PaymentSettingsPublic;
  creditBonusNotice: { added: number; newBalance: number } | null;
  dismissCreditBonusNotice: () => void;
  unreadSupportCount: number;
  supportReplyNotice: { ticketId: string; subject: string; preview: string } | null;
  dismissSupportReplyNotice: () => void;
  notificationPermission: NotificationPermission | 'unsupported';
  enableNotifications: () => Promise<NotificationPermission | 'unsupported'>;
  signInWithGoogle: () => Promise<User | null>;
  signOutUser: () => Promise<void>;
  refreshProfile: () => Promise<UserProfile | null>;
  updateDisplayName: (displayName: string) => Promise<void>;
  recordGeneratedVideo: (input: {
    title: string;
    inputType: 'script' | 'audio';
    durationMs: number;
    style: 'auto' | 'clean' | 'bold' | 'infographic';
    musicEnabled: boolean;
    format: 'mp4' | 'webm';
    language: 'hi' | 'hinglish' | 'en' | 'auto';
  }) => Promise<{
    videoId?: string;
    record: VideoRecord | null;
    creditsAfter: number | null;
    planId: string | null;
    isFirstVideo?: boolean;
    error?: string;
  }>;
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
  clearAuthError: () => void;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

function makeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  return `${prefix}_${Date.now()}_${rand}`;
}

export function FirebaseProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdminDoc, setIsAdminDoc] = useState(false);
  const [firestoreOnline, setFirestoreOnline] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [creditBonusNotice, setCreditBonusNotice] = useState<{ added: number; newBalance: number } | null>(null);
  const [unreadSupportCount, setUnreadSupportCount] = useState(0);
  const [supportReplyNotice, setSupportReplyNotice] = useState<{
    ticketId: string;
    subject: string;
    preview: string;
  } | null>(null);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermissionState()
  );
  const inFlightProfileRef = useRef<Map<string, Promise<UserProfile | null>>>(new Map());
  const prevCreditsRef = useRef<number | null>(null);
  const ticketUpdatesRef = useRef<Map<string, number>>(new Map());
  const ticketsInitializedRef = useRef(false);
  const [plans, setPlans] = useState<SubscriptionPlan[]>(
    DEFAULT_PLANS.map((p) => ({ ...p, updatedAt: null }))
  );
  const [samples, setSamples] = useState<SampleVideo[]>([]);
  const [featureVideos, setFeatureVideos] = useState<FeatureVideosSettings>({
    ...DEFAULT_FEATURE_VIDEOS,
    updatedAt: null,
  });
  const [paymentSettings, setPaymentSettings] = useState<PaymentSettingsPublic>({
    ...DEFAULT_PAYMENT_SETTINGS,
    updatedAt: null,
  });

  // Startup connectivity probe
  useEffect(() => {
    void testFirestoreConnection().then((ok) => setFirestoreOnline(ok));
  }, []);

  // Public plans, sample videos & payment settings:
  // One-time cached fetches (30-min TTL) instead of 3 permanent real-time listeners per visitor
  // so 500+ concurrent users stay comfortably inside Firebase's free daily read quota.
  useEffect(() => {
    let active = true;
    const PUBLIC_CACHE_TTL_MS = 30 * 60 * 1000;

    const readCache = <T,>(key: string): T | null => {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { ts?: number; data?: T };
        if (!parsed.ts || Date.now() - parsed.ts > PUBLIC_CACHE_TTL_MS || parsed.data === undefined) {
          return null;
        }
        return parsed.data;
      } catch {
        return null;
      }
    };

    const writeCache = <T,>(key: string, data: T): void => {
      try {
        localStorage.setItem(key, JSON.stringify({ ts: Date.now(), data }));
      } catch {
        // Ignore storage errors
      }
    };

    try {
      localStorage.removeItem('mf_plans_cache_v1');
    } catch {
      // Ignore storage errors
    }

    const cachedPlans = readCache<SubscriptionPlan[]>('mf_plans_cache_v2');
    if (cachedPlans && cachedPlans.length > 0) {
      setPlans(cachedPlans.filter((p) => p.priceInr > 0 && p.active !== false));
    } else {
      void getDocs(query(collection(db, 'plans'), orderBy('sortOrder', 'asc'), limit(20)))
        .then((snap) => {
          if (!active) return;
          if (!snap.empty) {
            const paidOnly = snap.docs
              .map((d) => d.data() as SubscriptionPlan)
              .filter((p) => p.active !== false && p.priceInr > 0 && p.id === 'pack45');
            const items = paidOnly.length > 0 ? paidOnly : DEFAULT_PLANS.map((p) => ({ ...p, updatedAt: null }));
            setPlans(items);
            writeCache('mf_plans_cache_v2', items);
          } else {
            const defaults = DEFAULT_PLANS.map((p) => ({ ...p, updatedAt: null }));
            setPlans(defaults);
            writeCache('mf_plans_cache_v2', defaults);
          }
        })
        .catch(() => {
          if (active) setPlans(DEFAULT_PLANS.map((p) => ({ ...p, updatedAt: null })));
        });
    }

    // Purge legacy default-seeded cache key permanently
    try {
      localStorage.removeItem('mf_samples_cache_v1');
    } catch {
      // Ignore storage errors
    }

    const cachedSamples = readCache<SampleVideo[]>('mf_samples_cache_v2');
    if (cachedSamples) {
      setSamples(cachedSamples);
    } else {
      void getDocs(query(collection(db, 'samples'), orderBy('createdAt', 'desc'), limit(20)))
        .then((snap) => {
          if (!active) return;
          const items = snap.empty ? [] : snap.docs.map((d) => d.data() as SampleVideo);
          setSamples(items);
          writeCache('mf_samples_cache_v2', items);
        })
        .catch(() => {
          if (active) setSamples([]);
        });
    }

    const cachedPay = readCache<PaymentSettingsPublic>('mf_pay_pub_cache_v1');
    if (cachedPay) {
      setPaymentSettings(cachedPay);
    } else {
      void getDoc(doc(db, 'settings', 'paymentPublic'))
        .then((snap) => {
          if (!active) return;
          if (snap.exists()) {
            const data = snap.data() as PaymentSettingsPublic;
            setPaymentSettings(data);
            writeCache('mf_pay_pub_cache_v1', data);
          } else {
            const defaults = { ...DEFAULT_PAYMENT_SETTINGS, updatedAt: null };
            setPaymentSettings(defaults);
          }
        })
        .catch(() => {
          if (active) setPaymentSettings({ ...DEFAULT_PAYMENT_SETTINGS, updatedAt: null });
        });
    }

    const cachedFeat = readCache<FeatureVideosSettings>('mf_feat_videos_cache_v1');
    if (cachedFeat) {
      setFeatureVideos(cachedFeat);
    } else {
      void getDoc(doc(db, 'settings', 'featureVideos'))
        .then((snap) => {
          if (!active) return;
          if (snap.exists()) {
            const raw = snap.data() as Partial<FeatureVideosSettings>;
            const data: FeatureVideosSettings = {
              scriptVideoUrl: String(raw.scriptVideoUrl || ''),
              audioVideoUrl: String(raw.audioVideoUrl || ''),
              rawVideoUrl: String(raw.rawVideoUrl || ''),
              updatedAt: raw.updatedAt ?? null,
            };
            setFeatureVideos(data);
            writeCache('mf_feat_videos_cache_v1', data);
          }
        })
        .catch(() => {
          // Keep empty fallback cleanly
        });
    }

    return () => {
      active = false;
    };
  }, []);

  const ensureUserProfile = useCallback(async (firebaseUser: User): Promise<UserProfile | null> => {
    if (!firebaseUser.emailVerified) {
      return null;
    }

    // Deduplicate concurrent calls (e.g. signInWithGoogle + onAuthStateChanged firing together)
    // so two simultaneous setDoc() calls never collide as an invalid update on users/{uid}.
    const existingPromise = inFlightProfileRef.current.get(firebaseUser.uid);
    if (existingPromise) {
      return existingPromise;
    }

    const work = (async (): Promise<UserProfile | null> => {
      const ref = doc(db, 'users', firebaseUser.uid);
      const cleanName = (firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Creator')
        .trim()
        .slice(0, 80);
      const newProfile: Record<string, unknown> = {
        uid: firebaseUser.uid,
        email: (firebaseUser.email || '').slice(0, 120),
        displayName: cleanName || 'Creator',
        role: 'user',
        planId: 'pack45',
        creditsRemaining: 0,
        freeVideoUsed: false,
        totalVideosCreated: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (firebaseUser.photoURL && firebaseUser.photoURL.length <= 600) {
        newProfile.photoURL = firebaseUser.photoURL;
      }

      try {
        // Warm auth ID token so Firestore immediately sees email_verified == true after popup login
        await firebaseUser.getIdToken().catch(() => {});

        // Read first — avoids unnecessary write attempts on existing users
        const existingSnap = await getDoc(ref).catch(() => null);
        if (existingSnap?.exists()) {
          return existingSnap.data() as UserProfile;
        }

        try {
          await setDoc(ref, newProfile);
        } catch (writeErr) {
          // Cross-tab race fallback: re-read first in case another tab created the doc milliseconds ago
          const retrySnap = await getDoc(ref).catch(() => null);
          if (retrySnap?.exists()) {
            return retrySnap.data() as UserProfile;
          }
          // Force-refresh ID token once (handles fresh Google signup propagation delay) and retry create
          await firebaseUser.getIdToken(true).catch(() => {});
          await setDoc(ref, newProfile).catch((retryErr) => {
            throw retryErr || writeErr;
          });
        }

        const created = await getDoc(ref).catch(() => null);
        if (created?.exists()) {
          trackMetaEvent(
            'CompleteRegistration',
            { content_name: 'Google Sign Up', status: true },
            `signup_${firebaseUser.uid}`
          );
          return created.data() as UserProfile;
        }
        return null;
      } catch (error) {
        console.warn('ensureUserProfile deferred cleanly:', {
          uid: firebaseUser.uid,
          email: firebaseUser.email,
          error: error instanceof Error ? error.message : String(error),
        });
        return null;
      } finally {
        inFlightProfileRef.current.delete(firebaseUser.uid);
      }
    })();

    inFlightProfileRef.current.set(firebaseUser.uid, work);
    return work;
  }, []);

  useEffect(() => {
    let profileUnsub: Unsubscribe | null = null;
    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      if (profileUnsub) {
        profileUnsub();
        profileUnsub = null;
      }
      setUser(firebaseUser);
      setIsAdminDoc(false);

      if (!firebaseUser) {
        prevCreditsRef.current = null;
        ticketUpdatesRef.current.clear();
        ticketsInitializedRef.current = false;
        setUnreadSupportCount(0);
        setSupportReplyNotice(null);
        setCreditBonusNotice(null);
        setProfile(null);
        setAuthReady(true);
        return;
      }

      if (!firebaseUser.emailVerified) {
        prevCreditsRef.current = null;
        setAuthError('Please sign in with a verified Google email address.');
        setProfile(null);
        setAuthReady(true);
        return;
      }

      try {
        // Only check admins/{uid} for the admin email or when visiting /arman (saves 1 read per regular user login)
        const isBootstrapAdmin =
          (firebaseUser.email || '').toLowerCase() === ADMIN_BOOTSTRAP_EMAIL.toLowerCase();
        const onAdminPath =
          typeof window !== 'undefined' && window.location.pathname.toLowerCase().startsWith('/arman');
        if (isBootstrapAdmin || onAdminPath) {
          const adminSnap = await getDoc(doc(db, 'admins', firebaseUser.uid)).catch(() => null);
          setIsAdminDoc(Boolean(adminSnap?.exists()));
        }

        const ensured = await ensureUserProfile(firebaseUser);
        if (ensured) {
          prevCreditsRef.current = ensured.creditsRemaining;
          setProfile(ensured);
        }

        profileUnsub = onSnapshot(
          doc(db, 'users', firebaseUser.uid),
          (snap) => {
            if (!snap.exists()) return;
            const nextProfile = snap.data() as UserProfile;
            const prev = prevCreditsRef.current;
            const curr = typeof nextProfile.creditsRemaining === 'number' ? nextProfile.creditsRemaining : 0;

            if (prev !== null && curr > prev) {
              const added = curr - prev;
              setCreditBonusNotice({ added, newBalance: curr });

              // Fire browser notification if user allowed notifications
              if (typeof window !== 'undefined' && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
                try {
                  new Notification(`🎉 Congratulations! +${added} Credit${added === 1 ? '' : 's'} Added!`, {
                    body: `Your MotionFly AI balance is now ${curr} Full HD video${curr === 1 ? '' : 's'}. Tap to create now!`,
                    icon: '/pwa-192x192.png',
                    badge: '/pwa-192x192.png',
                  });
                } catch {
                  // ignore on browsers requiring service-worker-only notifications
                }
              }

              // Acknowledge any approved trial request once (0 idle reads)
              const trialRef = doc(db, 'trialRequests', firebaseUser.uid);
              void getDoc(trialRef)
                .then((tSnap) => {
                  if (tSnap.exists() && tSnap.data()?.status === 'approved' && tSnap.data()?.userNotified === false) {
                    return updateDoc(trialRef, {
                      userNotified: true,
                      updatedAt: serverTimestamp(),
                    });
                  }
                  return null;
                })
                .catch(() => {});
            }

            prevCreditsRef.current = curr;
            setProfile(nextProfile);
          },
          (err) => {
            console.error('Profile listener error:', err);
          }
        );
      } catch (err) {
        console.error('Auth initialization error:', err);
      } finally {
        setAuthReady(true);
      }
    });

    return () => {
      unsubAuth();
      if (profileUnsub) profileUnsub();
    };
  }, [ensureUserProfile]);

  // Live per-user notification listener for admin replies & direct support emails
  // (0 idle docs returned for users with no tickets; fires instantly when admin replies)
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setUnreadSupportCount(0);
      setSupportReplyNotice(null);
      ticketUpdatesRef.current.clear();
      ticketsInitializedRef.current = false;
      return;
    }

    const q = query(
      collection(db, 'supportTickets'),
      where('userId', '==', user.uid),
      limit(20)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const docs = snap.docs.map((d) => d.data() as SupportTicket);
        const unread = docs.filter((t) => t.unreadForUser && t.lastSender === 'admin');
        setUnreadSupportCount(unread.length);

        const toMs = (ts: { toMillis?: () => number } | null | undefined) =>
          ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;

        let newestUnread: SupportTicket | null = null;
        let newestMs = 0;

        for (const t of docs) {
          const ms = toMs(t.updatedAt);
          const prevMs = ticketUpdatesRef.current.get(t.id) ?? 0;
          const isNewAdminReply =
            ticketsInitializedRef.current &&
            t.unreadForUser &&
            t.lastSender === 'admin' &&
            ms > prevMs;

          if (isNewAdminReply && ms >= newestMs) {
            newestMs = ms;
            newestUnread = t;
          }
          ticketUpdatesRef.current.set(t.id, ms);
        }

        if (!ticketsInitializedRef.current) {
          ticketsInitializedRef.current = true;
          if (unread.length > 0) {
            unread.sort((a, b) => toMs(b.updatedAt) - toMs(a.updatedAt));
            const top = unread[0];
            setSupportReplyNotice({
              ticketId: top.id,
              subject: top.subject,
              preview: top.lastMessagePreview,
            });
          }
          return;
        }

        if (newestUnread) {
          setSupportReplyNotice({
            ticketId: newestUnread.id,
            subject: newestUnread.subject,
            preview: newestUnread.lastMessagePreview,
          });
          playNotificationChime();
          showBrowserNotification(
            'New reply from MotionFly AI Support',
            `${newestUnread.subject}: ${newestUnread.lastMessagePreview}`.slice(0, 140),
            `support-${newestUnread.id}`
          );
        } else if (unread.length === 0) {
          setSupportReplyNotice(null);
        }
      },
      () => {
        // Ignore gracefully if offline
      }
    );

    return () => {
      unsub();
    };
  }, [authReady, user]);

  const isAdmin = useMemo(() => {
    if (!user || !user.emailVerified) return false;
    const emailMatch = (user.email || '').toLowerCase() === ADMIN_BOOTSTRAP_EMAIL.toLowerCase();
    return emailMatch || isAdminDoc;
  }, [user, isAdminDoc]);

  const signInWithGoogle = useCallback(async (): Promise<User | null> => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      let cred;
      try {
        cred = await signInWithPopup(auth, googleProvider);
      } catch (firstErr) {
        const firstCode = (firstErr as { code?: string })?.code || '';
        const firstMsg = firstErr instanceof Error ? firstErr.message : '';
        const isDbTimeout =
          firstMsg.includes('DB_TIMEOUT') || firstCode === 'auth/internal-error';
        if (!isDbTimeout) throw firstErr;

        // Recover gracefully from stalled browser storage (common on mobile PWAs / WebViews)
        await setPersistence(auth, browserLocalPersistence).catch(() =>
          setPersistence(auth, inMemoryPersistence).catch(() => {})
        );
        await new Promise((r) => setTimeout(r, 250));
        cred = await signInWithPopup(auth, googleProvider);
      }

      if (!cred.user.emailVerified) {
        setAuthError('Your Google account email must be verified to continue.');
        await signOut(auth);
        return null;
      }
      const ensured = await ensureUserProfile(cred.user);
      if (ensured) setProfile(ensured);
      return cred.user;
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const raw = err instanceof Error ? err.message : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return null;
      }
      if (code === 'auth/popup-blocked') {
        setAuthError('Popup was blocked by your browser. Please allow popups for this site and try again.');
      } else if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
        setAuthError(
          `Domain "${host}" is not authorized in Firebase project "${firebaseConfig.projectId}". Add "${host}" (without https://) under Firebase Console → Project "${firebaseConfig.projectId}" → Authentication → Settings → Authorized domains.`
        );
      } else if (raw.includes('DB_TIMEOUT') || code === 'auth/internal-error') {
        setAuthError('Browser storage took too long while signing in. Please tap Sign in again (no data was lost).');
      } else {
        const friendly = raw.startsWith('{')
          ? 'Could not complete sign-in right now. Please try again.'
          : raw || 'Google sign-in failed. Please try again.';
        setAuthError(friendly);
      }
      return null;
    } finally {
      setAuthBusy(false);
    }
  }, [ensureUserProfile]);

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    await signOut(auth);
    setProfile(null);
    setIsAdminDoc(false);
  }, []);

  const refreshProfile = useCallback(async (): Promise<UserProfile | null> => {
    const activeUser = auth.currentUser || user;
    if (!activeUser || !activeUser.emailVerified) return null;
    try {
      const snap = await getDoc(doc(db, 'users', activeUser.uid));
      if (snap.exists()) {
        const data = snap.data() as UserProfile;
        setProfile(data);
        return data;
      }
      return null;
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `users/${activeUser.uid}`);
    }
  }, [user]);

  const updateDisplayName = useCallback(
    async (displayName: string) => {
      if (!user) throw new Error('Sign in required.');
      const trimmed = displayName.trim().slice(0, 80);
      if (!trimmed) throw new Error('Display name cannot be empty.');
      try {
        await updateDoc(doc(db, 'users', user.uid), {
          displayName: trimmed,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
      }
    },
    [user]
  );

  const recordGeneratedVideo = useCallback(
    async (input: {
      title: string;
      inputType: 'script' | 'audio';
      durationMs: number;
      style: 'auto' | 'clean' | 'bold' | 'infographic';
      musicEnabled: boolean;
      format: 'mp4' | 'webm';
      language: 'hi' | 'hinglish' | 'en' | 'auto';
    }): Promise<{
      videoId?: string;
      record: VideoRecord | null;
      creditsAfter: number | null;
      planId: string | null;
      isFirstVideo?: boolean;
      error?: string;
    }> => {
      // Read live auth.currentUser rather than possibly-stale React closure state
      const activeUser = auth.currentUser || user;
      if (!activeUser || !activeUser.emailVerified) {
        return { record: null, creditsAfter: null, planId: null, error: 'Sign in with a verified Google account to save videos.' };
      }

      const clampedDuration = Math.min(41000, Math.max(1000, Math.round(Number(input.durationMs) || 5000)));
      const videoId = makeId('vid');
      const safeTitle = (input.title || '').replace(/\s+/g, ' ').trim().slice(0, 100) || 'MotionFly AI Video';
      const safeInputType: 'script' | 'audio' = input.inputType === 'audio' ? 'audio' : 'script';
      const allowedStyles = new Set(['auto', 'clean', 'bold', 'infographic']);
      const safeStyle = (allowedStyles.has(input.style) ? input.style : 'auto') as 'auto' | 'clean' | 'bold' | 'infographic';
      const safeFormat: 'mp4' | 'webm' = input.format === 'mp4' ? 'mp4' : 'webm';
      const allowedLangs = new Set(['hi', 'hinglish', 'en', 'auto']);
      const safeLang = (allowedLangs.has(input.language) ? input.language : 'auto') as 'hi' | 'hinglish' | 'en' | 'auto';

      const userRef = doc(db, 'users', activeUser.uid);
      const videoRef = doc(db, 'videos', videoId);

      try {
        const txResult = await runTransaction(db, async (tx) => {
          const userSnap = await tx.get(userRef);

          let currentCredits = 0;
          let currentTotal = 0;
          let currentPlanId = 'pack45';
          let wasFreeVideoUsed = false;
          let docExists = userSnap.exists();

          if (docExists) {
            const data = userSnap.data() as Partial<UserProfile>;
            currentCredits = typeof data.creditsRemaining === 'number' ? Math.floor(data.creditsRemaining) : 0;
            currentTotal = typeof data.totalVideosCreated === 'number' ? Math.floor(data.totalVideosCreated) : 0;
            currentPlanId = typeof data.planId === 'string' && data.planId ? data.planId : 'pack45';
            wasFreeVideoUsed = Boolean(data.freeVideoUsed);
          }

          if (currentCredits < 1) {
            return {
              saved: false,
              creditsAfter: 0,
              planId: currentPlanId,
              isFirstVideo: false,
              error: 'No video credits remaining on your account.',
            };
          }

          const isFirstVideo = !wasFreeVideoUsed && currentTotal === 0;
          const nextCredits = currentCredits - 1;
          const nextTotal = currentTotal + 1;

          // Atomically create the My Videos record
          tx.set(videoRef, {
            id: videoId,
            ownerId: activeUser.uid,
            title: safeTitle,
            inputType: safeInputType,
            durationMs: clampedDuration,
            style: safeStyle,
            musicEnabled: Boolean(input.musicEnabled),
            format: safeFormat,
            language: safeLang,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          if (docExists) {
            // Atomically deduct 1 credit & permanently mark freeVideoUsed = true
            tx.update(userRef, {
              creditsRemaining: nextCredits,
              freeVideoUsed: true,
              totalVideosCreated: nextTotal,
              updatedAt: serverTimestamp(),
            });
          }

          return {
            saved: true,
            creditsAfter: nextCredits,
            planId: currentPlanId,
            isFirstVideo,
            docExists,
          };
        });

        // If user profile doc didn't exist yet (rare race on first login), create it cleanly & deduct 1
        if (txResult.saved && txResult.docExists === false) {
          await ensureUserProfile(activeUser);
          await updateDoc(userRef, {
            creditsRemaining: 0,
            freeVideoUsed: true,
            totalVideosCreated: 1,
            updatedAt: serverTimestamp(),
          });
        }

        if (!txResult.saved) {
          return {
            record: null,
            creditsAfter: txResult.creditsAfter,
            planId: txResult.planId,
            error: txResult.error,
          };
        }

        // Update React state immediately so the UI & credit counters reflect 0 right away
        setProfile((prev) =>
          prev
            ? {
                ...prev,
                creditsRemaining: txResult.creditsAfter,
                freeVideoUsed: true,
                totalVideosCreated: (prev.totalVideosCreated || 0) + 1,
              }
            : prev
        );

        trackMetaCustomEvent(
          'VideoGenerated',
          {
            input_type: safeInputType,
            style: safeStyle,
            language: safeLang,
            duration_seconds: Math.round(clampedDuration / 1000),
            format: safeFormat,
            plan_id: txResult.planId,
          },
          videoId
        );

        const createdSnap = await getDoc(videoRef).catch(() => null);
        return {
          videoId,
          record: createdSnap?.exists() ? (createdSnap.data() as VideoRecord) : null,
          creditsAfter: txResult.creditsAfter,
          planId: txResult.planId,
          isFirstVideo: Boolean(txResult.isFirstVideo),
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not save video record.';
        console.error('Could not record video or update credits:', err);
        return { record: null, creditsAfter: null, planId: profile?.planId ?? null, error: message };
      }
    },
    [user, profile, ensureUserProfile]
  );

  const getIdToken = useCallback(
    async (forceRefresh = false): Promise<string | null> => {
      if (!user) return null;
      try {
        return await user.getIdToken(forceRefresh);
      } catch {
        return null;
      }
    },
    [user]
  );

  const clearAuthError = useCallback(() => setAuthError(null), []);
  const dismissCreditBonusNotice = useCallback(() => setCreditBonusNotice(null), []);
  const dismissSupportReplyNotice = useCallback(() => {
    const notice = supportReplyNotice;
    setSupportReplyNotice(null);
    if (notice?.ticketId && user && user.emailVerified) {
      void updateDoc(doc(db, 'supportTickets', notice.ticketId), {
        unreadForUser: false,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  }, [supportReplyNotice, user]);
  const enableNotifications = useCallback(async () => {
    const perm = await requestBrowserNotificationPermission();
    setNotificationPermission(perm);
    return perm;
  }, []);

  const setFeatureVideosLocal = useCallback((next: Omit<FeatureVideosSettings, 'updatedAt'>) => {
    const merged: FeatureVideosSettings = { ...next, updatedAt: null };
    setFeatureVideos(merged);
    try {
      localStorage.setItem('mf_feat_videos_cache_v1', JSON.stringify({ ts: Date.now(), data: merged }));
    } catch {
      // ignore storage errors
    }
  }, []);

  const value = useMemo<FirebaseContextValue>(
    () => ({
      user,
      profile,
      authReady,
      isAdmin,
      firestoreOnline,
      authBusy,
      authError,
      plans,
      samples,
      featureVideos,
      setFeatureVideosLocal,
      paymentSettings,
      creditBonusNotice,
      dismissCreditBonusNotice,
      unreadSupportCount,
      supportReplyNotice,
      dismissSupportReplyNotice,
      notificationPermission,
      enableNotifications,
      signInWithGoogle,
      signOutUser,
      refreshProfile,
      updateDisplayName,
      recordGeneratedVideo,
      getIdToken,
      clearAuthError,
    }),
    [
      user,
      profile,
      authReady,
      isAdmin,
      firestoreOnline,
      authBusy,
      authError,
      plans,
      samples,
      featureVideos,
      setFeatureVideosLocal,
      paymentSettings,
      creditBonusNotice,
      dismissCreditBonusNotice,
      unreadSupportCount,
      supportReplyNotice,
      dismissSupportReplyNotice,
      notificationPermission,
      enableNotifications,
      signInWithGoogle,
      signOutUser,
      refreshProfile,
      updateDisplayName,
      recordGeneratedVideo,
      getIdToken,
      clearAuthError,
    ]
  );

  return <FirebaseContext.Provider value={value}>{children}</FirebaseContext.Provider>;
}

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used inside FirebaseProvider');
  }
  return ctx;
}

export { where };
