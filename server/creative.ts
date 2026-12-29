export const briefFields={
  topic:['cinema','business','banking','education','product','motivation','technology','health','travel','food','general'],
  tone:['calm','energetic','serious','playful'],
  intent:['teach','sell','inspire','inform'],
  audience:['students','creators','professionals','shoppers','general']
} as const;
export type Brief={ [K in keyof typeof briefFields]:typeof briefFields[K][number] };
export function readBrief(value:unknown):Brief|undefined{
  if(!value||typeof value!=='object')return;
  for(const key of Object.keys(briefFields) as (keyof Brief)[]){
    if(!(briefFields[key] as readonly unknown[]).includes((value as Brief)[key]))return;
  }
  return value as Brief;
}

import {match} from '../src/shared/motionCues.ts';
import {ScenePlanSchema,type ScenePlan,type WordTimestamp} from '../src/shared/sceneSchema.ts';

export function estimatedSpeech(script:string,ms:number):WordTimestamp[]|undefined{
  const tokens=script.trim().split(/\s+/u);
  if(tokens.length>200 || tokens.some(w=>!w || w.length>48))return;
  const weights=tokens.map(w=>Math.sqrt(w.length)+(/[.!?।]$/u.test(w)?1.2:0));
  const total=weights.reduce((a,b)=>a+b,0);
  let offset=0;
  return tokens.map((word,i)=>{
    const startMs=Math.round(ms*offset/total);
    offset+=weights[i];
    return {word,startMs,endMs:Math.round(ms*offset/total)};
  });
}
const themes={
  cinema:['#0b1026','#5b42ca','#ffb475'],
  business:['#0b1628','#224fb4','#63edce'], banking:['#05252d','#006a68','#59ffcc'],
  education:['#161838','#643dde','#ffca54'],product:['#2c1028','#b12c57','#ffc695'],
  motivation:['#211328','#a83e22','#ffd765'],technology:['#10102f','#4733ba','#80efff'],
  health:['#092831','#086c77','#74ffd6'],travel:['#152343','#2d5db6','#ffd78f'],
  food:['#321822','#9c341d','#ffdc75'],general:['#171532','#6536cf','#cfef66']
};
const subjects:Record<string,Brief['topic']>={
  shop:'product',warning:'product',clean:'product',repair:'technology',shield:'product',water:'product',car:'product',delivery:'business',battery:'technology',quality:'product',compare:'product',result:'product',
  banking:'banking',money:'banking',chart:'business',dashboard:'business',education:'education',book:'education',tech:'technology',code:'technology',health:'health',fitness:'health',travel:'travel',route:'travel',climb:'motivation',goal:'motivation',food:'food'
};
function infer(script:string,product:boolean):Brief{
  const votes=script.split(/\s+/).map(w=>subjects[match(w)??'']).filter(Boolean);
  const topic=product?'product':votes.sort((a,b)=>votes.filter(x=>x===b).length-votes.filter(x=>x===a).length)[0]||'general';
  return {topic,tone:topic==='health'?'calm':topic==='banking'?'serious':'energetic',
    intent:product?'sell':topic==='education'?'teach':topic==='motivation'?'inspire':'inform',
    audience:product?'shoppers':topic==='education'?'students':topic==='business'?'professionals':'general'};
}

// Validate each phrase independently. An unsupported direction must not replace
// the source caption or move an illustration to an adjacent phrase.
export function finishDirection(plan:ScenePlan,script:string,brief?:Brief,measured=true,brand?:string,seed=Math.floor(Math.random()*65536)):ScenePlan{
  const profile={...(brief??infer(script,!!plan.showProductImage))};
  if(plan.showProductImage && (profile.intent==='sell'||/perfume|beauty|fragrance|luxury|परफ्यूम|परफ़्यूम|खुशबू|खुशबुएँ|खुशबुएं|ख़ुशबू/iu.test(script)))profile.topic='product';
  else if(/\b(anime|cinema|movies?|tv series|film|web series|trailer|episodes?)\b|एनीमे|एनिमे|एनिमी|फिल्म|फ़िल्म|मूवी|सिनेमा|एपिसोड/iu.test(script))profile.topic='cinema';
  const [bg,accent,highlight]=themes[profile.topic];
  const light=plan.style!=='bold';
  const palette={bg:light?'#faf8f4':bg,bgAccent:light?'#ebeaf6':bg,surface:light?'#ffffff':bg,
    ink:light?'#101426':'#ffffff',muted:light?'#454565':'#e1defa',accent,
    accentSecondary:brand && /^#[a-f0-9]{6}$/i.test(brand)?brand:highlight};
  const scenes=plan.scenes.map((s,i)=>{
    const beats=s.beats?.map(b=>{
      const cue=plan.captions.find(c=>c.startMs<=b.ms&&b.ms<c.endMs);
      if(!cue)return;
      const source=plan.motionWords?.filter(w=>w.startMs>=cue.startMs&&w.startMs<cue.endMs)??[];
      const anchor=source.find(w=>w.startMs===b.ms);
      const line=source.map(w=>w.word).join(' ');
      const literal=anchor && match(anchor.word);
      const unsafe=/free time|free hand|sugar.free|home loan|बिना ब्याज|खाली समय|फ्री टाइम|घर बैठे|होम लोन/iu.test(line);
      const decline=/loss|declin|fell|dropped|गिर|घट|नुकसान/iu.test(line);
      let illustration=b.illustration;
      const alwaysAllowedSerious=illustration && ['warning','clean','repair','shield','water','fire','car','delivery','battery','quality','compare','result'].includes(illustration);
      if(!anchor||unsafe||(!literal && !alwaysAllowedSerious && (profile.tone==='serious'||profile.topic==='health')) ||
         (illustration==='chart'&&decline))illustration=undefined;
      if(literal&&illustration&&literal!==illustration && !alwaysAllowedSerious)illustration=literal;
      const label=b.label.trim();
      const protect=/\d|नहीं|बिना|नही|मत|\b(no|not|never|without)\b/iu.test(cue.text);
      const pose=illustration==='warning' && b.pose==='celebrate'?'warn' as const:
        profile.tone==='serious' && b.pose==='celebrate'?'explain' as const:b.pose;
      return {
        ...b,
        pose,
        character:b.character,
        illustration,
        visualQuery:b.visualQuery,
        visualSource:b.visualSource,
        mediaUrl:b.mediaUrl,
        mediaKind:b.mediaKind,
        mediaCredit:b.mediaCredit,
        label:(!protect&&label&&cue.text.includes(label))?label:cue.text,
      };
    }).filter(b=>b!==undefined);
    const first=beats?.[0];
    return {...s,beats,illustration:s.showProduct?undefined:first?.illustration,
      headline:first?.label && first.label.length<=72?first.label:s.headline};
  });
  return ScenePlanSchema.parse({...plan,creative:{...profile,seed},palette,scenes,
    typography:profile.audience==='professionals'?'mono_data':profile.intent==='inspire'?'editorial':'bold_sans',
    musicMood:profile.tone==='calm'||profile.tone==='serious'?'focus':profile.tone==='playful'?'upbeat':'warm',
    timingSource:measured?'word':'estimated'});
}
