import type { Motif } from './motionCues.ts';

// Local coordinates: 400 x 272, centred on the subject. No asset requests during playback.
export function illustrate(c: CanvasRenderingContext2D, motif: Motif, elapsed: number, energy: number, accent: string, variation = 0) {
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
          landscape(78,118); c.restore();
        }
        break;
      }
      if (variation === 2) {
        landscape(288,188); dot(0,0,36+energy*4,ink);
        c.beginPath(); c.moveTo(-9,-15); c.lineTo(17,0); c.lineTo(-9,15); c.fillStyle=paper; c.fill();
        line(-116,71,116,71,paper,4); line(-116,71,-116+232*(1-Math.exp(-t)),71,pink,5);
        break;
      }
      for(const j of [-1,1,0]) {
        c.save(); c.translate(j*(72+23*enter),Math.abs(j)*6); c.rotate(j*(.16+.055*sin(t*2)));
        landscape(126,199); c.restore();
      }
      break;
    case 'resolution':
      landscape(316,192);
      for (const x of [-1,1]) for (const y of [-1,1]) {
        line(x*171,y*109,x*138,y*109,accent,6);
        line(x*171,y*109,x*171,y*76,accent,6);
      }
      break;
    case 'devices':
      c.save(); c.translate(18,-14); landscape(273,161); c.restore();
      line(18,74,18,98,paper,11); line(-33,99,69,99,paper,8);
      c.save(); c.translate(-113,37); landscape(76,135); c.restore();
      break;
    case 'edit':
      c.save(); c.translate(0,-48); landscape(208,104); c.restore();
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
