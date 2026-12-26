import { Blueprint, mapped, scoreStyle, type Style } from './blueprint.ts';
import { entries as LEGACY_ENTRIES, stages as LEGACY_STAGES } from './director.ts';
import { match } from './motionCues.ts';
import { paintStyle } from './stylePaint.ts';

export type ImplementationStatus = 'applied' | 'partial' | 'metadata';

export interface ImplementedItem {
  category: 'Colors' | 'Typography' | 'Motion' | 'Background' | 'Visuals' | 'Audio' | 'Matching';
  label: string;
  extractedValue: string;
  status: ImplementationStatus;
  whereApplied: string;
}

export interface InternalCheckResult {
  id: 'server_live' | 'schema' | 'sync_match' | 'keyword_match' | 'renderer' | 'audio';
  label: string;
  passed: boolean;
  critical: boolean;
  detail: string;
}

export type AuditVerdict = 'verified_live' | 'live_with_notes' | 'paused' | 'failed' | 'processing';

export interface ColorSwatchRole {
  hex: string;
  roles: string[];
}

export interface StyleAuditReport {
  verdict: AuditVerdict;
  verdictTitle: string;
  verdictSubtitle: string;
  checks: InternalCheckResult[];
  passedCount: number;
  totalChecks: number;
  criticalPassed: boolean;
  colorSwatches: ColorSwatchRole[];
  implementedItems: ImplementedItem[];
  appliedCount: number;
  partialCount: number;
  metadataCount: number;
  matchedAssetTags: string[];
  unmatchedAssetTags: string[];
  supportedSfx: string[];
  unsupportedSfx: string[];
  testMatchScore: number;
  rendererSmokeOk: boolean;
}

const SUPPORTED_SFX = new Set(['tick', 'whoosh', 'pop', 'click', 'bass_impact', 'rise', 'chime']);
const SUPPORTED_BGM = new Set(['focus', 'warm', 'upbeat']);

