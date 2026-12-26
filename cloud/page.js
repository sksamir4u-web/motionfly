import {followSpeech} from '../src/shared/motionCues.ts';
import {renderFrame} from '../src/shared/sceneRenderer.ts';
import {preloadImage} from '../src/lib/imageTools.ts';
import {computeVoiceEnvelope,startProceduralAudioMix} from '../src/engine/audioMix.ts';
import {encodeAudioBufferToCompactWavBlob} from '../src/engine/audioMix.ts';
import {exportVideoInBrowser} from '../src/engine/browserExporter.ts';
import {exportRawVideoInBrowser} from '../src/engine/rawVideoEditor.ts';
import {decodeAndMeasureAudio} from '../src/engine/audioMix.ts';
import {ScenePlanSchema} from '../src/shared/sceneSchema.ts';

window.renderJob=async ({meta,video,voice})=>{
  const file=(b64,type)=>new File([Uint8Array.from(atob(b64),x=>x.charCodeAt(0))],'input',{type});
  let plan=ScenePlanSchema.parse(meta.plan);
  const voiceBuffer=voice ? (await decodeAndMeasureAudio(file(voice,'audio/wav'))).buffer : null;
  if (voiceBuffer && voiceBuffer.duration>41) throw Error('Invalid audio duration');
  const params={...meta,plan,voiceBuffer};
  if(!video && plan.scenes.every(s=>s.beats?.length)){
    const energy=computeVoiceEnvelope(voiceBuffer,30);
    plan=followSpeech(plan,energy,30);
    const [directorArt,logoImage,productImage]=await Promise.all([preloadImage(plan.direction?.art).catch(()=>null),preloadImage(meta.logoUrl),preloadImage(meta.productImageUrl)]);
    const ctx=new OfflineAudioContext(1,Math.ceil(plan.durationMs*48),48000);
    startProceduralAudioMix({ctx,destination:ctx.destination,plan,voiceBuffer,musicEnabled:meta.musicEnabled,startOffsetSec:0});
    const wav=await encodeAudioBufferToCompactWavBlob(await ctx.startRendering(),48000);
    const canvas=document.createElement('canvas');
    canvas.width=1080;canvas.height=1920;
    const painter=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
    // Inspect the actual canvas for each caption before encoding. If a
    // composition is blank, rebuild that phrase as readable type and recheck.
    const probe=document.createElement('canvas');
    probe.width=54;probe.height=96;
    const sample=probe.getContext('2d',{willReadFrequently:true});
    const visible=()=>{
      sample.drawImage(canvas,0,0,54,96);
      const px=sample.getImageData(4,15,46,49).data;
      let changes=0;
      for(let n=4;n<px.length;n+=4){
        if(Math.abs(px[n]-px[n-4])+Math.abs(px[n+1]-px[n-3])+Math.abs(px[n+2]-px[n-2])>105)changes++;
      }
      return changes>=7;
    };
    const paint=(ms)=>renderFrame(painter,plan,ms,{width:1080,height:1920,directorArt,logoImage,productImage,
      brandName:meta.brandName,showCaptions:meta.showCaptions,voiceEnergy:energy[Math.floor(ms*.03)]||0});
    for(const cue of plan.captions){
      const ms=Math.min(cue.endMs-1,Math.round(cue.startMs+(cue.endMs-cue.startMs)*.7));
      if(ms<cue.startMs)continue;
      paint(ms);
      if(visible())continue;
      plan={...plan,scenes:plan.scenes.map(s=>ms<s.startMs||ms>=s.endMs?s:{
        ...s,kind:'kinetic',showProduct:false,showLogoHero:false,illustration:undefined,
        beats:s.beats.map(b=>b.ms>=cue.startMs&&b.ms<cue.endMs?{...b,label:cue.text,illustration:undefined}:b)
      })};
      paint(ms);
      if(!visible())throw Error('Unreadable scene');
    }
    window.paintBatch=(first,count)=>{
      const images=[];
      for(let i=first;i<first+count;i++){
        paint(i*1000/30);
        images.push(canvas.toDataURL('image/jpeg',.9).split(',')[1]);
      }
      return images;
    };
    return {audio:await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(reader.error);
      reader.readAsDataURL(wav);
    })};
  }
  const result=video ? await exportRawVideoInBrowser({...params,videoFile:file(video,'video/mp4')})
    : await exportVideoInBrowser(params);
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(',').at(-1));
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(result.blob);
  });
};
