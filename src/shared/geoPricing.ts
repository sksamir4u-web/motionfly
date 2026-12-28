export type SupportedCurrency =
  | 'INR'
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'AED'
  | 'CAD'
  | 'AUD'
  | 'SGD'
  | 'SAR';

export const SUPPORTED_CURRENCIES: readonly SupportedCurrency[] = [
  'INR',
  'USD',
  'EUR',
  'GBP',
  'AED',
  'CAD',
  'AUD',
  'SGD',
  'SAR',
] as const;

export const CURRENCY_META: Record<
  SupportedCurrency,
  { symbol: string; label: string; decimals: number }
> = {
  INR: { symbol: '₹', label: 'INR (₹) — Indian Rupee', decimals: 0 },
  USD: { symbol: '$', label: 'USD ($) — US Dollar', decimals: 2 },
  EUR: { symbol: '€', label: 'EUR (€) — Euro', decimals: 2 },
  GBP: { symbol: '£', label: 'GBP (£) — British Pound', decimals: 2 },
  AED: { symbol: 'AED ', label: 'AED — UAE Dirham', decimals: 2 },
  CAD: { symbol: 'CA$', label: 'CAD (CA$) — Canadian Dollar', decimals: 2 },
  AUD: { symbol: 'A$', label: 'AUD (A$) — Australian Dollar', decimals: 2 },
  SGD: { symbol: 'S$', label: 'SGD (S$) — Singapore Dollar', decimals: 2 },
  SAR: { symbol: 'SAR ', label: 'SAR — Saudi Riyal', decimals: 2 },
};

export interface CountryPriceEntry {
  currency: SupportedCurrency;
  amount: number;
}

export interface GeoPricingConfig {
  enabled: boolean;
  defaultIntl: CountryPriceEntry;
  countries: Record<string, CountryPriceEntry>;
}

export interface ResolvedCountryPrice {
  countryCode: string;
  countryName: string;
  currency: SupportedCurrency;
  amount: number;
  credits: number;
  isIndia: boolean;
  formatted: string;
  perVideoFormatted: string;
}

export const DEFAULT_PACK_CREDITS = 45;

export const COUNTRY_OPTIONS: Array<{ code: string; name: string; defaultCurrency: SupportedCurrency; defaultAmount: number }> = [
  { code: 'IN', name: 'India', defaultCurrency: 'INR', defaultAmount: 399 },
  { code: 'US', name: 'United States', defaultCurrency: 'USD', defaultAmount: 9 },
  { code: 'GB', name: 'United Kingdom', defaultCurrency: 'GBP', defaultAmount: 7 },
  { code: 'AE', name: 'United Arab Emirates', defaultCurrency: 'AED', defaultAmount: 29 },
  { code: 'CA', name: 'Canada', defaultCurrency: 'CAD', defaultAmount: 12 },
  { code: 'AU', name: 'Australia', defaultCurrency: 'AUD', defaultAmount: 14 },
  { code: 'SG', name: 'Singapore', defaultCurrency: 'SGD', defaultAmount: 12 },
  { code: 'DE', name: 'Germany', defaultCurrency: 'EUR', defaultAmount: 8 },
  { code: 'FR', name: 'France', defaultCurrency: 'EUR', defaultAmount: 8 },
  { code: 'NL', name: 'Netherlands', defaultCurrency: 'EUR', defaultAmount: 8 },
  { code: 'IE', name: 'Ireland', defaultCurrency: 'EUR', defaultAmount: 8 },
  { code: 'IT', name: 'Italy', defaultCurrency: 'EUR', defaultAmount: 8 },
  { code: 'ES', name: 'Spain', defaultCurrency: 'EUR', defaultAmount: 8 },
  { code: 'SA', name: 'Saudi Arabia', defaultCurrency: 'SAR', defaultAmount: 29 },
  { code: 'QA', name: 'Qatar', defaultCurrency: 'USD', defaultAmount: 9 },
  { code: 'KW', name: 'Kuwait', defaultCurrency: 'USD', defaultAmount: 9 },
  { code: 'OM', name: 'Oman', defaultCurrency: 'USD', defaultAmount: 9 },
  { code: 'BH', name: 'Bahrain', defaultCurrency: 'USD', defaultAmount: 9 },
  { code: 'NZ', name: 'New Zealand', defaultCurrency: 'USD', defaultAmount: 9 },
  { code: 'MY', name: 'Malaysia', defaultCurrency: 'USD', defaultAmount: 6 },
  { code: 'ID', name: 'Indonesia', defaultCurrency: 'USD', defaultAmount: 5 },
  { code: 'PH', name: 'Philippines', defaultCurrency: 'USD', defaultAmount: 5 },
  { code: 'PK', name: 'Pakistan', defaultCurrency: 'USD', defaultAmount: 5 },
  { code: 'BD', name: 'Bangladesh', defaultCurrency: 'USD', defaultAmount: 5 },
  { code: 'NP', name: 'Nepal', defaultCurrency: 'USD', defaultAmount: 5 },
  { code: 'LK', name: 'Sri Lanka', defaultCurrency: 'USD', defaultAmount: 5 },
  { code: 'ZA', name: 'South Africa', defaultCurrency: 'USD', defaultAmount: 7 },
  { code: 'NG', name: 'Nigeria', defaultCurrency: 'USD', defaultAmount: 5 },
  { code: 'BR', name: 'Brazil', defaultCurrency: 'USD', defaultAmount: 6 },
  { code: 'MX', name: 'Mexico', defaultCurrency: 'USD', defaultAmount: 7 },
  { code: 'JP', name: 'Japan', defaultCurrency: 'USD', defaultAmount: 9 },
];

