import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  HelpCircle,
  LifeBuoy,
  LogIn,
  MessageCircle,
  MessageSquare,
  Search,
  Send,
  X,
} from 'lucide-react';
import {
  collection,
  doc,
  getDocs,
  limit,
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
  formatTimestamp,
  type FaqItem,
  type SupportTicket,
  type TicketMessage,
} from '../lib/defaults.ts';

const FAQ_CACHE_KEY = 'mf_faqs_cache_v1';
const FAQ_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes to protect Firestore free-tier reads

function toMillis(ts: { toMillis?: () => number } | null | undefined): number {
  return ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
}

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
  const { user, profile, authReady, authBusy, signInWithGoogle } = useFirebase();

  // 2 main tabs: Support Chat & Ticket History vs FAQs
  const [activeTab, setActiveTab] = useState<'chat' | 'faqs'>('chat');

  // "Chat Now" new ticket popup modal
  const [chatModalOpen, setChatModalOpen] = useState(false);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // User tickets list + popup chat history modal
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [ticketsLoading, setTicketsLoading] = useState(false);
  const [openTicketId, setOpenTicketId] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<TicketMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Bilingual FAQs (one-time cached fetch — zero permanent public listener!)
  const [faqs, setFaqs] = useState<FaqItem[]>(() => {
    return readCachedFaqs() || DEFAULT_FAQS.map((f) => ({ ...f, updatedAt: null }));
  });
  const [faqLang, setFaqLang] = useState<'hinglish' | 'en'>('hinglish');
  const [faqSearch, setFaqSearch] = useState('');
  const [openFaqId, setOpenFaqId] = useState<string | null>(DEFAULT_FAQS[0]?.id || null);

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

  // Bounded listener for the signed-in user's own ticket history
  useEffect(() => {
    if (!authReady || !user) {
      setTickets([]);
      setOpenTicketId(null);
      setTicketsLoading(false);
      return;
    }
    setTicketsLoading(true);
    const q = query(
      collection(db, 'supportTickets'),
      where('userId', '==', user.uid),
      limit(30)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as SupportTicket);
        rows.sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
        setTickets(rows);
        setTicketsLoading(false);
      },
      (err) => {
        console.error('User tickets listener error:', err);
        setTicketsLoading(false);
      }
    );
    return () => unsub();
  }, [authReady, user]);

  // Attach chat messages listener ONLY while a ticket popup modal is open (saves Firestore reads!)
  useEffect(() => {
    if (!user || !openTicketId) {
      setChatMessages([]);
      return;
    }
    const q = query(
      collection(db, 'supportTickets', openTicketId, 'messages'),
      limit(100)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs.map((d) => d.data() as TicketMessage);
        rows.sort((a, b) => toMillis(a.createdAt) - toMillis(b.createdAt));
        setChatMessages(rows);
      },
      (err) => console.error('Ticket chat error:', err)
    );
    return () => unsub();
  }, [user, openTicketId]);

  useEffect(() => {
    if (openTicketId && chatMessages.length > 0) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [openTicketId, chatMessages.length]);

  const openTicket = tickets.find((t) => t.id === openTicketId) || null;
  const unreadCount = tickets.filter((t) => t.unreadForUser).length;

  const handleOpenChatNow = async () => {
    setNotice(null);
    if (!user) {
      const signedIn = await signInWithGoogle();
      if (!signedIn) return;
    }
    setChatModalOpen(true);
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (!user) {
      await signInWithGoogle();
      return;
    }
    const cleanSubject = subject.trim();
    const cleanMsg = message.trim();
    if (cleanSubject.length < 2 || cleanMsg.length < 2) {
      setNotice({ kind: 'err', text: 'Please enter both a subject and a message.' });
      return;
    }

    setSubmitting(true);
    const ticketId = makeId('tkt');
    const msgId = makeId('tmsg');
    const userName = (
      profile?.displayName ||
      user.displayName ||
      user.email?.split('@')[0] ||
      'Creator'
    )
      .trim()
      .slice(0, 100) || 'Creator';
    const userEmail = (user.email || '').trim().slice(0, 120);

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'supportTickets', ticketId), {
        id: ticketId,
        userId: user.uid,
        userEmail,
        userName,
        category: 'Support',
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

      // Trigger optional Resend confirmation email (non-blocking)
      void fetch('/api/support/notify', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticketId,
          userEmail,
          userName,
          category: 'Support',
          subject: cleanSubject.slice(0, 160),
        }),
      }).catch(() => {});

      setSubject('');
      setMessage('');
      setChatModalOpen(false);
      setNotice({
        kind: 'ok',
        text: `Message sent! Ticket #${ticketId.slice(-6).toUpperCase()} created — click it below anytime to view live replies.`,
      });
      setOpenTicketId(ticketId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('permission') || msg.includes('PERMISSION_DENIED')) {
        setNotice({
          kind: 'err',
          text: 'Could not send message due to a permissions issue. Please sign out and sign in with your verified Google account, then retry.',
        });
      } else {
        setNotice({
          kind: 'err',
          text: 'Could not send your support message right now. Please check your connection and try again.',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenTicketRow = (t: SupportTicket) => {
    setOpenTicketId(t.id);
    if (t.unreadForUser && user) {
      void updateDoc(doc(db, 'supportTickets', t.id), {
        unreadForUser: false,
        updatedAt: serverTimestamp(),
      }).catch(() => {});
    }
  };

  const handleSendFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !openTicket || openTicket.status === 'closed' || !chatInput.trim()) return;
    setSendingReply(true);
    const body = chatInput.trim().slice(0, 4000);
    const msgId = makeId('tmsg');
    const userName = (
      profile?.displayName ||
      user.displayName ||
      user.email?.split('@')[0] ||
      'Creator'
    )
      .trim()
      .slice(0, 100) || 'Creator';
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'supportTickets', openTicket.id, 'messages', msgId), {
        id: msgId,
        ticketId: openTicket.id,
        senderRole: 'user',
        senderEmail: (user.email || '').trim().slice(0, 120),
        senderName: userName,
        body,
        emailed: false,
        createdAt: serverTimestamp(),
      });
      batch.update(doc(db, 'supportTickets', openTicket.id), {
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
      setNotice({ kind: 'err', text: 'Could not send your reply. Please try again.' });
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
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6 animate-fade-up">
      {/* Header */}
      <div className="space-y-1.5">
        <p className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#0D9488]">
          <LifeBuoy className="h-3.5 w-3.5" />
          Help &amp; Support
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-[#141624] tracking-tight">
          How can we help you?
        </h1>
        <p className="text-sm text-[#4E5369]">
          Seedha humari team se chat karein ya FAQs dekhein — admin ka reply live chat aur email dono par milega.
        </p>
      </div>

      {/* 2 Clean Tabs: Support Chat vs FAQs */}
      <div
        role="tablist"
        aria-label="Support sections"
        className="inline-flex w-full sm:w-auto p-1 rounded-2xl bg-white border border-[#141624]/10 shadow-sm gap-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'chat'}
          onClick={() => setActiveTab('chat')}
          className={`flex-1 sm:flex-none min-h-[42px] px-5 rounded-xl text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors ${
            activeTab === 'chat'
              ? 'bg-[#141624] text-white'
              : 'text-[#4E5369] hover:text-[#141624] hover:bg-[#F8F9FC]'
          }`}
        >
          <MessageCircle className="h-4 w-4" />
          <span>Support Chat</span>
          {unreadCount > 0 && (
            <span className="h-5 min-w-5 px-1.5 rounded-full bg-[#0D9488] text-white text-[11px] font-bold inline-flex items-center justify-center">
              {unreadCount}
            </span>
          )}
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

      {/* TAB 1: Chat Now CTA + Line-by-Line Ticket History */}
      {activeTab === 'chat' && (
        <div className="space-y-6">
          {/* Top Chat Now Card */}
          <div className="rounded-3xl bg-gradient-to-br from-[#3730A3] via-[#4338CA] to-[#0D9488] p-6 sm:p-7 text-white shadow-[0_18px_40px_rgba(55,48,163,0.18)] flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="space-y-1.5 max-w-lg">
              <h2 className="font-display text-2xl font-extrabold tracking-tight">
                Start a conversation with support
              </h2>
              <p className="text-sm text-white/85 leading-relaxed">
                Koi bhi problem ya sawaal ho, bas Subject aur Message likhein — seedha admin ko pahunchega.
              </p>
            </div>
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void handleOpenChatNow()}
              className="min-h-[48px] px-6 rounded-2xl bg-white hover:bg-[#F8F9FC] text-[#3730A3] text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer shrink-0 shadow-md transition-transform hover:-translate-y-0.5"
            >
              {!user && authReady ? <LogIn className="h-4 w-4" /> : <MessageCircle className="h-4 w-4" />}
              {!user && authReady ? 'Sign in & Chat Now' : 'Chat Now'}
            </button>
          </div>

          {notice && (
            <div
              className={`rounded-2xl px-4 py-3 text-xs sm:text-sm flex items-start gap-2.5 border ${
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

          {/* Ticket History List (Line-by-Line) */}
          <div className="bg-white rounded-3xl border border-[#141624]/10 overflow-hidden shadow-[0_8px_28px_rgba(20,22,36,0.04)]">
            <div className="px-5 py-4 border-b border-[#141624]/8 flex items-center justify-between gap-3">
              <h3 className="font-display text-base sm:text-lg font-extrabold text-[#141624]">
                Ticket History
              </h3>
              <span className="text-xs font-semibold text-[#737890] tabular-nums">
                {tickets.length} ticket{tickets.length === 1 ? '' : 's'}
              </span>
            </div>

            {!user ? (
              <div className="p-10 text-center space-y-3">
                <MessageSquare className="h-8 w-8 text-[#3730A3] mx-auto" />
                <p className="text-sm font-bold text-[#141624]">Sign in to see your ticket history</p>
                <p className="text-xs text-[#4E5369]">
                  Aapki saari support chats aapke Google account ke saath safe rahengi.
                </p>
              </div>
            ) : ticketsLoading ? (
              <div className="p-6 space-y-3">
                {[1, 2].map((i) => (
                  <div key={i} className="h-14 rounded-xl bg-[#F8F9FC] animate-pulse" />
                ))}
              </div>
            ) : tickets.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <LifeBuoy className="h-8 w-8 text-[#737890] mx-auto" />
                <p className="text-sm font-bold text-[#141624]">No tickets yet</p>
                <p className="text-xs text-[#4E5369]">
                  Click <strong>Chat Now</strong> above to send your first message to our team.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#141624]/8">
                {tickets.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleOpenTicketRow(t)}
                    className="w-full px-5 py-4 hover:bg-[#F8F9FC] transition-colors flex items-center justify-between gap-4 text-left cursor-pointer"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-display text-sm font-bold text-[#141624] truncate max-w-[260px] sm:max-w-md">
                          {t.subject}
                        </span>
                        {t.unreadForUser && (
                          <span className="text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-[#0D9488] text-white">
                            New Reply
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#4E5369] truncate">
                        {t.lastMessagePreview}
                      </p>
                      <div className="flex items-center gap-2 text-[11px] text-[#737890]">
                        <span className="font-mono tabular-nums">#{t.id.slice(-6).toUpperCase()}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatTimestamp(t.updatedAt || t.createdAt)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <span
                        className={`text-xs font-bold capitalize px-2.5 py-1 rounded-full ${
                          t.status === 'closed'
                            ? 'bg-[#F1F5F9] text-[#64748B]'
                            : t.status === 'replied'
                            ? 'bg-[#F0FDFA] text-[#0F766E]'
                            : 'bg-[#FFFBEB] text-[#B45309]'
                        }`}
                      >
                        {t.status}
                      </span>
                      <ChevronRight className="h-4 w-4 text-[#737890]" />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Bilingual FAQs (Hinglish & English) */}
      {activeTab === 'faqs' && (
        <section className="space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1">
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
            {filteredFaqs.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#141624]/10 p-8 text-center text-sm text-[#4E5369]">
                {faqLang === 'hinglish'
                  ? 'Is search se koi sawaal nahi mila. Support Chat tab me Chat Now dabayein!'
                  : 'No matching FAQs found. Switch to Support Chat and click Chat Now!'}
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

      {/* Popup Modal: Create New Support Ticket (Subject + Message only — NO Select Issue) */}
      {chatModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Chat with support"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#141624]/55 backdrop-blur-[2px]"
          onClick={() => setChatModalOpen(false)}
        >
          <form
            onSubmit={(e) => void handleCreateTicket(e)}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg bg-white rounded-3xl border border-[#141624]/10 p-5 sm:p-6 shadow-[0_24px_64px_rgba(20,22,36,0.28)] space-y-4 animate-fade-up"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-extrabold text-[#141624]">
                  Chat with Support
                </h2>
                <p className="text-xs text-[#4E5369] mt-0.5">
                  Subject aur message likhkar bhejein — admin ka reply Ticket History aur email par milega.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setChatModalOpen(false)}
                aria-label="Close chat modal"
                className="h-9 w-9 rounded-xl flex items-center justify-center text-[#737890] hover:text-[#141624] hover:bg-[#F8F9FC] cursor-pointer shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-1">
              <label htmlFor="support-subject" className="block text-xs font-semibold text-[#141624]">
                Subject
              </label>
              <input
                id="support-subject"
                type="text"
                required
                autoFocus
                minLength={2}
                maxLength={160}
                placeholder="e.g. Video export issue or Pro plan help"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm text-[#141624]"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="support-message" className="block text-xs font-semibold text-[#141624]">
                Message
              </label>
              <textarea
                id="support-message"
                rows={4}
                required
                minLength={2}
                maxLength={4000}
                placeholder="Apni problem Hindi, Hinglish ya English me likhein…"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="w-full rounded-xl border border-[#141624]/14 bg-[#F8F9FC] p-3.5 text-sm text-[#141624] resize-none"
              />
            </div>

            {notice?.kind === 'err' && (
              <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-3 py-2 text-xs text-[#991B1B] flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{notice.text}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setChatModalOpen(false)}
                className="min-h-[42px] px-4 rounded-xl border border-[#141624]/12 text-xs font-semibold text-[#4E5369] hover:text-[#141624] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[42px] px-5 rounded-xl bg-[#3730A3] hover:bg-[#312E81] disabled:opacity-60 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <Send className="h-4 w-4" />
                {submitting ? 'Sending…' : 'Send Message'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Popup Modal: Full Live Chat History for Selected Ticket */}
      {openTicket && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Ticket chat history"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#141624]/55 backdrop-blur-[2px]"
          onClick={() => setOpenTicketId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl max-h-[85vh] bg-white rounded-3xl border border-[#141624]/10 shadow-[0_24px_64px_rgba(20,22,36,0.28)] flex flex-col overflow-hidden animate-fade-up"
          >
            {/* Popup header */}
            <div className="px-5 py-4 border-b border-[#141624]/8 flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="font-display text-base sm:text-lg font-extrabold text-[#141624] truncate">
                    {openTicket.subject}
                  </h2>
                  <span
                    className={`text-[11px] font-bold capitalize px-2 py-0.5 rounded-full ${
                      openTicket.status === 'closed'
                        ? 'bg-[#F1F5F9] text-[#64748B]'
                        : openTicket.status === 'replied'
                        ? 'bg-[#F0FDFA] text-[#0F766E]'
                        : 'bg-[#FFFBEB] text-[#B45309]'
                    }`}
                  >
                    {openTicket.status}
                  </span>
                </div>
                <p className="text-[11px] text-[#737890] font-mono tabular-nums">
                  Ticket #{openTicket.id.slice(-6).toUpperCase()} · {formatTimestamp(openTicket.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpenTicketId(null)}
                aria-label="Close chat history"
                className="h-9 w-9 rounded-xl flex items-center justify-center text-[#737890] hover:text-[#141624] hover:bg-[#F8F9FC] cursor-pointer shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Messages list */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 bg-[#F8F9FC] space-y-3 min-h-[240px] max-h-[55vh]">
              {chatMessages.length === 0 ? (
                <p className="text-center text-xs text-[#737890] py-8">Loading chat messages…</p>
              ) : (
                chatMessages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-2xl px-4 py-2.5 text-sm max-w-[85%] shadow-xs ${
                      m.senderRole === 'user'
                        ? 'ml-auto bg-[#3730A3] text-white'
                        : 'bg-white border border-[#141624]/10 text-[#141624]'
                    }`}
                  >
                    <p className="whitespace-pre-wrap leading-relaxed break-words">{m.body}</p>
                    <p
                      className={`text-[10px] mt-1 ${
                        m.senderRole === 'user' ? 'text-white/75' : 'text-[#737890]'
                      }`}
                    >
                      {m.senderRole === 'admin' ? 'Support Team' : 'You'} · {formatTimestamp(m.createdAt)}
                    </p>
                  </div>
                ))
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Reply composer */}
            <div className="p-4 border-t border-[#141624]/8 bg-white">
              {openTicket.status !== 'closed' ? (
                <form onSubmit={(e) => void handleSendFollowUp(e)} className="flex gap-2">
                  <input
                    type="text"
                    placeholder="Reply to support…"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    className="flex-1 min-h-[42px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={sendingReply || !chatInput.trim()}
                    className="min-h-[42px] px-4 rounded-xl bg-[#0D9488] hover:bg-[#0F766E] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Send
                  </button>
                </form>
              ) : (
                <p className="text-xs text-[#64748B] text-center">
                  This ticket has been closed by support. Start a new chat via &ldquo;Chat Now&rdquo; if you need more help.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
