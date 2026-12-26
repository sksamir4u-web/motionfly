import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,writeFile,readFile,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const run=promisify(execFile);
export async function extract(bytes){
 const dir=await mkdtemp(join(tmpdir(),'mf-style-'));
 try{
 const source=join(dir,'sample');
 await writeFile(source,bytes);
 const opts={timeout:22000,maxBuffer:5e6};
 const safe=['-v','error','-protocol_whitelist','file','-format_whitelist','mov,matroska,webm'];
 const {stdout}=await run('ffprobe',[...safe,'-show_streams','-show_format','-of','json',source],opts);
 const {streams,format}=JSON.parse(stdout),v=streams.find(s=>s.codec_type==='video'&&!s.disposition?.attached_pic);
 const duration=Number(format.duration||v?.duration);
 if(!v||!Number.isFinite(duration)||duration<10||duration>60.001||!v.width||!v.height||v.width*v.height>9000000)throw Error('invalid');
 const rotated=Math.abs(v.side_data_list?.find(x=>x.rotation)?.rotation||0)%180===90;
 const ratio=rotated?v.height/v.width:v.width/v.height;
 const aspect=['9:16','16:9','1:1'].find((x,i)=>Math.abs(ratio-[9/16,16/9,1][i])<.025)||ratio.toFixed(3)+':1';
 const audio=streams.some(s=>s.codec_type==='audio');
 const args=[...safe,'-threads','2','-i',source,'-t',String(duration),'-vf','fps=5,scale=32:32','-an','-pix_fmt','rgb24','-f','rawvideo',join(dir,'raw'),
 '-t',String(duration),'-vf','fps='+12/duration+',scale=384:384:force_original_aspect_ratio=decrease','-frames:v','12','-q:v','5','-an',join(dir,'%02d.jpg')];
 if(audio)args.push('-t',String(duration),'-vn','-ac','1','-ar','16000','-b:a','48k',join(dir,'speech.mp3'));
 await run('ffmpeg',args,opts);
 const raw=await readFile(join(dir,'raw')),hist=new Map();
 let cuts=0,last=-5;
 for(let pos=0;pos+3072<=raw.length;pos+=3072){
   let diff=0;
   for(let i=pos;i<pos+3072;i+=3){
     let hex='#';
     for(let j=i;j<i+3;j++){if(pos)diff+=Math.abs(raw[j]-raw[j-3072]);hex+=((raw[j]&240)+8).toString(16).padStart(2,'0')}
     hist.set(hex,(hist.get(hex)||0)+1);
   }
   if(diff/3072>29&&pos/3072-last>=3){last=pos/3072;cuts++}
 }
 const colors=[...hist].sort((a,b)=>b[1]-a[1]).slice(0,6).map(x=>x[0]);
 const frames=await Promise.all((await readdir(dir)).filter(n=>n.endsWith('.jpg')).sort().map(n=>readFile(join(dir,n),'base64')));
 if(!frames.length)throw Error('empty');
 return {frames,audio:audio?await readFile(join(dir,'speech.mp3'),'base64'):null,metrics:{duration,aspect,colors,cuts,secondsPerCut:+(duration/(cuts+1)).toFixed(2),frames:frames.length}};
 }finally{await rm(dir,{recursive:true,force:true})}
}
