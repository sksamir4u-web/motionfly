import type {Direction} from './sceneSchema.ts';
// Aggregate low/high RGB, mean frame delta and seconds per large visual change, at 5fps.
export const references=[["#766563","#eadccf",8.7,3.4],["#e3e4e0","#eef1eb",2.5,19.1],["#121825","#221c37",5.6,6.5],["#c1bebb","#ddd8d0",10.3,5.7],["#474a82","#565988",5.5,8.9],["#2e6178","#3f6a81",5.1,9.4],["#385480","#3e5687",3.7,7.5],["#305787","#ede3d5",4.1,7.5],["#475188","#eee5d5",4.5,11.8],["#2e677b","#f3e4cd",4.8,4.3],["#3b528e","#e5dac9",4.4,5.8],["#355c8d","#e1cbb1",5.4,10],["#3c5391","#e7decf",4.4,12.7],["#2d3752","#e7d9cf",6.6,7.2],["#d2d7e7","#e3e9f8",2.4,23.4],["#070604","#1b1706",1.6,22.4],["#2f2621","#d8d5ce",18.1,2.4],["#13101c","#181520",1.6,66.8],["#dadfd2","#e0e5da",3.4,15.4],["#a3add5","#c4c9da",3.6,4.6]] as const;
export const entries=['Push in','Lift','Side glide','Spring','Page flip','Drop','Tilt','Iris','Focus pull','Curtain','Diagonal','Fold'];
export const stages=['Orbit','Grid','Spotlight','Confetti','Scan','Ripples','Speed lines','Window','Sparkles','Steps'];
export function chooseRule(rules:Direction[],topic:string,text:string){
  const line=text.normalize().toLowerCase();
  return rules.slice().reverse().filter(r=>(r.topic==='all'||r.topic===topic)&&line.includes(r.keyword.normalize().toLowerCase()))
   .sort((a,b)=>Number(!!b.keyword)*2+Number(b.topic!=='all')-Number(!!a.keyword)*2-Number(a.topic!=='all'))[0];
}
export function shot(seed:number,index:number,rule?:Direction,calm=false){
  const ref=references[seed%references.length];
  const pace=rule?.pace==='auto'||!rule?.pace?calm?'slow':ref[2]>6||ref[3]<5?'fast':ref[2]<3?'slow':'medium':rule.pace;
  const id=(seed*17+index*37)%120;
  return {entry:rule&&rule.entry>=0?rule.entry:pace==='slow'?[0,1,2,8][index%4]:id%12,
    stage:rule&&rule.stage>=0?rule.stage:Math.floor(id/12),duration:pace==='fast'?265:pace==='slow'?620:395};
}
type C=CanvasRenderingContext2D;
export function arrive(c:C,i:number,ms:number,duration:number){
  const p=Math.min(1,Math.max(0,ms/duration)),q=(1-p)**3;
  c.globalAlpha*=1-q*.65;
  switch(i){
    case 0:c.scale(1-.36*q,1-.36*q);break;
    case 1:c.translate(0,105*q);break;
    case 2:c.translate(-180*q,0);break;
    case 3:{const s=1-.48*q*Math.cos(8*p);c.scale(s,s);break}
    case 4:c.scale(1-.97*q,1);c.rotate(-.15*q);break;
    case 5:c.translate(0,-125*q+Math.sin(p*Math.PI)*13);break;
    case 6:c.rotate(-.65*q);c.translate(36*q,0);break;
    case 7:c.beginPath();c.arc(0,0,300*(1-q),0,Math.PI*2);c.clip();break;
    case 8:c.scale(1+.26*q,1+.26*q);break;
    case 9:c.beginPath();c.rect(-245,-210,490*(1-q),420);c.clip();break;
    case 10:c.translate(124*q,-72*q);c.rotate(.32*q);break;
    case 11:c.scale(1+.14*q,1-.95*q);break;
  }
}
export function decorate(c:C,i:number,ms:number,color:string){
  c.save();c.strokeStyle=c.fillStyle=color;c.lineWidth=2;c.globalAlpha*=.4;
  const t=ms/1000,pi=Math.PI;
  for(let j=0;j<12;j++){
    const a=j*pi/6+t*.64,p=(j/12+t*.3)%1,x=Math.cos(a)*192,y=Math.sin(a)*138;
    c.beginPath();
    switch(i){
      case 0:c.arc(x,y,3+2*Math.cos(a*3),0,2*pi);c.fill();break;
      case 1:for(let k=0;k<9;k++)c.fillRect(j*35-193,k*33-132,2+p*3,2+p*3);break;
      case 2:c.globalAlpha=.026;c.arc(0,0,82+116*p,0,2*pi);c.fill();break;
      case 3:c.save();c.translate(34*j-190,300*p-150);c.rotate(a*4);c.fillRect(-4,-8,8,16);c.restore();break;
      case 4:c.globalAlpha=.04+p*.18;c.fillRect(-190,p*280-140,380,2);break;
      case 5:if(j%3===0){c.globalAlpha=.32*(1-p);c.ellipse(0,0,202*p,146*p,0,0,2*pi);c.stroke()}break;
      case 6:c.fillRect((j%2?-1:1)*(118+p*55),j*24-132,42,3);break;
      case 7:if(j<4){const u=j%2?1:-1,v=j<2?1:-1;c.moveTo(u*151,v*132);c.lineTo(u*190,v*132);c.lineTo(u*190,v*(89+12*Math.sin(t*4)));c.stroke()}break;
      case 8:c.save();c.translate(x,y);c.rotate(a);c.scale(p,p);c.fillRect(-13,-2,26,4);c.fillRect(-2,-13,4,26);c.restore();break;
      case 9:c.globalAlpha=.22;c.fillRect(32*j-190,125,24,-20-90*(.5+.5*Math.sin(a*2+t)));break;
    }
  }
  c.restore();
}
