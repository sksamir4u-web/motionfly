// Standalone development tool only. Do not bundle ffmpeg.js into either SaaS client.
// npm ci --ignore-scripts && node compat.cjs input.mp4 new-output.mp4
// For locally generated H.264 files. No uploads or network access.
const fs=require('node:fs');
const [src,dst]=process.argv.slice(2);
if(!src||!dst||!dst.toLowerCase().endsWith('.mp4'))throw Error('Expected source and new destination.mp4');
if(fs.statSync(src).size>32*1024*1024)throw Error('Use native FFmpeg above 32 MiB');
const bytes=fs.readFileSync(src);
if(bytes.toString('ascii',4,8)!=='ftyp'||!bytes.includes(Buffer.from('avc1')))throw Error('Expected H.264 MP4');
const run=require('ffmpeg.js/ffmpeg-mp4.js');
let status;
const result=run({MEMFS:[{name:'input.mp4',data:new Uint8Array(bytes)}],
 arguments:['-v','error','-i','input.mp4','-map','0:v:0','-map','0:a:0','-c:v','copy','-c:a','aac','-ar','48000','-b:a','192k','-movflags','+faststart','output.mp4'],
 onExit:code=>{status=code}});
const file=result.MEMFS.find(f=>f.name==='output.mp4');
if(status||!file||!Buffer.from(file.data).includes(Buffer.from('mp4a')))throw Error('Audio conversion failed');
fs.writeFileSync(dst,file.data,{flag:'wx'});
