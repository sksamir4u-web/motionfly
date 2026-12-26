// On-screen props use the narration clock, independent of translated subtitles.
const subjects = {
  rail:/^(train|railway|metro|ट्रेन|रेल|मेट्रो)$/iu,
  weather:/^(rain|monsoon|बारिश|वर्षा)$/iu,
  lens:/^(camera|photo|photography|कैमरा|फोटो)$/iu,
  coffee:/^(tea|coffee|chai|कॉफी|चाय)$/iu,
  clockwork:/^(clock|alarm|घड़ी|अलार्म)$/iu,
  letter:/^(email|inbox|mail|ईमेल|मेल)$/iu,
  target:/^(goals?|target|लक्ष्य|मंजिल)$/iu,
  sound:/^(podcast|microphone|mic|माइक|पॉडकास्ट)$/iu,
  home:/^(house|मकान)$/iu,
  plane:/^(airplane|flight|हवाईजहाज|फ्लाइट)$/iu,
  cart:/^(cart|shopping|शॉपिंग|कार्ट)$/iu,
  study:/^(graduation|degree|डिग्री)$/iu,
  security:/^(lock|password|security|पासवर्ड|सुरक्षा)$/iu,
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
  const path=(points:number[][],color:string,stroke=0)=>{
    c.beginPath();for(const [x,y] of points)c.lineTo(x,y);
    if(stroke){c.lineWidth=stroke;c.strokeStyle=color;c.stroke()}else{c.fillStyle=color;c.fill()}
  };
  const wave=Math.sin(t*4);
  if(k==='rail'){
    box(-182,86,364,8,4,ink);
    for(let i=0;i<11;i++)box(162-32*i-(t*130)%32,95,20,6,2,blue);
    c.translate(-100*(1-ease()),wave*2);
    box(-142,-88,284,158,34,ink);box(-134,-80,268,132,28,white);
    for(let i=0;i<4;i++)box(-118+i*61,-57,52,57,9,blue);
    box(-135,13,270,17,3,gold);for(const x of [-92,92])dot(x,64,22,ink);
  }else if(k==='weather'){
    for(let i=0;i<12;i++)box(-108+i*18,((t*160+i*58)%119)-3,6,22,3,blue);
    dot(-67,-31,48,soft);dot(0,-65,63,white);dot(66,-34,51,white);box(-95,-55,195,70,30,white);
  }else if(k==='lens'){
    box(-65,-100,130,55,14,ink);box(-142,-73,284,165,23,blue);
    dot(0,8,74,white);dot(0,8,62,ink);dot(0,8,35+6*wave,blue);dot(-17,-9,13,white);dot(107,-46,9,gold);
  }else if(k==='coffee'){
    dot(87,15,51,ink);dot(87,15,36,soft);box(-105,-31,195,130,48,white);box(-97,-28,179,25,14,'#743f23');
    for(let i=-1;i<=1;i++)for(let j=0;j<16;j++)dot(i*39+8*Math.sin(j*.4+t*5),-42-j*5,4,soft);
    box(-139,94,278,12,6,gold);
  }else if(k==='clockwork'||k==='target'){
    for(let i=0;i<5;i++)dot(0,0,118-21*i,i%2?white:k==='target'?blue:ink);
    if(k==='target'){c.translate(97*(1-ease()),-73*(1-ease()));path([[0,0],[125,-107]],gold,12);path([[0,0],[16,-48],[49,-8]],gold)}
    else{dot(0,0,93,white);path([[-47,-31],[0,0],[73*Math.sin(t),-73*Math.cos(t)]],ink,9);dot(0,0,11,gold)}
  }else if(k==='letter'){
    box(-145,-74,290,164,13,blue);box(-116,-65-60*ease(),232,124,9,white);
    for(let j=0;j<3;j++)box(-90,-50-60*ease()+j*23,160-j*24,9,4,soft);
    path([[-145,-71],[0,26],[145,-71],[145,89],[-145,89]],mint);
  }else if(k==='sound'){
    for(let i=-7;i<=7;i++){const h=12+41*Math.abs(Math.sin(i+t*6));box(i*23-6,-h,12,h*2,6,gold)}
    box(-50,-119,100,172,49,ink);box(-40,-109,80,152,40,white);
    for(let j=0;j<5;j++)box(-22,-85+j*22,44,8,4,blue);box(-8,46,16,54,5,ink);box(-60,94,120,13,4,ink);
  }else if(k==='home'){
    box(-113,-25,226,137,7,white);path([[-150,-20],[0,-126],[150,-20]],blue);
    box(-36,19,72,93,6,ink);box(-33,20,65*ease(),92,4,gold);
    for(const x of [-80,80])box(x-19,11,38,42,3,soft);
  }else if(k==='plane'){
    c.rotate(-.28);c.translate(124*(ease()-1),6*wave);
    path([[-160,-70],[-106,-18],[-35,-18],[-96,-122],[-51,-122],[54,-18],[127,-18],[169,0],[127,18],[54,18],[-51,122],[-96,122],[-35,18],[-106,18],[-160,70]],blue);
    box(-119,-10,243,20,10,white);
  }else if(k==='cart'){
    for(let j=0;j<3;j++)box(-76+j*60,-87-60*(1-ease(j*.12)),54,95,8,[gold,white,mint][j]);
    path([[-158,-100],[-112,-100],[-78,62],[116,62]],ink,12);
    path([[-107,-37],[139,-37],[111,43],[-86,43]],blue);for(const x of [-58,88])dot(x,89,21,ink);
  }else if(k==='study'){
    box(-89,-20,178,107,28,blue);path([[-179,-29],[0,-112],[179,-29],[0,54]],ink);
    path([[0,-29],[133,-7],[133+wave*12,73]],gold,7);dot(133+wave*12,73,14,gold);
  }else if(k==='security'){
    c.save();c.translate(0,42*(ease()-1));box(-66,-92,132,121,45,ink);box(-44,-71,88,114,30,soft);c.restore();
    box(-98,-23,196,136,20,gold);dot(0,28,21,ink);box(-9,30,18,48,5,ink);
  }else if(k==='growth'){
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
