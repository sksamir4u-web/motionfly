import {Blueprint} from './blueprint.ts';
import { characters, poses } from './actors.ts';
import { motifNames } from './motionCues.ts';
import { z } from 'zod';

export const APP_CONFIG = {
  appName: 'MotionFly AI',
  maxDurationMs: 40000,
  minDurationMs: 1200,
  maxAudioBytes: 20 * 1024 * 1024, // 20 MB
  maxScriptChars: 1600,
  fps: 30,
  defaultWidth: 1080, // Instagram Reel 9:16 default
  defaultHeight: 1920,
  safeMarginX: 0.1,
  safeMarginTop: 0.08,
  safeMarginBottom: 0.2,
} as const;

export const StylePresetSchema = z.enum(['auto', 'clean', 'bold', 'infographic']);
export type StylePreset = z.infer<typeof StylePresetSchema>;

export const ResolvedStyleSchema = z.enum(['clean', 'bold', 'infographic']);
export type ResolvedStyle = z.infer<typeof ResolvedStyleSchema>;

export const TypographyStyleSchema = z.enum(['editorial', 'bold_sans', 'mono_data']);
export type TypographyStyle = z.infer<typeof TypographyStyleSchema>;

export const HexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);

export const ColorPaletteSchema = z.object({
  bg: HexColorSchema,
  bgAccent: HexColorSchema,
  surface: HexColorSchema,
  ink: HexColorSchema,
  muted: HexColorSchema,
  accent: HexColorSchema,
  accentSecondary: HexColorSchema,
});
export type ColorPalette = z.infer<typeof ColorPaletteSchema>;

export const SceneKindSchema = z.enum([
  'kinetic',
  'counter',
  'clock',
  'timeline',
  'comparison',
  'icon_reveal',
  'connected_points',
  'chart_bar',
  'orbit_3d',
  'closing',
]);
export type SceneKind = z.infer<typeof SceneKindSchema>;

export const VisualIdSchema = z.enum([
  'clock',
  'calendar',
  'spark',
  'target',
  'book',
  'heart',
  'rupee',
  'trending',
  'check',
  'bolt',
  'mic',
  'star',
  'arrow',
  'none',
]);
export type VisualId = z.infer<typeof VisualIdSchema>;

export const Object3DIdSchema = z.enum([
  'clock_3d',
  'bars_3d',
  'orbit_rings',
  'crystal_prism',
  'coin_stack',
  'globe_nodes',
  'pulse_core',
  'none',
]);
export type Object3DId = z.infer<typeof Object3DIdSchema>;

export const ParticleStyleSchema = z.enum(['sparks', 'dust', 'burst', 'none']);
export type ParticleStyle = z.infer<typeof ParticleStyleSchema>;

export const CameraMoveSchema = z.enum(['push_in', 'orbit', 'drift', 'punch']);
export type CameraMove = z.infer<typeof CameraMoveSchema>;

export const TransitionKindSchema = z.enum(['fade', 'slide', 'zoom', 'wipe', 'cut']);
export type TransitionKind = z.infer<typeof TransitionKindSchema>;

export const SfxKindSchema = z.enum([
  'none',
  'tick',
  'whoosh',
  'pop',
  'click',
  'bass_impact',
  'rise',
  'chime',
]);
export type SfxKind = z.infer<typeof SfxKindSchema>;

// OpenAI gpt-4o-mini-tts supported voices
export const VoiceIdSchema = z.enum(['coral', 'alloy', 'ash', 'nova', 'onyx', 'sage']);
export type VoiceId = z.infer<typeof VoiceIdSchema>;

export const VoiceGenderSchema = z.enum(['female', 'male']);
export type VoiceGender = z.infer<typeof VoiceGenderSchema>;

export const SubtitleLanguageSchema = z.enum(['auto', 'hi', 'hinglish', 'en']);
export type SubtitleLanguage = z.infer<typeof SubtitleLanguageSchema>;

export const VOICE_OPTIONS: Array<{ id: VoiceId; label: string; tone: string; gender: VoiceGender }> = [
  { id: 'coral', label: 'Ananya / Warm', tone: 'Natural creator narrator', gender: 'female' },
  { id: 'nova', label: 'Meera / Bright', tone: 'Upbeat & clear delivery', gender: 'female' },
  { id: 'onyx', label: 'Vikram / Deep', tone: 'Calm, confident tone', gender: 'male' },
  { id: 'alloy', label: 'Kabir / Balanced', tone: 'Crisp explainer voice', gender: 'male' },
];

export const VOICE_GENDER_DEFAULT: Record<VoiceGender, VoiceId> = {
  female: 'coral',
  male: 'onyx',
};

export interface VideoSourcesConfig {
  brandLogoUrl: string | null;
  brandLogoRawUrl: string | null;
  brandLogoBgRemoved: boolean;
  autoRemoveLogoBg: boolean;
  productImageUrl: string | null;
  brandName: string;
  productColor?: string | null;
  dominantBrandColor: string | null;
  voiceGender: VoiceGender;
  subtitleLanguage: SubtitleLanguage;
}

