import type { ScenePlan, SfxKind } from './sceneSchema.ts';

const motifs = {
  speed: /^(10x|fast|turant|तुरंत|तेज|तेज़)$/iu,
  resolution: /^(hd|1080p|4k|एचडी)$/iu,
  camera: /^(camera|कैमरा|कैमरे|फोटो|photo|photography)$/iu,
  edit: /^(editing|edit|editor|timeline|cuts?|एडिटिंग|एडिटर|कट्स|एडिट|टाइमलाइन)$/iu,
  voice: /^(voice|voiceover|record|recording|mic|audio|bolo|आवाज़|आवाज|बोलो|रिकॉर्ड|रिकॉर्डिंग|ऑडियो|वॉइस|वॉइसओवर)$/iu,
  script: /^(script|likho|write|text|लिखो|टेक्स्ट|स्क्रिप्ट)$/iu,
  upload: /^(upload|अपलोड)$/iu,
  download: /^(download|डाउनलोड)$/iu,
  devices: /^(desktop|mobile|laptop|फोन|मोबाइल|डेस्कटॉप|लैपटॉप)$/iu,
  offer: /^(free|मुफ्त|मुफ़्त|फ्री|फ़्री)$/iu,
  reel: /^(viral|वायरल|reels?|videos?|रील|रील्स|वीडियो)$/iu,
  clock: /^(minutes?|seconds?|hours?|मिनट|सेकंड|घंटे|घंटों)$/iu,
  chart: /^(growth|sales|revenue|profit|बिक्री|मुनाफा|विकास)$/iu,
  book: /^(book|study|learn|किताब|पढ़ाई|सीखो)$/iu,
  heart: /^(heart|love|दिल|प्यार)$/iu,
};
export type Motif = keyof typeof motifs;
export interface Cue { ms: number; motif?: Motif; variation?: number; word: string; sound: SfxKind }
const cache = new WeakMap<ScenePlan, Cue[]>();

function match(word: string) {
  const key = word.normalize().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  return (Object.keys(motifs) as Motif[]).find(name => motifs[name].test(key));
}

// A plan is immutable during playback. Derive the same score for export, seek and preview.
export function motionCues(plan: ScenePlan): Cue[] {
  const cached = cache.get(plan);
  if (cached) return cached;
  const cues: Cue[] = [];
  let lastSound = -Infinity;
  for (const scene of plan.scenes) {
    const inside = (ms: number) => ms >= scene.startMs && ms < scene.endMs;
    const words = plan.words?.filter(w => inside(w.startMs)) ?? [];
    const events = words.length ? words : plan.captions.filter(c => inside(c.startMs)).map(c => ({
      startMs: c.startMs, word: c.text.split(/\s+/).find(match) || c.text
    }));
    const first = events[0]?.startMs ?? scene.startMs;
    const entry: Cue = { ms: first, word: '', sound: scene.sfx };
    cues.push(entry);
    for (const [i, event] of events.entries()) {
      const motif = match(event.word);
      if (!motif) continue;
      const prev = cues[cues.length - 1];
      if (prev.motif === motif || (prev.motif && event.startMs - prev.ms < 480)) continue;
      const previous = events[i-1]?.word;
      const word = previous && /^(bina|no|without|बिना)$/i.test(previous)
        ? previous + ' ' + event.word : event.word;
      if (event.startMs === first) Object.assign(entry, { motif, word });
      else if (scene.endMs - event.startMs >= 330) {
        cues.push({ ms: event.startMs, motif, word,
          sound: scene.sfx === 'none' ? 'none' : motif === 'offer' ? 'chime' : 'click' });
      }
    }
  }
  let reelIndex = 0;
  for (const cue of cues) {
    if (cue.motif === 'reel') cue.variation = reelIndex++ % 3;
    if (cue.ms - lastSound < 950) cue.sound = 'none';
    if (cue.sound !== 'none') lastSound = cue.ms;
  }
  cache.set(plan, cues);
  return cues;
}

export function cueAt(plan: ScenePlan, start: number, ms: number) {
  const score = motionCues(plan);
  for (let i = score.length - 1; i >= 0; i--) {
    if (score[i].ms < start) break;
    if (score[i].ms <= ms) return score[i];
  }
}

export function sceneIndex(plan: ScenePlan, ms: number) {
  const index = plan.scenes.findIndex(s => ms < s.endMs);
  return index < 0 ? plan.scenes.length - 1 : index;
}
