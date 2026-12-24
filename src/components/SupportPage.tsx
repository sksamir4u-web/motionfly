import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  ExternalLink,
  HelpCircle,
  Mail,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { collection, doc, getDocs, limit, query, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { db } from '../lib/firebase.ts';
import { useFirebase } from '../lib/firebaseContext.tsx';
import { DEFAULT_FAQS, SUPPORT_EMAIL, type FaqItem } from '../lib/defaults.ts';
import { trackMetaEvent } from '../lib/metaPixel.ts';

const FAQ_CACHE_KEY = 'mf_faqs_cache_v1';
const FAQ_CACHE_TTL_MS = 30 * 60 * 1000;

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

function readCachedFaqs(): FaqItem[] | null {
  try {
    const raw = localStorage.getItem(FAQ_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts?: number; items?: FaqItem[] };
    if (!parsed.ts || Date.now() - parsed.ts > FAQ_CACHE_TTL_MS || !Array.isArray(parsed.items)) {
      return null;
    }
    return parsed.items;
  } catch {
    return null;
  }
}

function writeCachedFaqs(items: FaqItem[]): void {
  try {
    localStorage.setItem(FAQ_CACHE_KEY, JSON.stringify({ ts: Date.now(), items }));
  } catch {
    // Ignore storage quota errors
  }
}

export function SupportPage() {
  const { user, profile } = useFirebase();

  const [activeTab, setActiveTab] = useState<'email' | 'faqs'>('email');

  // Email-only support form state
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sentResult, setSentResult] = useState<{
    ticketRef: string;
    userEmail: string;
    emailed: boolean;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);

  // Bilingual FAQs
  const [faqs, setFaqs] = useState<FaqItem[]>(() => {
    return readCachedFaqs() || DEFAULT_FAQS.map((f) => ({ ...f, updatedAt: null }));
  });
  const [faqLang, setFaqLang] = useState<'hinglish' | 'en'>('hinglish');
  const [faqSearch, setFaqSearch] = useState('');
  const [openFaqId, setOpenFaqId] = useState<string | null>(DEFAULT_FAQS[0]?.id || null);

  // Pre-fill signed-in user's name and email
  useEffect(() => {
    if (user) {
      setName((prev) => prev || profile?.displayName || user.displayName || user.email?.split('@')[0] || '');
      setEmail((prev) => prev || user.email || '');
    }
  }, [user, profile?.displayName]);

  useEffect(() => {
    const cached = readCachedFaqs();
    if (cached && cached.length > 0) {
      setFaqs(cached);
      return;
    }
    let active = true;
    void getDocs(query(collection(db, 'faqs'), limit(50)))
      .then((snap) => {
        if (!active) return;
        if (!snap.empty) {
          const rows = snap.docs
            .map((d) => d.data() as FaqItem)
            .filter((f) => f.active !== false);
          rows.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
          setFaqs(rows);
          writeCachedFaqs(rows);
        } else {
          const defaults = DEFAULT_FAQS.map((f) => ({ ...f, updatedAt: null }));
          setFaqs(defaults);
          writeCachedFaqs(defaults);
        }
      })
      .catch(() => {
        if (active) setFaqs(DEFAULT_FAQS.map((f) => ({ ...f, updatedAt: null })));
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmitEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSentResult(null);

    const cleanName = name.trim();
    const cleanEmail = email.trim();
    const cleanSubject = subject.trim();
    const cleanMessage = message.trim();

    if (cleanName.length < 2) {
      setErrorMsg('Please enter your name.');
      return;
    }
    if (!cleanEmail.includes('@') || !cleanEmail.includes('.')) {
      setErrorMsg('Please enter a valid email address so we can reply to you.');
      return;
    }
    if (cleanSubject.length < 2) {
      setErrorMsg('Please enter a short subject.');
      return;
    }
    if (cleanMessage.length < 5) {
      setErrorMsg('Please describe your question or issue (at least 5 characters).');
      return;
    }

    setSubmitting(true);
    const ticketId = makeId('tkt');
    const ticketRef = ticketId.slice(-6).toUpperCase();

    try {
      // Save record in Firestore so admin always sees it inside /arman even before Resend is connected
      if (user && user.emailVerified) {
        const msgId = makeId('tmsg');
        const batch = writeBatch(db);
        batch.set(doc(db, 'supportTickets', ticketId), {
          id: ticketId,
          userId: user.uid,
          userEmail: cleanEmail.slice(0, 120),
          userName: cleanName.slice(0, 100),
          category: 'Email Support',
          subject: cleanSubject.slice(0, 160),
          status: 'open',
          lastMessagePreview: cleanMessage.slice(0, 220),
          lastSender: 'user',
          unreadForAdmin: true,
          unreadForUser: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'supportTickets', ticketId, 'messages', msgId), {
          id: msgId,
          ticketId,
          senderRole: 'user',
          senderEmail: cleanEmail.slice(0, 120),
          senderName: cleanName.slice(0, 100),
          body: cleanMessage.slice(0, 4000),
          emailed: true,
          createdAt: serverTimestamp(),
        });
        await batch.commit().catch(() => {});
      } else {
        const contactId = makeId('msg');
        await setDoc(doc(db, 'contactMessages', contactId), {
          id: contactId,
          name: cleanName.slice(0, 80),
          email: cleanEmail.slice(0, 120),
          message: `[${cleanSubject}] ${cleanMessage}`.slice(0, 1200),
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }

      // Send automated confirmation email to user + forward alert to support@motionflyai.com
      const res = await fetch('/api/support/send', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticketId,
          userName: cleanName,
          userEmail: cleanEmail,
          subject: cleanSubject,
          message: cleanMessage,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        emailed?: boolean;
        ticketRef?: string;
        message?: string;
      };

      if (!res.ok) {
        setErrorMsg(data.message || 'Could not send your email right now. Please try Gmail/Outlook on the right.');
        return;
      }

      setSentResult({
        ticketRef: data.ticketRef || ticketRef,
        userEmail: cleanEmail,
        emailed: Boolean(data.emailed),
      });
      trackMetaEvent(
        'Lead',
        {
          content_name: 'Support Request',
          currency: 'INR',
        },
        ticketId
      );
      setSubject('');
      setMessage('');
    } catch {
      setErrorMsg('Network error while sending your email. Please try again or email support@motionflyai.com directly.');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredFaqs = useMemo(() => {
    const q = faqSearch.trim().toLowerCase();
    if (!q) return faqs;
    return faqs.filter(
      (f) =>
        f.questionEn.toLowerCase().includes(q) ||
        f.answerEn.toLowerCase().includes(q) ||
        f.questionHinglish.toLowerCase().includes(q) ||
        f.answerHinglish.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q)
    );
  }, [faqs, faqSearch]);

  const composeSubject = subject.trim() || 'Support Request — MotionFly AI';
  const composeBody =
    message.trim() ||
    `Hi MotionFly AI Support Team,\n\nI need help with:\n\nAccount Email: ${email || user?.email || '(enter your email)'}`;
  const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
    SUPPORT_EMAIL
  )}&su=${encodeURIComponent(composeSubject)}&body=${encodeURIComponent(composeBody)}`;
  const outlookUrl = `https://outlook.live.com/mail/0/deeplink/compose?to=${encodeURIComponent(
    SUPPORT_EMAIL
  )}&subject=${encodeURIComponent(composeSubject)}&body=${encodeURIComponent(composeBody)}`;
  const mailtoUrl = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
    composeSubject
  )}&body=${encodeURIComponent(composeBody)}`;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-7 sm:py-10 space-y-6 animate-fade-up">
      {/* Clean Hero Header */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#141624] via-[#3730A3] to-[#0D9488] p-6 sm:p-8 text-white shadow-[0_18px_45px_rgba(55,48,163,0.22)]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-20 -right-16 h-64 w-64 rounded-full bg-white/10 blur-3xl"
        />
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-2 max-w-xl">
            <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-white/85">
              <Sparkles className="h-3.5 w-3.5" />
              Email Support Desk
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight">
              Need help? Send us an email.
            </h1>
            <p className="text-sm text-white/85 leading-relaxed">
              Write to our team anytime. You will receive an instant automated confirmation email with your reference ID, and we will reply with a solution shortly.
            </p>
          </div>
          <a
            href={`mailto:${SUPPORT_EMAIL}`}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs sm:text-sm font-bold transition-colors whitespace-nowrap self-start sm:self-auto"
          >
            <Mail className="h-4 w-4" />
            {SUPPORT_EMAIL}
          </a>
        </div>
      </div>

      {/* 2 Clean Tabs: Email Support vs FAQs */}
      <div
        role="tablist"
        aria-label="Support sections"
        className="inline-flex w-full sm:w-auto p-1 rounded-2xl bg-white border border-[#141624]/10 shadow-sm gap-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'email'}
          onClick={() => setActiveTab('email')}
          className={`flex-1 sm:flex-none min-h-[42px] px-5 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors ${
            activeTab === 'email'
              ? 'bg-[#141624] text-white'
              : 'text-[#4E5369] hover:text-[#141624] hover:bg-[#F8F9FC]'
          }`}
        >
          <Mail className="h-4 w-4" />
          <span>Email Support</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'faqs'}
          onClick={() => setActiveTab('faqs')}
          className={`flex-1 sm:flex-none min-h-[42px] px-5 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors ${
            activeTab === 'faqs'
              ? 'bg-[#141624] text-white'
              : 'text-[#4E5369] hover:text-[#141624] hover:bg-[#F8F9FC]'
          }`}
        >
          <HelpCircle className="h-4 w-4" />
          <span>FAQs</span>
        </button>
      </div>

      {/* TAB 1: Attractive Email-Only Form + Direct Escalation Card */}
      {activeTab === 'email' && (
        <div className="grid lg:grid-cols-12 gap-5 items-start">
          {/* LEFT 8 COLS: Email Support Form */}
          <div className="lg:col-span-8 bg-white rounded-3xl border border-[#141624]/10 shadow-[0_12px_36px_rgba(20,22,36,0.05)] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#141624]/8 flex flex-wrap items-center justify-between gap-2 bg-[#F8F9FC]/70">
              <div>
                <h2 className="font-display text-lg font-extrabold text-[#141624]">
                  Send a Support Email
                </h2>
                <p className="text-xs text-[#4E5369]">
                  Direct delivery to <strong className="text-[#141624]">{SUPPORT_EMAIL}</strong>
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#0F766E] bg-[#F0FDFA] border border-[#0D9488]/20 px-2.5 py-1 rounded-full">
                <Clock className="h-3 w-3" />
                Instant auto-confirmation
              </span>
            </div>

            {sentResult ? (
              <div className="p-8 sm:p-10 text-center space-y-4">
                <div className="h-14 w-14 rounded-2xl bg-[#F0FDFA] border border-[#0D9488]/25 text-[#0D9488] flex items-center justify-center mx-auto">
                  <CheckCircle2 className="h-8 w-8" />
                </div>
                <div className="space-y-1.5 max-w-md mx-auto">
                  <h3 className="font-display text-2xl font-extrabold text-[#141624]">
                    Email Sent Successfully!
                  </h3>
                  <p className="text-sm text-[#4E5369] leading-relaxed">
                    Reference ID:{' '}
                    <span className="font-mono font-bold text-[#3730A3]">
                      #{sentResult.ticketRef}
                    </span>
                  </p>
                  <p className="text-sm text-[#4E5369] leading-relaxed">
                    {sentResult.emailed
                      ? `An automated confirmation email has been sent to ${sentResult.userEmail}. Our support team will reply with a solution shortly.`
                      : `Your request has been logged for ${SUPPORT_EMAIL}. Our team will review it and reply to ${sentResult.userEmail} shortly.`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSentResult(null)}
                  className="min-h-[44px] px-6 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Mail className="h-4 w-4" />
                  Send Another Email
                </button>
              </div>
            ) : (
              <form onSubmit={(e) => void handleSubmitEmail(e)} className="p-6 sm:p-7 space-y-4">
                {errorMsg && (
                  <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-xs sm:text-sm text-[#991B1B] flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="support-name" className="block text-xs font-bold text-[#141624]">
                      Your Name
                    </label>
                    <input
                      id="support-name"
                      type="text"
                      required
                      maxLength={100}
                      placeholder="Enter your full name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="w-full min-h-[46px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm text-[#141624] focus:bg-white focus:border-[#3730A3] outline-none transition-colors"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="support-email" className="block text-xs font-bold text-[#141624]">
                      Your Email Address
                    </label>
                    <input
                      id="support-email"
                      type="email"
                      required
                      maxLength={160}
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="w-full min-h-[46px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm text-[#141624] focus:bg-white focus:border-[#3730A3] outline-none transition-colors"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="support-subject" className="block text-xs font-bold text-[#141624]">
                    Subject
                  </label>
                  <input
                    id="support-subject"
                    type="text"
                    required
                    minLength={2}
                    maxLength={160}
                    placeholder="e.g. Payment issue, credits inquiry, or video export help"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    className="w-full min-h-[46px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm text-[#141624] focus:bg-white focus:border-[#3730A3] outline-none transition-colors"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="support-message" className="block text-xs font-bold text-[#141624]">
                    Message
                  </label>
                  <textarea
                    id="support-message"
                    rows={6}
                    required
                    minLength={5}
                    maxLength={4000}
                    placeholder="Describe your issue or question in detail (include order/payment ID if related to billing)…"
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    className="w-full rounded-xl border border-[#141624]/14 bg-[#F8F9FC] p-3.5 text-sm text-[#141624] resize-none focus:bg-white focus:border-[#3730A3] outline-none transition-colors"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <span className="inline-flex items-center gap-1.5 text-xs text-[#64748B]">
                    <ShieldCheck className="h-4 w-4 text-[#0D9488]" />
                    Auto-reply sent immediately to your inbox
                  </span>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full sm:w-auto min-h-[48px] px-7 rounded-xl bg-gradient-to-r from-[#3730A3] to-[#0D9488] hover:opacity-95 disabled:opacity-60 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer shadow-[0_10px_24px_rgba(55,48,163,0.22)] transition-opacity"
                  >
                    <Send className="h-4 w-4" />
                    {submitting ? 'Sending Email…' : 'Send Support Email'}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* RIGHT 4 COLS: Direct Escalation Mail (Gmail / Outlook / Copy) */}
          <aside className="lg:col-span-4 space-y-4 lg:sticky lg:top-6">
            <div className="bg-white rounded-3xl border border-[#141624]/10 shadow-[0_12px_36px_rgba(20,22,36,0.05)] p-5 space-y-4">
              <div className="flex items-center gap-2.5">
                <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-[#3730A3]/15 to-[#0D9488]/15 text-[#3730A3] flex items-center justify-center shrink-0">
                  <Mail className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-display text-base font-extrabold text-[#141624] leading-tight">
                    Direct &amp; Escalation Mail
                  </h3>
                  <p className="text-[11px] text-[#737890]">Open in Gmail or Outlook</p>
                </div>
              </div>

              <div className="rounded-xl bg-[#F8F9FC] border border-[#141624]/10 px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#141624] truncate">{SUPPORT_EMAIL}</span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(SUPPORT_EMAIL);
                    setCopiedEmail(true);
                    window.setTimeout(() => setCopiedEmail(false), 2000);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-bold text-[#3730A3] hover:text-[#312E81] cursor-pointer shrink-0"
                >
                  {copiedEmail ? <Check className="h-3.5 w-3.5 text-[#0D9488]" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedEmail ? 'Copied!' : 'Copy'}
                </button>
              </div>

              <p className="text-xs text-[#4E5369] leading-relaxed">
                Prefer sending from your own mailbox? Whatever subject and message you typed on the left will pre-fill automatically:
              </p>

              <div className="space-y-2">
                <a
                  href={gmailUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[44px] px-4 rounded-xl bg-[#EA4335] hover:bg-[#D93025] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-sm"
                >
                  <Mail className="h-4 w-4" />
                  Send via Gmail
                  <ExternalLink className="h-3.5 w-3.5 opacity-85" />
                </a>

                <a
                  href={outlookUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[44px] px-4 rounded-xl bg-[#0078D4] hover:bg-[#006CBE] text-white text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-colors shadow-sm"
                >
                  <Mail className="h-4 w-4" />
                  Send via Outlook
                  <ExternalLink className="h-3.5 w-3.5 opacity-85" />
                </a>

                <a
                  href={mailtoUrl}
                  className="w-full min-h-[40px] px-4 rounded-xl border border-[#141624]/12 bg-[#F8F9FC] hover:bg-[#EEF2FF] text-[#141624] text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                >
                  Open default mail app
                </a>
              </div>
            </div>

            <div className="rounded-2xl bg-[#F0FDFA] border border-[#0D9488]/20 p-4 space-y-2">
              <p className="text-xs font-extrabold text-[#0F766E] uppercase tracking-wider">
                What happens next?
              </p>
              <ul className="space-y-1.5 text-xs text-[#334155] leading-relaxed">
                <li>1. You get an instant automated confirmation email with your Ticket ID.</li>
                <li>2. Our team reviews your message at {SUPPORT_EMAIL}.</li>
                <li>3. We reply directly to your email with a clear solution.</li>
              </ul>
            </div>
          </aside>
        </div>
      )}

      {/* TAB 2: Bilingual FAQs */}
      {activeTab === 'faqs' && (
        <section className="space-y-5 max-w-4xl">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#141624]">
              {faqLang === 'hinglish' ? 'Aksar Puche Jaane Wale Sawaal' : 'Frequently Asked Questions'}
            </h2>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-[#737890] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder={faqLang === 'hinglish' ? 'Sawaal search karein…' : 'Search FAQs…'}
                  value={faqSearch}
                  onChange={(e) => setFaqSearch(e.target.value)}
                  className="min-h-[38px] w-48 pl-8 pr-3 rounded-xl border border-[#141624]/12 bg-white text-xs"
                />
              </div>

              <div className="inline-flex rounded-xl border border-[#141624]/10 bg-white p-1 gap-1">
                <button
                  type="button"
                  onClick={() => setFaqLang('hinglish')}
                  className={`min-h-[32px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
                    faqLang === 'hinglish' ? 'bg-[#3730A3] text-white' : 'text-[#4E5369]'
                  }`}
                >
                  Hinglish
                </button>
                <button
                  type="button"
                  onClick={() => setFaqLang('en')}
                  className={`min-h-[32px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
                    faqLang === 'en' ? 'bg-[#3730A3] text-white' : 'text-[#4E5369]'
                  }`}
                >
                  English
                </button>
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            {filteredFaqs.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#141624]/10 p-8 text-center text-sm text-[#4E5369]">
                {faqLang === 'hinglish'
                  ? 'Is search se koi sawaal nahi mila. Email Support tab se hume email bhejein!'
                  : 'No matching FAQs found. Switch to Email Support to reach our team!'}
              </div>
            ) : (
              filteredFaqs.map((faq) => {
                const isOpen = openFaqId === faq.id;
                const q = faqLang === 'hinglish' ? faq.questionHinglish : faq.questionEn;
                const a = faqLang === 'hinglish' ? faq.answerHinglish : faq.answerEn;
                return (
                  <div
                    key={faq.id}
                    className="bg-white rounded-2xl border border-[#141624]/10 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                      className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-[#F8F9FC]/60"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#0D9488]">
                          {faq.category}
                        </span>
                        <p className="font-display text-sm sm:text-base font-bold text-[#141624]">
                          {q}
                        </p>
                      </div>
                      <ChevronDown
                        className={`h-4 w-4 text-[#4E5369] shrink-0 transition-transform ${
                          isOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {isOpen && (
                      <div className="px-5 pb-4 text-sm text-[#4E5369] leading-relaxed border-t border-[#141624]/6 pt-3">
                        {a}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}
    </div>
  );
}
