import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  HelpCircle,
  LifeBuoy,
  LogIn,
  MessageSquare,
  Search,
  Send,
} from 'lucide-react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../lib/firebase.ts';
import { useFirebase } from '../lib/firebaseContext.tsx';
import {
  DEFAULT_FAQS,
  SUPPORT_CATEGORIES,
  formatTimestamp,
  type FaqItem,
  type SupportTicket,
  type TicketMessage,
} from '../lib/defaults.ts';

function toMillis(ts: { toMillis?: () => number } | null | undefined): number {
  return ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function SupportPage() {
  const { user, profile, authReady, authBusy, signInWithGoogle } = useFirebase();

  // Ticket creation form
  const [category, setCategory] = useState<string>(SUPPORT_CATEGORIES[0]);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // User tickets + live chat
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<TicketMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  // Bilingual FAQs
  const [faqs, setFaqs] = useState<FaqItem[]>(DEFAULT_FAQS.map((f) => ({ ...f, updatedAt: null })));
  const [faqLang, setFaqLang] = useState<'hinglish' | 'en'>('hinglish');
  const [faqSearch, setFaqSearch] = useState('');
  const [openFaqId, setOpenFaqId] = useState<string | null>(DEFAULT_FAQS[0]?.id || null);

  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'faqs'),
      (snap) => {
        if (!snap.empty) {
          const rows = snap.docs
            .map((d) => d.data() as FaqItem)
            .filter((f) => f.active !== false);
          rows.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
          setFaqs(rows);
        } else {
          setFaqs(DEFAULT_FAQS.map((f) => ({ ...f, updatedAt: null })));
        }
      },
      () => {
        setFaqs(DEFAULT_FAQS.map((f) => ({ ...f, updatedAt: null })));
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !user) {
      setTickets([]);
      setSelectedTicketId(null);
      return;
    }
    const q = query(collection(db, 'supportTickets'), where('userId', '==', user.uid));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as SupportTicket);
        rows.sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
        setTickets(rows);
        if (!selectedTicketId && rows[0]) {
          setSelectedTicketId(rows[0].id);
        }
      },
      (err) => console.error('User tickets listener error:', err)
    );
    return () => unsub();
  }, [authReady, user]);

  useEffect(() => {
    if (!user || !selectedTicketId) {
      setChatMessages([]);
      return;
    }
    const unsub = onSnapshot(
      collection(db, 'supportTickets', selectedTicketId, 'messages'),
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as TicketMessage);
        rows.sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
        setChatMessages(rows);
      },
      (err) => console.error('Ticket chat error:', err)
    );
    return () => unsub();
  }, [user, selectedTicketId]);

  const selectedTicket = tickets.find((t) => t.id === selectedTicketId) || null;

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (!user) {
      await signInWithGoogle();
      return;
    }
    const cleanSubject = subject.trim();
    const cleanMsg = message.trim();
    if (cleanSubject.length < 3 || cleanMsg.length < 5) {
      setNotice({ kind: 'err', text: 'Please enter a short subject and message (at least 5 characters).' });
      return;
    }

    setSubmitting(true);
    const ticketId = makeId('tkt');
    const msgId = makeId('tmsg');
    const userName = (profile?.displayName || user.displayName || user.email?.split('@')[0] || 'Creator').slice(0, 100);
    const userEmail = (user.email || '').slice(0, 120);

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'supportTickets', ticketId), {
        id: ticketId,
        userId: user.uid,
        userEmail,
        userName,
        category: category.slice(0, 60),
        subject: cleanSubject.slice(0, 160),
        status: 'open',
        lastMessagePreview: cleanMsg.slice(0, 220),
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
        senderEmail: userEmail,
        senderName: userName,
        body: cleanMsg.slice(0, 4000),
        emailed: false,
        createdAt: serverTimestamp(),
      });
      await batch.commit();

      // Trigger fixed-template confirmation mail via Resend (non-blocking if Resend is inactive)
      void fetch('/api/support/notify', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticketId,
          userEmail,
          userName,
          category,
          subject: cleanSubject,
        }),
      }).catch(() => {});

      setSubject('');
      setMessage('');
      setSelectedTicketId(ticketId);
      setNotice({
        kind: 'ok',
        text: `Support ticket created! (#${ticketId.slice(-8).toUpperCase()}) — Replies will appear live below & in your email.`,
      });
    } catch {
      setNotice({ kind: 'err', text: 'Could not create your support ticket. Please try again.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !selectedTicket || selectedTicket.status === 'closed' || !chatInput.trim()) return;
    setSendingReply(true);
    const body = chatInput.trim().slice(0, 4000);
    const msgId = makeId('tmsg');
    const userName = (profile?.displayName || user.displayName || 'Creator').slice(0, 100);
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'supportTickets', selectedTicket.id, 'messages', msgId), {
        id: msgId,
        ticketId: selectedTicket.id,
        senderRole: 'user',
        senderEmail: (user.email || '').slice(0, 120),
        senderName: userName,
        body,
        emailed: false,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'supportTickets', selectedTicket.id), {
        status: 'open',
        lastMessagePreview: body.slice(0, 220),
        lastSender: 'user',
        unreadForAdmin: true,
        unreadForUser: false,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setChatInput('');
    } catch {
      setNotice({ kind: 'err', text: 'Could not send message. Please retry.' });
    } finally {
      setSendingReply(false);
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

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-10 animate-fade-up">
      {/* Header */}
      <div className="space-y-2">
        <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#0D9488]">
          <LifeBuoy className="h-3.5 w-3.5" />
          Help &amp; Support
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-[#141624] tracking-tight">
          How can we help you?
        </h1>
        <p className="text-sm sm:text-base text-[#4E5369]">
          Apni problem select karke ticket banayein — admin ka reply yahin live chat aur aapke email dono par milega.
        </p>
      </div>

      {/* Top Section: Issue Selector & Create Ticket */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={(e) => void handleCreateTicket(e)}
          className="lg:col-span-6 bg-white rounded-3xl border border-[#141624]/10 p-5 sm:p-6 shadow-[0_12px_36px_rgba(20,22,36,0.06)] space-y-4"
        >
          <h2 className="font-display text-lg font-extrabold text-[#141624]">
            Create a Support Ticket
          </h2>

          {/* Issue Category chips */}
          <div className="space-y-2">
            <label className="block text-xs font-semibold text-[#4E5369]">Select Issue</label>
            <div className="flex flex-wrap gap-1.5">
              {SUPPORT_CATEGORIES.map((cat) => {
                const active = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setCategory(cat)}
                    className={`min-h-[34px] px-3 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#3730A3] text-white'
                        : 'bg-[#F8F9FC] border border-[#141624]/10 text-[#4E5369] hover:border-[#3730A3]/40'
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="support-subject" className="block text-xs font-semibold text-[#4E5369]">
              Subject
            </label>
            <input
              id="support-subject"
              type="text"
              required
              maxLength={160}
              placeholder="Short summary of your issue…"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="support-message" className="block text-xs font-semibold text-[#4E5369]">
              Message
            </label>
            <textarea
              id="support-message"
              rows={4}
              required
              maxLength={4000}
              placeholder="Explain what happened in Hindi, Hinglish, or English…"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-xl border border-[#141624]/14 bg-[#F8F9FC] p-3.5 text-sm resize-none"
            />
          </div>

          {notice && (
            <div
              className={`rounded-xl px-3.5 py-2.5 text-xs flex items-start gap-2 border ${
                notice.kind === 'ok'
                  ? 'bg-[#F0FDFA] border-[#0D9488]/25 text-[#0F766E]'
                  : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
              }`}
            >
              {notice.kind === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              )}
              <span>{notice.text}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || authBusy}
            className="w-full min-h-[46px] rounded-xl bg-[#3730A3] hover:bg-[#312E81] disabled:opacity-60 text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            {!user && authReady ? <LogIn className="h-4 w-4" /> : <Send className="h-4 w-4" />}
            {!user && authReady
              ? 'Sign in with Google to Raise Ticket'
              : submitting
              ? 'Creating Ticket…'
              : 'Send Support Ticket'}
          </button>
        </form>

        {/* My Tickets & Live Chat Panel */}
        <div className="lg:col-span-6 bg-white rounded-3xl border border-[#141624]/10 p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-extrabold text-[#141624]">
              My Tickets &amp; Live Chat
            </h2>
            <span className="text-xs font-semibold text-[#737890] tabular-nums">
              {tickets.length} ticket{tickets.length === 1 ? '' : 's'}
            </span>
          </div>

          {!user ? (
            <div className="rounded-2xl bg-[#F8F9FC] border border-[#141624]/8 p-8 text-center space-y-3">
              <MessageSquare className="h-7 w-7 text-[#3730A3] mx-auto" />
              <p className="text-sm font-semibold text-[#141624]">Sign in to track your tickets</p>
              <p className="text-xs text-[#4E5369]">
                Your ticket replies and live chat with our team stay synced to your Google account.
              </p>
            </div>
          ) : tickets.length === 0 ? (
            <div className="rounded-2xl bg-[#F8F9FC] border border-[#141624]/8 p-8 text-center space-y-2">
              <LifeBuoy className="h-7 w-7 text-[#737890] mx-auto" />
              <p className="text-sm font-semibold text-[#141624]">No support tickets yet</p>
              <p className="text-xs text-[#4E5369]">
                Submit your first issue on the left to start a live chat with support.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Ticket selector strip */}
              <div className="flex gap-2 overflow-x-auto pb-1">
                {tickets.map((t) => {
                  const active = t.id === selectedTicketId;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSelectedTicketId(t.id);
                        if (t.unreadForUser) {
                          void updateDoc(doc(db, 'supportTickets', t.id), {
                            unreadForUser: false,
                            updatedAt: serverTimestamp(),
                          }).catch(() => {});
                        }
                      }}
                      className={`px-3 py-2 rounded-xl border text-left shrink-0 max-w-[200px] cursor-pointer transition-colors ${
                        active
                          ? 'border-[#3730A3] bg-[#EEF2FF]/70'
                          : 'border-[#141624]/10 bg-[#F8F9FC] hover:border-[#3730A3]/30'
                      }`}
                    >
                      <p className="text-xs font-bold text-[#141624] truncate">
                        {t.subject} {t.unreadForUser ? '•' : ''}
                      </p>
                      <p className="text-[10px] font-semibold capitalize text-[#4E5369]">
                        {t.status} · {t.category}
                      </p>
                    </button>
                  );
                })}
              </div>

              {selectedTicket && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#4E5369]">
                      #{selectedTicket.id.slice(-8).toUpperCase()} · {selectedTicket.category}
                    </span>
                    <span
                      className={`font-bold capitalize ${
                        selectedTicket.status === 'closed'
                          ? 'text-[#737890]'
                          : selectedTicket.status === 'replied'
                          ? 'text-[#0D9488]'
                          : 'text-[#B45309]'
                      }`}
                    >
                      {selectedTicket.status}
                    </span>
                  </div>

                  <div className="rounded-2xl bg-[#F8F9FC] border border-[#141624]/8 p-3.5 space-y-2.5 max-h-[260px] overflow-y-auto">
                    {chatMessages.map((m) => (
                      <div
                        key={m.id}
                        className={`rounded-2xl px-3.5 py-2.5 text-sm max-w-[88%] ${
                          m.senderRole === 'user'
                            ? 'ml-auto bg-[#3730A3] text-white'
                            : 'bg-white border border-[#141624]/10 text-[#141624]'
                        }`}
                      >
                        <p className="whitespace-pre-wrap leading-relaxed">{m.body}</p>
                        <p
                          className={`text-[10px] mt-1 ${
                            m.senderRole === 'user' ? 'text-white/75' : 'text-[#737890]'
                          }`}
                        >
                          {m.senderRole === 'admin' ? 'Support Team' : 'You'} · {formatTimestamp(m.createdAt)}
                        </p>
                      </div>
                    ))}
                  </div>

                  {selectedTicket.status !== 'closed' ? (
                    <form onSubmit={(e) => void handleSendFollowUp(e)} className="flex gap-2">
                      <input
                        type="text"
                        placeholder="Write a follow-up reply…"
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        className="flex-1 min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
                      />
                      <button
                        type="submit"
                        disabled={sendingReply || !chatInput.trim()}
                        className="min-h-[42px] px-4 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white text-xs font-bold cursor-pointer shrink-0"
                      >
                        Send
                      </button>
                    </form>
                  ) : (
                    <div className="rounded-xl bg-[#F8F9FC] border border-[#141624]/10 px-3.5 py-2.5 text-xs text-[#4E5369] text-center">
                      This ticket has been closed by support. Need more help? Raise a new ticket on the left.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Section: Bilingual FAQs (Hinglish & English) */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#3730A3]">
              <HelpCircle className="h-3.5 w-3.5" />
              FAQs
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-[#141624]">
              {faqLang === 'hinglish' ? 'Aksar Puche Jaane Wale Sawaal' : 'Frequently Asked Questions'}
            </h2>
          </div>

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
          {filteredFaqs.map((faq) => {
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
          })}
        </div>
      </section>
    </div>
  );
}