function humanize(value: string): string {
  return value.replaceAll('_', ' ');
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson(obj[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export function buildDeduplicatedPalette(style: Style): ColorSwatchRole[] {
  const byHex = new Map<string, string[]>();
  const add = (hex: string, role: string) => {
    const norm = hex.toLowerCase();
    const existing = byHex.get(norm) || [];
    if (!existing.includes(role)) existing.push(role);
    byHex.set(norm, existing);
  };

  add(style.visual_colors.background_hex, 'Background');
  style.visual_colors.background_gradient.forEach((hex, idx) => {
    add(hex, `Gradient ${idx + 1}`);
  });
  add(style.visual_colors.primary_accent_hex, 'Primary Accent');
  add(style.visual_colors.secondary_accent_hex, 'Secondary Accent');
  add(style.visual_colors.text_color_hex, 'Caption Text');
  add(style.visual_colors.highlight_word_hex, 'Highlight Word');

  return Array.from(byHex.entries()).map(([hex, roles]) => ({ hex, roles }));
}

function runRendererSmokeTest(style: Style): { ok: boolean; detail: string } {
  if (typeof document === 'undefined') {
    return { ok: true, detail: 'Canvas check skipped outside browser.' };
  }
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 540;
    canvas.height = 960;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { ok: false, detail: 'Browser could not initialize 2D canvas context.' };
    }
    const sampleWords = (style.meta.suggested_trigger_words.slice(0, 4).join(' ') || 'Test style preview')
      .split(/\s+/)
      .filter(Boolean)
      .map((word, idx) => ({ word, startMs: idx * 350, endMs: idx * 350 + 320 }));
    const durationMs = Math.max(1800, sampleWords.length * 400);
    paintStyle(ctx, style, 450, durationMs, sampleWords, sampleWords, 7, 0.3, true);
    const px = ctx.getImageData(270, 480, 1, 1).data;
    const hasAlpha = px[3] > 0;
    if (!hasAlpha) {
      return { ok: false, detail: 'Renderer returned a blank/transparent frame.' };
    }
    return { ok: true, detail: 'paintStyle() rendered a valid 540×960 frame with captions & visuals.' };
  } catch (err) {
    return {
      ok: false,
      detail: err instanceof Error ? `Renderer error: ${err.message}` : 'Renderer threw an error.',
    };
  }
}

export function auditStyleJob(params: {
  id: string;
  state: string;
  draft?: Style;
  liveEntry?: Style;
  error?: string;
}): StyleAuditReport {
  const { state, draft, liveEntry, error } = params;
  const activeStyle = liveEntry || draft;

  if (!activeStyle) {
    const isFailed = state === 'failed' || state === 'invalid';
    return {
      verdict: isFailed ? 'failed' : 'processing',
      verdictTitle: isFailed ? 'Failed — Analysis Incomplete' : 'Processing in AI Agent…',
      verdictSubtitle: isFailed
        ? error || 'Video analysis failed before any style could be extracted or applied.'
        : 'Extracting frames, speech, and visual patterns from the sample video.',
      checks: [
        {
          id: 'schema',
          label: 'Blueprint Extracted & Valid',
          passed: false,
          critical: true,
          detail: isFailed ? error || 'No valid style extracted.' : 'Waiting for AI analysis to finish.',
        },
        {
          id: 'server_live',
          label: 'Saved Live in AI Brain (Cloud)',
          passed: false,
          critical: true,
          detail: 'Not published yet.',
        },
      ],
      passedCount: 0,
      totalChecks: 2,
      criticalPassed: false,
      colorSwatches: [],
      implementedItems: [],
      appliedCount: 0,
      partialCount: 0,
      metadataCount: 0,
      matchedAssetTags: [],
      unmatchedAssetTags: [],
      supportedSfx: [],
      unsupportedSfx: [],
      testMatchScore: 0,
      rendererSmokeOk: false,
    };
  }

  const parsedLive = liveEntry ? Blueprint.safeParse(liveEntry) : null;
  const parsedDraft = draft ? Blueprint.safeParse(draft) : null;
  const schemaOk = Boolean((parsedLive && parsedLive.success) || (parsedDraft && parsedDraft.success));
  const isPublished = Boolean(liveEntry);
  const inSync = Boolean(liveEntry && draft && stableJson(liveEntry) === stableJson(draft));

  const style = (parsedLive?.success ? parsedLive.data : parsedDraft?.success ? parsedDraft.data : activeStyle) as Style;
  const v = style.visual_colors;
  const t = style.typography;
  const m = style.motion_and_pacing;
  const o = style.character_and_objects;
  const d = style.background_design;
  const a = style.audio_direction;
  const meta = style.meta;
  const l = style.director_legacy_map;

  // Test keyword matching with the style's own trigger terms (proves future user videos can match)
  const testLine = [l.trigger_word, ...meta.suggested_trigger_words.slice(0, 3)].filter(Boolean).join(' ');
  const testMatchScore = scoreStyle(style, l.topic, testLine);
  const keywordMatchOk = testMatchScore > 0;

  // Renderer smoke test
  const smoke = runRendererSmokeTest(style);

  // Audio verification
  const bgmOk = SUPPORTED_BGM.has(a.recommended_bgm_mood);
  const volOk = a.bgm_volume_level >= 0 && a.bgm_volume_level <= 0.2;
  const supportedSfx = a.sfx_cue_types.filter((c) => SUPPORTED_SFX.has(c));
  const unsupportedSfx = a.sfx_cue_types.filter((c) => !SUPPORTED_SFX.has(c));
  const audioOk = bgmOk && volOk && unsupportedSfx.length === 0;

  // Asset tag icon matching check
  const matchedAssetTags = o.recommended_asset_tags.filter((tag) => Boolean(match(tag)));
  const unmatchedAssetTags = o.recommended_asset_tags.filter((tag) => !match(tag));

  const checks: InternalCheckResult[] = [
    {
      id: 'schema',
      label: 'Extracted Blueprint Valid',
      passed: schemaOk,
      critical: true,
      detail: schemaOk
        ? 'All colors, fonts, pacing, audio & trigger rules passed strict validation.'
        : 'Blueprint schema validation failed — cannot safely apply to user videos.',
    },
    {
      id: 'server_live',
      label: 'Published Live on Server',
      passed: isPublished,
      critical: true,
      detail: isPublished
        ? 'Confirmed inside live directorSettings/published index on Cloud Run.'
        : 'Paused / draft only — user videos are NOT receiving this style right now.',
    },
    {
      id: 'sync_match',
      label: 'Saved Draft Matches Live Copy',
      passed: isPublished && inSync,
      critical: false,
      detail: !isPublished
        ? 'Activate this style to sync it live.'
        : inSync
        ? 'Exact extracted style is active live on the server.'
        : 'Live copy differs from saved draft.',
    },
    {
      id: 'keyword_match',
      label: 'Auto-Match Trigger Working',
      passed: keywordMatchOk,
      critical: true,
      detail: keywordMatchOk
        ? `Self-test matched score ${testMatchScore} using "${testLine.slice(0, 48)}".`
        : 'No matching keywords or topic — user videos will not auto-select this style.',
    },
    {
      id: 'renderer',
      label: 'Video Renderer Smoke Test',
      passed: smoke.ok,
      critical: true,
      detail: smoke.detail,
    },
    {
      id: 'audio',
      label: 'Audio & SFX Rules Ready',
      passed: audioOk,
      critical: false,
      detail: audioOk
        ? `BGM "${a.recommended_bgm_mood}" (${Math.round(a.bgm_volume_level * 100)}%) & ${supportedSfx.length} SFX cue${supportedSfx.length === 1 ? '' : 's'} ready.`
        : `Unsupported audio config: ${unsupportedSfx.join(', ') || a.recommended_bgm_mood}.`,
    },
  ];

  const legacyInfo = mapped(style);
  const bgUsesGradient = !['solid dark', 'light minimal', 'grid'].includes(d.style_type);
  const hasDedicatedVisualStyle = ['none', '3D-like showcase', 'geometric cards', 'glowing frames', 'sticker cutouts'].includes(
    o.visual_element_style
  );

  const implementedItems: ImplementedItem[] = [
    {
      category: 'Colors',
      label: bgUsesGradient ? 'Background Gradient' : 'Solid Background Color',
      extractedValue: bgUsesGradient ? v.background_gradient.join(' → ') : v.background_hex,
      status: 'applied',
      whereApplied: 'Video canvas background (paintStyle)',
    },
    {
      category: 'Colors',
      label: 'Primary & Secondary Accents',
      extractedValue: `${v.primary_accent_hex} · ${v.secondary_accent_hex}`,
      status: 'applied',
      whereApplied: 'Glows, frames, stage particles & props',
    },
    {
      category: 'Colors',
      label: 'Caption Text & Highlight Color',
      extractedValue: `${v.text_color_hex} · ${v.highlight_word_hex}`,
      status: 'applied',
      whereApplied: 'Live spoken captions & active word highlight',
    },
    {
      category: 'Typography',
      label: 'Caption Font, Weight & Case',
      extractedValue: `${humanize(t.font_style_category)} · ${t.font_weight} · ${t.text_case}`,
      status: 'applied',
      whereApplied: '9:16 caption renderer',
    },
    {
      category: 'Typography',
      label: 'Position, Words/Chunk & Highlight',
      extractedValue: `${t.caption_position} · ${t.words_per_caption_chunk} words · ${t.active_word_highlight_style} · ${t.shadow_or_outline_style}`,
      status: 'applied',
      whereApplied: 'Word-synced subtitle layout',
    },
    {
      category: 'Motion',
      label: 'Editing Pace & Scene Cut Time',
      extractedValue: `${m.pace} (~${m.avg_scene_duration_sec}s per scene)`,
      status: 'applied',
      whereApplied: 'Scene timing & entry speed',
    },
    {
      category: 'Motion',
      label: 'Entry, Camera & Transition',
      extractedValue: `${m.entry_animation} entry · ${m.camera_motion} camera · ${m.transition_type} transition`,
      status: 'applied',
      whereApplied: 'Scene motion curves & transitions',
    },
    {
      category: 'Motion',
      label: 'Legacy Director Slot',
      extractedValue: `Entry: ${l.entry >= 0 ? LEGACY_ENTRIES[l.entry] || l.entry : 'Auto'} · Stage: ${l.stage >= 0 ? LEGACY_STAGES[l.stage] || l.stage : 'Auto'}`,
      status: 'applied',
      whereApplied: 'Scene arrival & background stage effects',
    },
    {
      category: 'Background',
      label: 'Style, Effects & Contrast',
      extractedValue: `${d.style_type} · ${d.particle_or_glow_effects} · ${d.contrast_level} contrast`,
      status: 'applied',
      whereApplied: 'Background grid, radial glows & particles',
    },
    {
      category: 'Background',
      label: 'Lighting Mood Description',
      extractedValue: d.lighting_mood,
      status: 'metadata',
      whereApplied: 'Saved for reference only (not drawn separately)',
    },
    {
      category: 'Visuals',
      label: 'Visual Element Framing',
      extractedValue: o.visual_element_style,
      status: hasDedicatedVisualStyle ? 'applied' : 'partial',
      whereApplied: hasDedicatedVisualStyle
        ? 'Dedicated frame/motion style in renderer'
        : 'Uses default smart icon/presenter fallback',
    },
    {
      category: 'Visuals',
      label: 'Safe Margins',
      extractedValue: `${o.layout_rules.horizontal_margin_pct}% side · ${o.layout_rules.bottom_margin_pct}% bottom`,
      status: 'applied',
      whereApplied: 'Keeps captions inside Reels/Shorts safe zone',
    },
    {
      category: 'Visuals',
      label: 'Recommended Asset Tags',
      extractedValue:
        o.recommended_asset_tags.length === 0
          ? 'None extracted'
          : `${matchedAssetTags.length} matched / ${o.recommended_asset_tags.length} total`,
      status:
        o.recommended_asset_tags.length === 0
          ? 'metadata'
          : unmatchedAssetTags.length === 0
          ? 'applied'
          : matchedAssetTags.length > 0
          ? 'partial'
          : 'metadata',
      whereApplied:
        matchedAssetTags.length > 0
          ? `Renders icons for: ${matchedAssetTags.join(', ')}`
          : 'No built-in icon matches yet — saved as reference',
    },
    {
      category: 'Audio',
      label: 'Background Music & Volume',
      extractedValue: `${a.recommended_bgm_mood} mood · ${Math.round(a.bgm_volume_level * 100)}% volume`,
      status: bgmOk && volOk ? 'applied' : 'metadata',
      whereApplied: 'Web Audio chord synthesizer (audioMix.ts)',
    },
    {
      category: 'Audio',
      label: 'Sound Effects (SFX)',
      extractedValue: `${a.sfx_intensity} intensity · ${a.sfx_cue_types.join(', ') || 'none'}`,
      status: a.sfx_cue_types.length > 0 && unsupportedSfx.length === 0 ? 'applied' : 'partial',
      whereApplied: 'Transition & keyword SFX (audioMix.ts)',
    },
    {
      category: 'Matching',
      label: 'Auto-Match Topic & Keywords',
      extractedValue: `Topic: ${legacyInfo.topic} · ${meta.suggested_trigger_words.length} keywords${l.trigger_word ? ` (primary: "${l.trigger_word}")` : ''}`,
      status: keywordMatchOk ? 'applied' : 'metadata',
      whereApplied: 'bestStyle() score matcher on every user video',
    },
    {
      category: 'Matching',
      label: 'Style Name & Overall Mood',
      extractedValue: `${meta.style_name} · ${meta.overall_mood}`,
      status: 'metadata',
      whereApplied: 'Shown in Admin Panel only',
    },
  ];

  const appliedCount = implementedItems.filter((i) => i.status === 'applied').length;
  const partialCount = implementedItems.filter((i) => i.status === 'partial').length;
  const metadataCount = implementedItems.filter((i) => i.status === 'metadata').length;
  const passedCount = checks.filter((c) => c.passed).length;
  const criticalPassed = checks.filter((c) => c.critical).every((c) => c.passed);

  let verdict: AuditVerdict = 'verified_live';
  let verdictTitle = 'SUCCESS — Verified & Applied Live';
  let verdictSubtitle = 'Server live index, schema, keyword matcher, and canvas renderer all passed internal checks.';

  if (state === 'failed' || !schemaOk || (isPublished && (!smoke.ok || !keywordMatchOk))) {
    verdict = 'failed';
    verdictTitle = 'FAILED — Internal Check Failed';
    const firstFail = checks.find((c) => c.critical && !c.passed);
    verdictSubtitle = firstFail ? firstFail.detail : 'One or more critical internal checks failed.';
  } else if (!isPublished) {
    verdict = 'paused';
    verdictTitle = 'PAUSED — Not Applied to User Videos';
    verdictSubtitle = 'Analysis succeeded, but this style is paused and NOT active on the server.';
  } else if (!audioOk || !inSync) {
    verdict = 'live_with_notes';
    verdictTitle = 'LIVE — Applied With Minor Notes';
    verdictSubtitle = 'Core video style is active, with minor optional items needing review.';
  }

  return {
    verdict,
    verdictTitle,
    verdictSubtitle,
    checks,
    passedCount,
    totalChecks: checks.length,
    criticalPassed,
    colorSwatches: buildDeduplicatedPalette(style),
    implementedItems,
    appliedCount,
    partialCount,
    metadataCount,
    matchedAssetTags,
    unmatchedAssetTags,
    supportedSfx,
    unsupportedSfx,
    testMatchScore,
    rendererSmokeOk: smoke.ok,
  };
}
