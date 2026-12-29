import { useEffect, useState } from 'react';
import { CheckCircle2, Eye, EyeOff, Image as ImageIcon, Layers, Sparkles } from 'lucide-react';
import { useFirebase } from '../lib/firebaseContext.tsx';

interface AdminMediaLibrariesCardProps {
  pinToken?: string | null;
}

interface MediaStatusResponse {
  ok: boolean;
  iconifyEnabled: boolean;
  dicebearEnabled: boolean;
  pixabayConfigured: boolean;
  pixabaySource: 'admin' | 'env' | 'none';
}

export function AdminMediaLibrariesCard({ pinToken }: AdminMediaLibrariesCardProps) {
  const { getIdToken } = useFirebase();
  const [status, setStatus] = useState<MediaStatusResponse | null>(null);
  const [pixabayKey, setPixabayKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const authHeaders = async (): Promise<Record<string, string>> => {
    const idToken = await getIdToken().catch(() => null);
    const bearer = idToken || pinToken;
    return bearer ? { Authorization: `Bearer ${bearer}` } : {};
  };

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const headers = await authHeaders();
        const res = await fetch('/api/admin/media/status', { headers });
        if (!res.ok) return;
        const data = (await res.json()) as MediaStatusResponse;
        if (active && data.ok) setStatus(data);
      } catch {
        // Leave default state silently
      }
    };
    void load();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinToken]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const headers = await authHeaders();
      const res = await fetch('/api/admin/media/config', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ pixabayApiKey: pixabayKey.trim() }),
      });
      const data = (await res.json()) as MediaStatusResponse & { message?: string };
      if (!res.ok || !data.ok) {
        setNotice({ kind: 'err', text: data.message || 'Could not update Pixabay key.' });
        return;
      }
      setStatus(data);
      setPixabayKey('');
      setNotice({
        kind: 'ok',
        text: data.pixabayConfigured
          ? 'Pixabay connected. Videos will now use illustrations, vectors, and icons.'
          : 'Pixabay key cleared. Iconify and DiceBear remain active.',
      });
    } catch {
      setNotice({ kind: 'err', text: 'Network error while saving Pixabay key.' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-[#141624]/10 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-9 rounded-xl bg-[#EEF2FF] text-[#3730A3] flex items-center justify-center shrink-0">
            <Layers className="h-4.5 w-4.5" />
          </div>
          <div>
            <h3 className="font-display text-base font-bold text-[#141624]">
              Free Graphics &amp; Character Libraries
            </h3>
            <p className="text-xs text-[#5C5962]">
              Used automatically by OpenAI per spoken phrase for richer visuals and characters.
            </p>
          </div>
        </div>
      </div>

      <div className="grid sm:grid-cols-3 gap-3">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-[#141624] flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-emerald-700" />
              Iconify
            </span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          </div>
          <p className="text-xs text-[#4B5563]">200,000+ color SVG stickers. No API key needed.</p>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-[#141624] flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-emerald-700" />
              DiceBear Local
            </span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
          </div>
          <p className="text-xs text-[#4B5563]">9 commercial-safe cartoon styles generated locally.</p>
        </div>

        <div
          className={`rounded-xl border p-3 space-y-1 ${
            status?.pixabayConfigured
              ? 'border-emerald-200 bg-emerald-50/70'
              : 'border-amber-200 bg-amber-50/70'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-[#141624] flex items-center gap-1.5">
              <ImageIcon className="h-3.5 w-3.5 text-[#3730A3]" />
              Pixabay API
            </span>
            {status?.pixabayConfigured ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            ) : (
              <span className="text-[11px] font-semibold text-amber-800">Optional key</span>
            )}
          </div>
          <p className="text-xs text-[#4B5563]">
            {status?.pixabayConfigured
              ? `Connected (${status.pixabaySource === 'env' ? 'server env' : 'admin key'}).`
              : 'Add a free key below for millions of illustrations.'}
          </p>
        </div>
      </div>

      <form onSubmit={(e) => void handleSave(e)} className="flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1 min-w-0">
          <input
            type={showKey ? 'text' : 'password'}
            value={pixabayKey}
            onChange={(e) => setPixabayKey(e.target.value)}
            placeholder={
              status?.pixabayConfigured
                ? 'Pixabay key saved (paste new key to replace)'
                : 'Paste free Pixabay API key (pixabay.com/api/docs)'
            }
            autoComplete="off"
            className="w-full min-h-[44px] pl-3.5 pr-10 rounded-xl border border-[#141624]/15 bg-white text-sm text-[#141624] focus:outline-none focus:ring-2 focus:ring-[#3730A3]/30"
          />
          <button
            type="button"
            onClick={() => setShowKey((v) => !v)}
            aria-label={showKey ? 'Hide key' : 'Show key'}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#5C5962] hover:text-[#141624] cursor-pointer"
          >
            {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        <button
          type="submit"
          disabled={saving || !pixabayKey.trim()}
          className="min-h-[44px] px-5 rounded-xl bg-[#3730A3] hover:bg-[#312E81] disabled:opacity-50 text-white text-sm font-bold cursor-pointer whitespace-nowrap shrink-0"
        >
          {saving ? 'Saving…' : 'Save Pixabay Key'}
        </button>
      </form>

      {notice && (
        <p
          className={`text-xs font-medium ${
            notice.kind === 'ok' ? 'text-emerald-700' : 'text-red-600'
          }`}
        >
          {notice.text}
        </p>
      )}
    </div>
  );
}
