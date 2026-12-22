import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Eraser,
  ImagePlus,
  Languages,
  Loader2,
  Package,
  Trash2,
  UserRound,
} from 'lucide-react';
import type { SubtitleLanguage, VideoSourcesConfig, VoiceGender } from '../shared/sceneSchema.ts';
import {
  loadAndResizeImage,
  removeLogoBackground,
  validateImageFile,
} from '../lib/imageTools.ts';

interface VideoSourcesPanelProps {
  value: VideoSourcesConfig;
  showVoiceGender: boolean;
  onBusy: (busy: boolean) => void;
  onChange: (next: Partial<VideoSourcesConfig>) => void;
}

const SUBTITLE_OPTIONS: Array<{ id: SubtitleLanguage; label: string; short: string }> = [
  { id: 'hi', label: 'हिन्दी (Hindi)', short: 'Hindi' },
  { id: 'hinglish', label: 'Hinglish', short: 'Hinglish' },
  { id: 'en', label: 'English', short: 'English' },
];

export function VideoSourcesPanel({ value, showVoiceGender, onBusy, onChange }: VideoSourcesPanelProps) {
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const productInputRef = useRef<HTMLInputElement | null>(null);

  const [logoBusy, setLogoBusy] = useState(false);
  const [productBusy, setProductBusy] = useState(false);
  useEffect(() => {
    onBusy(logoBusy || productBusy);
    return () => onBusy(false);
  }, [logoBusy, productBusy, onBusy]);
  const [assetError, setAssetError] = useState<string | null>(null);

  const handleLogoFile = async (file: File) => {
    setAssetError(null);
    const check = validateImageFile(file);
    if (!check.ok) {
      setAssetError(check.error);
      return;
    }

    setLogoBusy(true);
    try {
      const resized = await loadAndResizeImage(file, 640, 'png');
      if (value.autoRemoveLogoBg) {
        const cleaned = await removeLogoBackground(resized.dataUrl, { maxDim: 640 });
        onChange({
          brandLogoRawUrl: resized.dataUrl,
          brandLogoUrl: cleaned.dataUrl,
          brandLogoBgRemoved: cleaned.removedBackground || cleaned.hadTransparency,
          dominantBrandColor: cleaned.dominantColor || resized.dominantColor || null,
        });
      } else {
        onChange({
          brandLogoRawUrl: resized.dataUrl,
          brandLogoUrl: resized.dataUrl,
          brandLogoBgRemoved: false,
          dominantBrandColor: resized.dominantColor || null,
        });
      }
    } catch (err) {
      setAssetError(err instanceof Error ? err.message : 'Could not process logo image.');
    } finally {
      setLogoBusy(false);
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  };

  const handleToggleAutoRemoveBg = async () => {
    const nextAuto = !value.autoRemoveLogoBg;
    if (!value.brandLogoRawUrl) {
      onChange({ autoRemoveLogoBg: nextAuto });
      return;
    }

    setLogoBusy(true);
    setAssetError(null);
    try {
      if (nextAuto) {
        const cleaned = await removeLogoBackground(value.brandLogoRawUrl, { maxDim: 640 });
        onChange({
          autoRemoveLogoBg: true,
          brandLogoUrl: cleaned.dataUrl,
          brandLogoBgRemoved: cleaned.removedBackground || cleaned.hadTransparency,
          dominantBrandColor: cleaned.dominantColor || null,
        });
      } else {
        onChange({
          autoRemoveLogoBg: false,
          brandLogoUrl: value.brandLogoRawUrl,
          brandLogoBgRemoved: false,
        });
      }
    } catch {
      setAssetError("Logo processing failed. Your previous selection was kept.");
    } finally {
      setLogoBusy(false);
    }
  };

  const handleProductFile = async (file: File) => {
    setAssetError(null);
    const check = validateImageFile(file);
    if (!check.ok) {
      setAssetError(check.error);
      return;
    }

    setProductBusy(true);
    try {
      const resized = await loadAndResizeImage(file, 960, 'png');
      onChange({
        productImageUrl: resized.dataUrl,
        productColor: resized.dominantColor,
      });
    } catch (err) {
      setAssetError(err instanceof Error ? err.message : 'Could not process product image.');
    } finally {
      setProductBusy(false);
      if (productInputRef.current) productInputRef.current.value = '';
    }
  };

  const detectedColor = value.dominantBrandColor || value.productColor;
  return (
    <fieldset disabled={logoBusy || productBusy}
      aria-label="Video sources"
      className="mt-5 pt-4 border-t border-[#141624]/8 space-y-3.5"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-[13px] font-bold text-[#141624]">
            Video Sources <span className="font-normal text-[#737890]">(Sent to AI director)</span>
          </h2>
          <p className="text-[11px] text-[#4E5369]">
            Add logo, product photo, voice &amp; subtitle language for pro motion editing
          </p>
        </div>
        {detectedColor && (
          <span
            className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-[#4E5369] shrink-0"
            title={`Detected brand color ${detectedColor}`}
          >
            <span
              className="h-3 w-3 rounded-full border border-[#141624]/15"
              style={{ backgroundColor: detectedColor }}
            />
            Theme matched
          </span>
        )}
      </div>

      {/* Asset Uploads: Brand Logo & Product Image */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {/* Brand Logo Card */}
        <div className="rounded-xl bg-[#F8F9FC] border border-[#141624]/10 p-3 flex flex-col gap-2">
          <input
            ref={logoInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleLogoFile(f);
            }}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#141624] inline-flex items-center gap-1.5">
              <ImagePlus className="h-3.5 w-3.5 text-[#3730A3]" />
              Brand Logo
            </span>
            <button
              type="button"
              onClick={() => void handleToggleAutoRemoveBg()}
              title="Automatically remove solid logo background"
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                value.autoRemoveLogoBg
                  ? 'bg-[#0D9488]/10 text-[#0F766E] border-[#0D9488]/30'
                  : 'bg-white text-[#4E5369] border-[#141624]/12'
              }`}
            >
              <Eraser className="h-3 w-3" />
              Remove BG {value.autoRemoveLogoBg ? 'ON' : 'OFF'}
            </button>
          </div>

          {value.brandLogoUrl ? (
            <div className="flex items-center gap-2.5">
              <div
                className="h-12 w-12 rounded-lg border border-[#141624]/12 flex items-center justify-center overflow-hidden shrink-0"
                style={{
                  backgroundImage:
                    'linear-gradient(45deg, #e5e7eb 25%, transparent 25%), linear-gradient(-45deg, #e5e7eb 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e5e7eb 75%), linear-gradient(-45deg, transparent 75%, #e5e7eb 75%)',
                  backgroundSize: '10px 10px',
                  backgroundPosition: '0 0, 0 5px, 5px -5px, -5px 0',
                  backgroundColor: '#ffffff',
                }}
              >
                <img src={value.brandLogoUrl} alt="Brand logo preview" className="max-h-full max-w-full object-contain p-0.5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold text-[#141624] truncate inline-flex items-center gap-1">
                  <Check className="h-3 w-3 text-[#0D9488] shrink-0" />
                  {value.brandLogoBgRemoved ? 'Clean cutout ready' : 'Logo added'}
                </p>
                <div className="flex items-center gap-2 mt-0.5">
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="text-[11px] font-semibold text-[#3730A3] hover:underline cursor-pointer"
                  >
                    Replace
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onChange({
                        brandLogoUrl: null,
                        dominantBrandColor: null,
                        brandLogoRawUrl: null,
                        brandLogoBgRemoved: false,
                      })
                    }
                    className="text-[11px] font-medium text-[#B91C1C] hover:underline cursor-pointer inline-flex items-center gap-0.5"
                  >
                    <Trash2 className="h-3 w-3" />
                    Remove
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={logoBusy}
              onClick={() => logoInputRef.current?.click()}
              className="min-h-[44px] w-full rounded-lg border border-dashed border-[#141624]/20 bg-white hover:border-[#3730A3]/60 text-xs font-medium text-[#4E5369] hover:text-[#141624] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              {logoBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin text-[#3730A3]" /> : <ImagePlus className="h-3.5 w-3.5 text-[#3730A3]" />}
              {logoBusy ? 'Removing BG…' : 'Upload Logo (PNG/JPG)'}
            </button>
          )}
        </div>

        {/* Product Image Card */}
        <div className="rounded-xl bg-[#F8F9FC] border border-[#141624]/10 p-3 flex flex-col gap-2">
          <input
            ref={productInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleProductFile(f);
            }}
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#141624] inline-flex items-center gap-1.5">
              <Package className="h-3.5 w-3.5 text-[#0D9488]" />
              Product Image
            </span>
            <span className="text-[10px] font-medium text-[#737890]">Hero showcase</span>
          </div>

          {value.productImageUrl ? (
            <div className="flex items-center gap-2.5">
              <div className="h-12 w-12 rounded-lg border border-[#141624]/12 bg-white overflow-hidden shrink-0">
                <img src={value.productImageUrl} alt="Product preview" className="h-full w-full object-cover" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold text-[#141624] truncate inline-flex items-center gap-1">
                  <Check className="h-3 w-3 text-[#0D9488] shrink-0" />
                  Product added
                </p>
                <div className="flex items-center gap-2 mt-0.5">
                  <button
                    type="button"
                    onClick={() => productInputRef.current?.click()}
                    className="text-[11px] font-semibold text-[#3730A3] hover:underline cursor-pointer"
                  >
                    Replace
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange({ productImageUrl: null, productColor: null })}
                    className="text-[11px] font-medium text-[#B91C1C] hover:underline cursor-pointer inline-flex items-center gap-0.5"
                  >
                    <Trash2 className="h-3 w-3" />
                    Remove
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={productBusy}
              onClick={() => productInputRef.current?.click()}
              className="min-h-[44px] w-full rounded-lg border border-dashed border-[#141624]/20 bg-white hover:border-[#0D9488]/60 text-xs font-medium text-[#4E5369] hover:text-[#141624] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              {productBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0D9488]" /> : <Package className="h-3.5 w-3.5 text-[#0D9488]" />}
              {productBusy ? 'Optimizing…' : 'Upload Product Photo'}
            </button>
          )}
        </div>
      </div>

      {/* Optional Brand Name */}
      <input
        type="text"
        value={value.brandName}
        maxLength={40}
        onChange={(e) => onChange({ brandName: e.target.value })}
        placeholder="Brand name / @handle (optional — shown on closing frame)"
        aria-label="Brand name or handle"
        className="w-full min-h-[40px] px-3 rounded-xl border border-[#141624]/12 bg-[#F8F9FC] text-xs font-medium text-[#141624] placeholder:text-[#737890]"
      />

      {/* Voice Gender & Subtitle Language Controls */}
      <div className={`grid grid-cols-1 ${showVoiceGender ? 'sm:grid-cols-2' : ''} gap-2.5`}>
        {showVoiceGender && (
          <div className="space-y-1.5">
            <span className="text-[11px] font-semibold text-[#141624] inline-flex items-center gap-1.5">
              <UserRound className="h-3.5 w-3.5 text-[#3730A3]" />
              Voice
            </span>
            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#F8F9FC] border border-[#141624]/10">
              {(['female', 'male'] as VoiceGender[]).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => onChange({ voiceGender: g })}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer ${
                    value.voiceGender === g
                      ? 'bg-[#3730A3] text-white shadow-sm'
                      : 'text-[#4E5369] hover:text-[#141624]'
                  }`}
                >
                  {g === 'female' ? 'Female' : 'Male'}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-1.5">
          <span className="text-[11px] font-semibold text-[#141624] inline-flex items-center gap-1.5">
            <Languages className="h-3.5 w-3.5 text-[#0D9488]" />
            Subtitles
          </span>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F8F9FC] border border-[#141624]/10">
            {SUBTITLE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChange({ subtitleLanguage: opt.id })}
                className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  value.subtitleLanguage === opt.id
                    ? 'bg-[#0D9488] text-white shadow-sm'
                    : 'text-[#4E5369] hover:text-[#141624]'
                }`}
              >
                {opt.short}
              </button>
            ))}
          </div>
        </div>
      </div>

      {assetError && (
        <p className="text-xs font-medium text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3 py-2">
          {assetError}
        </p>
      )}
    </fieldset>
  );
}
