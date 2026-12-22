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
