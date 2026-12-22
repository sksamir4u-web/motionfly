import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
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
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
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
import {
  DEFAULT_PAYMENT_SETTINGS,
  DEFAULT_PLANS,
  DEFAULT_SAMPLES,
  type PaymentSettingsPublic,
  type SampleVideo,
  type SubscriptionPlan,
  type UserProfile,
  type VideoRecord,
} from './defaults.ts';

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
  paymentSettings: PaymentSettingsPublic;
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
    record: VideoRecord | null;
    creditsAfter: number | null;
    planId: string | null;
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
  const [plans, setPlans] = useState<SubscriptionPlan[]>(
    DEFAULT_PLANS.map((p) => ({ ...p, updatedAt: null }))
  );
  const [samples, setSamples] = useState<SampleVideo[]>(
    DEFAULT_SAMPLES.map((s) => ({ ...s, createdAt: null, updatedAt: null }))
  );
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

    const cachedPlans = readCache<SubscriptionPlan[]>('mf_plans_cache_v1');
    if (cachedPlans && cachedPlans.length > 0) {
      setPlans(cachedPlans);
    } else {
      void getDocs(query(collection(db, 'plans'), orderBy('sortOrder', 'asc'), limit(20)))
        .then((snap) => {
          if (!active) return;
          if (!snap.empty) {
            const items = snap.docs
              .map((d) => d.data() as SubscriptionPlan)
              .filter((p) => p.active !== false);
            setPlans(items);
            writeCache('mf_plans_cache_v1', items);
          } else {
            const defaults = DEFAULT_PLANS.map((p) => ({ ...p, updatedAt: null }));
            setPlans(defaults);
            writeCache('mf_plans_cache_v1', defaults);
          }
        })
        .catch(() => {
          if (active) setPlans(DEFAULT_PLANS.map((p) => ({ ...p, updatedAt: null })));
        });
    }

    const cachedSamples = readCache<SampleVideo[]>('mf_samples_cache_v1');
    if (cachedSamples && cachedSamples.length > 0) {
      setSamples(cachedSamples);
    } else {
      void getDocs(query(collection(db, 'samples'), orderBy('createdAt', 'desc'), limit(20)))
        .then((snap) => {
          if (!active) return;
          if (!snap.empty) {
            const items = snap.docs.map((d) => d.data() as SampleVideo);
            setSamples(items);
            writeCache('mf_samples_cache_v1', items);
          } else {
            const defaults = DEFAULT_SAMPLES.map((s) => ({ ...s, createdAt: null, updatedAt: null }));
            setSamples(defaults);
            writeCache('mf_samples_cache_v1', defaults);
          }
        })
        .catch(() => {
          if (active) {
            setSamples(DEFAULT_SAMPLES.map((s) => ({ ...s, createdAt: null, updatedAt: null })));
          }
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

    return () => {
      active = false;
    };
  }, []);

  const ensureUserProfile = useCallback(async (firebaseUser: User): Promise<UserProfile | null> => {
    if (!firebaseUser.emailVerified) {
      return null;
    }
    const ref = doc(db, 'users', firebaseUser.uid);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        return snap.data() as UserProfile;
      }
      const cleanName = (firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Creator')
        .trim()
        .slice(0, 80);
      const newProfile: Record<string, unknown> = {
        uid: firebaseUser.uid,
        email: (firebaseUser.email || '').slice(0, 120),
        displayName: cleanName || 'Creator',
        role: 'user',
        planId: 'free',
        creditsRemaining: 1,
        freeVideoUsed: false,
        totalVideosCreated: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (firebaseUser.photoURL && firebaseUser.photoURL.length <= 600) {
        newProfile.photoURL = firebaseUser.photoURL;
      }
      await setDoc(ref, newProfile);
      const created = await getDoc(ref);
      return created.exists() ? (created.data() as UserProfile) : null;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${firebaseUser.uid}`);
    }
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
        setProfile(null);
        setAuthReady(true);
        return;
      }

      if (!firebaseUser.emailVerified) {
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
        if (ensured) setProfile(ensured);

        profileUnsub = onSnapshot(
          doc(db, 'users', firebaseUser.uid),
          (snap) => {
            if (snap.exists()) {
              setProfile(snap.data() as UserProfile);
            }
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

  const isAdmin = useMemo(() => {
    if (!user || !user.emailVerified) return false;
    const emailMatch = (user.email || '').toLowerCase() === ADMIN_BOOTSTRAP_EMAIL.toLowerCase();
    return emailMatch || isAdminDoc;
  }, [user, isAdminDoc]);

  const signInWithGoogle = useCallback(async (): Promise<User | null> => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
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
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return null;
      }
      if (code === 'auth/popup-blocked') {
        setAuthError('Popup was blocked by your browser. Please allow popups for this site and try again.');
      } else if (code === 'auth/unauthorized-domain') {
        setAuthError('This domain is not yet authorized in Firebase Auth. Add it in Firebase Console → Authentication → Settings → Authorized domains.');
      } else {
        setAuthError(err instanceof Error ? err.message : 'Google sign-in failed. Please try again.');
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
      record: VideoRecord | null;
      creditsAfter: number | null;
      planId: string | null;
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

          let currentCredits = 1;
          let currentTotal = 0;
          let currentPlanId = 'free';
          let docExists = userSnap.exists();

          if (docExists) {
            const data = userSnap.data() as Partial<UserProfile>;
            currentCredits = typeof data.creditsRemaining === 'number' ? Math.floor(data.creditsRemaining) : 0;
            currentTotal = typeof data.totalVideosCreated === 'number' ? Math.floor(data.totalVideosCreated) : 0;
            currentPlanId = typeof data.planId === 'string' && data.planId ? data.planId : 'free';
          }

          if (currentCredits < 1) {
            return {
              saved: false,
              creditsAfter: 0,
              planId: currentPlanId,
              error: 'No video credits remaining on your account.',
            };
          }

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

        const createdSnap = await getDoc(videoRef).catch(() => null);
        return {
          record: createdSnap?.exists() ? (createdSnap.data() as VideoRecord) : null,
          creditsAfter: txResult.creditsAfter,
          planId: txResult.planId,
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
      paymentSettings,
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
      paymentSettings,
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
