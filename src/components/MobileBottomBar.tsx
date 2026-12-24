import { Crown, Home, LifeBuoy, PlaySquare, ShieldCheck, Sparkles } from 'lucide-react';
import type { NavPage } from '../lib/defaults.ts';
import { useFirebase } from '../lib/firebaseContext.tsx';

interface MobileBottomBarProps {
  activePage: NavPage;
  upgradeOpen: boolean;
  onNavigate: (page: NavPage) => void;
  onBuild: () => void;
  onOpenUpgrade: () => void;
}

export function MobileBottomBar({
  activePage,
  upgradeOpen,
  onNavigate,
  onBuild,
  onOpenUpgrade,
}: MobileBottomBarProps) {
  const { isAdmin, unreadSupportCount } = useFirebase();

  const itemClass = (active: boolean) =>
    `relative flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 h-[52px] rounded-2xl transition-all duration-200 cursor-pointer active:scale-95 ${
      active
        ? 'text-[#3730A3] bg-gradient-to-b from-[#EEF2FF] via-[#E8EDFF]/90 to-[#DFE6FF]/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_4px_12px_rgba(55,48,163,0.14)]'
        : 'text-[#4E5369] hover:text-[#141624] hover:bg-white/60'
    }`;

  return (
    <nav
      aria-label="Mobile navigation"
      className="lg:hidden fixed inset-x-0 bottom-0 z-40 pointer-events-none px-2.5 pb-[calc(10px+env(safe-area-inset-bottom))]"
    >
      <div className="pointer-events-auto relative mx-auto max-w-[480px] h-[66px] px-2 rounded-[26px] bg-gradient-to-b from-white/92 via-white/84 to-[#F3F5FC]/90 backdrop-blur-2xl border border-white/90 shadow-[0_16px_40px_rgba(20,22,36,0.18),0_2px_10px_rgba(55,48,163,0.1),inset_0_1.5px_0_rgba(255,255,255,1),inset_0_-1px_0_rgba(20,22,36,0.05)] flex items-center justify-between gap-1">
        {/* Subtle top glossy rim highlight */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white to-transparent"
        />

        {/* Home */}
        <button
          type="button"
          onClick={() => onNavigate('home')}
          aria-current={activePage === 'home' && !upgradeOpen ? 'page' : undefined}
          className={itemClass(activePage === 'home' && !upgradeOpen)}
        >
          <Home
            className="h-[19px] w-[19px] shrink-0"
            strokeWidth={activePage === 'home' && !upgradeOpen ? 2.4 : 1.95}
          />
          <span className="text-[10px] font-bold tracking-tight leading-none truncate">
            Home
          </span>
        </button>

        {/* Sample */}
        <button
          type="button"
          onClick={() => onNavigate('samples')}
          aria-current={activePage === 'samples' ? 'page' : undefined}
          className={itemClass(activePage === 'samples')}
        >
          <PlaySquare
            className="h-[19px] w-[19px] shrink-0"
            strokeWidth={activePage === 'samples' ? 2.4 : 1.95}
          />
          <span className="text-[10px] font-bold tracking-tight leading-none truncate">
            Sample
          </span>
        </button>

        {/* Center Floating Round Action Button: Admin Panel (when admin) OR Build */}
        <div className="relative flex flex-col items-center justify-end w-[68px] h-full shrink-0">
          {isAdmin ? (
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              aria-label="Admin Panel"
              aria-current={activePage === 'admin' ? 'page' : undefined}
              className="group relative -top-5 h-[58px] w-[58px] rounded-full overflow-hidden flex flex-col items-center justify-center text-white bg-gradient-to-br from-[#0F766E] via-[#0D9488] to-[#3730A3] ring-4 ring-white/95 shadow-[0_12px_28px_rgba(13,148,136,0.45),0_4px_12px_rgba(55,48,163,0.32),inset_0_2px_2px_rgba(255,255,255,0.45)] transition-transform duration-200 hover:-translate-y-0.5 active:scale-95 cursor-pointer"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/38 to-transparent rounded-t-full"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 bg-gradient-to-r from-transparent via-white/35 to-transparent animate-gloss-sweep"
              />
              <ShieldCheck className="relative z-10 h-6 w-6 drop-shadow-sm" strokeWidth={2.3} />
            </button>
          ) : (
            <button
              type="button"
              onClick={onBuild}
              aria-label="Build video"
              className="group relative -top-5 h-[58px] w-[58px] rounded-full overflow-hidden flex flex-col items-center justify-center text-white bg-gradient-to-br from-[#4F46E5] via-[#3730A3] to-[#0D9488] ring-4 ring-white/95 shadow-[0_12px_28px_rgba(55,48,163,0.48),0_4px_12px_rgba(13,148,136,0.32),inset_0_2px_2px_rgba(255,255,255,0.45)] transition-transform duration-200 hover:-translate-y-0.5 active:scale-95 cursor-pointer"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/38 to-transparent rounded-t-full"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 bg-gradient-to-r from-transparent via-white/35 to-transparent animate-gloss-sweep"
              />
              <Sparkles className="relative z-10 h-6 w-6 drop-shadow-sm" strokeWidth={2.3} />
            </button>
          )}
          <span
            className={`absolute bottom-1.5 text-[10px] font-extrabold tracking-tight leading-none whitespace-nowrap ${
              isAdmin
                ? activePage === 'admin'
                  ? 'text-[#0F766E]'
                  : 'text-[#0D9488]'
                : 'text-[#3730A3]'
            }`}
          >
            {isAdmin ? 'Admin' : 'Build'}
          </span>
        </div>

        {/* Upgrade */}
        <button
          type="button"
          onClick={onOpenUpgrade}
          className={`relative flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 h-[52px] rounded-2xl transition-all duration-200 cursor-pointer active:scale-95 ${
            upgradeOpen
              ? 'text-[#B45309] bg-gradient-to-b from-[#FEF3C7] via-[#FDE68A]/75 to-[#FCD34D]/55 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_4px_12px_rgba(245,158,11,0.2)]'
              : 'text-[#B45309] hover:bg-[#FFFBEB]/80'
          }`}
        >
          <Crown
            className="h-[19px] w-[19px] shrink-0 text-[#D97706]"
            strokeWidth={upgradeOpen ? 2.4 : 2.05}
          />
          <span className="text-[10px] font-bold tracking-tight leading-none truncate">
            Upgrade
          </span>
        </button>

        {/* Support */}
        <button
          type="button"
          onClick={() => onNavigate('support')}
          aria-current={activePage === 'support' ? 'page' : undefined}
          className={itemClass(activePage === 'support')}
        >
          <span className="relative flex items-center justify-center">
            <LifeBuoy
              className="h-[19px] w-[19px] shrink-0"
              strokeWidth={activePage === 'support' ? 2.4 : 1.95}
            />
            {unreadSupportCount > 0 && (
              <span
                aria-label={`${unreadSupportCount} unread support message`}
                className="absolute -top-1 -right-1.5 h-2.5 w-2.5 rounded-full bg-[#EF4444] ring-2 ring-white"
              />
            )}
          </span>
          <span className="text-[10px] font-bold tracking-tight leading-none truncate">
            Support
          </span>
        </button>
      </div>
    </nav>
  );
}
