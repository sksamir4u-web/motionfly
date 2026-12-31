export type TimedWord={word:string;startMs:number;endMs:number};
// Whisper can return zero-length punctuation or overlapping boundaries.
export function speechWords(input:Array<{word?:string;start?:number;end?:number}>|undefined,duration:number){
  const out:TimedWord[]=[];
  if(!Array.isArray(input)||!Number.isFinite(duration)||duration<=0)return out;
  for(const item of input){
    const word=item.word?.trim();
    if(!word||!Number.isFinite(item.start)||!Number.isFinite(item.end))continue;
    const startMs=Math.max(0,Math.round(item.start!*1000),out.at(-1)?.endMs??0);
    const endMs=Math.min(duration,Math.round(item.end!*1000));
    if(endMs>startMs)out.push({word:word.slice(0,48),startMs,endMs});
  }
  return out;
}
