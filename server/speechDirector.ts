import {characters,poses,type CharacterId,type Pose} from '../src/shared/actors.ts';
import type {ScenePlan, SceneItem, WordTimestamp, CaptionCue} from '../src/shared/sceneSchema.ts';
import {match, type Motif} from '../src/shared/motionCues.ts';

const normalize=(s:string)=>s.toLowerCase().normalize().replace(/[^\p{L}\p{M}\p{N}]/gu,'');
const tokens=(s:string)=>s.split(/\s+/u).filter(Boolean);

// Match the written script to the final, speed-adjusted speech. Preserve word
// boundaries exactly when ASR only changed punctuation, casing or spelling.
export function alignScript(script:string, words:WordTimestamp[]): WordTimestamp[] {
  const written=tokens(script);
  if (!words.length || !written.length || written.length>200 || written.some(w=>w.length>48)) return words;
  if (written.length===words.length) return words.map((w,i)=>({...w,word:written[i]}));
  const a=written.map(normalize), b=words.map(w=>normalize(w.word));
  const table=Array.from({length:a.length+1},()=>new Uint16Array(b.length+1));
  for(let i=a.length-1;i>=0;i--) for(let j=b.length-1;j>=0;j--)
    table[i][j]=a[i] && a[i]===b[j] ? table[i+1][j+1]+1 : Math.max(table[i+1][j],table[i][j+1]);
  // A change of script (e.g. Latin Hindi to Devanagari) defeats token matching.
  // Preserve real timings and the spoken text rather than inventing anchors.
  if(table[0][0]<Math.min(a.length,b.length)*.55) return words;
  const anchors:number[]=[];
  for(let i=0,j=0;i<a.length && j<b.length;){
    if(a[i] && a[i]===b[j]){anchors[i++]=j++;continue;}
    if(table[i+1][j]>=table[i][j+1]) i++; else j++;
  }
  const result:WordTimestamp[]=[];
  for(let i=0;i<a.length;){
    if(anchors[i]!=null){result.push({...words[anchors[i]],word:written[i]});i++;continue;}
    let k=i+1;
    while(k<a.length && anchors[k]==null) k++;
    const first=i===0?0:anchors[i-1]+1;
    const start=words[first]?.startMs??words.at(-1)!.endMs;
    const stop=k<a.length?words[anchors[k]].startMs:words.at(-1)!.endMs;
    if(stop-start<(k-i)*35) return words;
    for(let t=i;t<k;t++) result.push({word:written[t],
      startMs:Math.round(start+(stop-start)*(t-i)/(k-i)),
      endMs:Math.round(start+(stop-start)*(t+1-i)/(k-i))});
    i=k;
  }
  return result;
}

export function speechPhrases(words:WordTimestamp[],duration:number):CaptionCue[]{
  const cues:CaptionCue[]=[];
  let begin=0;
  for(let i=0;i<words.length;i++){
    const word=words[i],next=words[i+1];
    const text=words.slice(begin,i+1).map(w=>w.word).join(' ');
    const span=word.endMs-words[begin].startMs;
    const nextTopic=next && match(next.word);
    const change=nextTopic && !/^(learn|सीखो)$/iu.test(words[begin].word) && span>=680 && words.slice(begin,i+1).some(w=>match(w.word) && match(w.word)!==nextTopic);
    const startsUnit=next && /^(bina|without|no|बिना|ya|या|और|aur|and|phir|अब|ab|तो|to|apni|अपनी|your)$/iu.test(next.word) && span>=700;
    const properPair=text.length+1+(next?.word.length??0)<60 && next && /^[A-Z]{2,}$/.test(word.word)&&/^[A-Z]{2,}$/.test(next.word);
    const stop=!properPair && (startsUnit || change || !next || next.startMs-word.endMs>=340 || /[।.!?]$/u.test(word.word)
      || text.length+next.word.length>42 || (i-begin>=5 && !words[i+2]?.word.match(/[।.!?]$/u) && !/[।.!?]$/u.test(next.word))
      || (span>=850 && (/[,:;]$/u.test(word.word)|| /^(फिर|लेकिन|अब|और|then|but|ab|phir)$/iu.test(next.word)))
      || (span>=1900 && !/[।.!?]$/u.test(next.word)) || (span>=650 && /[.!?।]$/u.test(word.word)));
    if(!stop) continue;
    const startMs=words[begin].startMs;
    const endMs=Math.min(duration,next?.startMs??duration,Math.max(startMs+180,word.endMs));
    if(endMs>startMs) cues.push({text,startMs,endMs:Math.max(100,endMs)});
    else if(cues.length) cues.at(-1)!.text+=' '+text;
    begin=i+1;
  }
  return cues;
}

