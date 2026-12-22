import {
  APP_CONFIG,
  type CaptionCue,
  type ColorPalette,
  type LanguageTag,
  type ResolvedStyle,
  type SceneItem,
  type ScenePlan,
  type StylePreset,
  type TimingSource,
  type VisualId,
  type WordTimestamp,
} from './sceneSchema.ts';

export const EXAMPLE_SCRIPT =
  'Har din sirf 10 minute padhoge, toh ek hafte mein 70 minute ho jayenge. Aaj se shuru karo.';

export const HINDI_EXAMPLE_SCRIPT =
  'हर दिन सिर्फ 10 मिनट पढ़ोगे, तो एक हफ्ते में 70 मिनट हो जाएंगे। आज से शुरू करो।';

const DEVANAGARI_RE = /[\u0900-\u097F]/;
const HINGLISH_HINTS = [
  'hai', 'hain', 'toh', 'mein', 'ka', 'ki', 'ke', 'ko', 'se', 'aur', 'aaj',
  'karo', 'sirf', 'har', 'din', 'hafte', 'padhoge', 'jayenge', 'kya', 'nahi',
  'kaise', 'kyun', 'mera', 'meri', 'aap', 'hum', 'bahut', 'accha', 'abhi', 'shuru',
];

export const DEFAULT_PALETTES: Record<ResolvedStyle, ColorPalette> = {
  clean: {
    bg: '#FAF9F6',
    bgAccent: '#EAE7F8',
    surface: '#FFFFFF',
    ink: '#1C1B1F',
    muted: '#5C5962',
    accent: '#3730A3',
    accentSecondary: '#0F766E',
  },
  bold: {
    bg: '#0E0F16',
    bgAccent: '#1E1B42',
    surface: '#171925',
    ink: '#F8F7F4',
    muted: '#B5B3C4',
    accent: '#6366F1',
    accentSecondary: '#F59E0B',
  },
  infographic: {
    bg: '#F2F4F8',
    bgAccent: '#E2E7F7',
    surface: '#FFFFFF',
    ink: '#141824',
    muted: '#4D556B',
    accent: '#3730A3',
    accentSecondary: '#0D9488',
  },
};

export function detectLanguage(text: string): LanguageTag {
  if (DEVANAGARI_RE.test(text)) return 'hi';
  const words = text.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const hits = words.filter((w) => HINGLISH_HINTS.includes(w)).length;
  if (hits >= 2) return 'hinglish';
  if (words.length > 0) return 'en';
  return 'auto';
}

export function splitGraphemes(text: string): string[] {
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    return Array.from(seg.segment(text), (s) => s.segment);
  }
  return Array.from(text);
}

export function splitWords(text: string): string[] {
  return text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
}

export function estimateSpeakingDurationMs(text: string): number {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 0;
  const words = splitWords(cleaned);
  const isDeva = DEVANAGARI_RE.test(cleaned);
  const wordsPerSec = isDeva ? 2.4 : 2.6;
  const punctPauses = (cleaned.match(/[.!?।,;:—]/g) || []).length * 0.24;
  return Math.round(Math.max(1800, (words.length / wordsPerSec + punctPauses + 0.55) * 1000));
}

export function buildShorterDraft(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  const sentences = cleaned.split(/(?<=[.!?।])\s+/).map((s) => s.trim()).filter(Boolean);
  if (sentences.length > 1) {
    const kept: string[] = [];
    for (const s of sentences) {
      const candidate = [...kept, s].join(' ');
      if (estimateSpeakingDurationMs(candidate) <= 37500) kept.push(s);
      else break;
    }
    if (kept.length > 0 && kept.join(' ').length < cleaned.length) return kept.join(' ');
  }
  const words = splitWords(cleaned);
  const trimmed = words.slice(0, Math.min(words.length, 85)).join(' ').replace(/[,;:]+$/, '');
  return DEVANAGARI_RE.test(cleaned) ? `${trimmed}।` : `${trimmed}.`;
}

