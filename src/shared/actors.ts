// Characters share a rig and palette within a reel. All animation derives from
// timeline time, including on seek and during offline rendering.
export const poses=['present','think','type','celebrate','explain'] as const;
export type Pose=typeof poses[number];
export function performer(c:CanvasRenderingContext2D,seed:number,pose:Pose,ms:number,energy:number,topic:string){
  const t=ms/1000, {sin,cos,PI}=Math;
  const dark='#161533',paper='#fff7ea',gold='#ffb949',mint='#69ebcd';
  const skin=['#ffb589','#be6d49','#e99464','#824530'][seed%4];
  const shirt=['#5345d6','#047472','#bc365b','#274fa2'][(seed>>2)%4];
  const hair=seed%3, lift=sin(t*3)*3;
  const dot=(x:number,y:number,r:number,color:string)=>{
    c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,PI*2);c.fill();
  };
  const box=(x:number,y:number,w:number,h:number,r:number,color:string)=>{
    c.fillStyle=color;c.beginPath();c.roundRect(x,y,w,h,r);c.fill();
  };
  const stroke=(a:number,b:number,x:number,y:number,width:number,color:string)=>{
    c.strokeStyle=color;c.lineWidth=width;c.beginPath();c.moveTo(a,b);c.lineTo(x,y);c.stroke();
  };
  c.save();c.lineCap='round';c.translate(0,lift);
  c.fillStyle='#14143630';c.beginPath();c.ellipse(0,117,143,14,0,0,PI*2);c.fill();
  if(hair===1)box(-64,-92,128,148,52,dark);
  if(pose==='think'||pose==='explain'){
    const x=126+8*cos(t*2),y=-77+9*sin(t*2);
    if(pose==='think'){
      for(let j=0;j<8;j++) {
        const a=j*PI/4;stroke(x+36*cos(a),y+36*sin(a),x+43*cos(a),y+43*sin(a),4,gold);
      }
      dot(x,y,26,gold);box(x-10,y+18,20,16,4,dark);
      stroke(x-10,y-4,x,y+10,4,paper);stroke(x+10,y-4,x,y+10,4,paper);
    }else{
      box(x-56,y-34,116,68,16,dark);
      for(let i=0;i<3;i++)dot(x-24+i*24,y+sin(t*6+i)*5,7,mint);
    }
  }
  box(-65,7,130,110,40,shirt);
  box(-18,-18,36,43,14,skin);
  for(const d of [-1,1]){
    const up=pose==='celebrate'||(d===1&&pose!=='type');
    const elbowY=up?48:81,elbowX=d*(up?96:79);
    let x=d*122,y=up?4+sin(t*5+d)*8:89;
    if(pose==='celebrate'){y=-62+8*sin(t*6);x=d*(146+8*sin(t*4))}
    if(pose==='think'&&d===1){x=35;y=-9}
    if(pose==='type'){x=d*41;y=78+7*sin(t*14+d)}
    stroke(d*45,35,elbowX,elbowY,36,shirt);
    stroke(elbowX,elbowY,x,y,20,skin);dot(x,y,14,skin);
    if(up)stroke(x,y,x+d*8,y-16,8,skin);
  }
  c.save();c.translate(0,-57);c.rotate(.06*sin(3*t)+(pose==='think' ? .14:0));
  dot(0,-9,59,dark);dot(-49,10,12,skin);dot(49,10,12,skin);
  box(-49,-47,98,111,44,skin);
  if(hair===2)for(let j=-2;j<=2;j++)dot(20*j,-45+4*j*j,20,dark);
  else{c.save();c.rotate(-.22);box(-57,-64,102,36,19,dark);c.restore();}
  for(const d of [-1,1]){
    const x=d*20;
    if(seed%2===0){c.strokeStyle=dark;c.lineWidth=3;c.beginPath();c.arc(x,10,16,0,2*PI);c.stroke()}
    if(t%3.2<.11)stroke(x-4,10,x+4,10,3,dark);else dot(x,10,4,dark);
    stroke(x-6,-11,x+6,-12,4,dark);
  }
  if(seed%2===0)stroke(-4,7,4,7,3,dark);
  c.beginPath();c.ellipse(0,34,10,3+Math.min(1,energy)*8,0,0,PI);c.fillStyle=dark;c.fill();
  c.restore();
  if(pose==='type'){
    box(-99,49,198,74,10,dark);dot(0,85,12,mint);box(-111,117,222,9,4,'#a1a2c4');
  }else if(topic==='education'){
    for(const d of [-1,1]){
      c.save();c.translate(0,66);c.rotate(d*-.14);box(d<0?-72:0,0,72,57,4,paper);
      for(let j=0;j<3;j++)stroke(d*12,13+j*12,d*57,13+j*12,3,shirt);c.restore();
    }
  }
  if(pose==='celebrate')for(let k=0;k<22;k++){
    const a=k*2.4;box(154*cos(a),((t*74+k*51)%220)-125,6,12,2,[mint,gold,shirt][k%3]);
  }
  c.restore();
}

export function setDesign(c:CanvasRenderingContext2D,mode:number,t:number,ink:string,accent:string){
  c.save();c.globalAlpha=.12;
  c.strokeStyle=ink;c.fillStyle=accent;c.lineWidth=1.3;
  if(mode===0){
    for(let i=-5;i<7;i++){c.beginPath();c.moveTo(270+i*34,426);c.lineTo(270+i*176,960);c.stroke()}
    for(let i=0;i<10;i++){const y=428+Math.pow((i+t*.65)%10,2)*5.5;c.fillRect(0,y,540,2)}
  }else if(mode===1){
    for(let i=-1;i<4;i++){
      c.beginPath();c.moveTo(-50,660+i*76);c.bezierCurveTo(250,430+98*Math.sin(t+i),320,870,590,430+i*91);
      c.lineTo(590,960);c.lineTo(-50,960);c.fill();
    }
  }else if(mode===2){
    for(let j=0;j<14;j++){
      const x=(j*52+t*13)%720-70,y=470+Math.cos(j*17)*88;
      c.fillRect(x,y,49,960-y);c.fillStyle=ink;
      for(let k=0;k<5;k++)c.fillRect(x+7,y+10+k*29,26,10);
      c.fillStyle=accent;
    }
  }else{
    c.translate(270,410);c.rotate(t*.09);
    for(let i=0;i<22;i++){
      c.rotate(Math.PI/11);c.beginPath();c.moveTo(0,130);c.lineTo(-52,680);c.lineTo(52,680);c.fill();
    }
  }
  c.restore();
}