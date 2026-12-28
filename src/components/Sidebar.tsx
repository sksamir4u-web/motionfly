import {
  CreditCard,
  Film,
  Gift,
  Home,
  LifeBuoy,
  LogIn,
  LogOut,
  PlaySquare,
  ShieldCheck,
  Smartphone,
  UserCircle,
  X,
} from 'lucide-react';
import type { NavPage } from '../lib/defaults.ts';
import { useFirebase } from '../lib/firebaseContext.tsx';
import { BrandLogo } from './MotionMark.tsx';

interface SidebarProps {
  activePage: NavPage;
  onNavigate: (page: NavPage) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenUpgrade: () => void;
  onOpenInstall: () => void;
}

export function Sidebar({
  activePage,
  onNavigate,
  mobileOpen,
  onCloseMobile,
  onOpenUpgrade,
  onOpenInstall,
}: SidebarProps) {
  const { user, profile, isAdmin, authBusy, referralSettings, visitorPricing, signInWithGoogle, signOutUser } = useFirebase();

  const navItems: Array<{ id: NavPage; label: string; icon: typeof Home; adminOnly?: boolean; accent?: boolean }> = [
    { id: 'home', label: 'Studio & Home', icon: Home },
    { id: 'videos', label: 'My Videos', icon: Film },
    ...(referralSettings.enabled
      ? [{ id: 'wallet' as NavPage, label: `Refer & Earn (₹${referralSettings.rewardInr})`, icon: Gift, accent: true }]
      : []),
    { id: 'samples', label: 'Sample Reels', icon: PlaySquare },
    { id: 'plans', label: 'Plans & Pricing', icon: CreditCard },
    { id: 'profile', label: 'My Profile', icon: UserCircle },
    { id: 'support', label: 'Support & FAQs', icon: LifeBuoy },
    ...(isAdmin ? [{ id: 'admin' as NavPage, label: 'Admin Panel', icon: ShieldCheck, adminOnly: true }] : []),
  ];

  const legalItems: Array<{ id: NavPage; label: string }> = [
    { id: 'about', label: 'About Us' },
    { id: 'contact', label: 'Contact Us' },
    { id: 'terms', label: 'Terms' },
    { id: 'privacy', label: 'Privacy' },
  ];

  const go = (page: NavPage) => {
    onNavigate(page);
    onCloseMobile();
  };

  const renderContent = (isMobileDrawer: boolean) => (
    <div className="h-full flex flex-col bg-white border-r border-[#141624]/8 select-none">
      {/* Brand header */}
      <div className="h-16 px-4 flex items-center justify-between border-b border-[#141624]/6 shrink-0">
        <button
          type="button"
          onClick={() => go('home')}
          className="flex items-center cursor-pointer whitespace-nowrap shrink-0 rounded-lg py-1"
        >
          <BrandLogo imgClassName="h-12 w-auto max-w-[178px]" />
        </button>

        {isMobileDrawer && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation"
            className="h-10 w-10 rounded-lg flex items-center justify-center text-[#4E5369] hover:bg-[#F8F9FC] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Primary navigation */}
      <nav aria-label="Main navigation" className="flex-1 overflow-y-auto thin-scroll px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => go(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#3730A3] text-white'
                  : item.accent
                  ? 'text-[#059669] bg-[#ECFDF5]/70 hover:bg-[#ECFDF5]'
                  : item.adminOnly
                  ? 'text-[#0D9488] hover:bg-[#0D9488]/8'
                  : 'text-[#4E5369] hover:text-[#141624] hover:bg-[#F8F9FC]'
              }`}
            >
              <Icon className="h-4.5 w-4.5 shrink-0" strokeWidth={active ? 2.2 : 1.9} />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}

        <div className="pt-4 mt-4 border-t border-[#141624]/6 space-y-1">
          <button
            type="button"
            onClick={() => {
              onCloseMobile();
              onOpenInstall();
            }}
            className="w-full min-h-[44px] px-3 rounded-xl flex items-center gap-3 text-sm font-medium text-[#3730A3] hover:bg-[#3730A3]/6 cursor-pointer whitespace-nowrap"
          >
            <Smartphone className="h-4.5 w-4.5 shrink-0" />
            <span>Install App</span>
          </button>
        </div>

        <div className="pt-3 px-3 flex flex-wrap gap-x-3 gap-y-1.5">
          {legalItems.map((link) => (
            <button
              key={link.id}
              type="button"
              onClick={() => go(link.id)}
              className={`text-xs font-medium cursor-pointer transition-colors ${
                activePage === link.id ? 'text-[#3730A3] font-semibold' : 'text-[#737890] hover:text-[#141624]'
              }`}
            >
              {link.label}
            </button>
          ))}
        </div>
      </nav>

      {/* Account footer inside sidebar */}
      <div className="p-3 border-t border-[#141624]/8 bg-[#F8F9FC]/70 space-y-2.5 shrink-0">
        {user ? (
          <>
            <div className="flex items-center gap-2.5 px-1">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={profile?.displayName || 'Creator'}
                  referrerPolicy="no-referrer"
                  className="h-9 w-9 rounded-full object-cover border border-[#141624]/10 shrink-0"
                />
              ) : (
                <div className="h-9 w-9 rounded-full bg-[#3730A3] text-white text-xs font-bold flex items-center justify-center shrink-0">
                  {(profile?.displayName || user.email || 'C')[0].toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-[#141624] truncate">
                  {profile?.displayName || user.displayName || 'Creator'}
                </p>
                <p className="text-[11px] text-[#4E5369] tabular-nums">
                  {!profile
                    ? 'Loading…'
                    : profile.hasPaidPlan || profile.role === 'admin'
                    ? `${profile.creditsRemaining} video${profile.creditsRemaining === 1 ? '' : 's'} left · ${visitorPricing.perVideoFormatted}`
                    : profile.creditsRemaining > 0
                    ? `${profile.creditsRemaining} free left · Upgrade ${visitorPricing.formatted}`
                    : `No paid plan · ${visitorPricing.formatted} / 45 vid`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onCloseMobile();
                  onOpenUpgrade();
                }}
                className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                Buy 45 Videos ({visitorPricing.formatted})
              </button>
              <button
                type="button"
                onClick={() => void signOutUser()}
                aria-label="Sign out"
                title="Sign out"
                className="min-h-[40px] w-10 rounded-xl border border-[#141624]/12 bg-white hover:bg-[#FEF2F2] text-[#4E5369] hover:text-[#B91C1C] flex items-center justify-center cursor-pointer shrink-0"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </>
        ) : (
          <div className="space-y-1.5">
            <button
              type="button"
              disabled={authBusy}
              onClick={() => {
                onCloseMobile();
                onOpenUpgrade();
              }}
              className="w-full min-h-[44px] px-3 rounded-xl bg-gradient-to-r from-[#2563EB] to-[#7C3AED] hover:brightness-110 disabled:opacity-60 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shadow-sm"
            >
              Start Now {visitorPricing.perVideoFormatted}
            </button>
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void signInWithGoogle()}
              className="w-full min-h-[30px] text-[11px] font-semibold text-[#4E5369] hover:text-[#3730A3] flex items-center justify-center gap-1 cursor-pointer"
            >
              <LogIn className="h-3 w-3" />
              {authBusy ? 'Checking…' : 'Already paid? Login'}
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed sidebar */}
      <aside className="hidden lg:block fixed top-0 left-0 bottom-0 w-[240px] z-30">
        {renderContent(false)}
      </aside>

      {/* Mobile slide-out drawer */}
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-[#141624]/45 backdrop-blur-[2px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-[272px] max-w-[85vw] h-full z-10 shadow-2xl">
            {renderContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
