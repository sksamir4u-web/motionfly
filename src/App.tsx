import { useEffect, useRef, useState } from 'react';
import { LogIn, Menu } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { FirebaseProvider, useFirebase } from './lib/firebaseContext.tsx';
import type { NavPage } from './lib/defaults.ts';
import type { StylePreset } from './shared/sceneSchema.ts';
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

const PATH_TO_PAGE: Record<string, NavPage> = {
  '/': 'home',
  '/arman': 'admin',
  '/videos': 'videos',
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
  profile: '/profile',
  support: '/support',
  about: '/about',
  contact: '/contact',
  terms: '/terms',
  privacy: '/privacy',
  plans: '/',
  samples: '/',
};

function readInitialPageFromUrl(): NavPage {
  if (typeof window === 'undefined') return 'home';
  const normalized = window.location.pathname.replace(/\/+$/, '') || '/';
  const match = PATH_TO_PAGE[normalized.toLowerCase()];
  if (!match || match === 'plans' || match === 'samples') return 'home';
  return match;
}

function AppShell() {
  const { user, profile, authBusy, authError, clearAuthError, plans, samples, signInWithGoogle } =
    useFirebase();

  const [activePage, setActivePage] = useState<NavPage>(() => readInitialPageFromUrl());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState<string | undefined>(undefined);
  const [upgradePlanId, setUpgradePlanId] = useState<string>('pro');
  const [forceInstallPopup, setForceInstallPopup] = useState(false);
  const [prefillScript, setPrefillScript] = useState<{
    text: string;
    style?: StylePreset;
    nonce: number;
  } | null>(null);
  const [tabOverride, setTabOverride] = useState<{
    tab: BannerTargetTab;
    nonce: number;
  } | null>(null);
  const prevCreditsRef = useRef<number | null>(null);

  // Sync browser Back/Forward navigation with activePage
  useEffect(() => {
    const onPopState = () => {
      setActivePage(readInitialPageFromUrl());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Immediately open upgrade popup whenever ANY user's plan limit hits 0 (live transition)
  useEffect(() => {
    const current = profile?.creditsRemaining ?? null;
    if (user && current !== null) {
      if (prevCreditsRef.current !== null && prevCreditsRef.current > 0 && current <= 0) {
        const planLabel = profile?.planId === 'free' ? 'free video' : `${(profile?.planId || 'current').toUpperCase()} plan`;
        setUpgradeReason(
          `Your ${planLabel} limit is finished (0 videos left). Upgrade to Starter (5), Pro (25), or Business (60) to keep creating.`
        );
        setUpgradePlanId('pro');
        setUpgradeOpen(true);
      }
      prevCreditsRef.current = current;
    } else if (!user) {
      prevCreditsRef.current = null;
    }
  }, [user, profile?.creditsRemaining, profile?.planId]);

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
      setActivePage('home');
      window.setTimeout(() => {
        document.getElementById('samples-section')?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
      return;
    }
    setActivePage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openUpgrade = (reason?: string, planId = 'pro') => {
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

  const handleTrySample = (text: string, style: StylePreset) => {
    setPrefillScript({ text, style, nonce: Date.now() });
    scrollToStudio();
  };

  return (
    <div className="min-h-screen bg-[#F8F9FC] text-[#141624] flex flex-col">
      <OfflineIndicator />

      <Sidebar
        activePage={activePage}
        onNavigate={navigate}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onOpenUpgrade={() => openUpgrade()}
        onOpenInstall={() => setForceInstallPopup(true)}
      />

      {/* Main Content Area offset for Desktop Sidebar */}
      <div className="flex-1 flex flex-col lg:pl-[240px]">
        {/* Mobile & Tablet compact top header (<= 64px height) */}
        <header className="lg:hidden sticky top-0 z-30 h-14 px-3 bg-white/95 backdrop-blur-md border-b border-[#141624]/8 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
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
              <BrandLogo imgClassName="h-7 sm:h-8 max-w-[165px]" />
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
              onClick={() => void signInWithGoogle()}
              className="min-h-[38px] px-3 rounded-xl bg-[#3730A3] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogIn className="h-3.5 w-3.5" />
              Sign in
            </button>
          )}
        </header>

        {authError && (
          <div className="mx-4 mt-3 lg:mx-8 rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-2.5 text-xs text-[#991B1B] flex items-center justify-between gap-3">
            <span>{authError}</span>
            <button
              type="button"
              onClick={clearAuthError}
              className="font-bold underline cursor-pointer whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        )}

        <main className="flex-1 w-full">
          {activePage === 'home' && (
            <div className="space-y-14 sm:space-y-20">
              {/* Ultra-slim All-in-One Banner Slider at the very top */}
              <div className="space-y-0">
                <AllInOneBanner
                  onSelectMode={(tab) => {
                    setTabOverride({ tab, nonce: Date.now() });
                    document.getElementById('studio')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                />

                {/* Studio Tool ALWAYS at the very top on Mobile and embedded in the Hero on Desktop */}
                <section className="relative overflow-hidden px-4 pt-5 pb-10 sm:pt-8 sm:pb-14">
                  {/* Soft decorative gradient aura */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[760px] h-[360px] rounded-full bg-gradient-to-r from-[#4F46E5]/12 via-[#0D9488]/10 to-[#F59E0B]/12 blur-3xl"
                  />
                  <div className="relative z-10">
                    <StudioComposer
                      prefillScript={prefillScript}
                      tabOverride={tabOverride}
                      onOpenUpgrade={(reason) => openUpgrade(reason, 'pro')}
                      onOpenVideos={() => navigate('videos')}
                    />
                  </div>
                </section>
              </div>

              {/* Full Colorful Animated Landing Page directly below the Studio Tool */}
              <LandingSections
                plans={plans}
                samples={samples}
                onStartFree={scrollToStudio}
                onOpenMode={(tab) => {
                  setTabOverride({ tab, nonce: Date.now() });
                  window.setTimeout(() => {
                    document.getElementById('studio')?.scrollIntoView({ behavior: 'smooth' });
                  }, 40);
                }}
                onBuyPlan={(planId) => openUpgrade('Select your plan to unlock more 40-second watermark-free videos.', planId)}
                onTrySampleScript={handleTrySample}
              />
            </div>
          )}

          {activePage === 'videos' && <MyVideosView onNavigate={navigate} />}
          {activePage === 'profile' && <MyProfileView onOpenUpgrade={() => openUpgrade()} />}
          {activePage === 'support' && <SupportPage />}
          {activePage === 'admin' && <AdminPanel />}
          {activePage === 'about' && <AboutPage onNavigate={navigate} />}
          {activePage === 'contact' && <ContactPage />}
          {activePage === 'terms' && <TermsPage />}
          {activePage === 'privacy' && <PrivacyPage />}
        </main>

        {/* Footer with PWA App Install button & legal links (hidden inside /arman Admin Panel) */}
        {activePage !== 'admin' && (
          <footer className="border-t border-[#141624]/8 bg-white">
            <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 grid sm:grid-cols-3 gap-8 items-start">
              <div className="space-y-2.5">
                <BrandLogo imgClassName="h-8 max-w-[180px]" />
                <p className="text-xs text-[#4E5369] leading-relaxed max-w-xs">
                  Turn Hindi, Hinglish, or English voice recordings and scripts into 40-second watermark-free vertical videos.
                </p>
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

            <div className="border-t border-[#141624]/6 py-4 px-4 sm:px-6 text-center text-xs text-[#737890]">
              © {new Date().getFullYear()} MotionFly AI. Powered by OpenAI. All rights reserved.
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
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FirebaseProvider>
        <AppShell />
      </FirebaseProvider>
    </ErrorBoundary>
  );
}