export type Direction = {
  pose?:Pose;
  character?:CharacterId;
  id:number;
  focus:string;
  illustration:Motif|'none';
  headline:string;
  product:boolean;
  visualQuery?:string;
  visualSource?:'iconify'|'pixabay'|'dicebear'|'builtin'|'none';
};
const priority = (m:Motif)=>['warning','clean','repair','shield','water','fire','car','delivery','battery','quality','compare','result','upload','download','edit','voice','script','camera','money','fitness','food','travel','house'].includes(m)?3:
  ['reel','tech','idea','goal','planet','book','speed'].includes(m)?1:2;

const STRICT_LITERAL_MOTIFS: Motif[] = ['money','clock','offer','chart','heart','goal','tech'];

function choose(words:WordTimestamp[],direction?:Direction){
  const line=words.map(w=>w.word).join(' ');
  const unsupported=/\b(free time|free hand|interest free|heart attack|heart disease|home loan|home work|home office|stock market|homework|free space)\b|दिल का दौरा|दिल की बीमारी|खाली समय|फ्री टाइम|होम लोन|घर बैठे/iu.test(line);

  if(direction?.illustration==='none' && !direction.product) return;
  const hits=words.flatMap((w,i)=>{
    const motif=match(w.word);
    if(!motif) return [];
    if(motif==='chart' && /loss|declin|down|fell|गिर|घटा|कम हुई/iu.test(line))return [];
    const context=words.slice(Math.max(0,i-1),i+2).map(w=>w.word).join(' ');
    if(unsupported && ['heart','house','offer'].includes(motif)) return [];
    if(motif==='offer' && /sugar|gluten|trial ends|stress|ब्याज|शुगर/iu.test(context)) return [];
    if(motif==='book' && /^(learn|सीखो)$/iu.test(w.word)) return [];
    if(motif==='tech' && /motionfly|motion fly|मोशनफ्लाई|मोशन फ्लाई/iu.test(line)) return [];
    const score=priority(motif)+(['action','health','banking'].includes(motif)?1:0)+(direction?.illustration===motif?3:0);
    return [{motif,word:w,score}];
  }).sort((a,b)=>b.score-a.score);
  if(hits.length) return hits[0];
  // Trust OpenAI's contextual cartoon illustration when no hardcoded regex matched,
  // while blocking unsafe metaphors and fake charts on negative lines.
  const anchor=words.find(w=>normalize(w.word)===normalize(direction?.focus||'')) ?? words[0];
  if(!unsupported && anchor && direction?.illustration && direction.illustration!=='none'){
    const motif=direction.illustration;
    if(motif==='chart' && /loss|declin|down|fell|गिर|घटा|कम हुई|नुकसान/iu.test(line)) return;
    if(unsupported && ['heart','house','offer'].includes(motif)) return;
    if(STRICT_LITERAL_MOTIFS.includes(motif) && !match(anchor.word)) return;
    return {motif,word:anchor,score:2};
  }
}