export const EUROZONE_CODES = new Set([
  'AT', 'BE', 'CY', 'EE', 'FI', 'FR', 'DE', 'GR', 'HR', 'IE',
  'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK', 'ES',
]);

export const DEFAULT_GEO_PRICING: GeoPricingConfig = {
  enabled: true,
  defaultIntl: { currency: 'USD', amount: 9 },
  countries: {
    IN: { currency: 'INR', amount: 399 },
    US: { currency: 'USD', amount: 9 },
    GB: { currency: 'GBP', amount: 7 },
    AE: { currency: 'AED', amount: 29 },
    CA: { currency: 'CAD', amount: 12 },
    AU: { currency: 'AUD', amount: 14 },
    SG: { currency: 'SGD', amount: 12 },
    DE: { currency: 'EUR', amount: 8 },
    SA: { currency: 'SAR', amount: 29 },
  },
};

export function isSupportedCurrency(value: unknown): value is SupportedCurrency {
  return typeof value === 'string' && (SUPPORTED_CURRENCIES as readonly string[]).includes(value.toUpperCase());
}

export function normalizeCountryCode(raw: unknown): string {
  const clean = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 2);
  return clean.length === 2 ? clean : 'IN';
}

export function getCountryName(code: string): string {
  const upper = normalizeCountryCode(code);
  const found = COUNTRY_OPTIONS.find((c) => c.code === upper);
  if (found) return found.name;
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      const display = new Intl.DisplayNames(['en'], { type: 'region' }).of(upper);
      if (display) return display;
    }
  } catch {
    // ignore DisplayNames error
  }
  return upper;
}

export function roundAmountForCurrency(amount: number, currency: SupportedCurrency): number {
  const safe = Number.isFinite(amount) && amount > 0 ? amount : 1;
  if (currency === 'INR') return Math.max(1, Math.round(safe));
  return Math.max(0.5, Number(safe.toFixed(2)));
}

