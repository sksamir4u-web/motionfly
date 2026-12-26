import {StyleStudio} from './StyleStudio.tsx';
import {useEffect,useRef,useState} from 'react';
import {DirectionSchema,type Direction} from '../shared/sceneSchema.ts';
import {entries,stages,arrive,decorate,shot} from '../shared/director.ts';
import {paintProp,propAt} from '../shared/props.ts';
import {analyse,interpret} from '../lib/reference.ts';
import {directorApi,backup} from '../lib/directorApi.ts';

const empty:Direction={topic:'all',keyword:'',entry:-1,stage:-1,object:'auto',pace:'auto'};
const input='block w-full rounded-xl border border-slate-200 p-3 bg-white text-slate-900';
const btn='rounded-xl bg-indigo-600 text-white px-4 py-2 font-semibold disabled:opacity-40';
function Preview({rule}:{rule:Direction}){
 const ref=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{
  const c=ref.current!.getContext('2d')!,start=performance.now();
  const image=new Image();if(rule.art)image.src=rule.art;
  let id=0;
  function frame(now:number){
   const t=(now-start)%2300,move=shot(11,Math.floor((now-start)/2300),rule);
   c.fillStyle=rule.bg||'#182249';c.fillRect(0,0,510,390);
   c.save();c.translate(255,195);decorate(c,move.stage,t,rule.accent||'#adcaff');arrive(c,move.entry,t,move.duration);
   if(rule.art&&image.naturalWidth){
     const k=Math.min(320/image.naturalWidth,237/image.naturalHeight);
     c.drawImage(image,-image.naturalWidth*k/2,-image.naturalHeight*k/2,image.naturalWidth*k,image.naturalHeight*k);
   }else paintProp(c,{kind:rule.object==='auto'?propAt([{word:rule.keyword,startMs:0}],0)?.kind??'phone':rule.object,ms:0,word:rule.keyword||'Studio'},t,1);
   c.restore();id=requestAnimationFrame(frame);
  }
  id=requestAnimationFrame(frame);return ()=>cancelAnimationFrame(id);
 },[rule]);
 return <canvas ref={ref} width={510} height={390} className="w-full rounded-2xl" aria-label="Motion preview"/>;
}
type Folder={name:string,getFileHandle:(key:string,opt:{create:true})=>Promise<{createWritable:()=>Promise<{write:(f:File)=>Promise<void>,close:()=>Promise<void>}>}>};
export function TrainDirector(){
 const [cap,setCap]=useState(40);
 const [rules,setRules]=useState<Direction[]>([]),[version,setVersion]=useState(-1),[busy,setBusy]=useState(false);
 const [r,set]=useState(empty),[note,message]=useState(''),[brief,type]=useState(''),[thumb,show]=useState<string>();
 const [directory,folder]=useState<Folder>(),[fallback,allow]=useState(false),[storage,status]=useState('');
 const picker=(window as unknown as {showDirectoryPicker?:(o:{mode:string})=>Promise<Folder>}).showDirectoryPicker;
 const patch=(p:Partial<Direction>)=>set(old=>({...old,...p}));
 async function sync(next?:Direction[]){
   setBusy(true);
   try{
     const data=await directorApi(next?{rules:next,version}:undefined);
     setCap(data.limit);setVersion(data.version);setRules(data.rules);message(next?'Published for future videos.':'Live rules loaded.');
   }catch(e){message(String(e))}finally{setBusy(false)}
 }
 useEffect(()=>{void sync()},[]);
 async function ingest(file:File){
   if(!/^(video\/(mp4|webm|quicktime)|image\/(png|jpeg|gif|webp|avif))$/.test(file.type)||file.size>100*1024*1024||!file.size){message('Choose an image or video under 100 MB.');return}
   setBusy(true);show(undefined);patch({art:undefined});status('Reading '+file.name);
   try{
    let saved=false;
    if(directory)try{
      const dest=await directory.getFileHandle(crypto.randomUUID()+'-'+file.name,{create:true});
      const out=await dest.createWritable();await out.write(file);await out.close();
      saved=true;status('Saved in '+directory.name+' • '+file.name);
    }catch{status('Folder unavailable. Original file stays where you selected it.')}
    if(!saved&&fallback){
      try{status('Cloudinary • '+await backup(file))}catch{status('Cloudinary failed. Keep your original file.')}
    }else if(!saved)status('Using the original on this device. No extra copy saved.');
    const sample=await analyse(file);
    show(sample.art);patch({...sample,art:undefined});
    message('Palette and pace ready. Review the preview before publishing.');
   }catch(e){message(String(e))}finally{setBusy(false)}
 }
 function publish(){
   const rule={...r,keyword:r.keyword.normalize().trim().toLowerCase()};
   if((rule.art||rule.object!=='auto')&&!rule.keyword){message('Add one trigger word for a visual.');return}
   if(/[^\p{L}\p{M}\p{N}]/u.test(rule.keyword)){message('Use one spoken word.');return}
   const next=rules.filter(x=>x.topic!==rule.topic||x.keyword!==rule.keyword);
   if(next.length>=cap){message('Rule limit reached. Replace or remove a rule.');return}
   void sync([...next,rule]);
 }
 return <section className="rounded-3xl bg-white p-5 shadow-sm text-slate-900 space-y-5 text-sm">
  <header><h2 className="text-xl font-bold">Train Director</h2>
  <p>Set a style for new videos. A matching word takes priority over a topic. One rule is applied per video.</p></header>
  <StyleStudio/>
  <div role="status" className="rounded-xl bg-indigo-50 p-3 text-indigo-900">{busy?'Working…':note} <button disabled={busy} className="underline" onClick={()=>void sync()}>Reload rules</button></div>
  <div className="grid gap-6 lg:grid-cols-2"><fieldset disabled={busy} className="space-y-4 min-w-0">
   <label className="block">1 · Style instructions<textarea className={input} value={brief} onChange={e=>type(e.target.value)} placeholder="Dark, slow zoom, gold sparkles"/></label>
   <p>Try तेज, धीमा, dark, white, blue, red, gold, #hex, slide, bounce, zoom, grid or orbit. Try “ट्रेन तेज slide” to set a visual. Only supported words change controls.</p>
   <button className={btn} onClick={()=>{const next=interpret(brief,r);message(JSON.stringify(next)===JSON.stringify(r)?'No change. Choose settings below.':'Updated preview.');set(next)}}>Apply words</button>
   <div className="rounded-2xl border p-4 space-y-3">
    <b>2 · Optional visual reference</b>
    <p>Use a video, photo, graphic or sticker. Keep originals on your computer.</p>
    {picker&&<button className={btn} onClick={async()=>{try{folder(await picker.call(window,{mode:'readwrite'}))}catch{status('No folder selected.')}}}>{directory?.name||'Choose local folder'}</button>}
    <label className="block"><input type="checkbox" checked={fallback} onChange={e=>allow(e.target.checked)}/> Upload the original to Cloudinary if no local copy can be saved. Anyone with its URL may view it.</label>
    <input className="w-full" type="file" accept="image/png,image/jpeg,image/webp,image/avif,image/gif,video/mp4,video/webm,video/quicktime" onChange={e=>{const file=e.target.files?.[0];if(file)void ingest(file);e.target.value=''}}/>
    <p className="break-all">{storage}</p>
    {thumb&&<div><img src={thumb} className="h-20 rounded-lg" alt="Reference frame"/><label><input type="checkbox" checked={!!r.art} onChange={e=>patch({art:e.target.checked?thumb:undefined})}/> Publish this small still as an animated sticker to signed-in users. Use only artwork you can share.</label></div>}
   </div>
   <label className="block">3 · Trigger word (optional)<input className={input} maxLength={40} placeholder="ट्रेन" value={r.keyword} onChange={e=>patch({keyword:e.target.value})}/></label>
   <div className="grid grid-cols-2 gap-3">
   {(['topic','pace','object'] as const).map(k=><label key={k} className="capitalize">{k}<select className={input} value={r[k]} onChange={e=>patch({[k]:e.target.value})}>{DirectionSchema.shape[k].options.map(v=><option key={v}>{v}</option>)}</select></label>)}
   {(['entry','stage'] as const).map(k=><label key={k} className="capitalize">{k}<select className={input} value={r[k]} onChange={e=>patch({[k]:Number(e.target.value)})}><option value={-1}>Auto</option>{(k==='entry'?entries:stages).map((v,i)=><option key={v} value={i}>{v}</option>)}</select></label>)}
   {(['bg','accent'] as const).map(k=><label key={k}>{k==='bg'?'Background':'Accent'}<input className="block w-full h-9" type="color" value={r[k]||(k==='bg'?'#182249':'#adcaff')} onChange={e=>patch({[k]:e.target.value})}/></label>)}
   </div>
  </fieldset>
  <div className="space-y-4"><b>Motion preview</b><Preview rule={r}/>
   <p>Illustration preview only. Product showcases and cinema scenes keep their own layouts. Publishing replaces any rule with the same topic and word.</p>
   <button className={btn} disabled={busy||version<0} onClick={publish}>Publish rule</button>
   <button className="ml-4 underline" disabled={busy} onClick={()=>{set(empty);show(undefined);type('')}}>New rule</button>
   <h3 className="font-bold">Live rules · {rules.length}/{cap}</h3>
   {rules.map((item,i)=><div key={i} className="border-t py-3 flex flex-wrap gap-3"><span className="flex-1 break-all">{item.topic} · {item.keyword||'default'} · {item.pace}</span><button disabled={busy} onClick={()=>{set(item);show(item.art);type('')}}>Edit</button><button disabled={busy} className="text-red-700" onClick={()=>{if(confirm('Remove this live rule?'))void sync(rules.filter((_,j)=>j!==i))}}>Remove</button></div>)}
  </div></div>
 </section>
}
