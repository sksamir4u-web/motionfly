import type { ScenePlan, SfxKind } from './sceneSchema.ts';

const motifs = {
  banking:/^(banking|banks?|payments?|transaction[s]?|transfer|upi|wallet|बैंक|बैंकिंग|पेमेंट|भुगतान|ट्रांसफर|यूपीआई)$/iu,
  dashboard:/^(business|dashboard|analytics|companies|company|enterprise|बिजनेस|बिज़नेस|व्यापार|कारोबार|डैशबोर्ड)$/iu,
  education:/^(study|class|classroom|school|science|education|maths?|exams?|students?|परीक्षा|गणित|विज्ञान|स्कूल|शिक्षा|छात्र|क्लास)$/iu,
  health:/^(health|healthcare|doctor|medical|clinic|hospital|sehat|swasthya|सेहत|स्वास्थ्य|डॉक्टर|अस्पताल|क्लिनिक)$/iu,
  route:/^(tourism|journey|routes?|tour|tickets?|flight|airport|flights|tourist|पर्यटन|उड़ान|फ्लाइट|रास्ता|सफ़र|सफर)$/iu,
  code:/^(app|apps|software|coding|code|website|websites|programming|developer|ऐप|एप|कोडिंग|कोड|सॉफ्टवेयर|वेबसाइट)$/iu,
  climb:/^(motivation|courage|dreams?|discipline|effort|progress|mehnat|sapne|himmat|सपने|सपना|मेहनत|हिम्मत|अनुशासन|हौसला|प्रेरणा)$/iu,
  action:/^(click|tap|subscribe|register|follow|join|क्लिक|सब्सक्राइब|जुड़ें|टैप|फॉलो)$/iu,
  travel: /^(travel|trip|safar|mountains?|hills?|pahad|यात्रा|सफर|सफ़र|पहाड़|पहाड़ों|घूमने|ट्रिप)$/iu,
  money: /^(fees?|cost|price|कीमत|फीस|फ़ीस|savings?|money|budget|rupees?|paise|paisa|bachat|रुपये|रुपए|पैसे|पैसा|बचत|बजट|निवेश)$/iu,
  shop: /^(shopping|store|shop|order|products?|sale|dukaan|दुकान|खरीदारी|ऑर्डर|सेल|शॉपिंग|प्रोडक्ट)$/iu,
  fitness: /^(fitness|gym|exercise|workouts?|strength|व्यायाम|कसरत|जिम|फिटनेस|वर्कआउट)$/iu,
  food: /^(cooking|food|recipes?|khana|भोजन|रेसिपी|खाना|रसोई|डिनर|नाश्ता)$/iu,
  planet: /^(earth|world|globe|duniya|पृथ्वी|दुनिया|धरती|विश्व)$/iu,
  tech: /^(ai|automation|robot|technology|tech|computer|कंप्यूटर|रोबोट|एआई|तकनीक|टेक्नोलॉजी)$/iu,
  idea: /^(ideas?|creativity|tips?|सोच|आइडिया|विचार|टिप्स)$/iu,
  goal: /^(goals?|targets?|success|lakshya|लक्ष्य|सफलता|कामयाबी|मंजिल)$/iu,
  house: /^(home|house|houses|ghar|घर|मकान|अपार्टमेंट)$/iu,
  speed: /^(10x|fast|turant|तुरंत|तेज|तेज़)$/iu,
  resolution: /^(hd|1080p|fullhd|4k|एचडी)$/iu,
  camera: /^(camera|कैमरा|कैमरे|फोटो|photo|photography)$/iu,
  edit: /^(captions?|कैप्शन|कैप्शंस|editing|edit|editor|timeline|cuts?|एडिटिंग|एडिटर|कट्स|एडिट|टाइमलाइन)$/iu,
  voice: /^(sound|साउंड|voice|voiceover|वाइस|record|recording|mic|audio|bolo|आवाज़|आवाज|बोलो|रिकॉर्ड|रिकॉर्डिंग|ऑडियो|वॉइस|वॉइसओवर)$/iu,
  script: /^(script|शब्द|words|likho|write|text|लिखो|टेक्स्ट|स्क्रिप्ट)$/iu,
  upload: /^(upload|अपलोड)$/iu,
  download: /^(download|डाउनलोड)$/iu,
  devices: /^(desktop|mobile|laptop|फोन|मोबाइल|डेस्कटॉप|लैपटॉप)$/iu,
  offer: /^(free|मुफ्त|मुफ़्त|फ्री|फ़्री)$/iu,
  reel: /^(viral|वायरल|reels?|videos?|ग्राफिक्स|graphics|रील|रील्स|वीडियो)$/iu,
  clock: /^(minutes?|seconds?|hours?|मिनट|सेकंड|सेकेंड|घंटे|घंटों)$/iu,
  chart: /^(growth|sales|revenue|profit|बिक्री|मुनाफा|विकास)$/iu,
  book: /^(book|study|learn|किताब|पढ़ाई|सीखो)$/iu,
  heart: /^(heart|love|दिल|प्यार)$/iu,
};
export const motifNames = Object.keys(motifs) as [keyof typeof motifs, ...(keyof typeof motifs)[]];
export type Motif = keyof typeof motifs;
export interface Cue { ms: number; motif?: Motif; variation?: number; word: string; sound: SfxKind }
const cache = new WeakMap<ScenePlan, Cue[]>();

export function match(word: string) {
  const key = word.normalize().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  return motifNames.find(name => motifs[name].test(key));
}