export function sanitizeGeoPricingConfig(raw: unknown): GeoPricingConfig {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Partial<GeoPricingConfig>;
  const enabled = typeof input.enabled === 'boolean' ? input.enabled : DEFAULT_GEO_PRICING.enabled;

  const rawDefault = input.defaultIntl;
  const defCurrency: SupportedCurrency =
    rawDefault && isSupportedCurrency(rawDefault.currency)
      ? (rawDefault.currency.toUpperCase() as SupportedCurrency)
      : DEFAULT_GEO_PRICING.defaultIntl.currency;
  const defAmount =
    rawDefault && typeof rawDefault.amount === 'number' && Number.isFinite(rawDefault.amount) && rawDefault.amount > 0
      ? roundAmountForCurrency(rawDefault.amount, defCurrency)
      : DEFAULT_GEO_PRICING.defaultIntl.amount;

  const countries: Record<string, CountryPriceEntry> = {};
  const sourceCountries =
    input.countries && typeof input.countries === 'object' && !Array.isArray(input.countries)
      ? input.countries
      : DEFAULT_GEO_PRICING.countries;

  let count = 0;
  for (const [rawCode, entry] of Object.entries(sourceCountries)) {
    if (count >= 40) break;
    const code = rawCode.trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(code)) continue;
    if (!entry || typeof entry !== 'object') continue;
    const curRaw = (entry as { currency?: unknown }).currency;
    const amtRaw = Number((entry as { amount?: unknown }).amount);
    if (!isSupportedCurrency(curRaw) || !Number.isFinite(amtRaw) || amtRaw <= 0 || amtRaw > 100000) continue;
    const currency = curRaw.toUpperCase() as SupportedCurrency;
    countries[code] = {
      currency,
      amount: roundAmountForCurrency(amtRaw, currency),
    };
    count++;
  }

  if (!countries.IN) {
    countries.IN = { currency: 'INR', amount: 399 };
  }

  return {
    enabled,
    defaultIntl: { currency: defCurrency, amount: defAmount },
    countries,
  };
}

export function formatMoney(amount: number, currency: SupportedCurrency): string {
  const meta = CURRENCY_META[currency] || CURRENCY_META.USD;
  const rounded = roundAmountForCurrency(amount, currency);
  const isWhole = Math.abs(rounded - Math.round(rounded)) < 0.005;
  const numStr = isWhole ? String(Math.round(rounded)) : rounded.toFixed(2);
  return `${meta.symbol}${numStr}`;
}

export function formatPerVideo(
  amount: number,
  currency: SupportedCurrency,
  credits = DEFAULT_PACK_CREDITS
): string {
  const safeCredits = Math.max(1, Math.round(credits));
  const per = amount / safeCredits;
  const meta = CURRENCY_META[currency] || CURRENCY_META.USD;
  if (currency === 'INR') {
    return `${meta.symbol}${Math.max(1, Math.round(per))}/Video`;
  }
  const perText = per >= 1 ? per.toFixed(2).replace(/\.00$/, '') : per.toFixed(2);
  return `${meta.symbol}${perText}/Video`;
}

export function resolveCountryPrice(
  config: GeoPricingConfig | null | undefined,
  rawCountryCode?: string | null,
  credits = DEFAULT_PACK_CREDITS
): ResolvedCountryPrice {
  const cfg = config ? sanitizeGeoPricingConfig(config) : DEFAULT_GEO_PRICING;
  const countryCode = normalizeCountryCode(rawCountryCode || 'IN');
  const indiaEntry = cfg.countries.IN || { currency: 'INR' as SupportedCurrency, amount: 399 };

  if (!cfg.enabled || countryCode === 'IN') {
    return {
      countryCode: cfg.enabled ? 'IN' : countryCode,
      countryName: 'India',
      currency: indiaEntry.currency,
      amount: indiaEntry.amount,
      credits,
      isIndia: true,
      formatted: formatMoney(indiaEntry.amount, indiaEntry.currency),
      perVideoFormatted: formatPerVideo(indiaEntry.amount, indiaEntry.currency, credits),
    };
  }

  // Exact country match -> Eurozone fallback (DE/EUR if set) -> defaultIntl
  const entry =
    cfg.countries[countryCode] ||
    (EUROZONE_CODES.has(countryCode) ? cfg.countries.DE || cfg.countries.FR : undefined) ||
    cfg.defaultIntl;

  const amount = roundAmountForCurrency(entry.amount, entry.currency);
  return {
    countryCode,
    countryName: getCountryName(countryCode),
    currency: entry.currency,
    amount,
    credits,
    isIndia: entry.currency === 'INR' && countryCode === 'IN',
    formatted: formatMoney(amount, entry.currency),
    perVideoFormatted: formatPerVideo(amount, entry.currency, credits),
  };
}
