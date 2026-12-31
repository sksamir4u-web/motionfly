// Adapted from @hyperframes/core 0.10.84 dist/beats/beatDetection.js.
// Apache-2.0, see public/licenses/hyperframes.txt. Typed PCM and bounded sample intervals.
export function computeRmsAt(channelData:Float32Array,sampleRate:number,time:number){
  const halfWindow=Math.floor(sampleRate*.05);
  const center=Math.floor(time*sampleRate);
  const start=Math.max(0,center-halfWindow),end=Math.min(channelData.length,center+halfWindow);
  let sum=0;
  for(let i=start;i<end;i++){const s=channelData[i]??0;sum+=s*s}
  return Math.sqrt(sum/Math.max(end-start,1));
}

export function speechFrames(buffer:Pick<AudioBuffer,'duration'|'sampleRate'|'getChannelData'>,fps=30){
  const signal=buffer.getChannelData(0),frames=new Float32Array(Math.ceil(buffer.duration*fps));
  let peak=.08;
  for(let i=0;i<frames.length;i++){
    frames[i]=computeRmsAt(signal,buffer.sampleRate,i/fps);
    peak=Math.max(peak,frames[i]);
  }
  let level=0;
  for(let i=0;i<frames.length;i++){
    const target=Math.min(1,frames[i]/peak);
    level+=(target-level)*(target>level?.58:.22);
    frames[i]=level;
  }
  return frames;
}