export function resolveAutoStyle(text: string, preferred: StylePreset): ResolvedStyle {
  if (preferred !== 'auto') return preferred;
  const nums = text.match(/\d+/g) || [];
  if (nums.length >= 2) return 'infographic';
  const lower = text.toLowerCase();
  if (/shuru|शुरू|stop|secret|never|must|power/.test(lower)) return 'bold';
  return 'clean';
}

function pickVisualForText(text: string): VisualId {
  const l = text.toLowerCase();
  if (/minute|min|sec|hour|clock|time|मिनट|घंट|समय|वक्त/.test(l)) return 'clock';
  if (/day|week|month|year|haft|din|दिन|हफ्त|महीन|साल/.test(l)) return 'calendar';
  if (/rupee|rs|inr|₹|money|pais|save|earn|income|रुप|पैसे|कमाई|बचत/.test(l)) return 'rupee';
  if (/study|read|learn|book|padh|पढ़|सीख|किताब/.test(l)) return 'book';
  if (/grow|growth|double|increase|result|ज्यादा|बढ़/.test(l)) return 'trending';
  if (/health|heart|walk|sleep|mind|सेहत|दिल|नींद/.test(l)) return 'heart';
  if (/start|shuru|begin|action|karo|शुरू|करो/.test(l)) return 'check';
  if (/goal|focus|target|aim|लक्ष्य|ध्यान/.test(l)) return 'target';
  if (/fast|quick|power|energy|boost|तेज|ताकत/.test(l)) return 'bolt';
  if (/speak|voice|audio|podcast|बोल|आवाज/.test(l)) return 'mic';
  return 'spark';
}

export function buildCaptionsFromWords(words: WordTimestamp[], durationMs: number): CaptionCue[] {
  if (!words.length) return [];
  const cues: CaptionCue[] = [];
  let bucket: WordTimestamp[] = [];
  let charCount = 0;

  const flush = () => {
    if (!bucket.length) return;
    const startMs = bucket[0].startMs;
    const endMs = Math.min(durationMs, Math.max(startMs + 220, bucket[bucket.length - 1].endMs));
    cues.push({
      startMs,
      endMs,
      text: bucket.map((w) => w.word).join(' '),
    });
    bucket = [];
    charCount = 0;
  };

  for (const w of words) {
    const projected = charCount + w.word.length + (bucket.length ? 1 : 0);
    if (bucket.length > 0 && (projected > 36 || bucket.length >= 5)) {
      flush();
    }
    bucket.push(w);
    charCount += w.word.length + 1;
    if (/[.!?।]$/.test(w.word) ) flush();
  }
  flush();
  return cues;
}

export function buildCaptionsFromTranscript(transcript: string, durationMs: number): CaptionCue[] {
  const words = splitWords(transcript);
  if (!words.length) return [];

  const chunks: string[] = [];
  let bucket: string[] = [];
  let charCount = 0;

  for (const w of words) {
    const projected = charCount + w.length + (bucket.length ? 1 : 0);
    if (bucket.length > 0 && (projected > 38 || bucket.length >= 6)) {
      chunks.push(bucket.join(' '));
      bucket = [w];
      charCount = w.length;
    } else {
      bucket.push(w);
      charCount = projected;
    }
    if (/[.!?।]$/.test(w) && bucket.length >= 2) {
      chunks.push(bucket.join(' '));
      bucket = [];
      charCount = 0;
    }
  }
  if (bucket.length) chunks.push(bucket.join(' '));

  const totalWeight = chunks.reduce((sum, c) => sum + Math.max(2, c.length), 0);
  const cues: CaptionCue[] = [];
  let cursor = 0;
  for (let i = 0; i < chunks.length; i++) {
    const span = Math.round((Math.max(2, chunks[i].length) / totalWeight) * durationMs);
    const startMs = cursor;
    const endMs = i === chunks.length - 1 ? durationMs : Math.min(durationMs, startMs + Math.max(1, span));
    if (endMs > startMs) {
      cues.push({ startMs, endMs, text: chunks[i] });
      cursor = endMs;
    }
  }
  return cues;
}

/**
 * Generates estimated word timestamps from captions when live OpenAI transcription isn't present.
 */