export const WordTimestampSchema = z.object({
  word: z.string().min(1).max(48),
  startMs: z.number().int().min(0).max(APP_CONFIG.maxDurationMs + 500),
  endMs: z.number().int().min(1).max(APP_CONFIG.maxDurationMs + 500),
});
export type WordTimestamp = z.infer<typeof WordTimestampSchema>;

export const ChartBarSchema = z.object({
  label: z.string().trim().min(1).max(16),
  value: z.number().finite().min(0).max(1_000_000_000),
});
export type ChartBar = z.infer<typeof ChartBarSchema>;

export const ExternalAssetSourceSchema = z.enum(['iconify', 'pixabay', 'dicebear', 'builtin', 'none']);
export type ExternalAssetSource = z.infer<typeof ExternalAssetSourceSchema>;

export const SceneItemSchema = z.object({
  startMs: z.number().int().min(0).max(APP_CONFIG.maxDurationMs),
  endMs: z.number().int().min(100).max(APP_CONFIG.maxDurationMs),
  kind: SceneKindSchema,
  beats: z.array(z.object({
    pose:z.enum(poses).optional(),
    character:z.enum(characters).optional(),
    ms:z.number().int().nonnegative(),
    illustration:z.enum(motifNames).optional(),
    label:z.string().max(120),
    visualQuery:z.string().max(80).optional(),
    visualSource:ExternalAssetSourceSchema.optional(),
    mediaUrl:z.string().max(120_000).optional(),
    mediaKind:z.enum(['sticker','illustration','photo']).optional(),
    mediaCredit:z.string().max(64).optional(),
  })).max(40).optional(),
  focusMs: z.number().int().nonnegative().optional(),
  headline: z.string().trim().min(1).max(72),
  sublabel: z.string().trim().max(72).optional(),
  emphasisWord: z.string().trim().max(32).optional(),
  showProduct: z.boolean().optional(),
  showLogoHero: z.boolean().optional(),
  illustration: z.enum(motifNames).optional(),
  visual: VisualIdSchema.default('none'),
  object3d: Object3DIdSchema.default('none'),
  particles: ParticleStyleSchema.default('dust'),
  cameraMove: CameraMoveSchema.default('push_in'),
  value: z.number().finite().min(0).max(1_000_000_000).optional(),
  unit: z.string().trim().max(24).optional(),
  points: z.array(z.string().trim().min(1).max(40)).max(7).optional(),
  bars: z.array(ChartBarSchema).max(6).optional(),
  compareLeft: z
    .object({ label: z.string().trim().max(28), value: z.string().trim().max(24), ratio: z.number().min(0).max(1) })
    .optional(),
  compareRight: z
    .object({ label: z.string().trim().max(28), value: z.string().trim().max(24), ratio: z.number().min(0).max(1) })
    .optional(),
  transition: TransitionKindSchema.default('fade'),
  sfx: SfxKindSchema.default('none'),
});
export type SceneItem = z.infer<typeof SceneItemSchema>;

export const CaptionCueSchema = z.object({
  startMs: z.number().int().min(0).max(APP_CONFIG.maxDurationMs),
  endMs: z.number().int().min(100).max(APP_CONFIG.maxDurationMs),
  text: z.string().trim().min(1).max(120),
});
export type CaptionCue = z.infer<typeof CaptionCueSchema>;

export const TimingSourceSchema = z.enum(['word', 'phrase', 'estimated']);
export type TimingSource = z.infer<typeof TimingSourceSchema>;

export const LanguageTagSchema = z.enum(['hi', 'hinglish', 'en', 'auto']);
export type LanguageTag = z.infer<typeof LanguageTagSchema>;

export const DirectionSchema=z.object({
  topic:z.enum(['all','cinema','business','banking','education','product','motivation','technology','health','travel','food','general']),
  pace:z.enum(['auto','slow','medium','fast']),
  bg:z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
  accent:z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
  entry:z.number().int().min(-1).max(11),
  stage:z.number().int().min(-1).max(9),
  art:z.string().max(12000).regex(/^data:image\/webp;base64,[a-zA-Z0-9+/=]+$/).optional(),
  keyword:z.string().trim().max(40).default(''),
  object:z.enum(['auto','ledger','payment','share','phone','growth','pages','workout','rail','weather','lens','coffee','clockwork','letter','target','sound','home','plane','cart','study','security'])
}).strict();
export type Direction=z.infer<typeof DirectionSchema>;
export const DirectorSchema=z.array(DirectionSchema).max(100);
export const ScenePlanSchema = z.object({
  direction:DirectionSchema.optional(),
  blueprint:Blueprint.optional().catch(undefined),
  styleId:z.string().max(40).optional(),
  creative:z.object({seed:z.number().int().min(0).max(65535),tone:z.string().max(16),topic:z.string().max(16),intent:z.string().max(16),audience:z.string().max(20)}).optional(),
  durationMs: z.number().int().min(APP_CONFIG.minDurationMs).max(APP_CONFIG.maxDurationMs),
  style: ResolvedStyleSchema,
  language: LanguageTagSchema.default('auto'),
  subtitleLanguage: SubtitleLanguageSchema.optional(),
  voiceGender: VoiceGenderSchema.optional(),
  brandName: z.string().trim().max(40).optional(),
  showBrandLogo: z.boolean().optional(),
  showProductImage: z.boolean().optional(),
  musicMood: z.enum(['warm', 'upbeat', 'focus']).default('warm'),
  palette: ColorPaletteSchema.optional(),
  typography: TypographyStyleSchema.default('bold_sans'),
  timingSource: TimingSourceSchema.default('estimated'),
  plannerSource: z.enum(['openai', 'deterministic']).default('deterministic'),
  scenes: z.array(SceneItemSchema).min(1).max(20),
  captions: z.array(CaptionCueSchema).max(40),
  motionWords: z.array(WordTimestampSchema).max(200).optional(),
  words: z.array(WordTimestampSchema).max(200).optional(),
});
export type ScenePlan = z.infer<typeof ScenePlanSchema>;

