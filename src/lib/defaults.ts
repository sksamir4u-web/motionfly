import type { Timestamp } from 'firebase/firestore';
import type { StylePreset } from '../shared/sceneSchema.ts';
import sampleHindiImg from '../assets/images/sample_reel_hindi_1797936703180.jpg';
import sampleBusinessImg from '../assets/images/sample_reel_business_1797936742124.jpg';
import heroStudioImg from '../assets/images/hero_creator_studio_1797936720956.jpg';

export type NavPage =
  | 'home'
  | 'videos'
  | 'wallet'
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
  referralCode?: string;
  referredByCode?: string;
  referredByUid?: string;
  walletBalanceInr?: number;
  totalReferralEarningsInr?: number;
  totalReferrals?: number;
  hasPaidPlan?: boolean;
  proSource?: 'payment' | 'admin_grant';
  proExpiresAt?: Timestamp | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface PreApprovedProGrant {
  email: string;
  planId: string;
  planName: string;
  credits: number;
  durationDays: number;
  note?: string;
  status: 'active' | 'claimed' | 'revoked';
  grantedBy: string;
  claimedByUid?: string;
  claimedAt?: Timestamp | null;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ReferralSettingsPublic {
  enabled: boolean;
  popupEnabled: boolean;
  rewardInr: number;
  minWithdrawInr: number;
  updatedAt?: Timestamp | null;
}

export const DEFAULT_REFERRAL_SETTINGS: Omit<ReferralSettingsPublic, 'updatedAt'> = {
  enabled: true,
  popupEnabled: true,
  rewardInr: 100,
  minWithdrawInr: 100,
};

export interface ReferralRecord {
  id: string;
  referrerUid: string;
  referrerCode: string;
  referredUid: string;
  referredEmail: string;
  referredName: string;
  orderId: string;
  rewardInr: number;
  status: 'credited' | 'pending' | 'rejected';
  createdAt?: Timestamp | null;
}

export interface WithdrawalRequest {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  amountInr: number;
  method: 'upi' | 'bank';
  upiId?: string;
  accountHolderName: string;
  bankAccountNumber?: string;
  ifscCode?: string;
  status: 'pending' | 'paid' | 'rejected';
  payoutRef?: string;
  adminNote?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SiteTrafficStats {
  totalVisits: number;
  checkoutStarts: number;
  paidConversions: number;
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
  paymentGateway?: 'razorpay' | 'payu' | 'cashfree' | 'manual';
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

export type PaymentGatewayMode = 'none' | 'razorpay' | 'payu' | 'cashfree';

export interface PaymentSettingsPublic {
  activeGateway: PaymentGatewayMode;
  razorpayEnabled: boolean;
  razorpayKeyId: string;
  payuEnabled: boolean;
  payuMerchantKey: string;
  payuMode: 'test' | 'live';
  cashfreeEnabled?: boolean;
  cashfreeAppId?: string;
  cashfreeMode?: 'sandbox' | 'production';
  updatedAt?: Timestamp | null;
}

export const DEFAULT_PAYMENT_SETTINGS: Omit<PaymentSettingsPublic, 'updatedAt'> = {
  activeGateway: 'none',
  razorpayEnabled: false,
  razorpayKeyId: '',
  payuEnabled: false,
  payuMerchantKey: '',
  payuMode: 'test',
  cashfreeEnabled: false,
  cashfreeAppId: '',
  cashfreeMode: 'production',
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
  'Credits & Billing',
  'Referrals & Wallet',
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
    questionEn: 'What is the price per video and do credits expire?',
    answerEn: 'MotionFly AI has one simple plan: ₹399 for 45 Full HD (1080×1920) videos — just ₹9/Video. Your video credits never expire and every video is watermark-free.',
    questionHinglish: 'Ek video ka price kya hai aur kya credits expire hote hain?',
    answerHinglish: 'MotionFly AI me sirf ek simple plan hai: ₹399 me 45 Full HD (1080×1920) videos — sirf ₹9/Video. Aapke credits kabhi expire nahi hote aur har video bina watermark ke milta hai.',
    sortOrder: 0,
    active: true,
  },
  {
    id: 'faq-three-modes',
    category: 'Features',
    questionEn: 'What can I create with MotionFly AI?',
    answerEn: 'MotionFly AI gives you two focused ways to create Full HD 9:16 videos: Upload Final Voiceover (upload your ready MP3, WAV or M4A audio for auto-synced captions & scenes) and Write Final Voiceover (type your final spoken lines for natural AI narration & motion scenes).',
    questionHinglish: 'MotionFly AI se main kya-kya bana sakta hoon?',
    answerHinglish: 'MotionFly AI me 2 simple options hain: Upload Final Voiceover (apna ready MP3, WAV ya M4A audio upload karke auto captions & scenes banayein) aur Write Final Voiceover (apni final spoken lines likh kar AI voiceover ke saath Full HD Reel banayein).',
    sortOrder: 1,
    active: true,
  },
  {
    id: 'faq-referral',
    category: 'Referrals & Wallet',
    questionEn: 'How does the ₹100 referral bank withdraw work?',
    answerEn: 'Share your personal referral link from the Wallet page. Whenever a friend activates the ₹399 Creator Pack using your link, ₹100 is added instantly to your Wallet and you can withdraw directly to your UPI or Bank Account.',
    questionHinglish: '₹100 referral aur instant bank withdraw kaise kaam karta hai?',
    answerHinglish: 'Apna personal referral link Wallet page se share karein. Jaise hi aapka friend ₹399 wala plan leta hai, ₹100 turant aapke Wallet me jud jata hai jise aap seedha UPI ya Bank Account me withdraw kar sakte hain.',
    sortOrder: 2,
    active: true,
  },
  {
    id: 'faq-duration-limit',
    category: 'Video Creation',
    questionEn: 'Why is there a 40-second video limit?',
    answerEn: '40 seconds is optimized for Instagram Reels, YouTube Shorts, and fast Full HD rendering directly inside your browser on both mobile and desktop.',
    questionHinglish: 'Video ki limit 40 seconds kyun hai?',
    answerHinglish: '40 seconds Instagram Reels, YouTube Shorts aur mobile/desktop browser me fast Full HD rendering ke liye best hai. Agar script lambi ho toh app chhota draft suggest karta hai.',
    sortOrder: 3,
    active: true,
  },
  {
    id: 'faq-payments',
    category: 'Credits & Plans',
    questionEn: 'How do I start creating videos?',
    answerEn: 'Tap Start Now ₹9/Video and complete the ₹399 Creator Pack payment (45 Full HD videos). Your account activates immediately with zero expiry.',
    questionHinglish: 'Videos banana kaise shuru karein?',
    answerHinglish: 'Start Now ₹9/Video par click karein aur ₹399 Creator Pack (45 Full HD videos) complete karein. Payment hote hi aapka signup aur account turant activate ho jata hai.',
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
    id: 'pack45',
    name: 'Creator Pack',
    priceInr: 399,
    videoCredits: 45,
    maxSeconds: 40,
    watermarkFree: true,
    description: '45 Full HD videos · ~₹9/Video · Credits never expire · No watermark',
    active: true,
    sortOrder: 0,
  },
];

export const DEFAULT_SAMPLES: Array<Omit<SampleVideo, 'createdAt' | 'updatedAt'>> = [];

export function generateReferralCode(uid?: string): string {
  const seed = (uid || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 4);
  const rand = Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  const suffix = Math.floor(10 + Math.random() * 89);
  return `MF${seed}${rand}${suffix}`.slice(0, 10);
}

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
