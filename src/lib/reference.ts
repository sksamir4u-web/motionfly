import type {Direction} from '../shared/sceneSchema.ts';
export function interpret(text:string,r:Direction){
  const next={...r};
  if(/slow|smooth|calm|धीम|शांत/i.test(text))next.pace='slow';
  else if(/fast|energetic|तेज|तेज़/i.test(text))next.pace='fast';
  if(/dark|black|डार्क|काला/i.test(text))next.bg='#111933';
  else if(/light|white|सफेद|लाइट/i.test(text))next.bg='#fff6e8';
  const color=text.match(/#[0-9a-f]{6}/i)?.[0];
  if(color)next.accent=color;
  else if(/gold|सुनहर/i.test(text))next.accent='#ffbd37';
  else if(/blue|नीला/i.test(text))next.accent='#3765ee';
  else if(/red|लाल/i.test(text))next.accent='#ea3657';
  const e=['zoom|ज़ूम','lift|ऊपर','slide|स्लाइड','bounce|उछाल','flip','drop','tilt','iris','focus','curtain','diagonal','fold'].findIndex(v=>new RegExp(v,'i').test(text));
  if(e>=0)next.entry=e;
  const s=['orbit','grid','spotlight','confetti','scan','ripple','speed lines','window','sparkle','steps'].findIndex(v=>new RegExp(v,'i').test(text));
  if(s>=0)next.stage=s;
  const objects=[['train|रेल|ट्रेन','rail'],['rain|बारिश','weather'],['coffee|tea|चाय','coffee'],['mobile|phone|मोबाइल','phone'],['invoice|बिल','ledger'],['किताब|book','pages'],['payment|पेमेंट','payment'],['camera|कैमरा','lens'],['exercise|कसरत','workout']] as const;
  if(!/\b(no|without)\b|नहीं/.test(text)){
    for(const [pattern,kind] of objects){
      const found=text.match(new RegExp('(?:^|\\s)('+pattern+')(?=\\s|$|[.,।])','iu'));
      if(found){next.object=kind;next.keyword=found[1].toLowerCase();break}
    }
  }
  return next;
}
function event(el:HTMLVideoElement,name:string){
  return new Promise<void>((resolve,reject)=>{
    const done=()=>{clearTimeout(timer);el.removeEventListener(name,ok);el.removeEventListener('error',fail)};
    const ok=()=>{done();resolve()},fail=()=>{done();reject(Error('Video could not be decoded. Try MP4.'))};
    const timer=setTimeout(fail,10000);
    el.addEventListener(name,ok);el.addEventListener('error',fail);
  });
}
export async function analyse(file:File){
  const url=URL.createObjectURL(file);
  const v=document.createElement('video'),img=new Image(),video=file.type.startsWith('video/');
  try{
    if(video){v.muted=true;v.preload='auto';const ready=event(v,'loadeddata');v.src=url;await ready}
    else {img.src=url;await img.decode()}
    const src=video?v:img;
    const c=document.createElement('canvas');c.width=18;c.height=32;
    const g=c.getContext('2d',{willReadFrequently:true})!;
    let delta=0,prev:Uint8ClampedArray|undefined,bright=-1,accent='#5345ed',bg='#ffffff',art='';
    const hex=(x:number[])=>'#'+x.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');
    const n=video&&Number.isFinite(v.duration)&&v.duration>0?16:1;
    for(let i=0;i<n;i++){
      if(n>1){const ready=event(v,'seeked');v.currentTime=(i+.5)/n*v.duration;await ready}
      g.clearRect(0,0,18,32);g.drawImage(src,0,0,18,32);
      const frame=g.getImageData(0,0,18,32).data;
      const avg=[0,0,0];let count=0;
      for(let j=0;j<frame.length;j+=4){
        if(frame[j+3]<128)continue;
        const rgb=[frame[j],frame[j+1],frame[j+2]];
        const sat=Math.max(...rgb)-Math.min(...rgb);
        if(sat>bright){bright=sat;accent=hex(rgb)}
        count++;for(let k=0;k<3;k++){avg[k]+=rgb[k];if(prev)delta+=Math.abs(prev[j+k]-rgb[k])}
      }
      if(i===Math.floor(n/2)){
        if(count>300)bg=hex(avg.map(x=>x/count));
        const w=video?v.videoWidth:img.naturalWidth,h=video?v.videoHeight:img.naturalHeight;
        const thumb=document.createElement('canvas');
        for(const size of [384,256,160,96]){
          thumb.width=Math.max(1,Math.round(w*size/Math.max(w,h)));thumb.height=Math.max(1,Math.round(h*size/Math.max(w,h)));
          thumb.getContext('2d')!.drawImage(src,0,0,thumb.width,thumb.height);
          art=thumb.toDataURL('image/webp',.8);
          if(art.length<=12000)break;
        }
      }
      prev=frame;
    }
    const rate=delta/(1728*Math.max(1,n-1));
    const pace:Direction['pace']=n===1?'auto':rate>48?'fast':rate<16?'slow':'medium';
    return {bg,accent,pace,art:art.startsWith('data:image/webp;')&&art.length<=12000?art:undefined};
  }finally{URL.revokeObjectURL(url);v.removeAttribute('src');v.load()}
}
