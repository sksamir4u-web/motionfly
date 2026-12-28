import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Crown,
  Trash2,
  UserPlus,
  XCircle,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase.ts';
import {
  formatTimestamp,
  type PreApprovedProGrant,
  type UserProfile,
} from '../lib/defaults.ts';

interface AdminPreApprovedProCardProps {
  users: UserProfile[];
  isAdmin: boolean;
  adminEmail: string;
}

const EMAIL_KEY_REGEX = /^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/;

function formatDurationLabel(days: number): string {
  if (days === 30) return '1 Month';
  if (days === 60) return '2 Months';
  if (days === 90) return '3 Months';
  if (days === 180) return '6 Months';
  if (days === 365) return '1 Year';
  return `${days} Days`;
}

export function AdminPreApprovedProCard({
  users,
  isAdmin,
  adminEmail,
}: AdminPreApprovedProCardProps) {
  const [grants, setGrants] = useState<PreApprovedProGrant[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [emailInput, setEmailInput] = useState('');
  const [creditsInput, setCreditsInput] = useState('45');
  const [daysInput, setDaysInput] = useState('30');
  const [noteInput, setNoteInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyEmail, setBusyEmail] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    const toMs = (ts: { toMillis?: () => number } | null | undefined) =>
      ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;

    const unsub = onSnapshot(
      query(collection(db, 'preApprovedPro'), limit(100)),
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as PreApprovedProGrant);
        rows.sort((a, b) => toMs(b.createdAt) - toMs(a.createdAt));
        setGrants(rows);
        setLoadError(null);
      },
      (err) => {
        setLoadError(
          err.message.toLowerCase().includes('permission')
            ? 'Publish the updated firestore.rules in Firebase Console to enable Pro Email Allowlist.'
            : err.message
        );
      }
    );

    return () => unsub();
  }, [isAdmin]);

  const showNotice = (kind: 'ok' | 'err', text: string) => {
    setNotice({ kind, text });
    window.setTimeout(() => setNotice(null), 6000);
  };

  const handleGrantPro = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);

    const emailKey = emailInput.trim().toLowerCase();
    if (!emailKey || emailKey.length > 120 || !EMAIL_KEY_REGEX.test(emailKey)) {
      showNotice('err', 'Please enter a valid email address (example: user@gmail.com).');
      return;
    }

    const credits = Math.max(1, Math.min(10000, Math.round(Number(creditsInput) || 45)));
    const durationDays = Math.max(1, Math.min(365, Math.round(Number(daysInput) || 30)));
    const cleanNote = noteInput.trim().slice(0, 160);
    const planId = 'pack45';
    const planName = 'Pro Plan';

    setSaving(true);
    try {
      const existingUser = users.find((u) => (u.email || '').trim().toLowerCase() === emailKey);
      const existingGrant = grants.find((g) => g.email === emailKey);
      const grantRef = doc(db, 'preApprovedPro', emailKey);
      const expiresAt = Timestamp.fromMillis(Date.now() + durationDays * 86400000);

      if (existingUser) {
        // User already signed up -> activate Pro immediately and record grant as claimed
        const batch = writeBatch(db);
        const currentCredits =
          typeof existingUser.creditsRemaining === 'number' ? existingUser.creditsRemaining : 0;

        batch.update(doc(db, 'users', existingUser.uid), {
          planId,
          creditsRemaining: currentCredits + credits,
          hasPaidPlan: true,
          proSource: 'admin_grant',
          proExpiresAt: expiresAt,
          updatedAt: serverTimestamp(),
        });

        if (existingGrant) {
          const updatePayload: Record<string, unknown> = {
            planId,
            planName,
            credits,
            durationDays,
            status: 'claimed',
            grantedBy: (adminEmail || 'motionflyai@gmail.com').slice(0, 120),
            claimedByUid: existingUser.uid,
            claimedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (cleanNote) updatePayload.note = cleanNote;
          batch.update(grantRef, updatePayload);
        } else {
          const createPayload: Record<string, unknown> = {
            email: emailKey,
            planId,
            planName,
            credits,
            durationDays,
            status: 'claimed',
            grantedBy: (adminEmail || 'motionflyai@gmail.com').slice(0, 120),
            claimedByUid: existingUser.uid,
            claimedAt: serverTimestamp(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (cleanNote) createPayload.note = cleanNote;
          batch.set(grantRef, createPayload);
        }
        await batch.commit();

        showNotice(
          'ok',
          `Pro activated right now for ${emailKey} (+${credits} videos · ${formatDurationLabel(durationDays)}).`
        );
      } else {
        // User has NOT signed up yet -> save pre-approval for instant Pro activation on Google sign-in
        if (existingGrant) {
          const updatePayload: Record<string, unknown> = {
            planId,
            planName,
            credits,
            durationDays,
            status: 'active',
            grantedBy: (adminEmail || 'motionflyai@gmail.com').slice(0, 120),
            claimedByUid: deleteField(),
            claimedAt: deleteField(),
            updatedAt: serverTimestamp(),
          };
          if (cleanNote) updatePayload.note = cleanNote;
          await updateDoc(grantRef, updatePayload);
        } else {
          const createPayload: Record<string, unknown> = {
            email: emailKey,
            planId,
            planName,
            credits,
            durationDays,
            status: 'active',
            grantedBy: (adminEmail || 'motionflyai@gmail.com').slice(0, 120),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          if (cleanNote) createPayload.note = cleanNote;
          await setDoc(grantRef, createPayload);
        }

        showNotice(
          'ok',
          `Pro saved for ${emailKey}. When they sign up with Google, their account opens directly as Pro (${credits} videos · ${formatDurationLabel(durationDays)}).`
        );
      }

      setEmailInput('');
      setNoteInput('');
      setCreditsInput('45');
      setDaysInput('30');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save Pro access.';
      showNotice(
        'err',
        msg.toLowerCase().includes('permission')
          ? 'Permission denied. Please publish the updated firestore.rules in Firebase Console first.'
          : msg
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (grant: PreApprovedProGrant, nextStatus: 'active' | 'revoked') => {
    setBusyEmail(grant.email);
    try {
      await updateDoc(doc(db, 'preApprovedPro', grant.email), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      showNotice(
        'ok',
        nextStatus === 'active'
          ? `Re-activated pre-approved Pro for ${grant.email}.`
          : `Revoked pre-approved Pro for ${grant.email}.`
      );
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Could not update status.');
    } finally {
      setBusyEmail(null);
    }
  };

  const handleDelete = async (email: string) => {
    setBusyEmail(email);
    try {
      await deleteDoc(doc(db, 'preApprovedPro', email));
      showNotice('ok', `Removed ${email} from Pro access list.`);
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Could not delete entry.');
    } finally {
      setBusyEmail(null);
    }
  };

  const parsedCredits = Math.max(1, Math.min(10000, Math.round(Number(creditsInput) || 45)));
  const parsedDays = Math.max(1, Math.min(365, Math.round(Number(daysInput) || 30)));

  return (
    <div className="bg-white rounded-2xl border border-[#141624]/10 p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="font-display text-base font-extrabold text-[#141624] flex items-center gap-2">
            <Crown className="h-4.5 w-4.5 text-[#D97706]" />
            Give Pro Access by Email
          </h3>
          <p className="text-xs text-[#4E5369]">
            Add any Google email ID here. New users automatically open with an activated Pro account (45 videos, 1 month) on Google sign-up; existing accounts upgrade immediately.
          </p>
        </div>
        <span className="text-xs font-semibold text-[#059669] tabular-nums whitespace-nowrap">
          {grants.filter((g) => g.status === 'active').length} waiting · {grants.filter((g) => g.status === 'claimed').length} activated
        </span>
      </div>

      <form onSubmit={(e) => void handleGrantPro(e)} className="grid sm:grid-cols-12 gap-3 items-end">
        <label className="sm:col-span-5 space-y-1 block">
          <span className="text-xs font-semibold text-[#4E5369]">Google Email ID</span>
          <input
            type="email"
            required
            maxLength={120}
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            placeholder="creator@gmail.com"
            className="w-full min-h-[42px] rounded-xl border border-[#141624]/15 bg-[#F8F9FC] px-3 text-sm text-[#141624] focus:outline-none focus:border-[#3730A3]"
          />
        </label>

        <label className="sm:col-span-2 space-y-1 block">
          <span className="text-xs font-semibold text-[#4E5369]">Videos</span>
          <input
            type="number"
            min={1}
            max={10000}
            value={creditsInput}
            onChange={(e) => setCreditsInput(e.target.value)}
            className="w-full min-h-[42px] rounded-xl border border-[#141624]/15 bg-[#F8F9FC] px-3 text-sm text-[#141624] tabular-nums focus:outline-none focus:border-[#3730A3]"
          />
        </label>

        <label className="sm:col-span-2 space-y-1 block">
          <span className="text-xs font-semibold text-[#4E5369]">Validity (Days)</span>
          <input
            type="number"
            min={1}
            max={365}
            value={daysInput}
            onChange={(e) => setDaysInput(e.target.value)}
            className="w-full min-h-[42px] rounded-xl border border-[#141624]/15 bg-[#F8F9FC] px-3 text-sm text-[#141624] tabular-nums focus:outline-none focus:border-[#3730A3]"
          />
        </label>

        <label className="sm:col-span-3 space-y-1 block">
          <span className="text-xs font-semibold text-[#4E5369]">Note (optional)</span>
          <input
            type="text"
            maxLength={160}
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            placeholder="VIP / Influencer / Friend"
            className="w-full min-h-[42px] rounded-xl border border-[#141624]/15 bg-[#F8F9FC] px-3 text-sm text-[#141624] focus:outline-none focus:border-[#3730A3]"
          />
        </label>

        <div className="sm:col-span-12 flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-1.5 text-xs text-[#737890]">
            <span>Presets:</span>
            <button
              type="button"
              onClick={() => {
                setCreditsInput('45');
                setDaysInput('30');
              }}
              className="px-2.5 py-1 rounded-lg bg-[#F8F9FC] hover:bg-[#EEF2FF] text-[#3730A3] font-semibold cursor-pointer"
            >
              45 Videos · 1 Month
            </button>
            <button
              type="button"
              onClick={() => {
                setCreditsInput('90');
                setDaysInput('90');
              }}
              className="px-2.5 py-1 rounded-lg bg-[#F8F9FC] hover:bg-[#EEF2FF] text-[#4E5369] font-semibold cursor-pointer"
            >
              90 · 3 Months
            </button>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="min-h-[42px] px-5 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <UserPlus className="h-4 w-4" />
            {saving
              ? 'Activating…'
              : `Give Pro Access (${parsedCredits} Videos · ${formatDurationLabel(parsedDays)})`}
          </button>
        </div>
      </form>

      {notice && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-xs font-medium flex items-center gap-2 border ${
            notice.kind === 'ok'
              ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#065F46]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
          }`}
        >
          {notice.kind === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <XCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {loadError && (
        <div className="rounded-xl px-3.5 py-2.5 text-xs font-medium bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E]">
          {loadError}
        </div>
      )}

      {grants.length > 0 && (
        <div className="border-t border-[#141624]/8 pt-3 overflow-x-auto">
          <table className="w-full text-xs text-left min-w-[620px]">
            <thead>
              <tr className="text-[#737890] border-b border-[#141624]/6">
                <th className="py-2 pr-3 font-medium">Email ID</th>
                <th className="py-2 px-3 font-medium">Allowance</th>
                <th className="py-2 px-3 font-medium">Status</th>
                <th className="py-2 px-3 font-medium">Note</th>
                <th className="py-2 px-3 font-medium">Updated</th>
                <th className="py-2 pl-3 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#141624]/6">
              {grants.map((g) => {
                const isBusy = busyEmail === g.email;
                return (
                  <tr key={g.email}>
                    <td className="py-2.5 pr-3 font-semibold text-[#141624]">{g.email}</td>
                    <td className="py-2.5 px-3 tabular-nums text-[#4E5369]">
                      {g.credits} videos · {formatDurationLabel(g.durationDays)}
                    </td>
                    <td className="py-2.5 px-3 font-semibold">
                      {g.status === 'claimed' ? (
                        <span className="text-[#059669]">Pro Activated</span>
                      ) : g.status === 'active' ? (
                        <span className="text-[#3730A3]">Ready for Signup</span>
                      ) : (
                        <span className="text-[#B91C1C]">Revoked</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-[#737890] max-w-[160px] truncate">
                      {g.note || '—'}
                    </td>
                    <td className="py-2.5 px-3 text-[#737890] whitespace-nowrap">
                      {formatTimestamp(g.claimedAt || g.updatedAt || g.createdAt)}
                    </td>
                    <td className="py-2.5 pl-3 text-right whitespace-nowrap space-x-2">
                      {g.status === 'active' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleStatus(g, 'revoked')}
                          className="px-2.5 py-1 rounded-lg border border-[#141624]/12 text-[#B45309] hover:bg-[#FFFBEB] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Revoke
                        </button>
                      )}
                      {g.status === 'revoked' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleStatus(g, 'active')}
                          className="px-2.5 py-1 rounded-lg border border-[#0D9488]/30 text-[#0F766E] hover:bg-[#ECFDF5] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Re-activate
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDelete(g.email)}
                        aria-label={`Remove ${g.email}`}
                        className="p-1.5 rounded-lg text-[#737890] hover:text-[#B91C1C] hover:bg-[#FEF2F2] inline-flex items-center cursor-pointer disabled:opacity-50 align-middle"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
