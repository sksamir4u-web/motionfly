// Independent, unmodified ffmpeg.js 4.2.9003 MP4 worker (GPL-2.0).
// Source and notices: https://github.com/Kagami/ffmpeg.js/blob/master/LICENSE.MP4
// Fetch only program code with SRI. The media stays in a local worker.
const url='https://cdn.jsdelivr.net/npm/ffmpeg.js@4.2.9003/ffmpeg-worker-mp4.js';
const integrity='sha384-Jdb6mp0cEak85RzoVcU5xbh/gqbpyMnWLYMLAQAUYg0AGvjTDOTzOf+dT3YoZNvs';
export async function compatibleAudio(original:Blob,codec:string,signal?:AbortSignal):Promise<Blob>{
  if(codec!=='opus'||original.size>32*1024*1024||typeof Worker==='undefined'||!globalThis.crypto?.subtle)return original;
  const controller=new AbortController();
  const cancel=()=>controller.abort();
  signal?.throwIfAborted();
  signal?.addEventListener('abort',cancel,{once:true});
  let worker:Worker|undefined,local:string|undefined;
  const timer=setTimeout(cancel,30000);
  try{
    const response=await fetch(url,{integrity,credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});
    if(!response.ok)return original;
    const code=await response.arrayBuffer();
    const signature=await crypto.subtle.digest('SHA-384',code);
    if('sha384-'+btoa(String.fromCharCode(...new Uint8Array(signature)))!==integrity)return original;
    local=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
    const data=new Uint8Array(await original.arrayBuffer());
    controller.signal.throwIfAborted();
    const w=worker=new Worker(local);
    return await new Promise<Blob>((resolve,reject)=>{
      controller.signal.onabort=()=>reject(Error('Conversion timed out'));
      w.onerror=()=>reject(Error('Worker failed'));
      w.onmessage=({data:msg})=>{
        if(msg.type==='ready'){
          w.postMessage({type:'run',MEMFS:[{name:'input.mp4',data}],arguments:[
            '-v','error','-i','input.mp4','-map','0:v:0','-map','0:a:0','-c:v','copy',
            '-c:a','aac','-ar','48000','-b:a','192k','-movflags','+faststart','output.mp4'
          ]},[data.buffer]);
        }else if(msg.type==='error'||msg.type==='abort'||(msg.type==='exit'&&msg.data!==0)){
          reject(Error('AAC conversion failed'));
        }else if(msg.type==='done'){
          const bytes=msg.data?.MEMFS?.find((f:{name:string})=>f.name==='output.mp4')?.data;
          if(!(bytes instanceof Uint8Array)||bytes.length<1024)return resolve(original);
          const atoms=new TextDecoder('latin1').decode(bytes.subarray(0,1024*1024));
          resolve(atoms.includes('mp4a')&&atoms.includes('avc1')?new Blob([bytes.slice()],{type:'video/mp4'}):original);
        }
      };
    });
  }catch{
    signal?.throwIfAborted();
    return original;
  }finally{
    clearTimeout(timer);
    signal?.removeEventListener('abort',cancel);
    worker?.terminate();
    if(local)URL.revokeObjectURL(local);
  }
}
