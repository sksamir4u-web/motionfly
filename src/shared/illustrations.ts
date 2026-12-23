import type { Motif } from './motionCues.ts';

// Local coordinates: 400 x 272, centred on the subject. No asset requests during playback.
export function illustrate(c: CanvasRenderingContext2D, motif: Motif, elapsed: number, energy: number, accent: string, variation = 0, keyword = '') {
  const ink = '#110e30', paper = '#fffaff', violet = '#6344ff', yellow = '#ffcf5a', pink = '#ff5282';
  const t = elapsed / 1000;
  const enter = 1 - Math.pow(1 - Math.min(1, elapsed / 290), 4);
  const { sin, cos, PI } = Math;
  function box(x:number,y:number,w:number,h:number,r:number,color:string|CanvasGradient) {
    c.beginPath(); c.roundRect(x,y,w,h,r); c.fillStyle=color; c.fill();
  }
  function dot(x:number,y:number,r:number,color:string) {
    c.beginPath(); c.arc(x,y,r,0,2*PI); c.fillStyle=color; c.fill();
  }
  function line(x:number,y:number,x1:number,y1:number,color:string,w=5) {
    c.beginPath(); c.moveTo(x,y); c.lineTo(x1,y1); c.lineWidth=w; c.strokeStyle=color; c.stroke();
  }
  // Animated composition in a real editing viewport. Travel is the only
  // subject that should introduce scenery.
  function viewport(w:number,h:number) {
    c.save();
    box(-w/2-4,-h/2-4,w+8,h+8,16,paper);
    const g=c.createLinearGradient(-w/2,-h/2,w/2,h/2);
    g.addColorStop(0,ink);g.addColorStop(.55,violet);g.addColorStop(1,pink);
    box(-w/2,-h/2,w,h,12,g);c.clip();
    const r=Math.min(w,h);
    for(let i=0;i<7;i++){
      c.save();c.translate(.28*w*cos(t*2+i*.18),.25*h*sin(t*2+i*.27));
      c.rotate(t+i*.24);c.strokeStyle=i===6?yellow:paper;c.lineWidth=r*.032;
      c.globalAlpha=.15+i*.12;c.beginPath();c.ellipse(0,0,r*.5,r*.24,0,0,PI*2);c.stroke();c.restore();
    }
    dot(0,0,r*.19,paper);
    c.beginPath();c.moveTo(-r*.05,-r*.09);c.lineTo(r*.09,0);c.lineTo(-r*.05,r*.09);c.fillStyle=ink;c.fill();
    line(-w*.39,h*.39,w*.39,h*.39,ink,4);
    line(-w*.39,h*.39,w*(.39-.78*Math.exp(-t*2)),h*.39,yellow,4);
    c.restore();
  }
  function landscape(w:number,h:number) {
    c.save();
    box(-w/2-5,-h/2-5,w+10,h+10,17,paper);
    c.beginPath(); c.roundRect(-w/2,-h/2,w,h,12); c.clip();
    const sky = c.createLinearGradient(0,-h/2,0,h*.18);
    sky.addColorStop(0,'#3825b8'); sky.addColorStop(.64,'#ff6287'); sky.addColorStop(1,'#ffb858');
    c.fillStyle=sky; c.fillRect(-w/2,-h/2,w,h);
    dot(.19*w*cos(t),-.17*h,Math.min(w,h)*.19,yellow);
    [pink,'#7e37bc','#392282',ink].forEach((color,j)=>{
      c.beginPath(); c.moveTo(-w/2,h/2);
      for(let i=0;i<=80;i++) {
        const a=i/80*6+t*(.25+j*.26);
        c.lineTo((i/80-.5)*w,h*(.013+j*.106+.087*sin(a+j*2)+.031*cos(4*a)+.009*sin(a*15)));
      }
      c.lineTo(w/2,h/2); c.fillStyle=color; c.fill();
    });
    c.translate(w*.22*sin(t*1.5)-w*.11,-h*.23+sin(3*t)*6);
    c.rotate(.19*sin(3*t));
    line(-17,0,0,19,ink,1); line(17,0,0,19,ink,1); dot(0,19,3,ink);
    c.beginPath(); c.moveTo(-18,0); c.bezierCurveTo(-14,-23,14,-23,18,0);
    c.quadraticCurveTo(0,-11,-18,0); c.fillStyle='#ceff50'; c.fill();
    c.restore();
  }
  c.save();
  c.lineCap='round'; c.lineJoin='round';
  c.translate(0, (1-enter)*18 + 3*sin(3*t));
  const scale=.83+.17*enter+.018*energy;
  c.scale(scale,scale);
  for(let i=0;i<14;i++) {
    const a=i*PI/7;
    const r=1+.06*sin(i+3*t);
    const x=172*cos(a)*r,y=119*sin(a)*r;
    dot(x,y,2+i%3,accent);
  }
  switch(motif) {
    case 'travel':
      c.rotate(-.05*cos(t)); landscape(304,201);
      break;
    case 'money':
      for (let j=-1; j<=1; j++) {
        const count = j===0 ? 8 : 4+j;
        for(let i=0;i<count;i++){
          const y=76-i*17-(1-enter)*(125+i*4);
          box(j*95-42,y,84,22,10,'#f09823');
          box(j*95-42,y,84,14,9,yellow);
          line(j*95-31,y+6,j*95+5,y+6,paper,2);
        }
      }
      dot(0,-57,54,yellow); dot(0,-57,43,'#ec7923');
      c.fillStyle=paper; c.font='bold 57px Arial, sans-serif'; c.textAlign='center';
      c.textBaseline='middle'; c.fillText('₹',0,-55);
      break;
    case 'shop':
      c.rotate(.07*sin(4*t));
      c.beginPath(); c.arc(0,-35,54,PI,2*PI); c.lineWidth=13; c.strokeStyle=paper; c.stroke();
      box(-104,-46,208,144,14,violet);
      for (const x of [-54,54]) dot(x,-27,7,ink);
      c.translate(38*enter,0); c.rotate(.22);
      box(-14,-46,87,95,10,yellow); dot(28,-32,6,ink);
      line(10,22,46,-8,ink,6); dot(13,-7,5,ink); dot(44,21,5,ink);
      break;
    case 'fitness':
      c.translate(0,28*cos(t*5)); c.rotate(.15*sin(t*5));
      box(-151,-9,302,18,8,paper);
      for(const sign of [-1,1]){
        box(sign*91-19,-68,38,136,13,violet);
        box(sign*124-11,-48,22,96,8,accent);
      }
      break;
    case 'food':
      for(let i=-1;i<2;i++){
        c.beginPath(); c.moveTo(i*43,-21);
        const sway=15*sin(4*t+i);
        c.bezierCurveTo(i*43+sway,-46,i*43-sway,-69,i*43,-87-7*sin(t*3+i));
        c.strokeStyle=paper; c.lineWidth=6; c.stroke();
      }
      box(-54,74,108,17,8,violet);
      c.beginPath(); c.ellipse(0,0,123,85,0,0,PI); c.fillStyle=pink; c.fill();
      box(-135,-6,270,18,9,yellow); line(-88,32,-65,54,paper,7);
      break;
    case 'planet':
      dot(0,0,102,violet);
      c.save(); c.beginPath(); c.arc(0,0,101,0,PI*2); c.clip();
      for(let i=-3;i<4;i++){
        const x=sin(t*.63+PI*i/7);
        c.beginPath(); c.ellipse(0,0,Math.max(1,100*Math.abs(x)),101,0,x>0?-PI/2:PI/2,x>0?PI/2:1.5*PI);
        c.lineWidth=2; c.strokeStyle='#aaacff'; c.stroke();
        line(-104,i*29,104,i*29,'#aaacff',2);
      }
      c.restore(); c.rotate(-.32); c.beginPath(); c.ellipse(0,0,152,42,0,-.46,PI+.46);
      c.strokeStyle=paper; c.lineWidth=5; c.stroke(); dot(152*cos(t*3),42*sin(t*3),11,yellow);
      break;
    case 'tech':
      for(let j=-2;j<=2;j++) for (const side of [-1,1]){
        line(j*29,side*76,j*29,side*108,accent,5);
        line(side*76,j*29,side*125,j*29,accent,5);
        dot(side*(81+44*((t+j+3)%1)),j*29,5,yellow);
      }
      box(-85,-85,170,170,24,violet); box(-72,-72,144,144,18,ink);
      for(let i=0;i<9;i++) dot(i%3*42-42,Math.floor(i/3)*42-42,10+4*sin(5*t+i),i===4?yellow:paper);
      break;
    case 'idea':
      for(let j=0;j<9;j++){
        const a=PI*(.85+j*.16), r=104+sin(t*7+j)*6;
        line(84*cos(a),84*sin(a)-13,r*cos(a),r*sin(a)-13,yellow,6);
      }
      dot(0,-13,68,yellow); box(-31,12,62,61,12,yellow);
      line(-15,-15,0,36,ink); line(15,-15,0,36,ink);
      for(let j=0;j<3;j++) box(-30+j*4,62+14*j,60-j*8,10,5,paper);
      break;
    case 'goal':
      for(let j=0;j<5;j++) dot(-20,6,105-22*j,j%2?paper:pink);
      c.translate(95*(1-enter),-56*(1-enter));
      line(-20,6,105,-83,ink,9); line(105,-83,132,-83,yellow,10); line(105,-83,110,-107,yellow,10);
      break;
    case 'house':
      box(-95,-18,190,118,8,paper); box(-24,21,48,79,4,violet);
      line(-124,0,0,-99,pink,20); line(0,-99,124,0,pink,20);
      for(const x of [-64,64])box(x-17,20,34,38,3,enter>.8?yellow:ink);
      break;
    case 'speed': {
      dot(0,0,109,ink);
      for(let i=0;i<=32;i++) {
        const a=PI*(.76+1.48*i/32);
        line(84*cos(a),84*sin(a),96*cos(a),96*sin(a),i<24?accent:pink,5);
      }
      const angle=PI*(.76+1.28*enter+.05*sin(t*8));
      line(0,0,78*cos(angle),78*sin(angle),yellow,8); dot(0,0,12,paper);
      break;
    }
    case 'reel':
      if (variation === 1) {
        for (let i = -1; i <= 1; i++) {
          c.save(); c.translate(102*i, 13*sin(3*t+i)); c.rotate(.12*i);
          box(-48,-86,96,172,9,ink);
          for (let j=-2; j<=2; j++) for(const side of [-1,1]) box(14*j-4,side*75-4,8,8,2,paper);
          viewport(78,118); c.restore();
        }
        break;
      }
      if (variation === 2) {
        viewport(288,188); dot(0,0,36+energy*4,ink);
        c.beginPath(); c.moveTo(-9,-15); c.lineTo(17,0); c.lineTo(-9,15); c.fillStyle=paper; c.fill();
        line(-116,71,116,71,paper,4); line(-116,71,-116+232*(1-Math.exp(-t)),71,pink,5);
        break;
      }
      for(const j of [-1,1,0]) {
        c.save(); c.translate(j*(72+23*enter),Math.abs(j)*6); c.rotate(j*(.16+.055*sin(t*2)));
        viewport(126,199); c.restore();
      }
      break;
    case 'resolution':
      box(-151,-90,302,180,20,ink);
      c.fillStyle=paper;c.font='900 84px sans-serif';c.textAlign='center';c.textBaseline='middle';
      c.fillText(/4k/i.test(keyword)?'4K':/1080/.test(keyword)?'1080p':'HD',0,0,260);
      for (const x of [-1,1]) for (const y of [-1,1]) {
        line(x*171,y*109,x*138,y*109,accent,6);
        line(x*171,y*109,x*171,y*76,accent,6);
      }
      break;
    case 'devices':
      c.save(); c.translate(18,-14); viewport(273,161); c.restore();
      line(18,74,18,98,paper,11); line(-33,99,69,99,paper,8);
      c.save(); c.translate(-113,37); viewport(76,135); c.restore();
      break;
    case 'edit':
      if(/caption|कैप्शन/i.test(keyword)){
        viewport(300,196);
        box(-118,39,236,42,9,ink);
        for(let i=0;i<4;i++)box(-107+55*i,54,47,12,5,i===Math.floor(t*6)%4?yellow:paper);
        break;
      }
      c.save(); c.translate(0,-48); viewport(208,104); c.restore();
      box(-152,21,304,91,13,ink);
      [violet,pink,yellow].forEach((color,j)=>{
        for(let i=0;i<4;i++) box(-142+71*i+3*sin(t*3+j),31+j*25,65,19,4,color);
      });
      line(-122*cos(t*3),15,-122*cos(t*3),115,paper,4);
      break;
    case 'camera':
      box(-63,-97,126,46,15,paper); box(-136,-76,272,165,26,paper);
      box(-132,-49,264,116,16,ink); dot(102,-59,7,pink);
      dot(0,7,73,violet); dot(0,7,58,ink);
      for(let j=0;j<6;j++) {
        const a=j*PI/3+t;
        line(47*cos(a),7+47*sin(a),32*cos(a+1),7+32*sin(a+1),'#978cff',6);
      }
      dot(-10,-6,8+energy*4,paper);
      break;
    case 'voice':
      for(let i=-15;i<=15;i++) {
        if(Math.abs(i)<6) continue;
        const h=5+(18+energy*62)*(.55+.45*cos(i*2.4+t*11));
        line(i*11,-h,i*11,h,accent,6);
      }
      box(-36,-93,72,121,35,paper);
      for(let i=0;i<4;i++) line(-16,-66+i*16,16,-66+i*16,violet,5);
      c.beginPath(); c.arc(0,0,50,0,PI); c.strokeStyle=accent; c.lineWidth=8; c.stroke();
      line(0,50,0,88,accent,8); line(-28,89,28,89,accent,9);
      break;
    case 'upload': case 'download': {
      const dir=motif==='upload'?-1:1;
      box(-130,4,260,99,24,paper); box(-117,16,234,74,16,ink);
      box(-101,60,202*enter,12,6,accent);
      const y= -32+dir*(30+9*sin(t*6));
      line(0,y-68*dir,0,y,accent,16);
      for(const j of [-1,1]) line(j*34,y-dir*34,0,y,accent,16);
      break;
    }
    case 'script': case 'book':
      for(const j of (motif==='book'?[-1,1]:[0])) {
        c.save(); c.translate(j*77,0); c.rotate(j*.065-.04*cos(t));
        box(-74,-101,148,202,13,paper); box(-56,-79,74,13,6,violet);
        for(let i=0;i<6;i++) {
          const w=Math.min(1,Math.max(0,t*7-i))*(i%3===2?72:111);
          if(w>0) box(-56,-47+i*22,w,8,4,ink);
        }
        c.restore();
      }
      if(motif==='script') {
        const y=-46+Math.min(5,Math.floor(t*7))*22;
        line(63,y,110,y-59,yellow,17); dot(60,y+4,5,ink);
      }
      break;
    case 'clock':
      dot(0,0,111,violet); dot(0,0,103,ink);
      for(let i=0;i<12;i++) line(83*cos(i*PI/6),83*sin(i*PI/6),93*cos(i*PI/6),93*sin(i*PI/6),paper,4);
      line(0,0,-42,-29,paper,9); line(0,0,71*sin(t*3),-71*cos(t*3),accent,6); dot(0,0,9,accent);
      break;
    case 'offer': {
      if(variation%2===0){
        c.rotate(-.11+.045*sin(t*4));
        box(-143,-71,286,142,24,ink);box(-143,-79,286,142,24,yellow);
        for(let i=-4;i<=4;i++) line(-92,12*i-7,-92,12*i-3,ink,3);
        dot(-118,-8,10,ink);
        c.fillStyle=ink;c.font='900 65px "Noto Sans Devanagari", "Nirmala UI", sans-serif';c.textAlign='center';c.textBaseline='middle';
        c.fillText((keyword||'').toUpperCase(),21,-4,196);
        break;
      }
      c.rotate(.1*sin(t*4));
      box(-104,-22,208,110,14,pink); box(-16,-20,32,108,2,yellow);
      c.translate(0,-36-25*enter);
      for(const j of [-1,1]) {
        dot(j*26,-26,28,yellow); dot(j*30,-29,14,ink);
      }
      box(-118,-10,236,39,9,pink); box(-17,-10,34,39,3,yellow);
      break;
    }
    case 'chart':
      for(let i=0;i<5;i++) {
        const h=(40+i*37)*Math.max(.06,Math.min(1,t*3-i*.18));
        box(i*54-128,92-h,40,h,8,i===4?accent:violet);
      }
      line(-145,98,145,98,paper); break;
    case 'heart':
      c.scale(1+energy*.09,1+energy*.09);
      c.beginPath(); c.moveTo(0,95); c.bezierCurveTo(-230,-48,-50,-143,0,-58);
      c.bezierCurveTo(50,-143,230,-48,0,95); c.fillStyle=pink; c.fill();
      line(-77,0,-24,0,paper); line(-24,0,-10,-24,paper); line(-10,-24,8,30,paper);
      line(8,30,24,0,paper); line(24,0,77,0,paper); break;
  }
  c.restore();
}
