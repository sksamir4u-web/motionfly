import { useState } from 'react';
import { AlertCircle, CheckCircle2, Mail, Send, Shield, Sparkles, Video } from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../lib/firebase.ts';
import { SUPPORT_EMAIL, type NavPage } from '../lib/defaults.ts';
import { trackMetaEvent } from '../lib/metaPixel.ts';

export function AboutPage({ onNavigate }: { onNavigate: (page: NavPage) => void }) {
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-8 animate-fade-up">
      <div className="space-y-3">
        <p className="text-xs font-bold uppercase tracking-wider text-[#0D9488]">About Us</p>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-[#141624] tracking-tight">
          Built for creators who speak first and edit never.
        </h1>
        <p className="text-base text-[#4E5369] leading-relaxed">
          MotionFly AI turns one spoken recording or a short script into a ready-to-post 9:16 vertical video
          in minutes — with synced captions, music, and animated visuals built for Hindi, Hinglish, and English creators.
        </p>
      </div>

      <div className="grid sm:grid-cols-3 gap-4 border-t border-[#141624]/8 pt-8">
        {[
          {
            icon: Video,
            title: 'Up to 40 Seconds',
            text: 'Designed for Instagram Reels, YouTube Shorts, and WhatsApp Status clips up to 40s.',
          },
          {
            icon: Sparkles,
            title: 'Zero Editing Skills',
            text: 'No timelines, no keyframes, no templates to pick. Just upload your voice or type your script.',
          },
          {
            icon: Shield,
            title: 'Watermark-Free Free Trial',
            text: 'Every Google account gets 1 full video up to 40 seconds with zero watermark and free download.',
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.title} className="bg-white rounded-2xl border border-[#141624]/8 p-5 space-y-2">
              <Icon className="h-5 w-5 text-[#3730A3]" />
              <h2 className="font-display text-base font-bold text-[#141624]">{item.title}</h2>
              <p className="text-sm text-[#4E5369] leading-relaxed">{item.text}</p>
            </div>
          );
        })}
      </div>

      <div className="bg-white rounded-2xl border border-[#141624]/8 p-6 space-y-3">
        <h2 className="font-display text-xl font-bold text-[#141624]">Our Technology</h2>
        <p className="text-sm text-[#4E5369] leading-relaxed">
          MotionFly AI runs directly in your browser as an installable web app (PWA) so you never have to
          download bulky desktop software. Speech transcription, narration, and scene direction are powered
          by OpenAI, while final 1080×1920 rendering completes right on your device for instant download.
        </p>
        <div className="pt-2 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="min-h-[44px] px-5 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-sm font-semibold cursor-pointer"
          >
            Start Free — 40 Second Video
          </button>
          <button
            type="button"
            onClick={() => onNavigate('contact')}
            className="min-h-[44px] px-5 rounded-xl bg-[#F8F9FC] border border-[#141624]/12 text-[#141624] text-sm font-semibold cursor-pointer hover:bg-[#141624]/5"
          >
            Contact Us
          </button>
        </div>
      </div>
    </div>
  );
}

