import {APP_CONFIG,type CaptionCue,type WordTimestamp} from '../src/shared/sceneSchema.ts';

// Do not truncate a long transcript to the first 200 words. Use the whole
// transcript with phrase timing when word-level data cannot fit a plan.
export function usableWords(words:WordTimestamp[] | undefined, duration:number) {
  if(!words?.length || words.length>200) return undefined;
  const end=Math.min(duration,APP_CONFIG.maxDurationMs);
  const result: WordTimestamp[]=[];
  for(const w of words){
    if(!Number.isFinite(w.startMs)||!Number.isFinite(w.endMs)||!w.word.trim()||
       w.startMs>=end || w.startMs<0 || w.startMs<(result.at(-1)?.startMs??0)) return undefined;
    result.push({...w,endMs:Math.min(end,Math.max(w.startMs+1,w.endMs))});
  }
  return result;
}

export function fitCaptions(cues:CaptionCue[], duration:number) {
  const result=cues.map(c=>({...c,endMs:Math.min(duration,Math.max(100,c.endMs))}));
  while(result.length>40){
    let best=-1, smallest=121;
    for(let i=1;i<result.length;i++){
      const len=result[i-1].text.length+1+result[i].text.length;
      if(len<smallest){best=i;smallest=len;}
    }
    if(best<0) break;
    const right=result.splice(best,1)[0];
    const left=result[best-1];
    left.text+=' '+right.text;
    left.endMs=right.endMs;
  }
  return result;
}