function estimateWordsFromCaptions(captions: CaptionCue[]): WordTimestamp[] {
  const words: WordTimestamp[] = [];
  for (const cue of captions) {
    const tokens = splitWords(cue.text);
    if (!tokens.length) continue;
    const totalChars = tokens.reduce((s, t) => s + Math.max(1, t.length), 0);
    const span = cue.endMs - cue.startMs;
    let cursor = cue.startMs;
    tokens.forEach((t, idx) => {
      const remaining = tokens.length - idx - 1;
      const wSpan = remaining === 0 ? cue.endMs - cursor :
        Math.min(cue.endMs - cursor - remaining, Math.max(1, Math.round((Math.max(1,t.length) / totalChars)*span)));
      words.push({ word: t, startMs: cursor, endMs: Math.min(cue.endMs, cursor + wSpan) });
      cursor += wSpan;
    });
  }
  return words;
}

export interface DeterministicSourceHints {
  hasBrandLogo?: boolean;
  hasProductImage?: boolean;
  brandName?: string;
  subtitleLanguage?: 'auto' | 'hi' | 'hinglish' | 'en';
  voiceGender?: 'female' | 'male';
}

/**
 * Deterministic motion-designed scene planner with 3D objects, particles, camera moves, and SFX.
 * Used as fallback when OPENAI_API_KEY is unset or unavailable.
 */
