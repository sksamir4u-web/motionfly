import { useEffect, useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { AlertCircle, CheckCircle2, Globe2, Plus, Save, Trash2 } from 'lucide-react';
import { db } from '../lib/firebase.ts';
import { useFirebase } from '../lib/firebaseContext.tsx';
import {
  COUNTRY_OPTIONS,
  CURRENCY_META,
  DEFAULT_GEO_PRICING,
  SUPPORTED_CURRENCIES,
  formatMoney,
  formatPerVideo,
  getCountryName,
  roundAmountForCurrency,
  sanitizeGeoPricingConfig,
  type GeoPricingConfig,
  type SupportedCurrency,
} from '../shared/geoPricing.ts';

interface AdminGeoPricingCardProps {
  pinToken?: string | null;
  onSyncPlanPriceInr?: (priceInr: number) => void;
}

export function AdminGeoPricingCard({ pinToken }: AdminGeoPricingCardProps) {
  const { geoPricing, setGeoPricingLocal, getIdToken, isAdmin } = useFirebase();
  const [enabled, setEnabled] = useState<boolean>(geoPricing.enabled);
  const [defaultCurrency, setDefaultCurrency] = useState<SupportedCurrency>(
    geoPricing.defaultIntl.currency
  );
  const [defaultAmount, setDefaultAmount] = useState<string>(
    String(geoPricing.defaultIntl.amount)
  );
  const [rows, setRows] = useState<Array<{ code: string; currency: SupportedCurrency; amount: string }>>(
    () =>
      Object.entries(geoPricing.countries)
        .sort(([a], [b]) => (a === 'IN' ? -1 : b === 'IN' ? 1 : a.localeCompare(b)))
        .map(([code, entry]) => ({
          code,
          currency: entry.currency,
          amount: String(entry.amount),
        }))
  );
  const [addCode, setAddCode] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setEnabled(geoPricing.enabled);
    setDefaultCurrency(geoPricing.defaultIntl.currency);
    setDefaultAmount(String(geoPricing.defaultIntl.amount));
    setRows(
      Object.entries(geoPricing.countries)
        .sort(([a], [b]) => (a === 'IN' ? -1 : b === 'IN' ? 1 : a.localeCompare(b)))
        .map(([code, entry]) => ({
          code,
          currency: entry.currency,
          amount: String(entry.amount),
        }))
    );
  }, [geoPricing]);

  const availableToAdd = useMemo(() => {
    const existing = new Set(rows.map((r) => r.code));
    return COUNTRY_OPTIONS.filter((c) => !existing.has(c.code));
  }, [rows]);

  const handleAddCountry = () => {
    if (!addCode) return;
    const preset = COUNTRY_OPTIONS.find((c) => c.code === addCode);
    if (!preset) return;
    if (rows.some((r) => r.code === preset.code)) return;
    setRows((prev) => [
      ...prev,
      {
        code: preset.code,
        currency: preset.defaultCurrency,
        amount: String(preset.defaultAmount),
      },
    ]);
    setAddCode('');
    setNotice(null);
  };

  const handleUpdateRow = (
    code: string,
    patch: Partial<{ currency: SupportedCurrency; amount: string }>
  ) => {
    setRows((prev) => prev.map((r) => (r.code === code ? { ...r, ...patch } : r)));
    setNotice(null);
  };

  const handleRemoveRow = (code: string) => {
    if (code === 'IN') return;
    setRows((prev) => prev.filter((r) => r.code !== code));
    setNotice(null);
  };

  const handleResetDefaults = () => {
    const clean = DEFAULT_GEO_PRICING;
    setEnabled(clean.enabled);
    setDefaultCurrency(clean.defaultIntl.currency);
    setDefaultAmount(String(clean.defaultIntl.amount));
    setRows(
      Object.entries(clean.countries)
        .sort(([a], [b]) => (a === 'IN' ? -1 : b === 'IN' ? 1 : a.localeCompare(b)))
        .map(([code, entry]) => ({
          code,
          currency: entry.currency,
          amount: String(entry.amount),
        }))
    );
    setNotice(null);
  };

  const handleSave = async () => {
    setNotice(null);
    if (!isAdmin) {
      setNotice({
        kind: 'err',
        text: 'Please sign in as motionflyai@gmail.com in the bottom-left sidebar to save Global Pricing.',
      });
      return;
    }

    const countries: Record<string, { currency: SupportedCurrency; amount: number }> = {};
    for (const r of rows) {
      const parsed = Number(r.amount);
      if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 100000) {
        setNotice({
          kind: 'err',
          text: `Enter a valid positive amount for ${getCountryName(r.code)} (${r.code}).`,
        });
        return;
      }
      countries[r.code] = {
        currency: r.currency,
        amount: roundAmountForCurrency(parsed, r.currency),
      };
    }

    const defNum = Number(defaultAmount);
    if (!Number.isFinite(defNum) || defNum <= 0 || defNum > 100000) {
      setNotice({ kind: 'err', text: 'Enter a valid Rest-of-World default price.' });
      return;
    }

    const cleanConfig: GeoPricingConfig = sanitizeGeoPricingConfig({
      enabled,
      defaultIntl: {
        currency: defaultCurrency,
        amount: roundAmountForCurrency(defNum, defaultCurrency),
      },
      countries,
    });

    setSaving(true);
    try {
      await setDoc(doc(db, 'settings', 'geoPricingPublic'), {
        enabled: cleanConfig.enabled,
        defaultIntl: cleanConfig.defaultIntl,
        countries: cleanConfig.countries,
        updatedAt: serverTimestamp(),
      });

      setGeoPricingLocal(cleanConfig);

      // Immediately sync server runtime cache (best-effort)
      const token = (await getIdToken(false)) || pinToken;
      if (token) {
        await fetch('/api/admin/geo-pricing', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(cleanConfig),
        }).catch(() => {});
      }

      setNotice({
        kind: 'ok',
        text: 'Global Country Pricing saved & live! Visitors automatically see their country currency and Cashfree charges that exact amount.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/permission|insufficient/i.test(msg)) {
        setNotice({
          kind: 'err',
          text: 'Firestore blocked saving geoPricingPublic! Copy firestore.rules to Firebase Console (motionfly-render → Firestore Database → Rules → Publish), then click Save again.',
        });
      } else {
        setNotice({ kind: 'err', text: `Could not save Global Pricing: ${msg}` });
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-3xl bg-white border border-black/[0.06] p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#EEF2FF] text-[#3730A3]">
            <Globe2 className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-[#141624]">
              Global Country Pricing (Cashfree International)
            </h3>
            <p className="text-xs text-[#64748b] mt-0.5">
              Visitors outside India automatically see their country currency &amp; rate (detected via Vercel IP). Cashfree charges the exact verified country price for all 45 video credits.
            </p>
          </div>
        </div>

        <label className="inline-flex items-center gap-2.5 cursor-pointer select-none rounded-xl border border-black/[0.08] bg-[#f8f9fc] px-3.5 py-2">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => {
              setEnabled(e.target.checked);
              setNotice(null);
            }}
            className="h-4 w-4 accent-[#0D9488]"
          />
          <span className="text-xs font-bold text-[#141624]">
            {enabled ? 'International Pricing ON' : 'India Only (INR)'}
          </span>
        </label>
      </div>

      {notice && (
        <div
          className={`flex items-start gap-2 rounded-2xl px-4 py-3 text-xs font-semibold border ${
            notice.kind === 'ok'
              ? 'bg-[#ecfdf5] border-[#a7f3d0] text-[#065f46]'
              : 'bg-[#fef2f2] border-[#fecaca] text-[#991b1b]'
          }`}
        >
          {notice.kind === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Default Rest-of-World Rate */}
      <div className="rounded-2xl border border-[#C7D2FE] bg-[#EEF2FF]/60 p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-bold text-[#3730A3] uppercase tracking-wide">
            Default — Rest of World
          </div>
          <p className="text-xs text-[#475569] mt-0.5">
            Used for any country not listed below (except Eurozone countries, which match Germany/EUR if present).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={defaultCurrency}
            onChange={(e) => {
              setDefaultCurrency(e.target.value as SupportedCurrency);
              setNotice(null);
            }}
            className="h-10 rounded-xl border border-black/[0.1] bg-white px-2.5 text-xs font-bold text-[#141624]"
          >
            {SUPPORTED_CURRENCIES.map((cur) => (
              <option key={cur} value={cur}>
                {CURRENCY_META[cur].symbol.trim()} {cur}
              </option>
            ))}
          </select>
          <input
            type="number"
            step="0.01"
            min="0.5"
            value={defaultAmount}
            onChange={(e) => {
              setDefaultAmount(e.target.value);
              setNotice(null);
            }}
            className="h-10 w-24 rounded-xl border border-black/[0.1] bg-white px-3 text-sm font-bold text-[#141624]"
          />
          <span className="text-[11px] font-semibold text-[#475569] min-w-[78px]">
            {Number(defaultAmount) > 0
              ? formatPerVideo(Number(defaultAmount), defaultCurrency, 45)
              : ''}
          </span>
        </div>
      </div>

      {/* Country Table */}
      <div className="overflow-x-auto rounded-2xl border border-black/[0.06]">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-[#f8f9fc] text-[11px] font-bold uppercase tracking-wide text-[#64748b] border-b border-black/[0.06]">
              <th className="py-2.5 px-4">Country</th>
              <th className="py-2.5 px-3">Currency</th>
              <th className="py-2.5 px-3">Price (45 Videos)</th>
              <th className="py-2.5 px-3">Display Rate</th>
              <th className="py-2.5 px-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/[0.05]">
            {rows.map((row) => {
              const amtNum = Number(row.amount);
              const valid = Number.isFinite(amtNum) && amtNum > 0;
              return (
                <tr key={row.code} className="bg-white">
                  <td className="py-2.5 px-4">
                    <div className="text-sm font-semibold text-[#141624]">
                      {getCountryName(row.code)}
                    </div>
                    <div className="text-[11px] text-[#64748b] font-mono">{row.code}</div>
                  </td>
                  <td className="py-2.5 px-3">
                    <select
                      value={row.currency}
                      disabled={row.code === 'IN'}
                      onChange={(e) =>
                        handleUpdateRow(row.code, {
                          currency: e.target.value as SupportedCurrency,
                        })
                      }
                      className="h-9 rounded-xl border border-black/[0.1] bg-[#f8f9fc] px-2 text-xs font-bold text-[#141624] disabled:opacity-70"
                    >
                      {SUPPORTED_CURRENCIES.map((cur) => (
                        <option key={cur} value={cur}>
                          {cur}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2.5 px-3">
                    <input
                      type="number"
                      step={row.currency === 'INR' ? '1' : '0.01'}
                      min={row.currency === 'INR' ? '1' : '0.5'}
                      value={row.amount}
                      onChange={(e) => handleUpdateRow(row.code, { amount: e.target.value })}
                      className="h-9 w-24 rounded-xl border border-black/[0.1] bg-white px-2.5 text-sm font-bold text-[#141624]"
                    />
                  </td>
                  <td className="py-2.5 px-3">
                    {valid ? (
                      <div className="text-xs">
                        <span className="font-bold text-[#0f766e]">
                          {formatMoney(amtNum, row.currency)}
                        </span>
                        <span className="text-[#64748b] ml-1.5">
                          ({formatPerVideo(amtNum, row.currency, 45)})
                        </span>
                      </div>
                    ) : (
                      <span className="text-xs text-[#dc2626]">Invalid</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    {row.code === 'IN' ? (
                      <span className="text-[11px] font-semibold text-[#64748b]">Base</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleRemoveRow(row.code)}
                        aria-label={`Remove ${row.code}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#64748b] hover:bg-[#fef2f2] hover:text-[#dc2626] transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Add Country + Preview + Save */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2">
          <select
            value={addCode}
            onChange={(e) => setAddCode(e.target.value)}
            className="h-10 rounded-xl border border-black/[0.1] bg-[#f8f9fc] px-3 text-xs font-semibold text-[#141624]"
          >
            <option value="">+ Add country…</option>
            {availableToAdd.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name} ({c.code})
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!addCode}
            onClick={handleAddCountry}
            className="inline-flex items-center gap-1.5 h-10 rounded-xl border border-black/[0.1] bg-white px-3.5 text-xs font-bold text-[#141624] hover:bg-[#f8f9fc] disabled:opacity-40 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </button>
          <button
            type="button"
            onClick={handleResetDefaults}
            className="h-10 rounded-xl px-3 text-xs font-semibold text-[#64748b] hover:text-[#141624] cursor-pointer"
          >
            Reset Defaults
          </button>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-2 h-11 rounded-2xl bg-[#3730A3] px-5 text-sm font-bold text-white hover:bg-[#2E278E] disabled:opacity-60 transition-colors cursor-pointer"
        >
          <Save className="h-4 w-4" />
          {saving ? 'Saving Global Pricing…' : 'Save Global Pricing'}
        </button>
      </div>

      <p className="text-[11px] text-[#64748b] leading-relaxed">
        <strong>Tip for testing display:</strong> Add <span className="font-mono">?country=US</span>, <span className="font-mono">?country=GB</span>, or <span className="font-mono">?country=AE</span> to your URL to preview localized prices. At actual checkout, Cashfree always reads the visitor&apos;s real country from the server so prices cannot be spoofed.
      </p>
    </div>
  );
}
