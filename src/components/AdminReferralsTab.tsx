import { useState } from 'react';
import {
  Banknote,
  Check,
  Gift,
  Save,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { useFirebase } from '../lib/firebaseContext.tsx';
import {
  formatTimestamp,
  type ReferralRecord,
  type UserProfile,
  type WithdrawalRequest,
} from '../lib/defaults.ts';

interface AdminReferralsTabProps {
  referrals: ReferralRecord[];
  withdrawals: WithdrawalRequest[];
  users: UserProfile[];
  flash: (kind: 'ok' | 'err', text: string) => void;
}

export function AdminReferralsTab({
  referrals,
  withdrawals,
  users,
  flash,
}: AdminReferralsTabProps) {
  const { referralSettings, setReferralSettingsLocal, isAdmin } = useFirebase();

  const [enabled, setEnabled] = useState(referralSettings.enabled);
  const [popupEnabled, setPopupEnabled] = useState(referralSettings.popupEnabled);
  const [rewardInr, setRewardInr] = useState(String(referralSettings.rewardInr || 100));
  const [minWithdrawInr, setMinWithdrawInr] = useState(String(referralSettings.minWithdrawInr || 100));
  const [savingSettings, setSavingSettings] = useState(false);

  const [payoutRefs, setPayoutRefs] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const pendingWithdrawals = withdrawals.filter((w) => w.status === 'pending');
  const paidWithdrawalsSum = withdrawals
    .filter((w) => w.status === 'paid')
    .reduce((s, w) => s + (w.amountInr || 0), 0);
  const pendingWithdrawalsSum = pendingWithdrawals.reduce((s, w) => s + (w.amountInr || 0), 0);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) {
      flash('err', 'Sign in as motionflyai@gmail.com to save referral settings.');
      return;
    }
    const cleanReward = Math.max(0, Math.min(5000, Math.round(Number(rewardInr) || 0)));
    const cleanMin = Math.max(10, Math.min(10000, Math.round(Number(minWithdrawInr) || 100)));
    setSavingSettings(true);
    try {
      const payload = {
        enabled,
        popupEnabled,
        rewardInr: cleanReward,
        minWithdrawInr: cleanMin,
      };
      await setDoc(doc(db, 'settings', 'referralPublic'), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      setReferralSettingsLocal(payload);
      try {
        localStorage.setItem('mf_ref_settings_v1', JSON.stringify({ ts: Date.now(), data: payload }));
      } catch {
        // ignore storage errors
      }
      flash('ok', `Referral settings saved! Reward: ₹${cleanReward}, Min withdraw: ₹${cleanMin}.`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'settings/referralPublic');
      } catch {
        flash('err', 'Could not save referral settings. Make sure latest firestore.rules are published.');
      }
    } finally {
      setSavingSettings(false);
    }
  };

  const handleMarkPaid = async (req: WithdrawalRequest) => {
    setBusyId(req.id);
    try {
      const refText = (payoutRefs[req.id] || '').trim().slice(0, 120);
      await updateDoc(doc(db, 'withdrawalRequests', req.id), {
        status: 'paid',
        ...(refText ? { payoutRef: refText } : {}),
        adminNote: refText ? `Paid via UTR/Ref: ${refText}` : 'Marked paid by Admin',
        updatedAt: serverTimestamp(),
      });
      flash('ok', `Marked ₹${req.amountInr} withdrawal for ${req.userName} as PAID!`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `withdrawalRequests/${req.id}`);
      } catch {
        flash('err', 'Could not update withdrawal request.');
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectRefund = async (req: WithdrawalRequest) => {
    setBusyId(req.id);
    try {
      const reqRef = doc(db, 'withdrawalRequests', req.id);
      const userRef = doc(db, 'users', req.userId);
      await runTransaction(db, async (tx) => {
        const reqSnap = await tx.get(reqRef);
        if (!reqSnap.exists()) throw new Error('Request not found.');
        const currentReq = reqSnap.data() as WithdrawalRequest;
        if (currentReq.status !== 'pending') {
          throw new Error('Request is already processed.');
        }
        const userSnap = await tx.get(userRef);
        if (userSnap.exists()) {
          const u = userSnap.data() as Partial<UserProfile>;
          const prevBal = typeof u.walletBalanceInr === 'number' ? Math.max(0, u.walletBalanceInr) : 0;
          tx.update(userRef, {
            walletBalanceInr: prevBal + currentReq.amountInr,
            updatedAt: serverTimestamp(),
          });
        }
        tx.update(reqRef, {
          status: 'rejected',
          adminNote: 'Rejected & refunded to user wallet',
          updatedAt: serverTimestamp(),
        });
      });
      flash('ok', `Rejected & refunded ₹${req.amountInr} back to ${req.userEmail}'s wallet.`);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not reject and refund request.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteWithdrawal = async (req: WithdrawalRequest) => {
    setBusyId(req.id);
    try {
      await deleteDoc(doc(db, 'withdrawalRequests', req.id));
      flash('ok', `Deleted withdrawal entry for ${req.userEmail}.`);
    } catch {
      flash('err', 'Could not delete withdrawal entry.');
    } finally {
      setBusyId(null);
    }
  };

  const userById = new Map(users.map((u) => [u.uid, u]));

  return (
    <div className="space-y-6">
      {/* KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[
          { label: 'Total Referrals', value: referrals.length, color: 'text-[#3730A3]' },
          { label: 'Pending Withdrawals', value: `₹${pendingWithdrawalsSum}`, sub: `${pendingWithdrawals.length} req`, color: 'text-[#B45309]' },
          { label: 'Total Paid Out', value: `₹${paidWithdrawalsSum}`, color: 'text-[#0D9488]' },
          { label: 'Reward / Friend', value: `₹${referralSettings.rewardInr}`, color: 'text-[#141624]' },
        ].map((k) => (
          <div key={k.label} className="bg-white rounded-2xl border border-[#141624]/10 p-4 sm:p-5">
            <p className="text-xs text-[#4E5369]">{k.label}</p>
            <p className={`font-display text-2xl sm:text-3xl font-extrabold tabular-nums mt-1 ${k.color}`}>
              {k.value}
            </p>
            {k.sub && <p className="text-[11px] text-[#737890] mt-0.5">{k.sub}</p>}
          </div>
        ))}
      </div>

      {/* Referral Settings */}
      <form
        onSubmit={(e) => void handleSaveSettings(e)}
        className="bg-white rounded-2xl border border-[#141624]/10 p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-extrabold text-[#141624] inline-flex items-center gap-2">
              <Gift className="h-5 w-5 text-[#10B981]" />
              Referral &amp; Popup Settings
            </h2>
            <p className="text-xs text-[#4E5369] mt-0.5">
              Control homepage popup, reward per referred ₹399 sale, and minimum UPI/bank withdrawal.
            </p>
          </div>
          <button
            type="submit"
            disabled={savingSettings}
            className="min-h-[40px] px-5 rounded-xl bg-[#3730A3] hover:bg-[#312E81] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="h-3.5 w-3.5" />
            {savingSettings ? 'Saving…' : 'Save Settings'}
          </button>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-1">
          <label className="rounded-xl border border-[#141624]/10 bg-[#F8F9FC] p-3.5 flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <p className="text-xs font-bold text-[#141624]">Referral System</p>
              <p className="text-[11px] text-[#737890]">{enabled ? 'Active' : 'Paused'}</p>
            </div>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="h-4.5 w-4.5 accent-[#10B981]"
            />
          </label>

          <label className="rounded-xl border border-[#141624]/10 bg-[#F8F9FC] p-3.5 flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <p className="text-xs font-bold text-[#141624]">Homepage Popup</p>
              <p className="text-[11px] text-[#737890]">{popupEnabled ? 'Show on load' : 'Hidden'}</p>
            </div>
            <input
              type="checkbox"
              checked={popupEnabled}
              onChange={(e) => setPopupEnabled(e.target.checked)}
              className="h-4.5 w-4.5 accent-[#3730A3]"
            />
          </label>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-[#141624]">Reward per Referral (₹)</label>
            <input
              type="number"
              min={0}
              max={5000}
              value={rewardInr}
              onChange={(e) => setRewardInr(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3 text-sm font-bold tabular-nums"
            />
          </div>

          <div className="space-y-1">
            <label className="block text-xs font-semibold text-[#141624]">Min Withdraw (₹)</label>
            <input
              type="number"
              min={10}
              max={10000}
              value={minWithdrawInr}
              onChange={(e) => setMinWithdrawInr(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3 text-sm font-bold tabular-nums"
            />
          </div>
        </div>
      </form>

      {/* Withdrawal Requests Table */}
      <div className="bg-white rounded-2xl border border-[#141624]/10 overflow-hidden">
        <div className="px-5 py-4 border-b border-[#141624]/8 flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-extrabold text-[#141624] inline-flex items-center gap-2">
            <Wallet className="h-5 w-5 text-[#3730A3]" />
            Bank / UPI Withdrawal Requests ({withdrawals.length})
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[780px]">
            <thead>
              <tr className="border-b border-[#141624]/8 text-xs text-[#737890]">
                <th className="py-3 px-4 font-medium">User</th>
                <th className="py-3 px-4 font-medium">Amount</th>
                <th className="py-3 px-4 font-medium">Payout Details</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium">Date</th>
                <th className="py-3 px-4 font-medium">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#141624]/6">
              {withdrawals.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-[#4E5369]">
                    No withdrawal requests yet.
                  </td>
                </tr>
              ) : (
                withdrawals.map((req) => {
                  const busy = busyId === req.id;
                  return (
                    <tr key={req.id}>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[#141624]">{req.userName}</p>
                        <p className="text-xs text-[#737890]">{req.userEmail}</p>
                      </td>
                      <td className="py-3 px-4 font-display font-extrabold text-[#141624] tabular-nums">
                        ₹{req.amountInr}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#4E5369]">
                        <p className="font-bold text-[#141624]">
                          {req.method === 'upi' ? 'UPI' : 'Bank'} · {req.accountHolderName}
                        </p>
                        <p className="font-mono">
                          {req.method === 'upi'
                            ? req.upiId
                            : `${req.bankAccountNumber} (${req.ifscCode})`}
                        </p>
                        {req.payoutRef && (
                          <p className="text-[#0D9488] font-mono mt-0.5">UTR: {req.payoutRef}</p>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`text-xs font-bold capitalize px-2.5 py-1 rounded-full ${
                            req.status === 'paid'
                              ? 'bg-[#ECFDF5] text-[#059669]'
                              : req.status === 'pending'
                              ? 'bg-[#FFFBEB] text-[#B45309]'
                              : 'bg-[#FEF2F2] text-[#DC2626]'
                          }`}
                        >
                          {req.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#737890] whitespace-nowrap">
                        {formatTimestamp(req.createdAt)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {req.status === 'pending' && (
                            <>
                              <input
                                type="text"
                                placeholder="UTR / Ref (optional)"
                                value={payoutRefs[req.id] || ''}
                                onChange={(e) =>
                                  setPayoutRefs((prev) => ({ ...prev, [req.id]: e.target.value }))
                                }
                                className="w-36 min-h-[32px] rounded-lg border border-[#141624]/14 bg-[#F8F9FC] px-2 text-xs font-mono"
                              />
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleMarkPaid(req)}
                                className="min-h-[32px] px-2.5 rounded-lg bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <Check className="h-3.5 w-3.5" />
                                Mark Paid
                              </button>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleRejectRefund(req)}
                                className="min-h-[32px] px-2.5 rounded-lg border border-[#FECACA] text-[#DC2626] hover:bg-[#FEF2F2] disabled:opacity-60 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                <X className="h-3.5 w-3.5" />
                                Reject &amp; Refund
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDeleteWithdrawal(req)}
                            aria-label="Delete withdrawal request"
                            className="h-8 w-8 rounded-lg flex items-center justify-center text-[#737890] hover:text-[#DC2626] hover:bg-[#FEF2F2] cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Referral Activity Table */}
      <div className="bg-white rounded-2xl border border-[#141624]/10 overflow-hidden">
        <div className="px-5 py-4 border-b border-[#141624]/8">
          <h2 className="font-display text-lg font-extrabold text-[#141624] inline-flex items-center gap-2">
            <Users className="h-5 w-5 text-[#10B981]" />
            Referral Activity ({referrals.length})
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[680px]">
            <thead>
              <tr className="border-b border-[#141624]/8 text-xs text-[#737890]">
                <th className="py-3 px-4 font-medium">Referrer</th>
                <th className="py-3 px-4 font-medium">Referred Friend</th>
                <th className="py-3 px-4 font-medium">Reward</th>
                <th className="py-3 px-4 font-medium">Order ID</th>
                <th className="py-3 px-4 font-medium">Status</th>
                <th className="py-3 px-4 font-medium">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#141624]/6">
              {referrals.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-sm text-[#4E5369]">
                    No referrals recorded yet.
                  </td>
                </tr>
              ) : (
                referrals.map((r) => {
                  const referrer = userById.get(r.referrerUid);
                  return (
                    <tr key={r.id}>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[#141624]">
                          {referrer?.displayName || r.referrerCode}
                        </p>
                        <p className="text-[11px] font-mono text-[#737890]">
                          {referrer?.email || r.referrerUid.slice(0, 12)} · {r.referrerCode}
                        </p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[#141624]">{r.referredName}</p>
                        <p className="text-xs text-[#737890]">{r.referredEmail}</p>
                      </td>
                      <td className="py-3 px-4 font-bold text-[#059669] tabular-nums inline-flex items-center gap-1">
                        <Banknote className="h-3.5 w-3.5" />
                        ₹{r.rewardInr}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono text-[#737890] truncate max-w-[140px]">
                        {r.orderId}
                      </td>
                      <td className="py-3 px-4">
                        <span className="text-xs font-bold text-[#059669] capitalize">{r.status}</span>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#737890] whitespace-nowrap">
                        {formatTimestamp(r.createdAt)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