// A plan is immutable during playback. Derive the same score for export, seek and preview.
export function motionCues(plan: ScenePlan): Cue[] {
  const cached = cache.get(plan);
  if (cached) return cached;
  const cues: Cue[] = [];
  let lastSound = -Infinity;
  for (const scene of plan.scenes) {
    const inside = (ms: number) => ms >= scene.startMs && ms < scene.endMs;
    const words = (plan.motionWords ?? plan.words)?.filter(w => inside(w.startMs)) ?? [];
    if (scene.beats?.length && !scene.showProduct && scene.kind!=='closing') {
      for(const beat of scene.beats){
        if(!inside(beat.ms)) continue;
        const word=words.find(w=>w.startMs===beat.ms)?.word??'';
        cues.push({ms:beat.ms,motif:beat.illustration,word,
          sound:beat.illustration ? beat.illustration==='offer'?'chime':beat.illustration==='clock'?'tick':'click':plan.creative && scene.startMs===beat.ms && plan.creative.tone==='energetic'?'pop':'none'});
      }
      continue;
    }
    if (scene.focusMs != null && inside(scene.focusMs)) {
      const word=words.find(w=>w.startMs===scene.focusMs)?.word??'';
      cues.push({ms:scene.focusMs,motif:scene.illustration,word,sound:scene.sfx});
      continue;
    }
    const events = words.length ? words : plan.captions.filter(c => inside(c.startMs)).map(c => ({
      startMs: c.startMs, word: c.text.split(/\s+/).find(match) || c.text
    }));
    const first = events[0]?.startMs ?? scene.startMs;
    const entry: Cue = { ms: first, motif: scene.illustration, word: '', sound: scene.sfx };
    if (entry.motif && events.some(e => match(e.word) === entry.motif && scene.endMs - e.startMs >= 330)) {
      entry.motif = undefined;
    }
    cues.push(entry);
    for (const [i, event] of events.entries()) {
      const motif = match(event.word);
      // “Learn cooking” and “learn editing” should stay on the demonstrated subject.
      if (motif === 'book' && /^(learn|सीखो)/iu.test(event.word) && events.some(e => match(e.word) && match(e.word) !== 'book')) continue;
      if (!motif || (scene.illustration && motif !== scene.illustration)) continue;
      const prev = cues[cues.length - 1];
      // Prefer concrete actions in quick pairs like "video editor" and "HD download".
      if (prev.motif === motif) continue;
      if (prev.motif && event.startMs - prev.ms < 480) {
        if (!['edit','download','upload','offer'].includes(motif) || scene.endMs - event.startMs < 420) continue;
        if (event.startMs - prev.ms < 300) {
          prev.motif = undefined;
          prev.word = '';
        }
      }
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
  // Give the first illustrated beat the accent instead of playing it over an idle intro.
  for (let i=0;i<cues.length-1;i++) {
    const entry=cues[i], next=cues[i+1];
    if (!entry.motif && next.motif && entry.sound !== 'none' && next.ms-entry.ms < 900 &&
        plan.scenes.some(s=>s.startMs<=entry.ms && next.ms<s.endMs)) {
      next.sound=entry.sound;
      entry.sound='none';
    }
  }
  let offerIndex=0;
  let reelIndex = plan.creative?.seed??0;
  for (const cue of cues) {
    if(cue.motif==='offer') cue.variation=offerIndex++;
    if (cue.motif === 'reel') cue.variation = reelIndex++ % 3;
    if (cue.ms - lastSound < (plan.creative?.tone==='calm'?1800:1150)) cue.sound = 'none';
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

// Map estimated boundaries onto voiced portions only. Never replace measured word timestamps.
export function followSpeech(plan: ScenePlan, envelope: ArrayLike<number>, fps: number): ScenePlan {
  if (plan.timingSource !== 'estimated' || !envelope.length || fps <= 0) return plan;
  const frame = 1000 / fps;
  let peak = 0;
  for (let i=0;i<envelope.length;i++) peak = Math.max(peak,envelope[i]);
  if (peak < .001) return plan;
  const active: number[] = [];
  for (let i=0;i<envelope.length && i*frame<plan.durationMs;i++) {
    if (envelope[i] > peak*.08) active.push(i);
  }
  if (active.length < envelope.length*.45 || active.length > envelope.length*.97) return plan;
  const map = (ms: number, end=false) => {
    const at = Math.min(active.length-.0001, Math.max(0, ms/plan.durationMs*active.length));
    const i = Math.max(0, end ? Math.ceil(at)-1 : Math.floor(at));
    return Math.min(plan.durationMs, Math.round((active[i]+at-i)*frame));
  };
  const retime = <T extends {startMs:number; endMs:number}>(item:T):T => {
    const startMs = Math.min(plan.durationMs-1,map(item.startMs));
    return {...item, startMs, endMs: Math.max(startMs+1,map(item.endMs,true))};
  };
  const scenes = plan.scenes.map((s,i) => ({
    ...s, startMs: i ? map(s.startMs) : 0,
    endMs: i+1 === plan.scenes.length ? plan.durationMs : map(plan.scenes[i+1].startMs)
  }));
  if (scenes.some(s=>s.endMs-s.startMs<300)) return plan;
  return {...plan, scenes:scenes.map(s=>({...s,focusMs:s.focusMs==null?undefined:map(s.focusMs),beats:s.beats?.map(b=>({...b,ms:map(b.ms)}))})), motionWords:plan.motionWords?.map(retime), words:plan.words?.map(retime), captions:plan.captions.map(retime)};
}
