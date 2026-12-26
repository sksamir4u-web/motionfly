import express from 'express';
import {randomUUID} from 'node:crypto';
import {FieldValue} from 'firebase-admin/firestore';
import {extract} from './extract.mjs';
import {Blueprint} from '../src/shared/blueprint.ts';
const limit=Math.min(100,Math.max(1,Number(process.env.DIRECTOR_RULE_LIMIT)||100));
const endpoint='https://motionflyai.com/api/director-worker';
const max=50*1024*1024;
async function backend(id,op,extra={}){
 const token=await fetch('http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity?audience='+encodeURIComponent(endpoint)+'&format=full',{headers:{'Metadata-Flavor':'Google'},signal:AbortSignal.timeout(5000)});
 if(!token.ok)throw Error('Service authentication failed');
 const res=await fetch(endpoint,{method:'POST',redirect:'error',signal:AbortSignal.timeout(49000),headers:{Authorization:'Bearer '+await token.text(),'Content-Type':'application/json'},body:JSON.stringify({id,op,...extra})});
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw Error(data.error||'Analysis service '+res.status);
 return data;
}
async function cloud(id,bytes,start,total){
 const {name,fields}=await backend(id,bytes?'sign':'remove');
 const form=new FormData();for(const [k,v] of Object.entries(fields))form.append(k,v);
 if(bytes)form.append('file',new Blob([bytes]),'reference.mp4');
 const result=await fetch('https://api.cloudinary.com/v1_1/'+encodeURIComponent(name)+'/video/'+(bytes?'upload':'destroy'),{method:'POST',body:form,signal:AbortSignal.timeout(35000),headers:bytes?{'X-Unique-Upload-Id':id,'Content-Range':'bytes '+start+'-'+(start+bytes.length-1)+'/'+total}:{}});
 if(!result.ok)throw Error('Cloudinary upload failed. Check the video format and size.');
 return result.json();
}
const key=/^[a-f0-9-]{36}$/;
const json=express.json({limit:'32kb'});
export function styles(api,db,settings){
 const jobs=db.collection('directorJobs'),live=db.doc('directorSettings/published');
 api.post('/director/start',json,async(req,res)=>{
   const {size,hint,type}=req.body;
   if(!Number.isInteger(size)||size<1||size>max||!['video/mp4','video/webm','video/quicktime'].includes(type))return res.sendStatus(400);
   const id=randomUUID();
   await jobs.doc(id).create({size,hint:String(hint||'').slice(0,80),at:Date.now(),offset:0,state:'upload',owner:res.locals.uid});
   res.json({id});
 });
 api.post('/director/chunk/:id/:offset',express.raw({type:'application/octet-stream',limit:'10mb'}),async(req,res)=>{
   const {id,offset}=req.params,buf=req.body;
   if(!key.test(id)||!Buffer.isBuffer(buf))return res.sendStatus(400);
   const ref=jobs.doc(id),j=(await ref.get()).data();
   if(!j||j.owner!==res.locals.uid||j.state!=='upload'||j.offset!==+offset||buf.length!==Math.min(10*1024*1024,j.size-j.offset))return res.sendStatus(409);
   if(!j.offset&&buf.toString('ascii',4,8)!=='ftyp'&&buf.readUInt32BE(0)!==0x1a45dfa3)return res.status(400).json({error:'Invalid MP4, MOV or WebM file / गलत वीडियो'});
   const end=j.offset+buf.length;
   try{
    const data=await cloud(id,buf,j.offset,j.size);
    const done=end===j.size;
    if(done&&(!data.secure_url?.startsWith('https://res.cloudinary.com/')||data.public_id!=='motionfly/director-samples/'+id||data.bytes>max))throw Error('Invalid Cloudinary video');
    await ref.update(done?{state:'queued',offset:end,url:data.secure_url,public_id:data.public_id}:{offset:end});
    res.json({offset:end});
   }catch(e){res.status(422).json({error:e.message})}
 });
 api.post('/director/run/:id',async(req,res)=>{
   const id=req.params.id;if(!key.test(id))return res.sendStatus(400);
   const ref=jobs.doc(id);
   const j=await db.runTransaction(async tx=>{
     const x=(await tx.get(ref)).data();
     if(!x||x.owner!==res.locals.uid||!x.url||!(x.state==='queued'||x.state==='failed'||(['extract','ai'].includes(x.state)&&Date.now()-x.started>190000)))return null;
     tx.update(ref,{state:'extract',started:Date.now(),error:''});return x;
   });
   if(!j)return res.sendStatus(409);
   res.type('application/x-ndjson');const emit=x=>{if(!res.destroyed)res.write(JSON.stringify(x)+'\n')};
   emit({stage:2});const pulse=setInterval(()=>emit({pending:true}),7000);
   
   try{
    const r=await fetch(j.url,{redirect:'error',signal:AbortSignal.timeout(22000)});
    if(!r.ok||Number(r.headers.get('content-length'))>max)throw Error('Sample unavailable. Retry later.');
    const parts=[];let size=0;
    for await(const b of r.body){size+=b.length;if(size>max)throw Error('Video exceeds 50MB');parts.push(b)}
    let media;
    try{media=await extract(Buffer.concat(parts))}catch{
      await cloud(id).catch(()=>{});await ref.update({state:'invalid',error:'Use a valid 10–60 second video up to 4K.'});
      emit({error:'Invalid video / कृपया 10–60 सेकंड का सही वीडियो चुनें।'});return;
    }
    await ref.update({state:'ai'});emit({stage:3});
    const text=media.audio?(await backend(id,'transcribe',{audio:media.audio})).text:'';
    const metrics={...media.metrics,audio:!!media.audio,wordsPerSec:+((text.trim()?text.trim().split(/\s+/).length:0)/media.metrics.duration).toFixed(2)};
    const result=await backend(id,'analyse',{frames:media.frames,context:{metrics,hint:j.hint,transcript:text}});
    const draft=Blueprint.parse(result.blueprint);
    await ref.update({draft,metrics,tokens:result.tokens,state:'draft',revision:1});
    emit({stage:4,id});
   }catch(e){
     const error=/^(OpenAI|AI |Cloudinary|Analysis service|Sample unavailable)/.test(e.message)?e.message:'Analysis failed / दोबारा कोशिश करें';
     await ref.update({state:'failed',error});emit({error});
   }finally{clearInterval(pulse);res.end()}
 });
 api.get('/director/jobs',async(req,res)=>{
   const [all,current]=await Promise.all([jobs.orderBy('at','desc').limit(120).get(),live.get()]);
   const published=current.get('items')||{};
   res.json({limit,published,items:all.docs.map(d=>({id:d.id,...d.data()})).filter(x=>x.state!=='upload')});
 });
 api.post('/director/edit/:id',json,async(req,res)=>{
   const {id}=req.params,{action,revision}=req.body;
   if(!key.test(id)||!['save','publish','disable','delete'].includes(action))return res.sendStatus(400);
   const parsed=Blueprint.safeParse(req.body.blueprint);
   if(['save','publish'].includes(action)&&!parsed.success)return res.status(400).json({error:'Invalid style fields'});
   const ref=jobs.doc(id);
   const result=await db.runTransaction(async tx=>{
     const [doc,index,manual]=await tx.getAll(ref,live,settings);
     const row=doc.data(),items=index.get('items')||{};
     if(!row||row.state!=='draft'||row.revision!==revision)return 'Reload before editing.';
     if(action==='publish'){
       if(!items[id]&&Object.keys(items).length+(manual.get('rules')||[]).length>=limit)return 'Live rule limit reached';
       items[id]=parsed.data;
     }
     if(action==='disable'||action==='delete')delete items[id];
     if(action!=='save')tx.set(live,{items});
     if(action==='delete')tx.delete(ref);else tx.update(ref,{revision:revision+1,...(action==='disable'?{}:{draft:parsed.data})});
     return '';
   });
   if(result)return res.status(409).json({error:result});
   if(action==='delete')await cloud(id).catch(()=>{});
   res.json({ok:true});
 });
 api.post('/director/metric',json,async(req,res)=>{
   const {id,event,video}=req.body;
   if(typeof id!=='string'||typeof video!=='string'||!key.test(id)||!key.test(video)||!['use','download'].includes(event))return res.sendStatus(400);
   const ref=jobs.doc(id),record=ref.collection('uses').doc(video);
   await db.runTransaction(async tx=>{
     const [j,v,p]=await tx.getAll(ref,record,live);
     if(!j.exists||!p.get('items')?.[id])return;
     if(event==='use'&&!v.exists){tx.create(record,{uid:res.locals.uid});tx.update(ref,{uses:FieldValue.increment(1)})}
     if(event==='download'&&v.get('uid')===res.locals.uid&&!v.get('done')){tx.update(record,{done:true});tx.update(ref,{downloads:FieldValue.increment(1)})}
   });res.json({ok:true});
 });
}
export {limit};
