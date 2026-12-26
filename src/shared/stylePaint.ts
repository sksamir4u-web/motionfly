import type {Style} from './blueprint.ts';
import {paintProp,propAt} from './props.ts';
import {arrive,decorate} from './director.ts';
import {performer} from './actors.ts';
import {illustrate} from './illustrations.ts';
import {match} from './motionCues.ts';
type Word={word:string,startMs:number,endMs:number};
type ImageSource=HTMLImageElement|null|undefined;
export function paintStyle(c:CanvasRenderingContext2D,b:Style,ms:number,duration:number,words:Word[],speech:Word[],seed:number,voice:number,show:boolean,product?:ImageSource,logo?:ImageSource){
 const v=b.visual_colors,t=b.typography,m=b.motion_and_pacing,o=b.character_and_objects,d=b.background_design,l=b.director_legacy_map;
 const hook=ms<Math.min(duration*.32,3000),closing=ms>duration-Math.min(1500,duration*.19);
 const span=m.avg_scene_duration_sec*1000,idx=Math.floor(ms/span),age=ms%span;
 const width=540*(1-o.layout_rules.horizontal_margin_pct*.02),baseline=960*(1-o.layout_rules.bottom_margin_pct*.01);
 const bg=c.createLinearGradient(0,0,540,960);
 v.background_gradient.forEach((h,i)=>bg.addColorStop(i/(v.background_gradient.length-1),h));
 c.fillStyle=['solid dark','light minimal','grid'].includes(d.style_type)?v.background_hex:bg;
 c.fillRect(0,0,540,960);
 const a=v.primary_accent_hex;
 c.save();c.globalAlpha={low:.3,medium:.56,high:.9}[d.contrast_level];
 if(d.style_type==='grid'){
   c.strokeStyle=v.secondary_accent_hex;c.globalAlpha*=.27;c.beginPath();
   for(let i=-1;i<=23;i++){let x=i*44+(ms*.007)%44;c.moveTo(x,0);c.lineTo(x,960);c.moveTo(0,x);c.lineTo(540,x)}c.stroke();
 }
 if(d.style_type==='abstract glow'||d.particle_or_glow_effects==='glow'||d.style_type==='blurred texture'||d.style_type==='glossy gradient'){
  for(let i=0;i<(d.style_type==='blurred texture'?9:2);i++){
    const x=270+215*Math.cos(i*5+ms*.0007),y=430+360*Math.sin(i*7+ms*.0004);
    const g=c.createRadialGradient(x,y,1,x,y,i<2?350:140);
    g.addColorStop(0,(i%2?a:v.secondary_accent_hex)+'88');g.addColorStop(1,a+'00');c.fillStyle=g;c.fillRect(0,0,540,960);
  }
 }
 if(d.particle_or_glow_effects==='particles'){c.fillStyle=a;for(let i=0;i<45;i++)c.fillRect(i*157%540,960-(i*61+ms*.04)%960,3,3)}
 c.restore();
 const time=ms*.001;
 const current=speech.filter(x=>x.startMs<=ms&&x.endMs>=Math.max(ms-2200,idx*span));
 const prop=propAt(current,ms);
 const literal=current.slice().reverse().find(w=>match(w.word));
 const trigger=l.trigger_word&&current.find(w=>w.word.toLowerCase().includes(l.trigger_word.toLowerCase()));
 const override=trigger&&l.object!=='auto'?{word:trigger.word,ms:trigger.startMs,kind:l.object}:null;
 const tag=o.recommended_asset_tags.find(x=>match(x)&&current.some(y=>match(y.word)===match(x)));
 const motif=match(literal?.word||tag||'');
 const image=closing&&logo?logo:product;
 const activeProp=override||prop;
 const elapsed=Math.min(age,Math.max(0,ms-(activeProp?.ms??literal?.startMs??0)));
 const capTop=t.caption_position==='top',center=t.caption_position==='center';
 c.save();c.translate(270,center?268:capTop?493:396);
 const s=Math.min(width/430,center?.65:.95);
 c.scale(s,s);
 const enter=({slow:590,medium:390,fast:245}[m.pace])*(hook?.76:closing?1.3:1);
 if(!closing){
  if(m.camera_motion==='pan')c.translate(21*Math.sin(time*1.8),0);
  if(m.camera_motion==='push-in'){const z=1+.09*age/span;c.scale(z,z)}
  if(m.camera_motion==='subtle shake')c.translate(3*Math.sin(time*20),2*Math.cos(time*15));
 }
 if(o.visual_element_style!=='none'||image){
  decorate(c,l.stage<0?(seed+idx*3)%10:l.stage,age,v.secondary_accent_hex);
  if(m.entry_animation==='fade')c.globalAlpha*=Math.min(1,.18+elapsed/enter);
  if(m.entry_animation==='orbit')c.rotate(.25*Math.sin(elapsed/180)*Math.max(0,1-elapsed/enter));
  arrive(c,l.entry<0?{slide:2,bounce:3,zoom:0,fade:8,orbit:6}[m.entry_animation]:l.entry,elapsed,enter);
  if(o.visual_element_style==='3D-like showcase'){c.rotate(.07*Math.sin(time*2));c.transform(1,.09*Math.cos(time),0,1,0,0)}
  if(['geometric cards','glowing frames'].includes(o.visual_element_style)){
    c.save();c.shadowColor=a;c.shadowBlur=o.visual_element_style==='glowing frames'?35:0;c.fillStyle=a+'27';c.strokeStyle=a;c.lineWidth=3;
    c.beginPath();c.roundRect(-200,-150,400,300,26);c.fill();c.stroke();c.restore();
  }
  if(o.visual_element_style==='sticker cutouts'){c.shadowColor='white';c.shadowBlur=9;c.rotate(.045*Math.sin(4*time))}
  if(image){const k=Math.min(335/image.naturalWidth,263/image.naturalHeight);c.drawImage(image,-image.naturalWidth*k/2,-image.naturalHeight*k/2,image.naturalWidth*k,image.naturalHeight*k)}
  else if(activeProp)paintProp(c,activeProp,ms,idx%2?1:-1);
  else if(motif)illustrate(c,motif,elapsed,voice,a,idx%3,literal?.word);
  else performer(c,seed,closing?'celebrate':idx%2?'explain':'present',ms,voice,l.topic);
 }
 c.restore();
 if(idx&&age<180&&m.transition_type!=='cut'){
  c.save();c.globalAlpha=.48*(1-age/180);c.fillStyle=v.background_hex;
  c.fillRect(m.transition_type==='slide'?540*age/180:0,0,m.transition_type==='wipe'?540*(1-age/180):540,960);c.restore();
 }
 if(!show||!words.length)return;
 let active=words.length-1;while(active>=0&&words[active].startMs>ms)active--;
 if(active<0||ms-words[active].endMs>650)return;
 const n=t.words_per_caption_chunk,start=Math.floor(active/n)*n;
 const chunk=words.slice(start,start+n);
 const family={'bold sans':'Arial','modern rounded':'"Arial Rounded MT Bold",Verdana','cinematic serif':'Georgia,"Noto Serif Devanagari"','mono':'monospace'}[t.font_style_category];
 const lines:string[][]=[[]];
 let size=hook?57:48;
 const fit=()=>{c.font=(hook?'900':t.font_weight)+' '+size+'px '+family+',"Noto Sans Devanagari",sans-serif';
 lines.length=1;lines[0]=[];
 for(const w of chunk){const str=t.text_case==='original'?w.word:t.text_case==='uppercase'?w.word.toUpperCase():w.word.toLowerCase();
 let row=lines[lines.length-1];if(row.length&&c.measureText([...row,str].join(' ')).width>width-25){row=[];lines.push(row)}row.push(str)}
 return lines.length<=3&&lines.every(row=>c.measureText(row.join(' ')).width<=width-25)};
 while(!fit()&&size>15)size-=2;
 const lineH=size*1.36;
 const y=center?515:capTop?154+lineH*.5:baseline-lineH*(lines.length-.45);
 const dark=(h:string)=>parseInt(h.slice(1,3),16)*.3+parseInt(h.slice(3,5),16)*.59+parseInt(h.slice(5),16)*.11<135;
 c.textBaseline='middle';c.textAlign='left';
 let pos=start;
 lines.forEach((row,i)=>{
  const factor=Math.min(1,(width-25)/Math.max(1,c.measureText(row.join(' ')).width));
  c.save();c.translate(270,y+i*lineH);c.scale(factor,1);
  let x=-c.measureText(row.join(' ')).width/2;
  c.fillStyle=dark(v.text_color_hex)?'#ffffffd9':'#080c1dd9';c.beginPath();c.roundRect(x-10,-lineH*.48,-x*2+20,lineH*.96,10);c.fill();
  for(const word of row){
    const hit=pos++===active,w=c.measureText(word).width;
    c.save();c.fillStyle=v.highlight_word_hex;
    const kind=t.active_word_highlight_style;
    if(hit&&kind==='pill'){c.beginPath();c.roundRect(x-5,-lineH*.44,w+10,lineH*.88,8);c.fill()}
    if(hit&&kind==='underline')c.fillRect(x,lineH*.34,w,4);
    c.fillStyle=hit&&kind==='pill'?(dark(v.highlight_word_hex)?'#ffffff':'#101124'):hit&&kind==='color'?v.highlight_word_hex:v.text_color_hex;
    if(t.shadow_or_outline_style==='outline'){c.lineWidth=2;c.strokeStyle=dark(String(c.fillStyle))?'white':'black';c.strokeText(word,x,0)}
    if(t.shadow_or_outline_style==='shadow'){c.shadowColor='#0008';c.shadowBlur=4;c.shadowOffsetY=2}
    c.fillText(word,x,0);c.restore();x+=w+c.measureText(' ').width;
  }c.restore()
 });
}
