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
  const result=video ? await exportRawVideoInBrowser({...params,videoFile:file(video,'video/mp4')})
    : await exportVideoInBrowser(params);
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result.split(',').at(-1));
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(result.blob);
  });
};
