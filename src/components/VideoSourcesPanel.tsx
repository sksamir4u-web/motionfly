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
  variant?: 'light' | 'dark';
  onBusy: (busy: boolean) => void;
  onChange: (next: Partial<VideoSourcesConfig>) => void;
}

const SUBTITLE_OPTIONS: Array<{ id: SubtitleLanguage; label: string; short: string }> = [
  { id: 'hi', label: 'हिन्दी (Hindi)', short: 'Hindi' },
  { id: 'hinglish', label: 'Hinglish', short: 'Hinglish' },
  { id: 'en', label: 'English', short: 'English' },
];

export function VideoSourcesPanel({
  value,
  showVoiceGender,
  variant = 'light',
  onBusy,
  onChange,
}: VideoSourcesPanelProps) {
  const isDark = variant === 'dark';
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
      setAssetError('Logo processing failed. Your previous selection was kept.');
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

  const headingText = isDark ? 'text-white' : 'text-[#141624]';
  const mutedText = isDark ? 'text-[#94A3B8]' : 'text-[#4E5369]';
  const subtleText = isDark ? 'text-[#64748B]' : 'text-[#737890]';
  const cardCls = isDark
    ? 'rounded-2xl bg-white/[0.04] backdrop-blur-md border border-white/10 p-3 flex flex-col gap-2'
    : 'rounded-xl bg-[#F8F9FC] border border-[#141624]/10 p-3 flex flex-col gap-2';
  const uploadBtnCls = isDark
    ? 'min-h-[44px] w-full rounded-xl border border-dashed border-white/20 bg-white/[0.03] hover:bg-white/[0.08] hover:border-[#60A5FA]/70 text-xs font-medium text-[#CBD5E1] hover:text-white flex items-center justify-center gap-1.5 transition-colors cursor-pointer'
    : 'min-h-[44px] w-full rounded-lg border border-dashed border-[#141624]/20 bg-white hover:border-[#3730A3]/60 text-xs font-medium text-[#4E5369] hover:text-[#141624] flex items-center justify-center gap-1.5 transition-colors cursor-pointer';
  const segWrapCls = isDark
    ? 'p-1 rounded-xl bg-white/[0.04] border border-white/10'
    : 'p-1 rounded-xl bg-[#F8F9FC] border border-[#141624]/10';

  return (
    <fieldset
      disabled={logoBusy || productBusy}
      aria-label="Video sources"
      className={`mt-5 pt-4 border-t ${isDark ? 'border-white/10' : 'border-[#141624]/8'} space-y-3.5`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className={`text-[13px] font-bold ${headingText}`}>
            Brand &amp; Captions <span className={`font-normal ${subtleText}`}>(optional)</span>
          </h2>
          <p className={`text-[11px] ${mutedText}`}>
            Add logo, product photo, voice &amp; subtitle language for pro scenes
          </p>
        </div>
        {detectedColor && (
          <span
            className={`inline-flex items-center gap-1.5 text-[10px] font-semibold ${mutedText} shrink-0`}
            title={`Detected brand color ${detectedColor}`}
          >
            <span
              className={`h-3 w-3 rounded-full border ${isDark ? 'border-white/25' : 'border-[#141624]/15'}`}
              style={{ backgroundColor: detectedColor }}
            />
            Theme matched
          </span>
        )}
      </div>

      {/* Asset Uploads: Brand Logo & Product Image */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {/* Brand Logo Card */}
        <div className={cardCls}>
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
            <span className={`text-xs font-semibold ${headingText} inline-flex items-center gap-1.5`}>
              <ImagePlus className={`h-3.5 w-3.5 ${isDark ? 'text-[#60A5FA]' : 'text-[#3730A3]'}`} />
              Brand Logo
            </span>
            <button
              type="button"
              onClick={() => void handleToggleAutoRemoveBg()}
              title="Automatically remove solid logo background"
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold border transition-colors cursor-pointer ${
                value.autoRemoveLogoBg
                  ? isDark
                    ? 'bg-[#2563EB]/20 text-[#93C5FD] border-[#60A5FA]/40'
                    : 'bg-[#0D9488]/10 text-[#0F766E] border-[#0D9488]/30'
                  : isDark
                  ? 'bg-white/5 text-[#94A3B8] border-white/15'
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
                className={`h-12 w-12 rounded-lg border ${isDark ? 'border-white/20' : 'border-[#141624]/12'} flex items-center justify-center overflow-hidden shrink-0`}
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
                <p className={`text-[11px] font-semibold ${headingText} truncate inline-flex items-center gap-1`}>
                  <Check className={`h-3 w-3 shrink-0 ${isDark ? 'text-[#38BDF8]' : 'text-[#0D9488]'}`} />
                  {value.brandLogoBgRemoved ? 'Clean cutout ready' : 'Logo added'}
                </p>
                <div className="flex items-center gap-2.5 mt-0.5">
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className={`text-[11px] font-semibold hover:underline cursor-pointer ${isDark ? 'text-[#93C5FD]' : 'text-[#3730A3]'}`}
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
                    className={`text-[11px] font-medium hover:underline cursor-pointer inline-flex items-center gap-0.5 ${isDark ? 'text-[#FCA5A5]' : 'text-[#B91C1C]'}`}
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
              className={uploadBtnCls}
            >
              {logoBusy ? (
                <Loader2 className={`h-3.5 w-3.5 animate-spin ${isDark ? 'text-[#60A5FA]' : 'text-[#3730A3]'}`} />
              ) : (
                <ImagePlus className={`h-3.5 w-3.5 ${isDark ? 'text-[#60A5FA]' : 'text-[#3730A3]'}`} />
              )}
              {logoBusy ? 'Removing BG…' : 'Upload Logo (PNG/JPG)'}
            </button>
          )}
        </div>

        {/* Product Image Card */}
        <div className={cardCls}>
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
            <span className={`text-xs font-semibold ${headingText} inline-flex items-center gap-1.5`}>
              <Package className={`h-3.5 w-3.5 ${isDark ? 'text-[#A78BFA]' : 'text-[#0D9488]'}`} />
              Product Image
            </span>
            <span className={`text-[10px] font-medium ${subtleText}`}>Hero showcase</span>
          </div>

          {value.productImageUrl ? (
            <div className="flex items-center gap-2.5">
              <div className={`h-12 w-12 rounded-lg border ${isDark ? 'border-white/20 bg-white/10' : 'border-[#141624]/12 bg-white'} overflow-hidden shrink-0`}>
                <img src={value.productImageUrl} alt="Product preview" className="h-full w-full object-cover" />
              </div>
              <div className="min-w-0 flex-1">
                <p className={`text-[11px] font-semibold ${headingText} truncate inline-flex items-center gap-1`}>
                  <Check className={`h-3 w-3 shrink-0 ${isDark ? 'text-[#A78BFA]' : 'text-[#0D9488]'}`} />
                  Product added
                </p>
                <div className="flex items-center gap-2.5 mt-0.5">
                  <button
                    type="button"
                    onClick={() => productInputRef.current?.click()}
                    className={`text-[11px] font-semibold hover:underline cursor-pointer ${isDark ? 'text-[#C4B5FD]' : 'text-[#3730A3]'}`}
                  >
                    Replace
                  </button>
                  <button
                    type="button"
                    onClick={() => onChange({ productImageUrl: null, productColor: null })}
                    className={`text-[11px] font-medium hover:underline cursor-pointer inline-flex items-center gap-0.5 ${isDark ? 'text-[#FCA5A5]' : 'text-[#B91C1C]'}`}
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
              className={uploadBtnCls}
            >
              {productBusy ? (
                <Loader2 className={`h-3.5 w-3.5 animate-spin ${isDark ? 'text-[#A78BFA]' : 'text-[#0D9488]'}`} />
              ) : (
                <Package className={`h-3.5 w-3.5 ${isDark ? 'text-[#A78BFA]' : 'text-[#0D9488]'}`} />
              )}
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
        className={`w-full min-h-[42px] px-3.5 rounded-xl border text-xs font-medium transition-colors ${
          isDark
            ? 'border-white/12 bg-white/[0.04] text-white placeholder:text-[#64748B] focus:border-[#60A5FA]/70 focus:bg-white/[0.07]'
            : 'border-[#141624]/12 bg-[#F8F9FC] text-[#141624] placeholder:text-[#737890]'
        }`}
      />

      {/* Voice Gender & Subtitle Language Controls */}
      <div className={`grid grid-cols-1 ${showVoiceGender ? 'sm:grid-cols-2' : ''} gap-2.5`}>
        {showVoiceGender && (
          <div className="space-y-1.5">
            <span className={`text-[11px] font-semibold ${headingText} inline-flex items-center gap-1.5`}>
              <UserRound className={`h-3.5 w-3.5 ${isDark ? 'text-[#60A5FA]' : 'text-[#3730A3]'}`} />
              AI Voice
            </span>
            <div className={`grid grid-cols-2 gap-1.5 ${segWrapCls}`}>
              {(['female', 'male'] as VoiceGender[]).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => onChange({ voiceGender: g })}
                  className={`min-h-[40px] rounded-lg text-xs font-semibold capitalize transition-all cursor-pointer ${
                    value.voiceGender === g
                      ? isDark
                        ? 'bg-gradient-to-r from-[#2563EB] to-[#6366F1] text-white shadow-[0_4px_14px_rgba(37,99,235,0.4)]'
                        : 'bg-[#3730A3] text-white shadow-sm'
                      : isDark
                      ? 'text-[#94A3B8] hover:text-white'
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
          <span className={`text-[11px] font-semibold ${headingText} inline-flex items-center gap-1.5`}>
            <Languages className={`h-3.5 w-3.5 ${isDark ? 'text-[#A78BFA]' : 'text-[#0D9488]'}`} />
            Subtitles
          </span>
          <div className={`grid grid-cols-3 gap-1 ${segWrapCls}`}>
            {SUBTITLE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChange({ subtitleLanguage: opt.id })}
                className={`min-h-[40px] rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  value.subtitleLanguage === opt.id
                    ? isDark
                      ? 'bg-gradient-to-r from-[#6366F1] to-[#7C3AED] text-white shadow-[0_4px_14px_rgba(99,102,241,0.4)]'
                      : 'bg-[#0D9488] text-white shadow-sm'
                    : isDark
                    ? 'text-[#94A3B8] hover:text-white'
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
        <p
          className={`text-xs font-medium rounded-lg px-3 py-2 border ${
            isDark
              ? 'text-[#FECACA] bg-[#7F1D1D]/40 border-[#F87171]/40'
              : 'text-[#B91C1C] bg-[#FEF2F2] border-[#FECACA]'
          }`}
        >
          {assetError}
        </p>
      )}
    </fieldset>
  );
}