export interface PlanValidationResult {
  ok: boolean;
  plan?: ScenePlan;
  errors: string[];
}

export function sanitizeTextForCanvas(text: string, maxLen: number): string {
  return text.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

/**
 * Validates an untrusted JSON scene plan against strict structural, hex color,
 * temporal coverage, ordering, range, and allowlist rules.
 */
export function validateScenePlan(raw: unknown, audioDurationMs: number): PlanValidationResult {
  const errors: string[] = [];
  const parsed = ScenePlanSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((i) => `${i.path.join('.') || 'root'}: ${i.message}`),
    };
  }

  const candidate = parsed.data;
  const targetDuration = Math.min(
    APP_CONFIG.maxDurationMs,
    Math.max(APP_CONFIG.minDurationMs, Math.round(audioDurationMs))
  );

  const scenes: SceneItem[] = [];
  let cursor = 0;

  const sortedScenes = [...candidate.scenes].sort((a, b) => a.startMs - b.startMs);
  for (let i = 0; i < sortedScenes.length; i++) {
    const s = sortedScenes[i];
    if (s.endMs <= s.startMs) {
      errors.push(`scene[${i}] endMs (${s.endMs}) must be > startMs (${s.startMs})`);
      continue;
    }
    const startMs = i === 0 ? 0 : Math.max(cursor, Math.min(s.startMs, targetDuration - 100));
    const isLast = i === sortedScenes.length - 1;
    const endMs = isLast ? targetDuration : Math.min(targetDuration, Math.max(startMs + 400, s.endMs));
    if (endMs <= startMs) {
      errors.push(`scene[${i}] collapsed after clock clamp`);
      continue;
    }
    scenes.push({
      ...s,
      startMs,
      endMs,
      headline: sanitizeTextForCanvas(s.headline, 72),
      sublabel: s.sublabel ? sanitizeTextForCanvas(s.sublabel, 72) : undefined,
      points: s.points ? s.points.map((p) => sanitizeTextForCanvas(p, 40)).filter(Boolean) : undefined,
    });
    cursor = endMs;
  }

  if (scenes.length === 0) {
    return { ok: false, errors: [...errors, 'No valid scenes remained after validation'] };
  }

  if (scenes[0].startMs !== 0) scenes[0].startMs = 0;
  if (scenes[scenes.length - 1].endMs !== targetDuration) {
    scenes[scenes.length - 1].endMs = targetDuration;
  }
  for (let i = 1; i < scenes.length; i++) {
    if (scenes[i].startMs > scenes[i - 1].endMs) {
      scenes[i - 1].endMs = scenes[i].startMs;
    }
  }

  const captions: CaptionCue[] = [];
  let capCursor = 0;
  for (const c of [...candidate.captions].sort((a, b) => a.startMs - b.startMs)) {
    const startMs = Math.max(capCursor, Math.min(c.startMs, targetDuration - 100));
    const endMs = Math.min(targetDuration, Math.max(startMs + 200, c.endMs));
    const text = sanitizeTextForCanvas(c.text, 120);
    if (!text || endMs <= startMs) continue;
    captions.push({ startMs, endMs, text });
    capCursor = endMs;
  }

  if (errors.length > 0 && candidate.scenes.length !== scenes.length) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    errors: [],
    plan: {
      ...candidate,
      durationMs: targetDuration,
      scenes,
      captions,
    },
  };
}

// Older renderers assume a timeline contains at least three labels.
// A shorter list fits the connected cards layout without invented steps.
export function prepareTimeline(scene: SceneItem): SceneItem {
  if (scene.kind !== 'timeline') return scene;
  const points = scene.points?.map(p => p.trim()).filter(Boolean).slice(0,7);
  if (points?.length) {
    return {...scene, points, kind: points.length < 3 ? 'connected_points' : 'timeline'};
  }
  const count = Math.max(3,Math.min(7,Math.trunc(scene.value || 5)));
  return {...scene, points: Array.from({length:count},(_,i)=>'D'+(i+1))};
}
