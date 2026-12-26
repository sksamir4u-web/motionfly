// On-screen props use the narration clock, independent of translated subtitles.
const subjects = {
  ledger:/^(?:bills?|billing|invoices?|receipts?|expenses?|kharch|hisab|hisaab|gst|बिल|बिलिंग|इनवॉइस|इनवॉइसिंग|खर्च|खर्चे|खर्चों|हिसाब|रसीद|जीएसटी)$/iu,
  payment:/^(?:payments?|upi|qr|pay|पेमेंट|यूपीआई|भुगतान|क्यूआर)$/iu,
  share:/^(?:whatsapp|pdf|share|sharing|send|शेयर|व्हाट्सएप|व्हाट्सऐप|पीडीएफ|भेजें|भेजो)$/iu,
  phone:/^(?:apps?|mobile|smartphones?|phone|मोबाइल|फोन|फ़ोन|ऐप|एप)$/iu,
  growth:/^(?:plants?|seeds?|gardening|seedlings?|leaves|बीज|पौधा|पौधे|पत्ते|बागवानी)$/iu,
  pages:/^(?:books?|notebook|reading|किताब|किताबें|पढ़ाई|पुस्तक)$/iu,
  workout:/^(?:workouts?|gym|exercise|कसरत|व्यायाम|जिम)$/iu,
};
type Subject=keyof typeof subjects;
const kinds=Object.keys(subjects) as Subject[];
export function propAt(words:readonly {word:string,startMs:number}[],now:number){
  let result:{kind:Subject,ms:number,word:string}|undefined;
  for(const w of words){
    if(w.startMs>now)break;
    const word=w.word.normalize().replace(/[^\p{L}\p{M}\p{N}]/gu,'');
    const kind=kinds.find(k=>subjects[k].test(word));
    if(kind && result?.kind!==kind && (!result || kind!=='phone'))result={kind,ms:w.startMs,word};
  }
  return result;
}
export function paintProp(c:CanvasRenderingContext2D,prop:NonNullable<ReturnType<typeof propAt>>,now:number,side:number){
  const t=(now-prop.ms)/1000,k=prop.kind;
  const ease=(delay=0)=>1-Math.pow(1-Math.min(1,Math.max(0,(t-delay)*3.4)),4);
  const ink='#132344',blue='#5146df',mint='#008273',white='#ffffff',soft='#e3eafd',gold='#ffbc46';
  const box=(x:number,y:number,w:number,h:number,r:number,color:string)=>{
    c.fillStyle=color;c.beginPath();c.roundRect(x,y,w,h,r);c.fill();
  };
  const dot=(x:number,y:number,r:number,color:string)=>box(x-r,y-r,r*2,r*2,r,color);
  const text=(s:string,x:number,y:number,w:number,color:string)=>{
    c.fillStyle=color;c.font='bold 21px "Noto Sans Devanagari", sans-serif';c.textAlign='center';c.textBaseline='middle';c.fillText(s,x,y,w);
  };
  c.save();c.translate(side*48*(1-ease()),5*Math.sin(t*3));c.rotate(side*.12*(1-ease()));
  c.shadowColor='#09152e40';c.shadowBlur=14;c.shadowOffsetY=7;
  if(k==='growth'){
    box(-122,99,244,9,4,ink);c.shadowBlur=c.shadowOffsetY=0;
    const h=55+104*ease(.08);
    box(-5,68-h,10,h,5,mint);
    for(let i=0;i<5;i++){
      const d=i%2?1:-1;c.save();c.translate(0,60-h*(i+1)/5);c.rotate(d*(.86+.1*Math.sin(3*t+i)));
      const p=ease(.08*i);c.scale(p,p);box(-21,-74,42,78,20,i%2?mint:'#81d679');box(-2,-54,4,53,2,white);c.restore();
    }
    box(-68,32,136,70,18,'#df6241');box(-78,24,156,22,8,'#ff9260');
  }else if(k==='workout'){
    c.translate(0,32*Math.cos(5*t));c.rotate(.15*Math.sin(t*5));
    box(-163,-12,326,24,10,ink);c.shadowBlur=c.shadowOffsetY=0;
    for(const d of [-1,1]){
      box(d*99-21,-74,42,148,13,blue);box(d*137-14,-52,28,104,9,gold);
      box(d*99-13,-59,7,83,3,soft);
    }
  }else if(k==='pages'){
    box(-172,-100,344,210,14,ink);c.shadowBlur=c.shadowOffsetY=0;
    for(const d of [-1,1]){
      c.save();c.scale(d,1);box(1,-107,159,205,10,white);
      box(18,-82,79,13,6,blue);
      for(let i=0;i<6;i++)box(18,-43+i*20,116-(i%3)*12,6,3,soft);c.restore();
    }
    c.scale(Math.cos(3.6*t),1);box(0,-105,153,202,9,'#d1dcf9');
    for(let i=0;i<6;i++)box(17,-43+i*20,109,6,3,white);
  }else{
    const sheet=k==='ledger',w=sheet?112:78;
    box(-w,-134,w*2,268,sheet?13:24,ink);c.shadowBlur=c.shadowOffsetY=0;
    box(-w+6,-128,w*2-12,256,sheet?9:19,white);
    if(!sheet)box(-24,-123,48,7,4,ink);
    box(15-w,-105,w*2-30,38,9,k==='payment'?mint:blue);text(prop.word,0,-84,w*2-39,white);
    for(let i=0;i<3;i++){
      const p=ease(.065*i),y=-52+i*39;c.save();c.globalAlpha*=p;c.translate((1-p)*26,0);
      box(16-w,y,2*w-32,32,8,soft);dot(32-w,y+16,7,[mint,blue,gold][i]);
      box(46-w,y+10,w-17,5,2,ink);box(46-w,y+20,w-38,4,2,'#93a6cf');
      box(w-42,y+10,16,11,4,mint);c.restore();
    }
    box(17-w,81,w*2-34,31,10,mint);
    if(k==='share'){
      c.translate(96*ease(.12),69-112*ease(.12));c.rotate(.18);
      c.fillStyle=blue;c.beginPath();c.moveTo(-53,-4);c.lineTo(45,-42);c.lineTo(18,48);c.lineTo(-5,14);c.fill();
      c.strokeStyle=white;c.lineWidth=4;c.beginPath();c.moveTo(-5,14);c.lineTo(24,-22);c.stroke();
    }else{
      const x=side*(w+10),y=sheet?53:95;
      c.translate(x,y+35*(1-ease(.1)));dot(0,0,37,white);dot(0,0,32,sheet?gold:blue);
      if(sheet){
        c.rotate(-.5);box(-6,-25,12,44,3,ink);box(-6,-19,12,6,1,white);dot(0,21,4,ink);
      }else{
        const pulse=(t*1.4)%1;c.strokeStyle=white;c.lineWidth=3;
        c.beginPath();c.arc(0,0,10+20*pulse,0,Math.PI*2);c.stroke();dot(0,0,7,white);
      }
    }
  }
  c.restore();
}
