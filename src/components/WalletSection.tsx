import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Banknote,
  Check,
  CheckCircle2,
  Copy,
  Gift,
  IndianRupee,
  Share2,
  Users,
  Wallet,
} from 'lucide-react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { db } from '../lib/firebase.ts';
import { useFirebase } from '../lib/firebaseContext.tsx';
import {
  formatTimestamp,
  type ReferralRecord,
  type UserProfile,
  type WithdrawalRequest,
} from '../lib/defaults.ts';

export function WalletPage({ onStartPlan }: { onStartPlan: () => void }) {
  const { user, profile, authReady, referralSettings, ensureReferralCode } = useFirebase();
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRequest[]>([]);
  const [copied, setCopied] = useState(false);

  const [method, setMethod] = useState<'upi' | 'bank'>('upi');
  const [amount, setAmount] = useState('');
  const [holderName, setHolderName] = useState('');
  const [upiId, setUpiId] = useState('');
  const [bankAccount, setBankAccount] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const rewardInr = referralSettings.rewardInr || 100;
  const minWithdraw = referralSettings.minWithdrawInr || 100;
  const balance = profile?.walletBalanceInr ?? 0;

  useEffect(() => {
    if (!user || !profile) return;
    if (!profile.referralCode) {
      void ensureReferralCode();
    }
    if (!holderName && profile.displayName) {
      setHolderName(profile.displayName);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, profile?.uid, profile?.referralCode]);

  useEffect(() => {
    if (!user || !user.emailVerified) return;
    const refQ = query(
      collection(db, 'referrals'),
      where('referrerUid', '==', user.uid),
      limit(50)
    );
    const unsubRef = onSnapshot(
      refQ,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as ReferralRecord);
        list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setReferrals(list);
      },
      () => {}
    );

    const wdQ = query(
      collection(db, 'withdrawalRequests'),
      where('userId', '==', user.uid),
      limit(50)
    );
    const unsubWd = onSnapshot(
      wdQ,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as WithdrawalRequest);
        list.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));
        setWithdrawals(list);
      },
      () => {}
    );

    return () => {
      unsubRef();
      unsubWd();
    };
  }, [user]);

  if (!authReady) {
    return <div className="max-w-4xl mx-auto px-4 py-16 text-sm text-[#4E5369]">Loading wallet…</div>;
  }

  if (!user || !profile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center space-y-5">
        <div className="mx-auto h-16 w-16 rounded-2xl bg-gradient-to-br from-[#10B981] to-[#3730A3] text-white flex items-center justify-center shadow-lg">
          <Wallet className="h-8 w-8" />
        </div>
        <h1 className="font-display text-3xl font-extrabold text-[#141624]">
          Refer &amp; Earn ₹{rewardInr} per Friend
        </h1>
        <p className="text-sm text-[#4E5369] leading-relaxed">
          Activate your ₹399 Creator Pack (45 Full HD videos, ₹9/Video, never expires) to unlock your personal referral link and instant bank/UPI withdrawal wallet.
        </p>
        <button
          type="button"
          onClick={onStartPlan}
          className="min-h-[48px] px-7 rounded-2xl bg-gradient-to-r from-[#2563EB] via-[#4F46E5] to-[#7C3AED] text-white text-sm font-extrabold cursor-pointer shadow-lg"
        >
          Start Now ₹9/Video
        </button>
      </div>
    );
  }

  const refUrl =
    typeof window !== 'undefined' && profile.referralCode
      ? `${window.location.origin}/?ref=${encodeURIComponent(profile.referralCode)}`
      : '';

  const copyLink = async () => {
    if (!refUrl) return;
    try {
      await navigator.clipboard.writeText(refUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // ignore
    }
  };

  const shareWhatsApp = () => {
    if (!refUrl) return;
    const msg = encodeURIComponent(
      `MotionFly AI se sirf ₹9/Video me Full HD 40s Reels banao (₹399 me 45 videos, never expires)! Mera referral link use karo: ${refUrl}`
    );
    window.open(`https://wa.me/?text=${msg}`, '_blank', 'noopener,noreferrer');
  };

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const amt = Math.floor(Number(amount) || 0);
    if (amt < minWithdraw) {
      setError(`Minimum withdrawal amount is ₹${minWithdraw}.`);
      return;
    }
    if (amt > balance) {
      setError(`Insufficient wallet balance. Available: ₹${balance}.`);
      return;
    }
    const cleanHolder = holderName.trim().slice(0, 80);
    if (cleanHolder.length < 2) {
      setError('Enter account holder name.');
      return;
    }
    if (method === 'upi' && !upiId.trim().includes('@')) {
      setError('Enter a valid UPI ID (e.g. name@okaxis).');
      return;
    }
    if (method === 'bank' && (bankAccount.trim().length < 8 || ifsc.trim().length < 8)) {
      setError('Enter valid bank account number and IFSC code.');
      return;
    }

    setBusy(true);
    const reqId = `wd_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    try {
      await runTransaction(db, async (tx) => {
        const userRef = doc(db, 'users', user.uid);
        const userSnap = await tx.get(userRef);
        if (!userSnap.exists()) throw new Error('Account not found.');
        const data = userSnap.data() as Partial<UserProfile>;
        const currBal = typeof data.walletBalanceInr === 'number' ? data.walletBalanceInr : 0;
        if (currBal < amt) {
          throw new Error(`Insufficient balance (₹${currBal} available).`);
        }

        const wdPayload: Record<string, unknown> = {
          id: reqId,
          userId: user.uid,
          userEmail: (user.email || '').slice(0, 120),
          userName: (profile.displayName || user.displayName || 'Creator').slice(0, 80),
          amountInr: amt,
          method,
          accountHolderName: cleanHolder,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (method === 'upi') wdPayload.upiId = upiId.trim().slice(0, 120);
        if (method === 'bank') {
          wdPayload.bankAccountNumber = bankAccount.trim().slice(0, 40);
          wdPayload.ifscCode = ifsc.trim().toUpperCase().slice(0, 20);
        }

        tx.update(userRef, {
          walletBalanceInr: currBal - amt,
          updatedAt: serverTimestamp(),
        });
        tx.set(doc(db, 'withdrawalRequests', reqId), wdPayload);
      });

      setAmount('');
      setSuccess(`Withdrawal request for ₹${amt} submitted! Admin will transfer to your ${method.toUpperCase()} shortly.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit withdrawal request.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6 animate-fade-up">
      {/* Hero Referral Banner */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0A112C] via-[#132152] to-[#0F4C5C] text-white p-6 sm:p-8 shadow-[0_20px_50px_rgba(10,17,44,0.28)] space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-xl">
            <span className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-[#6EE7B7]">
              <Gift className="h-4 w-4" />
              Refer &amp; Earn · Instant Bank Withdraw
            </span>
            <h1 className="font-display text-2xl sm:text-3xl font-extrabold">
              Earn ₹{rewardInr} for every friend who joins!
            </h1>
            <p className="text-sm text-white/80">
              Share your link below. Whenever a friend activates the ₹399 Creator Pack, ₹{rewardInr} is credited directly to your wallet.
            </p>
          </div>
          <div className="rounded-2xl bg-white/12 border border-white/20 px-5 py-3 text-right">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#BAE6FD]">Available Balance</p>
            <p className="font-display text-3xl font-extrabold text-[#6EE7B7] tabular-nums">
              ₹{balance}
            </p>
          </div>
        </div>

        {/* Shareable Referral Link */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="flex-1 min-w-0 rounded-xl bg-black/30 border border-white/20 px-3.5 py-2.5 flex items-center justify-between gap-2">
            <span className="text-xs font-mono text-[#BAE6FD] truncate">
              {refUrl || 'Generating referral link…'}
            </span>
            <button
              type="button"
              disabled={!refUrl}
              onClick={() => void copyLink()}
              className="min-h-[32px] px-3 rounded-lg bg-[#38BDF8] hover:bg-[#0EA5E9] text-[#05091A] text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied!' : 'Copy'}
            </button>
          </div>
          <button
            type="button"
            disabled={!refUrl}
            onClick={shareWhatsApp}
            className="min-h-[46px] px-5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Share2 className="h-4 w-4" />
            Share on WhatsApp
          </button>
        </div>
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        {[
          { label: 'Wallet Balance', value: `₹${balance}`, icon: Wallet, color: 'text-[#0D9488]' },
          {
            label: 'Total Earned',
            value: `₹${profile.totalReferralEarningsInr ?? 0}`,
            icon: IndianRupee,
            color: 'text-[#3730A3]',
          },
          {
            label: 'Friends Joined',
            value: String(profile.totalReferrals ?? referrals.length),
            icon: Users,
            color: 'text-[#D97706]',
          },
        ].map((m) => {
          const Icon = m.icon;
          return (
            <div key={m.label} className="bg-white rounded-2xl border border-[#141624]/10 p-4 space-y-1">
              <div className="flex items-center justify-between">
                <p className="text-xs text-[#4E5369]">{m.label}</p>
                <Icon className={`h-4 w-4 ${m.color}`} />
              </div>
              <p className={`font-display text-2xl font-extrabold tabular-nums ${m.color}`}>{m.value}</p>
            </div>
          );
        })}
      </div>

      <div className="grid lg:grid-cols-12 gap-5 items-start">
        {/* Bank / UPI Withdraw Form */}
        <form
          onSubmit={(e) => void handleWithdraw(e)}
          className="lg:col-span-5 bg-white rounded-2xl border border-[#141624]/10 p-5 space-y-3.5"
        >
          <div className="flex items-center gap-2">
            <Banknote className="h-5 w-5 text-[#0D9488]" />
            <h2 className="font-display text-lg font-extrabold text-[#141624]">Withdraw to Bank / UPI</h2>
          </div>
          <p className="text-xs text-[#4E5369]">
            Minimum withdraw: <strong>₹{minWithdraw}</strong> · Instant transfer once verified.
          </p>

          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#F1F5F9]">
            {(['upi', 'bank'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethod(m)}
                className={`min-h-[38px] rounded-lg text-xs font-bold uppercase cursor-pointer transition-colors ${
                  method === m ? 'bg-white text-[#3730A3] shadow-sm' : 'text-[#4E5369]'
                }`}
              >
                {m === 'upi' ? 'UPI ID' : 'Bank Account'}
              </button>
            ))}
          </div>

          <input
            type="number"
            min={minWithdraw}
            max={Math.max(minWithdraw, balance)}
            required
            placeholder={`Amount (₹${minWithdraw}+)`}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
          />
          <input
            type="text"
            required
            maxLength={80}
            placeholder="Account Holder Name"
            value={holderName}
            onChange={(e) => setHolderName(e.target.value)}
            className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
          />

          {method === 'upi' ? (
            <input
              type="text"
              required
              maxLength={120}
              placeholder="UPI ID (e.g. name@okaxis)"
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
            />
          ) : (
            <div className="space-y-2.5">
              <input
                type="text"
                required
                maxLength={40}
                placeholder="Bank Account Number"
                value={bankAccount}
                onChange={(e) => setBankAccount(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
              />
              <input
                type="text"
                required
                maxLength={20}
                placeholder="IFSC Code (e.g. HDFC0001234)"
                value={ifsc}
                onChange={(e) => setIfsc(e.target.value.toUpperCase())}
                className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm font-mono"
              />
            </div>
          )}

          {error && (
            <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] p-2.5 flex items-start gap-2 text-xs text-[#991B1B]">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {success && (
            <div className="rounded-xl bg-[#F0FDFA] border border-[#0D9488]/30 p-2.5 flex items-start gap-2 text-xs text-[#0F766E]">
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{success}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={busy || balance < minWithdraw}
            className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-[#0D9488] to-[#2563EB] hover:brightness-110 disabled:opacity-50 text-white text-sm font-extrabold cursor-pointer"
          >
            {busy ? 'Submitting…' : balance < minWithdraw ? `Need ₹${minWithdraw} to Withdraw` : 'Request Instant Withdraw'}
          </button>
        </form>

        {/* Referral & Withdrawal History */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white rounded-2xl border border-[#141624]/10 p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-[#141624]">
              Withdrawal History ({withdrawals.length})
            </h3>
            {withdrawals.length === 0 ? (
              <p className="text-xs text-[#737890]">No withdrawals requested yet.</p>
            ) : (
              <div className="divide-y divide-[#141624]/6">
                {withdrawals.map((w) => (
                  <div key={w.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-[#141624] truncate">
                        ₹{w.amountInr} · {w.method.toUpperCase()} ({w.method === 'upi' ? w.upiId : w.ifscCode})
                      </p>
                      <p className="text-[#737890]">
                        {formatTimestamp(w.createdAt)}
                        {w.payoutRef ? ` · UTR: ${w.payoutRef}` : ''}
                      </p>
                    </div>
                    <span
                      className={`px-2.5 py-0.5 rounded-full font-bold capitalize shrink-0 ${
                        w.status === 'paid'
                          ? 'bg-[#DCFCE7] text-[#166534]'
                          : w.status === 'rejected'
                          ? 'bg-[#FEE2E2] text-[#991B1B]'
                          : 'bg-[#FEF3C7] text-[#92400E]'
                      }`}
                    >
                      {w.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-[#141624]/10 p-5 space-y-3">
            <h3 className="font-display text-base font-bold text-[#141624]">
              Friends Referred ({referrals.length})
            </h3>
            {referrals.length === 0 ? (
              <p className="text-xs text-[#737890]">
                Share your referral link to start earning ₹{rewardInr} per friend!
              </p>
            ) : (
              <div className="divide-y divide-[#141624]/6">
                {referrals.map((r) => (
                  <div key={r.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-[#141624] truncate">{r.referredName || r.referredEmail}</p>
                      <p className="text-[#737890]">{formatTimestamp(r.createdAt)}</p>
                    </div>
                    <span className="font-extrabold text-[#0D9488] tabular-nums shrink-0">
                      +₹{r.rewardInr}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
