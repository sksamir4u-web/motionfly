export const META_PIXEL_ID = '2157244148485140';

type MetaEventParams = Record<string, string | number | boolean | string[] | undefined>;

interface MetaEventOptions {
  eventID?: string;
}

type FbqFunction = {
  (command: 'init', pixelId: string): void;
  (command: 'track', eventName: string, params?: MetaEventParams, options?: MetaEventOptions): void;
  (command: 'trackCustom', eventName: string, params?: MetaEventParams, options?: MetaEventOptions): void;
  callMethod?: (...args: unknown[]) => void;
  queue?: unknown[][];
  loaded?: boolean;
  version?: string;
};

declare global {
  interface Window {
    fbq?: FbqFunction;
    _fbq?: FbqFunction;
  }
}

export function isAdminPath(pathname?: string): boolean {
  const path =
    pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '/');
  return /^\/arman(\/|$)/i.test(path);
}

function getFbq(): FbqFunction | null {
  if (typeof window === 'undefined') return null;
  return typeof window.fbq === 'function' ? window.fbq : null;
}

export function trackMetaPageView(pathname?: string): void {
  if (isAdminPath(pathname)) return;
  const fbq = getFbq();
  if (!fbq) return;
  try {
    fbq('track', 'PageView');
  } catch {
    // Ignore ad-blocker or runtime errors
  }
}

export function trackMetaEvent(
  eventName: string,
  params?: MetaEventParams,
  eventID?: string
): void {
  if (isAdminPath()) return;
  const fbq = getFbq();
  if (!fbq) return;
  try {
    if (eventID) {
      fbq('track', eventName, params, { eventID });
    } else if (params) {
      fbq('track', eventName, params);
    } else {
      fbq('track', eventName);
    }
  } catch {
    // Ignore ad-blocker or runtime errors
  }
}

export function trackMetaCustomEvent(
  eventName: string,
  params?: MetaEventParams,
  eventID?: string
): void {
  if (isAdminPath()) return;
  const fbq = getFbq();
  if (!fbq) return;
  try {
    if (eventID) {
      fbq('trackCustom', eventName, params, { eventID });
    } else if (params) {
      fbq('trackCustom', eventName, params);
    } else {
      fbq('trackCustom', eventName);
    }
  } catch {
    // Ignore ad-blocker or runtime errors
  }
}
