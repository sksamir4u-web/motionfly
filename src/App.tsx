import { useEffect, useRef, useState } from 'react';
import { Gift, LogIn, Menu, MessageSquare, X } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { FirebaseProvider, useFirebase } from './lib/firebaseContext.tsx';
import firebaseConfig from '../firebase-applet-config.json';
import type { NavPage } from './lib/defaults.ts';
import { BrandLogo } from './components/MotionMark.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { StudioComposer } from './components/StudioComposer.tsx';
import { AllInOneBanner, type BannerTargetTab } from './components/AllInOneBanner.tsx';
import { LandingSections } from './components/LandingSections.tsx';
import { UpgradeModal } from './components/UpgradeModal.tsx';
import { MyProfileView, MyVideosView } from './components/AccountViews.tsx';
import { AdminPanel } from './components/AdminPanel.tsx';
import { SupportPage } from './components/SupportPage.tsx';
import { AboutPage, ContactPage, PrivacyPage, TermsPage } from './components/InfoPages.tsx';
import {
  OfflineIndicator,
  PWAInstallFooterButton,
  PWAInstallPopup,
} from './components/PWAInstall.tsx';
import { trackMetaPageView } from './lib/metaPixel.ts';
import { MobileBottomBar } from './components/MobileBottomBar.tsx';
import { ReferralPopup } from './components/ReferralPopup.tsx';
import { WalletPage } from './components/WalletSection.tsx';
import { AiFloatPrivacyPage } from './components/AiFloatPrivacyPage.tsx';
import { SampleReelsViewer } from './components/SampleReelsViewer.tsx';

const PATH_TO_PAGE: Record<string, NavPage> = {
  '/': 'home',
  '/arman': 'admin',
  '/videos': 'videos',
  '/wallet': 'wallet',
  '/profile': 'profile',
  '/support': 'support',
  '/about': 'about',
  '/contact': 'contact',
  '/terms': 'terms',
  '/privacy': 'privacy',
  '/plans': 'plans',
  '/samples': 'samples',
};

const PAGE_TO_PATH: Record<NavPage, string> = {
  home: '/',
  admin: '/arman',
  videos: '/videos',
  wallet: '/wallet',
  profile: '/profile',
  support: '/support',
  about: '/about',
  contact: '/contact',
  terms: '/terms',
  privacy: '/privacy',
  plans: '/',
  samples: '/samples',
};

function readInitialPageFromUrl(): NavPage {
  if (typeof window === 'undefined') return 'home';
  const normalized = window.location.pathname.replace(/\/+$/, '') || '/';
  const match = PATH_TO_PAGE[normalized.toLowerCase()];
  if (!match || match === 'plans') return 'home';
  return match;
}

