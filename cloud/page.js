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
  const plan=ScenePlanSchema.parse(meta.plan);
  const voiceBuffer=voice ? (await decodeAndMeasureAudio(file(voice,'audio/wav'))).buffer : null;
  if (voiceBuffer && voiceBuffer.duration>41) throw Error('Invalid audio duration');
  const params={...meta,plan,voiceBuffer};
  if(!video && plan.scenes.every(s=>s.beats?.length)){
    const [logoImage,productImage]=await Promise.all([preloadImage(meta.logoUrl),preloadImage(meta.productImageUrl)]);
    const ctx=new OfflineAudioContext(1,Math.ceil(plan.durationMs*48),48000);
    startProceduralAudioMix({ctx,destination:ctx.destination,plan,voiceBuffer,musicEnabled:meta.musicEnabled,startOffsetSec:0});
    const wav=await encodeAudioBufferToCompactWavBlob(await ctx.startRendering(),48000);
    const canvas=document.createElement('canvas');
    canvas.width=1080;canvas.height=1920;
    const painter=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
    const energy=computeVoiceEnvelope(voiceBuffer,30);
    window.paintBatch=(first,count)=>{
      const images=[];
      for(let i=first;i<first+count;i++){
        renderFrame(painter,plan,i*1000/30,{width:1080,height:1920,logoImage,productImage,
          brandName:meta.brandName,showCaptions:meta.showCaptions,voiceEnergy:energy[i]||0});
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
