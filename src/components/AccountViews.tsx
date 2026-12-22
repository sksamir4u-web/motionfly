import { useEffect, useState } from 'react';
import {
  Clock,
  CreditCard,
  Film,
  LogIn,
  LogOut,
  Plus,
  Save,
  Trash2,
  UserCircle,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { useFirebase } from '../lib/firebaseContext.tsx';
import {
  formatDuration,
  formatTimestamp,
  type NavPage,
  type SubscriptionOrder,
  type VideoRecord,
} from '../lib/defaults.ts';

function SignInGate({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  const { signInWithGoogle, authBusy } = useFirebase();
  return (
    <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
      <div className="h-14 w-14 rounded-2xl bg-[#3730A3]/10 text-[#3730A3] flex items-center justify-center mx-auto">
        <UserCircle className="h-7 w-7" />
      </div>
      <h1 className="font-display text-2xl font-extrabold text-[#141624]">{title}</h1>
      <p className="text-sm text-[#4E5369] leading-relaxed">{description}</p>
      <button
        type="button"
        disabled={authBusy}
        onClick={() => void signInWithGoogle()}
        className="min-h-[46px] px-6 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
      >
        <LogIn className="h-4 w-4" />
        {authBusy ? 'Signing in…' : 'Sign in with Google'}
      </button>
    </div>
  );
}

export function MyVideosView({ onNavigate }: { onNavigate: (page: NavPage) => void }) {
  const { user, authReady } = useFirebase();
  const [videos, setVideos] = useState<VideoRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setVideos([]);
      setLoadError(null);
      setLoading(false);
      return;
    }

    // Query strictly by ownerId (no composite index required), bounded for free-tier quota
    const q = query(
      collection(db, 'videos'),
      where('ownerId', '==', user.uid),
      limit(50)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as VideoRecord);
        rows.sort((a, b) => {
          const msA = a.createdAt && typeof a.createdAt.toMillis === 'function' ? a.createdAt.toMillis() : 0;
          const msB = b.createdAt && typeof b.createdAt.toMillis === 'function' ? b.createdAt.toMillis() : 0;
          return msB - msA;
        });
        setVideos(rows);
        setLoadError(null);
        setLoading(false);
      },
      (err) => {
        console.error('MyVideos snapshot error:', err);
        setLoadError('Could not load your saved videos right now. Please refresh or sign in again.');
        setLoading(false);
      }
    );

    return () => unsub();
  }, [user, authReady]);

  if (!authReady) {
    return <div className="max-w-4xl mx-auto px-4 py-16 text-sm text-[#4E5369]">Loading account…</div>;
  }

  if (!user) {
    return (
      <SignInGate
        title="Sign in to view My Videos"
        description="Every video you generate is saved to your Google account so you can track durations, styles, and history anytime."
      />
    );
  }

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await deleteDoc(doc(db, 'videos', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `videos/${id}`);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-6 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-extrabold text-[#141624]">My Videos</h1>
          <p className="text-sm text-[#4E5369] mt-1">
            Generated video metadata history. Removing an entry does not reset your free video credit.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="min-h-[44px] px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          New Video
        </button>
      </div>

      {loadError && (
        <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-xs text-[#991B1B]">
          {loadError}
        </div>
      )}

      {loading ? (
        <div className="grid sm:grid-cols-2 gap-4">
          {[1, 2].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-white border border-[#141624]/8 animate-pulse" />
          ))}
        </div>
      ) : videos.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#141624]/10 p-10 text-center space-y-3">
          <Film className="h-8 w-8 text-[#737890] mx-auto" />
          <p className="font-display text-lg font-bold text-[#141624]">No videos yet</p>
          <p className="text-sm text-[#4E5369]">Create your first 40-second watermark-free video in Studio.</p>
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="min-h-[44px] px-5 rounded-xl bg-[#3730A3] text-white text-sm font-semibold cursor-pointer"
          >
            Open Studio
          </button>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 gap-4">
          {videos.map((v) => (
            <div
              key={v.id}
              className="bg-white rounded-2xl border border-[#141624]/10 p-5 flex items-start justify-between gap-4"
            >
              <div className="min-w-0 space-y-1.5">
                <h2 className="font-display text-base font-bold text-[#141624] truncate">{v.title}</h2>
                <p className="text-xs text-[#4E5369] tabular-nums flex items-center gap-1.5 flex-wrap">
                  <Clock className="h-3.5 w-3.5 text-[#3730A3]" />
                  <span>{formatDuration(v.durationMs)}</span>
                  <span>·</span>
                  <span className="capitalize">{v.style}</span>
                  <span>·</span>
                  <span className="uppercase">{v.format}</span>
                </p>
                <p className="text-[11px] text-[#737890]">
                  {v.inputType === 'audio' ? 'Audio upload' : 'Text script'} · {formatTimestamp(v.createdAt)}
                </p>
              </div>

              <button
                type="button"
                disabled={deletingId === v.id}
                onClick={() => void handleDelete(v.id)}
                aria-label={`Delete ${v.title}`}
                className="h-10 w-10 rounded-xl flex items-center justify-center text-[#737890] hover:text-[#B91C1C] hover:bg-[#FEF2F2] cursor-pointer shrink-0 disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function MyProfileView({ onOpenUpgrade }: { onOpenUpgrade: () => void }) {
  const { user, profile, authReady, updateDisplayName, signOutUser } = useFirebase();
  const [nameDraft, setNameDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [orders, setOrders] = useState<SubscriptionOrder[]>([]);

  useEffect(() => {
    if (profile?.displayName) setNameDraft(profile.displayName);
  }, [profile?.displayName]);

  useEffect(() => {
    if (!authReady || !user) {
      setOrders([]);
      return;
    }
    const q = query(
      collection(db, 'subscriptions'),
      where('userId', '==', user.uid),
      limit(30)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as SubscriptionOrder);
        rows.sort((a, b) => {
          const msA = a.createdAt && typeof a.createdAt.toMillis === 'function' ? a.createdAt.toMillis() : 0;
          const msB = b.createdAt && typeof b.createdAt.toMillis === 'function' ? b.createdAt.toMillis() : 0;
          return msB - msA;
        });
        setOrders(rows);
      },
      () => setOrders([])
    );
    return () => unsub();
  }, [user, authReady]);

  if (!authReady) {
    return <div className="max-w-3xl mx-auto px-4 py-16 text-sm text-[#4E5369]">Loading profile…</div>;
  }

  if (!user || !profile) {
    return (
      <SignInGate
        title="Sign in to view My Profile"
        description="Manage your account details, remaining video credits, and subscription order history."
      />
    );
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameDraft.trim()) return;
    setSaving(true);
    setSavedNotice(false);
    try {
      await updateDisplayName(nameDraft);
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 3000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6 animate-fade-up">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          {user.photoURL ? (
            <img
              src={user.photoURL}
              alt={profile.displayName}
              referrerPolicy="no-referrer"
              className="h-14 w-14 rounded-full object-cover border border-[#141624]/10"
            />
          ) : (
            <div className="h-14 w-14 rounded-full bg-[#3730A3] text-white text-xl font-bold flex items-center justify-center">
              {profile.displayName[0]?.toUpperCase() || 'C'}
            </div>
          )}
          <div>
            <h1 className="font-display text-2xl font-extrabold text-[#141624]">{profile.displayName}</h1>
            <p className="text-sm text-[#4E5369]">{profile.email}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void signOutUser()}
          className="min-h-[42px] px-4 rounded-xl border border-[#141624]/12 bg-white text-sm font-semibold text-[#4E5369] hover:text-[#B91C1C] hover:border-[#FECACA] inline-flex items-center gap-2 cursor-pointer"
        >
          <LogOut className="h-4 w-4" />
          Sign out
        </button>
      </div>

      {/* Account metrics */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-[#141624]/10 p-4">
          <p className="text-xs text-[#4E5369]">Active Plan</p>
          <p className="font-display text-xl font-extrabold text-[#141624] capitalize mt-1">{profile.planId}</p>
        </div>
        <div className="bg-white rounded-2xl border border-[#141624]/10 p-4">
          <p className="text-xs text-[#4E5369]">Credits Left</p>
          <p className="font-display text-xl font-extrabold text-[#3730A3] tabular-nums mt-1">
            {profile.creditsRemaining}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-[#141624]/10 p-4">
          <p className="text-xs text-[#4E5369]">Videos Made</p>
          <p className="font-display text-xl font-extrabold text-[#0D9488] tabular-nums mt-1">
            {profile.totalVideosCreated}
          </p>
        </div>
      </div>

      {/* Profile editor */}
      <form onSubmit={(e) => void handleSave(e)} className="bg-white rounded-2xl border border-[#141624]/10 p-5 space-y-4">
        <h2 className="font-display text-lg font-bold text-[#141624]">Profile Details</h2>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            maxLength={80}
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            aria-label="Display name"
            className="flex-1 min-h-[44px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm text-[#141624]"
          />
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] px-5 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Save className="h-4 w-4" />
            {saving ? 'Saving…' : 'Save Name'}
          </button>
        </div>
        {savedNotice && <p className="text-xs font-medium text-[#0D9488]">Display name updated.</p>}
      </form>

      {/* Subscription orders */}
      <div className="bg-white rounded-2xl border border-[#141624]/10 p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold text-[#141624]">Subscription Orders</h2>
          <button
            type="button"
            onClick={onOpenUpgrade}
            className="min-h-[38px] px-3.5 rounded-xl bg-[#3730A3]/10 text-[#3730A3] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#3730A3]/15"
          >
            <CreditCard className="h-3.5 w-3.5" />
            Buy Plan
          </button>
        </div>

        {orders.length === 0 ? (
          <p className="text-sm text-[#4E5369]">No subscription requests yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b border-[#141624]/8 text-xs text-[#737890]">
                  <th className="py-2 pr-3 font-medium">Plan</th>
                  <th className="py-2 px-3 font-medium">Amount</th>
                  <th className="py-2 px-3 font-medium">Credits</th>
                  <th className="py-2 px-3 font-medium">Status</th>
                  <th className="py-2 pl-3 font-medium">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#141624]/6">
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td className="py-3 pr-3">
                      <p className="font-semibold text-[#141624]">{o.planName}</p>
                      {o.paymentRef && (
                        <p className="text-[10px] font-mono text-[#737890] truncate max-w-[160px]">
                          {(o.paymentGateway || 'paid').toUpperCase()} · {o.paymentRef}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-3 tabular-nums">₹{o.priceInr}</td>
                    <td className="py-3 px-3 tabular-nums">{o.creditsGranted}</td>
                    <td className="py-3 px-3">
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
                    <td className="py-3 pl-3 text-xs text-[#737890]">{formatTimestamp(o.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
