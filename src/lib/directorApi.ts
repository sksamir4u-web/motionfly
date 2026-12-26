import {Blueprint,bestStyle,mapped,type Style} from '../shared/blueprint.ts';
import {auth} from './firebase.ts';
import {DirectorSchema,type Direction} from '../shared/sceneSchema.ts';
import {chooseRule} from '../shared/director.ts';
const url='https://motionfly-render-633910241988.us-central1.run.app/director';
export async function directorApi(save?:{rules:Direction[],version:number}){
  const token=await auth.currentUser?.getIdToken();
  if(!token)throw Error('Please sign in with Google.');
  const res=await fetch(url,{method:save?'POST':'GET',signal:AbortSignal.timeout(16000),
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:save?JSON.stringify(save):undefined});
  if(!res.ok)throw Error(res.status===409?'Changed elsewhere. Reload before publishing.':res.status===403?'Admin sign-in required.':'Director unavailable. Retry ('+res.status+').');
  const data=await res.json();
  const rows=Object.entries(data.published??{}).flatMap(([id,v])=>{const b=Blueprint.safeParse(v);return b.success?[{id,blueprint:b.data}]:[]});
  return {rows,limit:Number(data.limit)||40,rules:DirectorSchema.parse(data.rules),version:Number(data.version)};
}
export async function loadDirection(topic:string,text:string){
  try{
    const result=await Promise.race([directorApi(),new Promise<undefined>(resolve=>setTimeout(resolve,4500))]);
    if(!result)return;
    const matched=bestStyle(result.rows,topic,text);
    const manual=chooseRule(result.rules.filter(r=>!r.keyword||text.normalize().toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).includes(r.keyword)),topic,text);
    if(matched&&(!manual?.keyword||matched.score>=100))return {blueprint:matched.blueprint,styleId:matched.id,direction:mapped(matched.blueprint),musicMood:matched.blueprint.audio_direction.recommended_bgm_mood};
    return manual?{direction:manual}:undefined;
  }catch{return undefined}
}
export async function backup(file:File){
  const token=await auth.currentUser?.getIdToken();
  if(!token)throw Error('Sign in again.');
  const r=await fetch('/api/cloudinary/sign',{method:'POST',headers:{Authorization:'Bearer '+token}});
  const s=await r.json();
  if(!r.ok||!s.ok||!s.cloudName||!s.signature)throw Error('Cloudinary signing failed');
  const data=new FormData();data.append('file',file);data.append('folder',s.folder||'aimotionfly/samples');
  data.append('timestamp',String(s.timestamp));data.append('signature',s.signature);data.append('api_key',s.apiKey);
  const result=await fetch('https://api.cloudinary.com/v1_1/'+encodeURIComponent(s.cloudName)+'/'+(file.type.startsWith('video/')?'video':'image')+'/upload',{method:'POST',body:data});
  if(!result.ok)throw Error('Cloudinary upload failed');
  return String((await result.json()).secure_url);
}

export async function styleRequest(path:string,body?:unknown){
 const token=await auth.currentUser?.getIdToken();
 if(!token)throw Error('Sign in with your Google admin account.');
 const binary=body instanceof Blob;
 const r=await fetch(url+'/'+path,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':binary?'application/octet-stream':'application/json'},body:binary?body:JSON.stringify(body),signal:AbortSignal.timeout(175000)});
 if(!r.ok){const msg=(await r.json().catch(()=>null))?.error;
 throw Error(msg||(r.status===403?'Google admin access required.':r.status===401?'Please sign in again.':'Request failed / फिर कोशिश करें ('+r.status+')'))}
 return r;
}
export async function recordStyle(id:string,video:string,event:'use'|'download'){
 try{await styleRequest('metric',{id,event,video})}catch{/* Analytics must not block exports. */}
}