export function ContactPage() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedMsg = message.trim();

    if (!trimmedName || !trimmedEmail.includes('@') || trimmedMsg.length < 5) {
      setError('Please enter your name, a valid email address, and a short message (at least 5 characters).');
      return;
    }

    setSubmitting(true);
    const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    try {
      await setDoc(doc(db, 'contactMessages', msgId), {
        id: msgId,
        name: trimmedName.slice(0, 80),
        email: trimmedEmail.slice(0, 120),
        message: trimmedMsg.slice(0, 1200),
        createdAt: serverTimestamp(),
      });
      void fetch('/api/support/send', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ticketId: msgId,
          userName: trimmedName.slice(0, 80),
          userEmail: trimmedEmail.slice(0, 120),
          subject: 'Contact Form Inquiry',
          message: trimmedMsg.slice(0, 1200),
        }),
      }).catch(() => {});
      setSent(true);
      trackMetaEvent(
        'Lead',
        {
          content_name: 'Contact Form Inquiry',
          currency: 'INR',
        },
        msgId
      );
      setName('');
      setEmail('');
      setMessage('');
    } catch {
      setError('Could not send your message right now. Please try again in a moment.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10 space-y-6 animate-fade-up">
      <div className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-wider text-[#0D9488]">Contact Us</p>
        <h1 className="font-display text-3xl font-extrabold text-[#141624] tracking-tight">
          We would love to hear from you
        </h1>
        <p className="text-sm text-[#4E5369]">
          Questions about plans, business video packs, or feedback? Send a note below.
        </p>
      </div>

      {sent ? (
        <div className="bg-[#F0FDFA] border border-[#0D9488]/25 rounded-2xl p-6 text-center space-y-3">
          <CheckCircle2 className="h-10 w-10 text-[#0D9488] mx-auto" />
          <h2 className="font-display text-xl font-bold text-[#141624]">Message received</h2>
          <p className="text-sm text-[#4E5369]">Thank you for contacting MotionFly AI. Our team will respond shortly.</p>
          <button
            type="button"
            onClick={() => setSent(false)}
            className="min-h-[44px] px-5 rounded-xl bg-[#3730A3] text-white text-sm font-semibold cursor-pointer"
          >
            Send another message
          </button>
        </div>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="bg-white rounded-2xl border border-[#141624]/10 p-6 space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="contact-name" className="text-xs font-semibold text-[#141624]">Full Name</label>
              <input
                id="contact-name"
                type="text"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
                className="w-full min-h-[44px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm text-[#141624]"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="contact-email" className="text-xs font-semibold text-[#141624]">Email Address</label>
              <input
                id="contact-email"
                type="email"
                required
                maxLength={120}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full min-h-[44px] rounded-xl border border-[#141624]/14 bg-[#F8F9FC] px-3.5 text-sm text-[#141624]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="contact-message" className="text-xs font-semibold text-[#141624]">Message</label>
            <textarea
              id="contact-message"
              required
              rows={5}
              minLength={5}
              maxLength={1200}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Tell us how we can help…"
              className="w-full rounded-xl border border-[#141624]/14 bg-[#F8F9FC] p-3.5 text-sm text-[#141624] resize-none"
            />
          </div>

          {error && (
            <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] p-3 flex items-start gap-2 text-xs text-[#991B1B]">
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full sm:w-auto min-h-[46px] px-6 rounded-xl bg-[#3730A3] hover:bg-[#312E81] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <Send className="h-4 w-4" />
            {submitting ? 'Sending…' : 'Send Message'}
          </button>
        </form>
      )}

      <div className="flex flex-wrap items-center gap-2 text-xs text-[#4E5369]">
        <Mail className="h-4 w-4 text-[#3730A3]" />
        <span>
          Direct support email:{' '}
          <a href={`mailto:${SUPPORT_EMAIL}`} className="font-bold text-[#3730A3] hover:underline">
            {SUPPORT_EMAIL}
          </a>
        </span>
      </div>
    </div>
  );
}

export function TermsPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6 animate-fade-up">
      <div className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-wider text-[#0D9488]">Legal</p>
        <h1 className="font-display text-3xl font-extrabold text-[#141624]">Terms &amp; Conditions</h1>
        <p className="text-xs text-[#737890]">Last updated: December 2026</p>
      </div>

      <div className="bg-white rounded-2xl border border-[#141624]/8 p-6 space-y-5 text-sm text-[#4E5369] leading-relaxed">
        <section className="space-y-1.5">
          <h2 className="font-display text-base font-bold text-[#141624]">1. Service Overview</h2>
          <p>MotionFly AI converts uploaded audio recordings (MP3, WAV, M4A up to 20 MB and 40 seconds) or text scripts into downloadable vertical videos up to 40 seconds long.</p>
        </section>
        <section className="space-y-1.5">
          <h2 className="font-display text-base font-bold text-[#141624]">2. Accounts &amp; Free Credit</h2>
          <p>Each verified Google account receives 1 lifetime free video credit with watermark-free download. Deleting a video record from My Videos does not restore or reset the free video allowance.</p>
        </section>
        <section className="space-y-1.5">
          <h2 className="font-display text-base font-bold text-[#141624]">3. Paid Plans &amp; Activation</h2>
          <p>Paid plan requests (Starter ₹199 for 5 videos, Pro ₹499 for 25 videos, Business ₹999 for 60 videos) are submitted as pending orders and activated once payment is verified by the administrator.</p>
        </section>
        <section className="space-y-1.5">
          <h2 className="font-display text-base font-bold text-[#141624]">4. Acceptable Content</h2>
          <p>You retain rights to your original audio and scripts. You agree not to upload unlawful, infringing, harmful, or deceptive content. Generated videos should be reviewed before publishing.</p>
        </section>
      </div>
    </div>
  );
}

export function PrivacyPage() {
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-10 space-y-6 animate-fade-up">
      <div className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-wider text-[#0D9488]">Legal</p>
        <h1 className="font-display text-3xl font-extrabold text-[#141624]">Privacy Policy</h1>
        <p className="text-xs text-[#737890]">Last updated: December 2026</p>
      </div>

      <div className="bg-white rounded-2xl border border-[#141624]/8 p-6 space-y-5 text-sm text-[#4E5369] leading-relaxed">
        <section className="space-y-1.5">
          <h2 className="font-display text-base font-bold text-[#141624]">1. Information We Collect</h2>
          <p>When you sign in with Google, we store your email address, display name, optional profile photo, plan status, and video credit balance in Firebase Firestore. We also save metadata (title, duration, style, format) for videos you generate.</p>
        </section>
        <section className="space-y-1.5">
          <h2 className="font-display text-base font-bold text-[#141624]">2. Audio &amp; Script Processing</h2>
          <p>Uploaded recordings and scripts are processed solely to transcribe speech, generate narration, and plan video scenes using OpenAI APIs. Final 1080×1920 video rendering runs directly inside your browser.</p>
        </section>
        <section className="space-y-1.5">
          <h2 className="font-display text-base font-bold text-[#141624]">3. Data Security &amp; Access</h2>
          <p>Your profile, videos, and subscription requests are restricted by Firestore security rules to your authenticated account and authorized administrators. API secrets remain exclusively on the server.</p>
        </section>
        <section className="space-y-1.5">
          <h2 className="font-display text-base font-bold text-[#141624]">4. Contact &amp; Deletion Requests</h2>
          <p>You may delete individual video entries from My Videos at any time or contact us via the Contact Us page to request account removal.</p>
        </section>
      </div>
    </div>
  );
}
