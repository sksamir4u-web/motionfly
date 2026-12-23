import type { Timestamp } from 'firebase/firestore';
import type { StylePreset } from '../shared/sceneSchema.ts';
import sampleHindiImg from '../assets/images/sample_reel_hindi_1797936703180.jpg';
import sampleBusinessImg from '../assets/images/sample_reel_business_1797936742124.jpg';
import heroStudioImg from '../assets/images/hero_creator_studio_1797936720956.jpg';

export type NavPage =
  | 'home'
  | 'videos'
  | 'plans'
  | 'samples'
  | 'profile'
  | 'support'
  | 'admin'
  | 'about'
  | 'contact'
  | 'terms'
  | 'privacy';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: 'user' | 'admin';
  planId: string;
  creditsRemaining: number;
  freeVideoUsed: boolean;
  totalVideosCreated: number;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface TrialRequest {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  note: string;
  notificationsEnabled: boolean;
  status: 'pending' | 'approved' | 'declined';
  userNotified: boolean;
  congratsEmailed: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface VideoRecord {
  id: string;
  ownerId: string;
  title: string;
  inputType: 'script' | 'audio';
  durationMs: number;
  style: StylePreset;
  musicEnabled: boolean;
  format: 'mp4' | 'webm';
  language: 'hi' | 'hinglish' | 'en' | 'auto';
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  priceInr: number;
  videoCredits: number;
  maxSeconds: number;
  watermarkFree: boolean;
  description: string;
  active: boolean;
  sortOrder: number;
  updatedAt?: Timestamp | null;
}

export interface SubscriptionOrder {
  id: string;
  userId: string;
  userEmail: string;
  planId: string;
  planName: string;
  priceInr: number;
  creditsGranted: number;
  status: 'pending' | 'active' | 'rejected' | 'cancelled';
  paymentNote?: string;
  paymentGateway?: 'razorpay' | 'payu' | 'manual';
  paymentRef?: string;
  orderRef?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SampleVideo {
  id: string;
  title: string;
  description: string;
  script: string;
  style: StylePreset;
  durationSec: number;
  category: string;
  videoUrl?: string;
  cloudinaryPublicId?: string;
  thumbnailUrl?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface FeatureVideosSettings {
  scriptVideoUrl: string;
  audioVideoUrl: string;
  rawVideoUrl: string;
  updatedAt?: Timestamp | null;
}

export const DEFAULT_FEATURE_VIDEOS: Omit<FeatureVideosSettings, 'updatedAt'> = {
  scriptVideoUrl: '',
  audioVideoUrl: '',
  rawVideoUrl: '',
};

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  message: string;
  createdAt?: Timestamp | null;
}

export type PaymentGatewayMode = 'none' | 'razorpay' | 'payu';

export interface PaymentSettingsPublic {
  activeGateway: PaymentGatewayMode;
  razorpayEnabled: boolean;
  razorpayKeyId: string;
  payuEnabled: boolean;
  payuMerchantKey: string;
  payuMode: 'test' | 'live';
  updatedAt?: Timestamp | null;
}

export const DEFAULT_PAYMENT_SETTINGS: Omit<PaymentSettingsPublic, 'updatedAt'> = {
  activeGateway: 'none',
  razorpayEnabled: false,
  razorpayKeyId: '',
  payuEnabled: false,
  payuMerchantKey: '',
  payuMode: 'test',
};

export type SignatureLayout = 'side-by-side' | 'stacked' | 'minimal';

export interface EmailSettingsPublic {
  fromName: string;
  fromEmail: string;
  updatesFromName: string;
  updatesFromEmail: string;
  replyTo: string;
  inboundEnabled: boolean;
  outboundEnabled: boolean;
  signatureEnabled: boolean;
  signatureLayout: SignatureLayout;
  signatureColor: string;
  signatureLogoUrl?: string;
  signatureBusinessName: string;
  signatureTagline: string;
  signaturePhone: string;
  signatureEmail: string;
  signatureWebsite: string;
  signatureAddress: string;
  updatedAt?: Timestamp | null;
}

export const SUPPORT_EMAIL = 'support@motionflyai.com';
export const NO_REPLY_EMAIL = 'no-reply@motionflyai.com';

export const DEFAULT_EMAIL_SETTINGS: Omit<EmailSettingsPublic, 'updatedAt'> = {
  fromName: 'MotionFly AI Support',
  fromEmail: SUPPORT_EMAIL,
  updatesFromName: 'MotionFly AI',
  updatesFromEmail: NO_REPLY_EMAIL,
  replyTo: SUPPORT_EMAIL,
  inboundEnabled: false,
  outboundEnabled: true,
  signatureEnabled: true,
  signatureLayout: 'side-by-side',
  signatureColor: '#0D9488',
  signatureLogoUrl: '',
  signatureBusinessName: 'MotionFly AI',
  signatureTagline: 'All-in-One AI Video Studio',
  signaturePhone: '',
  signatureEmail: SUPPORT_EMAIL,
  signatureWebsite: 'https://motionflyai.com',
  signatureAddress: '',
};

export interface EmailRecord {
  id: string;
  direction: 'inbound' | 'outbound';
  folder: 'inbox' | 'sent';
  fromEmail: string;
  fromName?: string;
  toEmail: string;
  subject: string;
  bodyText: string;
  resendId?: string;
  ticketId?: string;
  read: boolean;
  status: 'received' | 'sent' | 'failed';
  errorMessage?: string;
  createdAt?: Timestamp | null;
}

export const SUPPORT_CATEGORIES = [
  'Video Generation',
  'Audio / Captions',
  'AI Video Edit',
  'Credits & Billing',
  'Account / Login',
  'Bug Report',
  'Feature Request',
  'Other',
] as const;

export interface SupportTicket {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  category: string;
  subject: string;
  status: 'open' | 'replied' | 'closed';
  lastMessagePreview: string;
  lastSender: 'user' | 'admin';
  unreadForAdmin: boolean;
  unreadForUser: boolean;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface TicketMessage {
  id: string;
  ticketId: string;
  senderRole: 'user' | 'admin';
  senderEmail: string;
  senderName: string;
  body: string;
  emailed: boolean;
  createdAt?: Timestamp | null;
}

export interface FaqItem {
  id: string;
  category: string;
  questionEn: string;
  answerEn: string;
  questionHinglish: string;
  answerHinglish: string;
  sortOrder: number;
  active: boolean;
  updatedAt?: Timestamp | null;
}

export const DEFAULT_FAQS: Array<Omit<FaqItem, 'updatedAt'>> = [
  {
    id: 'faq-free-video',
    category: 'Credits & Plans',
    questionEn: 'Do I really get 1 free video without a watermark?',
    answerEn: 'Yes! Every verified Google account receives 1 free lifetime Full HD (1080×1920) video credit up to 40 seconds with zero watermark and free download.',
    questionHinglish: 'Kya sach mein 1 free video bina watermark ke milta hai?',
    answerHinglish: 'Haan! Har verified Google account par 1 free lifetime Full HD (1080×1920) video (40 seconds tak) bilkul bina watermark aur free download ke milta hai.',
    sortOrder: 0,
    active: true,
  },
  {
    id: 'faq-three-modes',
    category: 'Features',
    questionEn: 'What can I create with MotionFly AI?',
    answerEn: 'MotionFly AI is an all-in-one vertical video studio: Text to Video (with AI voiceover), Audio to Video (upload your voice clip for synced captions & scenes), and AI Video Edit (transform raw 40s clips into 9:16 Reels with hook banner, captions & music).',
    questionHinglish: 'MotionFly AI se main kya-kya bana sakta hoon?',
    answerHinglish: 'Ye all-in-one video studio hai: Text to Video (AI voiceover ke saath), Audio to Video (apni voice upload karke auto captions & scenes), aur AI Video Edit (raw 40s clip ko 9:16 Reel me edit karna hook banner, captions aur music ke saath).',
    sortOrder: 1,
    active: true,
  },
  {
    id: 'faq-duration-limit',
    category: 'Video Creation',
    questionEn: 'Why is there a 40-second video limit?',
    answerEn: '40 seconds is optimized for Instagram Reels, YouTube Shorts, and fast Full HD rendering directly inside your browser on both mobile and desktop.',
    questionHinglish: 'Video ki limit 40 seconds kyun hai?',
    answerHinglish: '40 seconds Instagram Reels, YouTube Shorts aur mobile/desktop browser me fast Full HD rendering ke liye best hai. Agar script lambi ho toh app chhota draft suggest karta hai.',
    sortOrder: 2,
    active: true,
  },
  {
    id: 'faq-my-videos',
    category: 'Account',
    questionEn: 'Where can I see my created videos and credits left?',
    answerEn: 'Open My Videos from the sidebar to see your generated video history, and check My Profile or the sidebar bottom bar for your active plan and remaining credits.',
    questionHinglish: 'Mere banaye hue videos aur bache credits kahan dikhenge?',
    answerHinglish: 'Sidebar se My Videos khol kar apni video history dekh sakte ho, aur My Profile ya sidebar ke niche apne active plan aur bache credits check kar sakte ho.',
    sortOrder: 3,
    active: true,
  },
  {
    id: 'faq-payments',
    category: 'Credits & Plans',
    questionEn: 'How do I upgrade my plan for more videos?',
    answerEn: 'Click Buy Credits or choose Starter (₹199 / 5 videos), Pro (₹499 / 25 videos), or Business (₹999 / 60 videos). All plans include Video Edit, Text to Video, and Voice to Video.',
    questionHinglish: 'Zyada videos ke liye plan upgrade kaise karein?',
    answerHinglish: 'Buy Credits click karein ya Starter (₹199 / 5 videos), Pro (₹499 / 25 videos), ya Business (₹999 / 60 videos) select karein. Sabhi plans me Video Edit, Text to Video aur Voice to Video shamil hain.',
    sortOrder: 4,
    active: true,
  },
  {
    id: 'faq-support-time',
    category: 'Support',
    questionEn: 'How fast does the support team reply to a ticket?',
    answerEn: 'Raise a ticket above with your issue category. Our team replies inside this ticket chat and also sends a confirmation email to your Google email address.',
    questionHinglish: 'Support team ticket ka reply kitni der me deti hai?',
    answerHinglish: 'Upar issue select karke ticket create karein. Humari team yahin live chat me reply karti hai aur aapke Google email par bhi reply mail bhejti hai.',
    sortOrder: 5,
    active: true,
  },
];

export const HERO_STUDIO_IMAGE = heroStudioImg;
export const SAMPLE_HINDI_IMAGE = sampleHindiImg;
export const SAMPLE_BUSINESS_IMAGE = sampleBusinessImg;

export const DEFAULT_PLANS: Array<Omit<SubscriptionPlan, 'updatedAt'>> = [
  {
    id: 'free',
    name: 'Free',
    priceInr: 0,
    videoCredits: 1,
    maxSeconds: 40,
    watermarkFree: true,
    description: '1 lifetime video · Video Edit, Text to Video & Voice to Video · Free download',
    active: true,
    sortOrder: 0,
  },
  {
    id: 'starter',
    name: 'Starter',
    priceInr: 199,
    videoCredits: 5,
    maxSeconds: 40,
    watermarkFree: true,
    description: '5 Full HD videos · Video Edit, Text to Video & Voice to Video',
    active: true,
    sortOrder: 1,
  },
  {
    id: 'pro',
    name: 'Pro',
    priceInr: 499,
    videoCredits: 25,
    maxSeconds: 40,
    watermarkFree: true,
    description: '25 Full HD videos · Video Edit, Text to Video & Voice to Video',
    active: true,
    sortOrder: 2,
  },
  {
    id: 'business',
    name: 'Business',
    priceInr: 999,
    videoCredits: 60,
    maxSeconds: 40,
    watermarkFree: true,
    description: '60 Full HD videos · Video Edit, Text to Video & Voice to Video',
    active: true,
    sortOrder: 3,
  },
];

export const DEFAULT_SAMPLES: Array<Omit<SampleVideo, 'createdAt' | 'updatedAt'>> = [
  {
    id: 'daily-habit-hinglish',
    title: '10 Minute Habit Rule',
    description: 'Warm kinetic typography and animated counters for Hinglish creators.',
    script: 'Har din sirf 10 minute padhoge, toh ek hafte mein 70 minute ho jayenge. Aaj se shuru karo.',
    style: 'clean',
    durationSec: 12,
    category: 'Creator Tip',
    thumbnailUrl: sampleHindiImg,
  },
  {
    id: 'small-business-hindi',
    title: 'Service Tracking in Hindi',
    description: 'Structured explainer Reel built from a spoken Hindi business script.',
    script:
      'Kya customer ki service complaint diary mein likhkar bhool jaate hain? Ek jagah sab pending aur completed kaam track karo aur din bhar confusion khatam karo.',
    style: 'infographic',
    durationSec: 18,
    category: 'Business Explainer',
    thumbnailUrl: sampleBusinessImg,
  },
];

export function formatTimestamp(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') return 'Just now';
  try {
    return ts.toDate().toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return 'Recent';
  }
}

export function formatDuration(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}
