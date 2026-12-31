// Offline, fixed code-authored composition. The source media is never evaluated as HTML.
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path');
const [source,folder]=process.argv.slice(2);
if(!source||!folder)throw Error('Expected a portrait MP4 and a new project directory');
const meta=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-of','json',path.resolve(source)],{encoding:'utf8'}));
const v=meta.streams.find(x=>x.codec_type==='video'),a=meta.streams.find(x=>x.codec_type==='audio');
const duration=Number(v?.duration);
if(!a||v?.codec_name!=='h264'||v.width!==1080||v.height!==1920||!(duration>=1&&duration<=300))throw Error('Expected Full HD portrait H.264 with audio, 1 to 300 seconds');
fs.mkdirSync(folder);
const join=name=>path.join(folder,name);
if(a.codec_name==='aac')fs.copyFileSync(source,join('source.mp4'));
else execFileSync(process.execPath,[path.join(__dirname,'compat.cjs'),path.resolve(source),join('source.mp4')]);
fs.copyFileSync(require.resolve('gsap/dist/gsap.min.js'),join('gsap.min.js'));
fs.writeFileSync(join('index.html'),`<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=1080,height=1920">
<script src="./gsap.min.js"></script>
<style>*{margin:0}body,#master{width:1080px;height:1920px;overflow:hidden;background:#101932}
#master{position:relative}.clip{visibility:hidden;position:absolute;inset:0;width:100%;height:100%}
#edge{position:absolute;bottom:0;width:100%;height:8px;background:#49e5ba;transform-origin:left}
#light{position:absolute;inset:0;background:linear-gradient(110deg,transparent 32%,#ffffff33,transparent 68%)}</style></head>
<body><div id="master" data-composition-id="master" data-start="0" data-width="1080" data-height="1920" data-fps="30" data-duration="${duration}">
<video class="clip" id="footage" playsinline data-start="0" data-duration="${duration}" data-track-index="0" data-has-audio="true" src="./source.mp4"></video>
<div id="light"></div><div id="edge"></div></div>
<script>
const tl=gsap.timeline({paused:true});
tl.fromTo('#footage',{scale:1.035},{scale:1,duration:.65,ease:'power2.out'},0)
.fromTo('#light',{xPercent:-120},{xPercent:120,duration:.85,ease:'sine.inOut'},0)
.fromTo('#edge',{scaleX:0},{scaleX:1,duration:${duration},ease:'none'},0);
window.__timelines={master:tl};
</script></body></html>`);
