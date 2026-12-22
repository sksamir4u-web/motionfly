import { useEffect, useState } from 'react';
import { Download, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { MotionMark } from './MotionMark.tsx';

const DISMISS_KEY = 'amf_pwa_popup_dismissed_at';
const DISMISS_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function wasRecentlyDismissed(): boolean {
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    return Date.now() - Number(raw) < DISMISS_DAYS_MS;
  } catch {
    return false;
  }
}

export function PWAInstallFooterButton({ onShowGuide }: { onShowGuide?: () => void }) {
  const { canPromptInstall, isInstalled, isIOS, install } = usePWAInstall();
  const [notice, setNotice] = useState<string | null>(null);

  if (isInstalled) {
    return (
      <span className="inline-flex items-center gap-2 text-xs font-medium text-[#0D9488]">
        <Smartphone className="h-4 w-4" />
        App installed
      </span>
    );
  }

  const handleClick = async () => {
    if (canPromptInstall) {
      await install();
      return;
    }
    if (isIOS && onShowGuide) {
      onShowGuide();
      return;
    }
    if (onShowGuide) {
      onShowGuide();
    } else {
      setNotice('Use your browser menu → "Install app" or "Add to Home Screen".');
    }
  };

  return (
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={() => void handleClick()}
        className="min-h-[44px] px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0"
      >
        <Download className="h-4 w-4" />
        Install App
      </button>
      {notice && <p className="text-xs text-[#4E5369]">{notice}</p>}
    </div>
  );
}

export function PWAInstallPopup({
  forceOpen = false,
  onCloseForce,
}: {
  forceOpen?: boolean;
  onCloseForce?: () => void;
}) {
  const { canPromptInstall, isInstalled, isIOS, install } = usePWAInstall();
  const [delayedOpen, setDelayedOpen] = useState(false);

  // Respectful dwell delay (>= 12s) — never show an arrival popup immediately on load
  useEffect(() => {
    if (isInstalled || wasRecentlyDismissed()) return;
    const timer = window.setTimeout(() => {
      setDelayedOpen(true);
    }, 12000);
    return () => window.clearTimeout(timer);
  }, [isInstalled]);

  const isOpen = !isInstalled && (forceOpen || delayedOpen);
  if (!isOpen) return null;

  const dismiss = () => {
    setDelayedOpen(false);
    onCloseForce?.();
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      // Ignore storage errors
    }
  };

  const handleInstall = async () => {
    if (canPromptInstall) {
      const outcome = await install();
      if (outcome === 'accepted') dismiss();
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Install Ai Motion Fly app"
      className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:bottom-6 sm:w-[360px] z-50 bg-white rounded-2xl border border-[#141624]/12 p-4 shadow-[0_16px_44px_rgba(20,22,36,0.16)] animate-fade-up"
    >
      <div className="flex items-start gap-3">
        <MotionMark className="h-11 w-11 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="font-display text-[15px] font-bold text-[#141624]">
            Install Ai Motion Fly
          </p>
          <p className="text-xs text-[#4E5369] mt-0.5 leading-relaxed">
            {isIOS
              ? 'Tap Share in Safari, then choose "Add to Home Screen" for full-screen video creation.'
              : canPromptInstall
              ? 'Launch straight from your home screen with faster repeat access.'
              : 'Open your browser menu and select "Install app" or "Add to Home Screen".'}
          </p>
        </div>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss install prompt"
          className="h-9 w-9 rounded-lg flex items-center justify-center text-[#737890] hover:text-[#141624] hover:bg-[#F8F9FC] cursor-pointer shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-3 flex items-center gap-2">
        {canPromptInstall ? (
          <button
            type="button"
            onClick={() => void handleInstall()}
            className="flex-1 min-h-[42px] px-4 rounded-xl bg-[#3730A3] hover:bg-[#312E81] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Install Now
          </button>
        ) : (
          <div className="flex-1 min-h-[42px] px-3 rounded-xl bg-[#F8F9FC] border border-[#141624]/8 text-xs text-[#4E5369] inline-flex items-center gap-2">
            <Share className="h-3.5 w-3.5 text-[#3730A3] shrink-0" />
            <span>{isIOS ? 'Share → Add to Home Screen' : 'Menu → Install app'}</span>
          </div>
        )}
        <button
          type="button"
          onClick={dismiss}
          className="min-h-[42px] px-3.5 rounded-xl text-xs font-medium text-[#4E5369] hover:text-[#141624] hover:bg-[#F8F9FC] cursor-pointer whitespace-nowrap"
        >
          Later
        </button>
      </div>
    </div>
  );
}

export function OfflineIndicator() {
  const [online, setOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  if (online) return null;

  return (
    <div
      role="status"
      className="bg-[#141624] text-white text-xs font-medium py-2 px-4 flex items-center justify-center gap-2"
    >
      <WifiOff className="h-3.5 w-3.5 text-[#F59E0B]" />
      <span>You are offline. Cached pages remain available, but AI processing needs internet.</span>
    </div>
  );
}