export function directSpeech(plan:ScenePlan,words:WordTimestamp[],directions:Direction[]=[]):ScenePlan {
  if(!words.length || !plan.captions.length) return plan;
  const duration=plan.durationMs;
  const shots=plan.captions.map((cue,i)=>{
    const spoken=words.filter(w=>w.startMs>=cue.startMs && w.startMs<cue.endMs);
    const direction=directions.find(d=>d.id===i);
    const hero=choose(spoken,direction);
    const text=cue.text.trim();
    const selected=direction?.headline?.trim();
    const hasNegation=/(?:बिना|नहीं|मत|नही|\b(?:no|not|never|without|bina|nahi)\b)/iu;
    const label=selected && selected.length<=42 && text.toLowerCase().includes(selected.toLowerCase())
      && (!hasNegation.test(text)||hasNegation.test(selected))
      && (!hero || !text.includes(hero.word.word) || selected.includes(hero.word.word)) ? selected : text;
    const safe=label.length<=72?label:tokens(label).reduce((s,w)=>s.length+w.length<71?s+' '+w:s,'').trim() || label.slice(0,72);
    const product=!!plan.showProductImage && (direction?.product || hero?.motif==='shop');
    const pose=direction?.pose && poses.includes(direction.pose)?direction.pose:undefined;
    const rawChar=direction?.character && characters.includes(direction.character)?direction.character:undefined;
    const visualQuery=direction?.visualQuery?.trim().slice(0,80)||undefined;
    const visualSource=direction?.visualSource;
    return {cue,hero,product,pose,character:rawChar,visualQuery,visualSource,headline:safe,index:i,weight:hero?.score??0};
  });
  // Build a domain-appropriate character pool so videos never randomly inject off-topic roles (e.g. chef in a rust video).
  const fullScript = plan.captions.map((c) => c.text).join(' ');
  const domainPool: CharacterId[] =
    /rust|jang|zang|clean|saaf|safai|spray|stain|daag|wash|polish|car|bike|auto|engine|repair|fix|theek|marammat|wrench|paint|coating|जंग|साफ|सफाई|गाड़ी|कार|बाइक|मरम्मत/iu.test(fullScript)
      ? ['technician', 'cleaner', 'shopper', 'host']
      : /food|recipe|cook|kitchen|khana|masala|restaurant|खाना|रसोई|रेसिपी/iu.test(fullScript)
      ? ['chef', 'shopper', 'creator', 'host']
      : /gym|workout|fitness|protein|muscle|run|exercise|जिम|फिटनेस|कसरत/iu.test(fullScript)
      ? ['athlete', 'creator', 'doctor', 'host']
      : /doctor|health|clinic|hospital|medicine|pain|skin|hair|sehat|डॉक्टर|सेहत|स्वास्थ्य/iu.test(fullScript)
      ? ['doctor', 'cleaner', 'shopper', 'host']
      : /study|exam|course|school|class|learn|student|maths|science|पढ़ाई|परीक्षा|स्कूल/iu.test(fullScript)
      ? ['student', 'creator', 'business', 'host']
      : /business|sales|profit|bank|money|loan|invest|upi|payment|revenue|growth|बिजनेस|बिक्री|पैसे|बैंक/iu.test(fullScript)
      ? ['business', 'shopper', 'creator', 'host']
      : ['creator', 'host', 'shopper', 'business'];

  let prevChar: CharacterId | undefined;
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i];
    const allowed = s.character && domainPool.includes(s.character) ? s.character : undefined;
    if (!allowed || allowed === prevChar) {
      let nextChar = domainPool[i % domainPool.length];
      if (nextChar === prevChar) {
        nextChar = domainPool[(domainPool.indexOf(nextChar) + 1) % domainPool.length];
      }
      s.character = nextChar;
    } else {
      s.character = allowed;
    }
    prevChar = s.character;
  }

  // Keep dynamic high-retention cuts across distinct spoken phrases (no boring long static holds).
  const chosen=[shots[0]];
  for(const shot of shots.slice(1)){
    const prev=chosen.at(-1)!;
    const gap=shot.cue.startMs-prev.cue.startMs;
    if(duration-shot.cue.startMs<350 || gap<550) continue;
    if(!shot.hero && !shot.visualQuery && gap<950 && !shot.product && !prev.hero) continue;
    chosen.push(shot);
  }
  while(chosen.length>20){
    let remove=1,score=Infinity;
    for(let i=1;i<chosen.length;i++){
      const s=chosen[i];
      const repeated=s.hero && (s.hero.motif===chosen[i-1].hero?.motif || s.hero.motif===chosen[i+1]?.hero?.motif);
      const cost=(chosen[i+1]?.cue.startMs??duration)-chosen[i-1].cue.startMs+450*s.weight+(s.product?1000:0)-(repeated?2800:0);
      if(cost<score){remove=i;score=cost;}
    }
    chosen.splice(remove,1);
  }
  const feature=chosen.find(s=>s.product) || chosen[0];
  const scenes=chosen.map((s,i):SceneItem=>{
    const startMs=i?s.cue.startMs:0;
    const endMs=chosen[i+1]?.cue.startMs??duration;
    const parts=shots.slice(s.index,chosen[i+1]?.index??shots.length);
    const primary=parts.find(p=>p.hero);
    const motif=primary?.hero?.motif;
    // Show product photo selectively on hero/CTA/product-mention beats (max 2 times) so motion scenes dominate!
    const productShots=chosen.filter(t=>t.product);
    const showProduct=!!plan.showProductImage && (
      (s.product && (productShots.indexOf(s)===0 || (productShots.indexOf(s)===1 && i>=chosen.indexOf(feature)+2))) ||
      (!productShots.length && (i===0 || i===chosen.length-1))
    );
    const closing=parts.length===1 && endMs-startMs<=1600 && !!plan.showBrandLogo && !showProduct && !motif && i===chosen.length-1 && chosen.length>1;
    const combined=s.headline;
    const headline=combined.length<=48?combined:primary?.headline||s.headline;
    const kind=closing?'closing':'kinetic';
    const emphasisWord=tokens(headline).filter(w=>w.length<=32).sort((a,b)=>b.length-a.length)[0];
    const beats=parts.map(p=>({
      ms:p.hero?.word.startMs??p.cue.startMs,
      illustration:p.hero?.motif,
      pose:p.pose,
      character:p.character,
      visualQuery:p.visualQuery,
      visualSource:p.visualSource,
      label:p.headline,
    }));
    return {startMs,endMs,headline,emphasisWord,beats,focusMs:primary?.hero?.word.startMs??words.find(w=>w.startMs>=startMs && w.startMs<endMs)?.startMs??startMs,kind,illustration:showProduct?undefined:motif,
      visual:'none',object3d:'none',particles:'none',cameraMove:i%2?'drift':'push_in',
      showProduct,showLogoHero:closing,transition:i%2?'slide':'fade',
      sfx:!motif && !showProduct && !closing?'none':motif==='warning'||motif==='fire'?'bass_impact':motif==='offer'||motif==='result'||motif==='quality'||closing?'chime':motif==='clock'?'tick':i%2?'click':'pop'};
  });
  return {...plan,motionWords:words,scenes,timingSource:'word'};
}