export function buildDeterministicPlan(
  transcript: string,
  audioDurationMs: number,
  stylePreference: StylePreset = 'auto',
  timingSource: TimingSource = 'estimated',
  wordTimestamps?: WordTimestamp[],
  sourceHints?: DeterministicSourceHints
): ScenePlan {
  const cleaned = transcript.replace(/\s+/g, ' ').trim();
  const durationMs = Math.min(
    APP_CONFIG.maxDurationMs,
    Math.max(APP_CONFIG.minDurationMs, Math.round(audioDurationMs || estimateSpeakingDurationMs(cleaned) || 6000))
  );
  const language = detectLanguage(cleaned);
  const style = resolveAutoStyle(cleaned, stylePreference);
  const palette = DEFAULT_PALETTES[style];
  const musicMood = style === 'bold' ? 'upbeat' : style === 'infographic' ? 'focus' : 'warm';
  const typography = style === 'infographic' ? 'mono_data' : style === 'bold' ? 'bold_sans' : 'editorial';

  const captions =
    wordTimestamps && wordTimestamps.length > 0
      ? buildCaptionsFromWords(wordTimestamps, durationMs)
      : buildCaptionsFromTranscript(cleaned, durationMs);
  const words = wordTimestamps && wordTimestamps.length > 0 ? wordTimestamps : estimateWordsFromCaptions(captions);

  const pickEmphasisWord = (headline: string): string | undefined => {
    const tokens = splitWords(headline).map((w) => w.replace(/[.,!?।:;()]/g, '')).filter((w) => w.length >= 2);
    if (!tokens.length) return undefined;
    const numeric = tokens.find((t) => /\d/.test(t));
    if (numeric) return numeric.slice(0, 28);
    return tokens.reduce((a, b) => (b.length > a.length ? b : a)).slice(0, 28);
  };

  const applySourceFlags = (list: SceneItem[]): SceneItem[] =>
    list.map((sc, idx) => ({
      ...sc,
      emphasisWord: sc.emphasisWord || pickEmphasisWord(sc.headline),
      showLogoHero: Boolean(
        sourceHints?.hasBrandLogo && (idx === list.length - 1 || (idx === 0 && !sourceHints?.hasProductImage))
      ),
      showProduct: Boolean(
        sourceHints?.hasProductImage &&
          (idx === 0 || idx === Math.floor(list.length / 2) || (list.length >= 4 && idx === list.length - 2))
      ),
    }));

  // Reserve the crafted demo for the two exact starter scripts.
  if (!wordTimestamps?.length && (cleaned === EXAMPLE_SCRIPT || cleaned === HINDI_EXAMPLE_SCRIPT)) {
    const isDeva = DEVANAGARI_RE.test(cleaned);
    const s1 = Math.round(durationMs * 0.27);
    const s2 = Math.round(durationMs * 0.56);
    const s3 = Math.round(durationMs * 0.80);

    const scenes: SceneItem[] = applySourceFlags([
      {
        startMs: 0,
        endMs: s1,
        kind: 'clock',
        headline: isDeva ? '10 मिनट' : '10 minute',
        sublabel: isDeva ? 'हर दिन सिर्फ' : 'Har din sirf',
        visual: 'clock',
        object3d: 'clock_3d',
        particles: 'dust',
        cameraMove: 'push_in',
        value: 10,
        unit: isDeva ? 'मिनट' : 'min',
        transition: 'fade',
        sfx: 'tick',
      },
      {
        startMs: s1,
        endMs: s2,
        kind: 'timeline',
        headline: isDeva ? '1 हफ्ता' : '1 hafta',
        sublabel: isDeva ? 'हर रोज़ लगातार' : 'Roz 10 minute',
        visual: 'calendar',
        object3d: 'bars_3d',
        particles: 'dust',
        cameraMove: 'orbit',
        value: 7,
        points: isDeva
          ? ['दिन 1', 'दिन 2', 'दिन 3', 'दिन 4', 'दिन 5', 'दिन 6', 'दिन 7']
          : ['Day 1', 'Day 2', 'Day 3', 'Day 4', 'Day 5', 'Day 6', 'Day 7'],
        bars: [
          { label: 'D1', value: 10 },
          { label: 'D2', value: 20 },
          { label: 'D3', value: 30 },
          { label: 'D5', value: 50 },
          { label: 'D7', value: 70 },
        ],
        transition: 'slide',
        sfx: 'whoosh',
      },
      {
        startMs: s2,
        endMs: s3,
        kind: 'counter',
        headline: isDeva ? '70 मिनट' : '70 minute',
        sublabel: isDeva ? 'एक हफ्ते में कुल' : 'Ek hafte mein total',
        visual: 'trending',
        object3d: 'orbit_rings',
        particles: 'burst',
        cameraMove: 'punch',
        value: 70,
        unit: isDeva ? 'मिनट' : 'min',
        transition: 'zoom',
        sfx: 'bass_impact',
      },
      {
        startMs: s3,
        endMs: durationMs,
        kind: 'closing',
        headline: isDeva ? 'आज से शुरू करो।' : 'Aaj se shuru karo.',
        sublabel: isDeva ? 'सिर्फ 10 मिनट रोज़' : 'Bas 10 minute roz',
        visual: 'check',
        object3d: 'pulse_core',
        particles: 'sparks',
        cameraMove: 'drift',
        transition: 'wipe',
        sfx: 'chime',
      },
    ]);

    return {
      durationMs,
      style,
      language,
      subtitleLanguage: sourceHints?.subtitleLanguage,
      voiceGender: sourceHints?.voiceGender,
      brandName: sourceHints?.brandName?.slice(0, 40) || undefined,
      showBrandLogo: sourceHints?.hasBrandLogo,
      showProductImage: sourceHints?.hasProductImage,
      musicMood,
      palette,
      typography,
      timingSource: wordTimestamps?.length ? 'word' : timingSource,
      plannerSource: 'deterministic',
      scenes,
      captions,
      words,
    };
  }

  // General storyboard derived strictly from user text
  const rawSentences = cleaned.split(/(?<=[.!?।])\s+|;\s+/).map((s) => s.trim()).filter(Boolean);
  let clauses: string[] = [];
  if (rawSentences.length >= 2) {
    clauses = rawSentences;
  } else {
    const commaParts = cleaned.split(/,\s+/).map((s) => s.trim()).filter(Boolean);
    if (commaParts.length >= 2) clauses = commaParts;
    else {
      const tokens = splitWords(cleaned);
      const count = durationMs >= 18000 ? 5 : durationMs >= 9000 ? 4 : Math.max(2, Math.min(3, Math.ceil(tokens.length / 5)));
      const per = Math.max(1, Math.ceil(tokens.length / count));
      for (let i = 0; i < tokens.length; i += per) clauses.push(tokens.slice(i, i + per).join(' '));
    }
  }

  // Group the entire track before limiting shots. Never dump excess sentences into the outro.
  const maxScenes = Math.min(20, Math.max(1, Math.floor(durationMs / 1000)));
  const groups: { start: number; tokens: string[] }[] = [];
  for (const [index, word] of words.entries()) {
    if (word.startMs >= durationMs) continue;
    const last = groups[groups.length - 1];
    const span = last ? word.startMs - last.start : 0;
    const punctuation = last && /[.!?,।]$/.test(last.tokens[last.tokens.length - 1]);
    const closeToStop = words.slice(index,index+3).some(w => /[.!?।]$/.test(w.word));
    const phraseStart = /^(aur|ya|phir|ab|bas|to|bina|mobile|ek|turant|pehli|पहली|एक|तुरंत|और|या|फिर|अब|बस|तो|बिना|मोबाइल)$/i.test(word.word);
    if (!last || (durationMs - word.startMs >= 850 && span >= 950 &&
        (punctuation || (phraseStart && span >= 1300) || span >= 3450 || (!closeToStop && (span >= 2950 || last.tokens.length >= 10))))) {
      groups.push({start: last ? word.startMs : 0, tokens: [word.word]});
    } else last.tokens.push(word.word);
  }
  while (groups.length > maxScenes) {
    let best = 0, shortest = Infinity;
    for (let j = 0; j < groups.length - 1; j++) {
      const span = (groups[j+2]?.start ?? durationMs) - groups[j].start;
      if (span < shortest) { best = j; shortest = span; }
    }
    groups[best].tokens.push(...groups.splice(best + 1, 1)[0].tokens);
  }
  if (groups.length) clauses = groups.map(g => g.tokens.join(' '));
  while (clauses.length > maxScenes) {
    const tail = clauses.pop()!;
    clauses[clauses.length - 1] = `${clauses[clauses.length - 1]} ${tail}`.trim();
  }
  if (!clauses.length) clauses = [cleaned || 'MotionFly AI'];

  const totalWeight = clauses.reduce((acc, c) => acc + Math.max(6, c.length), 0);
  const seed = cleaned.length;
  const transitionsCycle: SceneItem['transition'][] = ['fade', 'slide', 'zoom', 'wipe', 'cut'];
  const cameraCycle: SceneItem['cameraMove'][] = ['push_in', 'orbit', 'drift', 'punch'];
  const scenes: SceneItem[] = [];
  let cursor = 0;

  const snapToWordBoundary = (targetMs: number, minMs: number, maxMs: number): number => {
    if (!wordTimestamps || wordTimestamps.length < 2) return targetMs;
    let best = targetMs;
    let bestDist = 650;
    for (let wIdx = 0; wIdx < wordTimestamps.length - 1; wIdx++) {
      const boundary = wordTimestamps[wIdx].endMs;
      if (boundary < minMs || boundary > maxMs) continue;
      const dist = Math.abs(boundary - targetMs);
      if (dist < bestDist) {
        bestDist = dist;
        best = boundary;
      }
    }
    return best;
  };

  for (let i = 0; i < clauses.length; i++) {
    const clause = clauses[i];
    const isLast = i === clauses.length - 1;
    const weight = Math.max(6, clause.length);
    const startMs = cursor;
    const minEnd = startMs + 900;
    const maxEnd = durationMs - (clauses.length - 1 - i) * 600;
    const rawEnd = isLast
      ? durationMs
      : Math.min(maxEnd, startMs + Math.max(900, Math.round((weight / totalWeight) * durationMs)));
    const endMs = isLast ? durationMs : (groups[i+1]?.start ?? snapToWordBoundary(rawEnd, minEnd, maxEnd));

    const numMatch = clause.match(/(\d+(?:\.\d+)?)/);
    const numVal = numMatch ? Number(numMatch[1]) : undefined;
    const visual = pickVisualForText(clause);

    let kind: SceneItem['kind'] = 'kinetic';
    let object3d: SceneItem['object3d'] = 'none';
    let cameraMove: SceneItem['cameraMove'] = cameraCycle[(seed + i) % cameraCycle.length];
    let transition: SceneItem['transition'] = i === 0 ? 'fade' : transitionsCycle[(seed + i) % transitionsCycle.length];
    let sfx: SceneItem['sfx'] = i === 0 ? 'rise' : i % 2 === 0 ? 'whoosh' : 'click';
    let particles: SceneItem['particles'] = i === 0 ? 'sparks' : 'dust';
    let points: string[] | undefined;

    if (isLast && clauses.length >= 2 && (sourceHints?.hasBrandLogo || sourceHints?.brandName || /(?:subscribe|follow|visit|download|join|start|शुरू|जुड़ें|डाउनलोड|करें|karo|judo)/i.test(clause))) {
      kind = 'closing';
      object3d = 'none';
      sfx = 'chime';
      particles = 'sparks';
    } else if (numVal !== undefined && /minute|min|घंट|मिनट|sec|hour/.test(clause.toLowerCase())) {
      kind = 'clock';
      object3d = 'clock_3d';
      sfx = 'tick';
    } else if (numVal !== undefined && /rupee|rs|₹|money|pais|रुप|पैसे/.test(clause.toLowerCase())) {
      kind = 'counter';
      object3d = 'coin_stack';
      sfx = 'bass_impact';
      particles = 'burst';
    } else if (numVal !== undefined && numVal > 0 && numVal <= 1_000_000_000) {
      kind = 'counter';
      object3d = 'orbit_rings';
      sfx = 'pop';
      particles = 'burst';
    } else if (clause.includes(',') || /\band\b|\baur\b|और/.test(clause.toLowerCase())) {
      const parts = clause.split(/,|\band\b|\baur\b|और/i).map((p) => p.trim()).filter(Boolean).slice(0, 3);
      if (parts.length >= 2) {
        kind = 'connected_points';
        points = parts.map((p) => p.slice(0, 36));
        object3d = 'globe_nodes';
        sfx = 'whoosh';
      }
    } else if (visual !== 'spark' && i % 2 === 1) {
      kind = 'icon_reveal';
      sfx = 'pop';
    }

    // Vary camera and transition without changing the subject.
    const prev = scenes[i - 1];
    if (prev) {
      if (cameraMove === prev.cameraMove) {
        cameraMove = cameraCycle[(cameraCycle.indexOf(cameraMove) + 1) % cameraCycle.length];
      }
      if (transition === prev.transition) {
        transition = transitionsCycle[(transitionsCycle.indexOf(transition) + 1) % transitionsCycle.length];
      }
    }

    if (kind === 'connected_points' && points?.length === 2 && !clause.includes(',')) {
      kind = 'kinetic';
      points = undefined;
    }
    scenes.push({
      startMs,
      endMs: Math.max(startMs + 250, endMs),
      kind,
      headline: clause.length <= 52 ? clause : `${clause.slice(0, 49).trim()}…`,
      sublabel: numVal !== undefined ? splitWords(clause).slice(0, 4).join(' ').slice(0, 40) : undefined,
      visual,
      object3d,
      particles,
      cameraMove,
      value: numVal,
      unit: /minute|min|मिनट/.test(clause.toLowerCase()) ? 'min' : /%/.test(clause) ? '%' : /₹|rupee|rs/i.test(clause) ? '₹' : undefined,
      points,
      transition,
      sfx,
    });
    cursor = Math.max(startMs + 250, endMs);
  }

  scenes[0].startMs = 0;
  scenes[scenes.length - 1].endMs = durationMs;

  return {
    durationMs,
    style,
    language,
    subtitleLanguage: sourceHints?.subtitleLanguage,
    voiceGender: sourceHints?.voiceGender,
    brandName: sourceHints?.brandName?.slice(0, 40) || undefined,
    showBrandLogo: sourceHints?.hasBrandLogo,
    showProductImage: sourceHints?.hasProductImage,
    musicMood,
    palette,
    typography,
    timingSource: wordTimestamps?.length ? 'word' : timingSource,
    plannerSource: 'deterministic',
    scenes: applySourceFlags(scenes),
    captions,
    words,
  };
}
