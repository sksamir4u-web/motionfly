import {useEffect,useRef,useState} from 'react';
import {Blueprint,bestStyle,type Style} from '../shared/blueprint.ts';
import {paintStyle} from '../shared/stylePaint.ts';
import {styleRequest} from '../lib/directorApi.ts';
type Job={id:string,state:string,hint:string,error?:string,draft?:Style,revision:number,tokens:number,metrics:{duration:number,aspect:string,frames:number,secondsPerCut:number,colors:string[],wordsPerSec:number,audio:boolean},uses?:number,downloads?:number,url:string,started?:number};
const input='mt-1 w-full rounded-lg border bg-white p-2 text-sm text-slate-900';
const btn='rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white disabled:opacity-40';
const steps=['','Uploading to Cloudinary','Extracting frames and audio','Analyzing with OpenAI','Draft ready'];
const human=(s:string)=>s.replaceAll('_',' ');
function Preview({style,text}:{style:Style,text:string}){
 const canvas=useRef<HTMLCanvasElement>(null);
 useEffect(()=>{
  const c=canvas.current!.getContext('2d')!,start=performance.now();
  const words=(text.trim()||'Apni video ko ek naya look do').split(/\s+/).map((word,i)=>({word,startMs:i*390,endMs:i*390+385}));
  let id=0;
  function frame(now:number){
   const end=words.length*390+400,ms=(now-start)%end;
   c.save();paintStyle(c,style,ms,end,words,words,43,.2,true);c.restore();
   id=requestAnimationFrame(frame);
  }
  id=requestAnimationFrame(frame);return ()=>cancelAnimationFrame(id);
 },[style,text]);
 return <canvas aria-label="Style preview" ref={canvas} width="540" height="960" className="mx-auto w-full max-w-56 rounded-2xl"/>;
}
function Fields({obj,schema,update}:{obj:Record<string,any>,schema:any,update:(x:any)=>void}){
 return <div className="grid gap-3 sm:grid-cols-2">{Object.entries(obj).map(([k,v])=>{
  const s=schema.shape[k],set=(val:unknown)=>update({...obj,[k]:val});
  if(typeof v==='object'&&!Array.isArray(v))return <div key={k} className="col-span-full">{human(k)}<Fields obj={v} schema={s} update={set}/></div>;
  return <label key={k} className="min-w-0 capitalize">{human(k)}
   {s.options?<select className={input} value={v} onChange={e=>set(e.target.value)}>{s.options.map((x:string)=><option key={x}>{x}</option>)}</select>
   :Array.isArray(v)?<textarea className={input} value={v.join(',')} onChange={e=>set(e.target.value.split(',').map(x=>x.trimStart()))}/>
   :<div className="flex items-center gap-1">{typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v)&&<input type="color" value={v} onChange={e=>set(e.target.value)}/>}
   <input type={typeof v==='number'?'number':'text'} step="any" className={input} value={v} onChange={e=>set(typeof v==='number'?Number(e.target.value):e.target.value)}/></div>}
  </label>
 })}</div>;
}
export function StyleStudio(){
 const [items,list]=useState<Job[]>([]),[live,index]=useState<Record<string,Style>>({}),[file,select]=useState<File>(),[hint,name]=useState('');
 const [current,open]=useState<Job>(),[data,edit]=useState<Style>(),[raw,json]=useState(''),[advanced,switchMode]=useState(false);
 const [viewLive,watch]=useState(false);
 const [busy,lock]=useState(false),[step,progress]=useState(0),[msg,note]=useState(''),[voice,test]=useState(''),[elapsed,timer]=useState(0);
 function display(row?:Job){open(row);edit(row?.draft);switchMode(false);watch(false);test('')}
 async function refresh(id?:string){
   const result=await (await styleRequest('jobs')).json();
   list(result.items);index(result.published);
   if(id)display(result.items.find((x:Job)=>x.id===id));
 }
 useEffect(()=>{void refresh().catch(e=>note(e.message))},[]);
 async function task(fn:()=>Promise<void>){
  lock(true);note('');
  try{await fn()}catch(e){note(e instanceof Error?e.message:'Please retry.');void refresh().catch(()=>{})}
  finally{lock(false)}
 }
 async function analyze(retry?:string){
  const start=performance.now();timer(0);progress(0);
  let id=retry;
  if(!id){
   if(!file||!file.size||file.size>50*1024*1024||!['video/mp4','video/webm','video/quicktime'].includes(file.type))throw Error('Choose MP4, MOV or WebM up to 50 MB.');
   const v=document.createElement('video');v.preload='metadata';const src=URL.createObjectURL(file);
   try{
    await new Promise<void>((ok,no)=>{const t=setTimeout(()=>no(Error('Video metadata timed out.')),10000);v.onloadedmetadata=()=>{clearTimeout(t);ok()};v.onerror=()=>{clearTimeout(t);no(Error('Invalid video / वीडियो पढ़ा नहीं जा सका।'))};v.src=src});
    if(!v.videoWidth||Number.isFinite(v.duration)&&(v.duration<10||v.duration>60.001))throw Error('Video must be 10–60 seconds / सही अवधि चुनें।');
   }finally{URL.revokeObjectURL(src)}
   progress(1);
   id=(await (await styleRequest('start',{hint,size:file.size,type:file.type})).json()).id;
   const size=10*1024*1024;
   for(let offset=0;offset<file.size;offset+=size)await styleRequest('chunk/'+id+'/'+offset,file.slice(offset,offset+size));
  }
  progress(2);
  const stream=(await styleRequest('run/'+id,{})).body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer='',done=false;
  while(true){
   const part=await stream.read();if(part.done)break;buffer+=part.value;
   const lines=buffer.split('\n');buffer=lines.pop()||'';
   for(const line of lines.filter(Boolean)){
    const event=JSON.parse(line);if(event.error)throw Error(event.error);
    if(event.stage)progress(event.stage);if(event.stage===4)done=true;
   }
  }
  await refresh(id);if(!done)throw Error('Refresh jobs to check processing.');
  timer(Math.round((performance.now()-start)/1000));note('Draft saved. Review before publishing.');
 }
 let candidate:unknown=data;
 if(advanced)try{candidate=JSON.parse(raw)}catch{candidate=null}
 const valid=Blueprint.safeParse(candidate),b=valid.data;
 async function change(action:string){
   if(!current)return;
   if(action==='delete'&&!confirm('Delete this draft and request removal of its reference from Cloudinary?'))return;
   await styleRequest('edit/'+current.id,{action,revision:current.revision,blueprint:b});
   await refresh(current.id);note(action==='publish'?'Published. New videos can use this style.':action==='disable'?'Style disabled.':action==='delete'?'Removed.':'Draft saved. Live style unchanged.');
 }
 const match=voice.trim()?bestStyle(Object.entries(live).map(([id,blueprint])=>({id,blueprint})),'general',voice):undefined;
 const preview=viewLive&&match?match.blueprint:b;
 return <div className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 space-y-4">
 <h3 className="text-lg font-bold">Upload Sample Video (AI Auto-Analyze)</h3>
 <p>10–60s · MP4, MOV, WebM · 50 MB max. Cloudinary stores your reference by URL. OpenAI analyzes up to 12 frames and any speech. Only upload media you may share.</p>
 <fieldset disabled={busy} className="space-y-3">
 <input className={input} aria-label="Sample video" type="file" accept=".mp4,.mov,.webm" onChange={e=>{select(e.target.files?.[0]);progress(0);timer(0);note('')}}/>
 <input className={input} aria-label="Style or topic" placeholder="Style name or topic (optional)" maxLength={80} value={hint} onChange={e=>name(e.target.value)}/>
 <button className={btn} disabled={!file} onClick={()=>void task(()=>analyze())}>Analyze &amp; Create Style Rule</button>
 </fieldset>
 {step>0&&<div><progress className="w-full accent-indigo-600" value={step} max={4}/>{step}/4 · {steps[step]} {elapsed>0&&' · '+elapsed+'s'}</div>}
 <p role="status" className="font-semibold text-indigo-900">{msg}</p>
 <div className="flex justify-between"><b>Reference library · {Object.keys(live).length} live</b><button disabled={busy} onClick={()=>void task(()=>refresh())}>Refresh jobs</button></div>
 <div className="max-h-56 overflow-auto space-y-2">{items.map(row=><div key={row.id} className="flex flex-wrap gap-2 justify-between rounded-lg bg-white p-3">
 <button disabled={busy||!row.draft} onClick={()=>{display(row);note('')}} className="font-semibold text-left text-indigo-800">{row.draft?.meta.style_name||row.hint||'Sample'} · {live[row.id]?'Published':row.state}</button>
 <span>{row.uses||0} uses · {row.uses?Math.round((row.downloads||0)*100/row.uses):0}% download clicks</span>
 {row.error&&<p>{row.error}</p>}
 {(['queued','failed'].includes(row.state)||(['ai','extract'].includes(row.state)&&Date.now()-(row.started||0)>190000))&&<button disabled={busy} onClick={()=>void task(()=>analyze(row.id))}>Resume analysis</button>}
 </div>)}</div>
 {current&&data&&<fieldset disabled={busy} className="space-y-4">
 <h3 className="font-bold text-lg">Review draft · {current.tokens} vision tokens</h3>
 <p>{current.metrics.duration}s · {current.metrics.aspect} · {current.metrics.frames} frames · ~{current.metrics.secondsPerCut}s per cut · {current.metrics.wordsPerSec} words/sec · {current.metrics.audio?'Audio transcribed':'Silent'}</p>
 <div className="flex gap-2">{current.metrics.colors.map(x=><span key={x} title={x} className="h-6 w-6 rounded-full border" style={{background:x}}/>)}</div>
 <div className="grid gap-4 md:grid-cols-[1fr_230px]">
 <div className="space-y-3 min-w-0">
 <label className="block font-bold">Test with Sample Voiceover<textarea className={input} placeholder="Paste 2–3 spoken lines" maxLength={500} value={voice} onChange={e=>test(e.target.value)}/></label>
 {voice&&<p>Live keyword match · {match?.blueprint.meta.style_name||'Default / manual rules'} {match&&<button className="underline" onClick={()=>watch(!viewLive)}>{viewLive?'Preview draft':'Preview matched style'}</button>}</p>}
 <button className="underline" onClick={()=>{if(advanced){if(!b)return;edit(b)}else json(JSON.stringify(data,null,2));switchMode(!advanced)}}>{advanced?'Apply JSON & return to form':'Advanced JSON View'}</button>
 {advanced?<textarea aria-label="Style JSON" className={input+' h-96 font-mono'} value={raw} onChange={e=>json(e.target.value)}/>:Object.keys(data).map(key=>{
 const k=key as keyof Style;
 return <details key={k} className="bg-white rounded-xl p-3" open={k==='meta'}><summary className="capitalize font-semibold cursor-pointer">{human(k)}</summary><Fields obj={data[k]} schema={Blueprint.shape[k]} update={val=>edit({...data,[k]:val})}/></details>
 })}
 </div>
 {preview&&<aside className="self-start space-y-2 md:sticky md:top-4"><b>{viewLive&&match?'Published':'Draft'} preview · estimated timing</b><Preview style={preview} text={voice||preview.meta.suggested_trigger_words.join(' ')}/><p>{preview.meta.style_name} · {preview.motion_and_pacing.pace} · {preview.typography.font_style_category} · {preview.typography.caption_position}</p><div className="flex gap-2">{[preview.visual_colors.background_hex,preview.visual_colors.primary_accent_hex,preview.visual_colors.highlight_word_hex].map((x,i)=><span key={i} className="w-9 h-6 rounded border" style={{background:x}} title={x}/>)}</div></aside>}
 </div>
 {!valid.success&&<p role="alert">{valid.error.issues[0].path.join(' ')} · {valid.error.issues[0].message}</p>}
 <div className="flex flex-wrap gap-3">
 <button disabled={!b} onClick={()=>void task(()=>change('save'))}>Save as Draft</button>
 <button className={btn} disabled={!b} onClick={()=>void task(()=>change('publish'))}>Publish Style Rule</button>
 {live[current.id]&&<button onClick={()=>void task(()=>change('disable'))}>Disable</button>}
 <button className="text-red-700" onClick={()=>void task(()=>change('delete'))}>Delete</button>
 </div></fieldset>}
 </div>
}