function AppShell() {
  const {
    user,
    profile,
    authBusy,
    authError,
    clearAuthError,
    creditBonusNotice,
    dismissCreditBonusNotice,
    supportReplyNotice,
    dismissSupportReplyNotice,
    plans,
    samples,
    featureVideos,
    visitorPricing,
    signInWithGoogle,
  } = useFirebase();

  const [activePage, setActivePage] = useState<NavPage>(() => readInitialPageFromUrl());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState<string | undefined>(undefined);
  const [upgradePlanId, setUpgradePlanId] = useState<string>('pack45');
  const [forceInstallPopup, setForceInstallPopup] = useState(false);
  const [referralPopupOpen, setReferralPopupOpen] = useState(false);
  const [reelsAudioUnlockNonce, setReelsAudioUnlockNonce] = useState(0);
  const [tabOverride, setTabOverride] = useState<{
    tab: BannerTargetTab;
    nonce: number;
  } | null>(null);

  // Sync browser Back/Forward navigation with activePage
  useEffect(() => {
    const onPopState = () => {
      setActivePage(readInitialPageFromUrl());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Track Meta Pixel PageView on SPA route changes only (index.html fires the initial PageView)
  const hasTrackedInitialPageRef = useRef(false);
  useEffect(() => {
    if (!hasTrackedInitialPageRef.current) {
      hasTrackedInitialPageRef.current = true;
      return;
    }
    if (activePage === 'admin') return;
    trackMetaPageView(PAGE_TO_PATH[activePage] || '/');
  }, [activePage]);

  const navigate = (page: NavPage) => {
    const targetPath = PAGE_TO_PATH[page] || '/';
    if (typeof window !== 'undefined' && window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    if (page === 'plans') {
      setActivePage('home');
      window.setTimeout(() => {
        document.getElementById('pricing-section')?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
      return;
    }
    if (page === 'samples') {
      // Increment nonce inside the user's click event so the first reel attempts unmuted autoplay immediately
      setReelsAudioUnlockNonce((n) => n + 1);
      setActivePage('samples');
      return;
    }
    setActivePage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Lock background page scroll while the full-viewport Reels feed is open
  useEffect(() => {
    if (activePage !== 'samples') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [activePage]);

  const openUpgrade = (reason?: string, planId = 'pack45') => {
    setUpgradeReason(reason);
    setUpgradePlanId(planId);
    setUpgradeOpen(true);
  };

  const scrollToStudio = () => {
    setActivePage('home');
    window.setTimeout(() => {
      document.getElementById('studio')?.scrollIntoView({ behavior: 'smooth' });
    }, 60);
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip bg-[#F8F9FC] text-[#141624] flex flex-col">
      <OfflineIndicator />

      <Sidebar
        activePage={activePage}
        onNavigate={navigate}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onOpenUpgrade={() => openUpgrade()}
        onOpenInstall={() => setForceInstallPopup(true)}
      />

      {/* Main Content Area offset for Desktop Sidebar & Mobile Bottom Dock */}
      <div
        className={`flex-1 min-w-0 w-full flex flex-col lg:pl-[240px] ${
          activePage === 'samples' ? 'pb-0' : 'pb-[calc(96px+env(safe-area-inset-bottom))] lg:pb-0'
        }`}
      >
        {/* Mobile & Tablet compact top header (hidden during immersive Sample Reels view) */}
        {activePage !== 'samples' && (
        <header className="lg:hidden sticky top-0 z-30 h-16 px-3 bg-white/95 backdrop-blur-md border-b border-[#141624]/8 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open menu"
              className="h-10 w-10 rounded-xl flex items-center justify-center text-[#141624] hover:bg-[#F8F9FC] cursor-pointer shrink-0"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => navigate('home')}
              className="flex items-center cursor-pointer whitespace-nowrap shrink-0"
            >
              <BrandLogo imgClassName="h-12 sm:h-[52px] w-auto max-w-[178px] sm:max-w-[198px]" />
            </button>
          </div>

          {user ? (
            <button
              type="button"
              onClick={() => navigate('profile')}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-[#F8F9FC] border border-[#141624]/8 text-xs font-semibold text-[#141624] cursor-pointer whitespace-nowrap shrink-0 tabular-nums"
            >
              <span>{profile?.creditsRemaining ?? 0} cr</span>
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt="Profile"
                  referrerPolicy="no-referrer"
                  className="h-6 w-6 rounded-full object-cover"
                />
              ) : null}
            </button>
          ) : (
            <button
              type="button"
              disabled={authBusy}
              onClick={() => openUpgrade()}
              className="min-h-[38px] px-3 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#7C3AED] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 shadow-sm"
            >
              Start {visitorPricing.perVideoFormatted.replace('/Video', '/Vid')}
            </button>
          )}
        </header>
        )}

        {creditBonusNotice && (
          <div className="mx-3 mt-3 lg:mx-8 rounded-2xl bg-gradient-to-r from-[#3730A3] to-[#0D9488] text-white px-4 py-3 shadow-[0_12px_30px_rgba(55,48,163,0.22)] flex flex-wrap items-center justify-between gap-3 animate-fade-up">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                <Gift className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-extrabold leading-tight">
                  Congratulations! +{creditBonusNotice.added} Bonus Credit{creditBonusNotice.added === 1 ? '' : 's'} Added!
                </p>
                <p className="text-xs text-white/90 tabular-nums">
                  Your balance is now {creditBonusNotice.newBalance} Full HD video{creditBonusNotice.newBalance === 1 ? '' : 's'}.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  dismissCreditBonusNotice();
                  scrollToStudio();
                }}
                className="min-h-[36px] px-3.5 rounded-xl bg-white text-[#3730A3] hover:bg-white/90 text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                Create Video Now
              </button>
              <button
                type="button"
                onClick={dismissCreditBonusNotice}
                aria-label="Dismiss notification"
                className="h-8 w-8 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {supportReplyNotice && (
          <div className="mx-3 mt-3 lg:mx-8 rounded-2xl bg-[#EEF2FF] border border-[#C7D2FE] text-[#1E1B4B] px-4 py-3 shadow-sm flex flex-wrap items-center justify-between gap-3 animate-fade-up">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-[#3730A3] text-white flex items-center justify-center shrink-0">
                <MessageSquare className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-extrabold leading-tight truncate">
                  New message from MotionFly AI Support
                </p>
                <p className="text-xs text-[#4338CA] truncate">
                  {supportReplyNotice.subject} — {supportReplyNotice.preview}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  dismissSupportReplyNotice();
                  navigate('support');
                }}
                className="min-h-[36px] px-3.5 rounded-xl bg-[#3730A3] text-white hover:bg-[#312E81] text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                Open Support
              </button>
              <button
                type="button"
                onClick={dismissSupportReplyNotice}
                aria-label="Dismiss support notification"
                className="h-8 w-8 rounded-lg hover:bg-[#C7D2FE]/50 flex items-center justify-center cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {authError && (
          <div className="mx-3 mt-3 lg:mx-8 min-w-0 overflow-hidden rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-3.5 py-2.5 text-xs text-[#991B1B] flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1 break-words leading-relaxed space-y-1">
              <span>{authError}</span>
              {authError.includes(firebaseConfig.projectId) && (
                <div>
                  <a
                    href={`https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-bold underline hover:text-[#7F1D1D]"
                  >
                    Open Firebase Authorized Domains Settings →
                  </a>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={clearAuthError}
              className="font-bold underline cursor-pointer whitespace-nowrap shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        <main className="flex-1 w-full">
          {activePage === 'home' && (
            <div className="space-y-14 sm:space-y-20">
              {/* Deep Navy Glossy Voiceover Studio Stage */}
              <div className="relative overflow-hidden bg-gradient-to-b from-[#050919] via-[#091230] to-[#0D1436] text-white sm:mx-3 lg:mx-6 sm:mt-3 sm:rounded-[32px] border-b sm:border border-white/10 shadow-[0_28px_72px_rgba(5,9,25,0.42)]">
                {/* Ambient electric blue & violet-indigo glow orbs */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-28 -left-20 h-[340px] w-[340px] rounded-full bg-[#2563EB]/28 blur-[100px]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute top-16 -right-24 h-[380px] w-[380px] rounded-full bg-[#7C3AED]/26 blur-[110px]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -bottom-24 left-1/2 -translate-x-1/2 h-[220px] w-[520px] rounded-full bg-[#4F46E5]/20 blur-[90px]"
                />

                <div className="relative z-10">
                  <AllInOneBanner
                    onSelectMode={(tab) => {
                      setTabOverride({ tab, nonce: Date.now() });
                      document.getElementById('studio')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                  />

                  <section className="relative px-3.5 sm:px-6 pt-6 pb-10 sm:pt-9 sm:pb-14">
                    <StudioComposer
                      tabOverride={tabOverride}
                      onOpenUpgrade={(reason) => openUpgrade(reason, 'pack45')}
                      onOpenVideos={() => navigate('videos')}
                    />
                  </section>
                </div>
              </div>

              {/* Full Colorful Animated Landing Page directly below the Studio Tool */}
              <LandingSections
                plans={plans}
                samples={samples}
                featureVideos={featureVideos}
                onStartFree={scrollToStudio}
                onOpenMode={(tab) => {
                  setTabOverride({ tab, nonce: Date.now() });
                  window.setTimeout(() => {
                    document.getElementById('studio')?.scrollIntoView({ behavior: 'smooth' });
                  }, 40);
                }}
                onBuyPlan={(planId) =>
                  openUpgrade('₹399 for 45 Full HD videos — just ₹9/Video. Credits never expire.', planId)
                }
              />
            </div>
          )}

          {activePage === 'videos' && <MyVideosView onNavigate={navigate} />}
          {activePage === 'samples' && (
            <SampleReelsViewer
              samples={samples}
              audioUnlockNonce={reelsAudioUnlockNonce}
              onBack={() => navigate('home')}
              onCreateLikeThis={(sample) => {
                const hasCredits = Boolean(
                  user && ((profile?.creditsRemaining ?? 0) > 0 || profile?.role === 'admin')
                );
                if (hasCredits) {
                  setTabOverride({ tab: 'script', nonce: Date.now() });
                  scrollToStudio();
                } else {
                  openUpgrade(
                    `Create reels like "${sample.title}" in Full HD — ${visitorPricing.formatted} for 45 videos (${visitorPricing.perVideoFormatted}).`,
                    'pack45'
                  );
                }
              }}
            />
          )}
          {activePage === 'wallet' && <WalletPage onStartPlan={() => openUpgrade()} />}
          {activePage === 'profile' && <MyProfileView onOpenUpgrade={() => openUpgrade()} onOpenWallet={() => navigate('wallet')} />}
          {activePage === 'support' && <SupportPage />}
          {activePage === 'admin' && <AdminPanel />}
          {activePage === 'about' && <AboutPage onNavigate={navigate} />}
          {activePage === 'contact' && <ContactPage />}
          {activePage === 'terms' && <TermsPage />}
          {activePage === 'privacy' && <PrivacyPage />}
        </main>

        {/* Footer with PWA App Install button & legal links (hidden inside /arman Admin Panel & full-screen Sample Reels) */}
        {activePage !== 'admin' && activePage !== 'samples' && (
          <footer className="border-t border-[#141624]/8 bg-white">
            <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 grid sm:grid-cols-3 gap-8 items-start">
              <div className="space-y-2.5">
                <BrandLogo imgClassName="h-16 sm:h-14 w-auto max-w-[228px] sm:max-w-[204px]" />
                <p className="text-xs text-[#4E5369] leading-relaxed max-w-xs">
                  Turn Hindi, Hinglish, or English voice recordings and scripts into 40-second watermark-free vertical videos.
                </p>
                <div className="pt-1 space-y-0.5 text-xs text-[#4E5369]">
                  <p>
                    A product of <span className="font-semibold text-[#141624]">Pixfly Innovations Pvt. Ltd.</span>
                  </p>
                  <p className="tabular-nums text-[#737890]">
                    GST: <span className="font-medium text-[#4E5369]">27AAPCP1338L1ZY</span>
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wider text-[#141624]">Company</p>
                <div className="flex flex-col items-start gap-1.5 text-sm text-[#4E5369]">
                  <button type="button" onClick={() => navigate('about')} className="hover:text-[#3730A3] cursor-pointer">
                    About Us
                  </button>
                  <button type="button" onClick={() => navigate('contact')} className="hover:text-[#3730A3] cursor-pointer">
                    Contact Us
                  </button>
                  <button type="button" onClick={() => navigate('terms')} className="hover:text-[#3730A3] cursor-pointer">
                    Terms &amp; Conditions
                  </button>
                  <button type="button" onClick={() => navigate('privacy')} className="hover:text-[#3730A3] cursor-pointer">
                    Privacy Policy
                  </button>
                </div>
              </div>

              <div className="space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wider text-[#141624]">Get the App</p>
                <p className="text-xs text-[#4E5369]">
                  Install MotionFly AI on your phone or desktop for quick access with no app store download.
                </p>
                <PWAInstallFooterButton onShowGuide={() => setForceInstallPopup(true)} />
              </div>
            </div>

            <div className="border-t border-[#141624]/6 py-4 px-4 sm:px-6 text-center text-xs text-[#737890] space-y-1">
              <p>© {new Date().getFullYear()} MotionFly AI · Pixfly Innovations Pvt. Ltd. All rights reserved.</p>
              <p className="tabular-nums">GST: 27AAPCP1338L1ZY</p>
            </div>
          </footer>
        )}
      </div>

      <UpgradeModal
        open={upgradeOpen}
        reason={upgradeReason}
        initialPlanId={upgradePlanId}
        onClose={() => setUpgradeOpen(false)}
      />

      <PWAInstallPopup
        forceOpen={forceInstallPopup}
        onCloseForce={() => setForceInstallPopup(false)}
      />

      <ReferralPopup
        onOpenWallet={() => navigate('wallet')}
        onStartPlan={() => openUpgrade()}
        forceOpen={referralPopupOpen}
        onCloseForce={() => setReferralPopupOpen(false)}
      />

      <MobileBottomBar
        activePage={activePage}
        upgradeOpen={upgradeOpen}
        onNavigate={navigate}
        onBuild={scrollToStudio}
        onOpenUpgrade={() => openUpgrade()}
      />
    </div>
  );
}

function isAiFloatPrivacyPath(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.pathname.replace(/\/+$/, '').toLowerCase() === '/aifloat/privacy-policy';
}

export default function App() {
  if (isAiFloatPrivacyPath()) {
    return (
      <ErrorBoundary>
        <AiFloatPrivacyPage />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <FirebaseProvider>
        <AppShell />
      </FirebaseProvider>
    </ErrorBoundary>
  );
}
