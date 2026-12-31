import {computeRmsAt,energyMix,onsets} from './hf-audio.mjs';
export {computeRmsAt};

export function speechFrames(buffer:Pick<AudioBuffer,'duration'|'sampleRate'|'getChannelData'> & {numberOfChannels?:number},fps=30){
  const channels=[buffer.getChannelData(0)];
  if((buffer.numberOfChannels??1)>1)channels.push(buffer.getChannelData(1));
  const signal=energyMix({channels,sampleRate:buffer.sampleRate});
  const frames=new Float32Array(Math.ceil(buffer.duration*fps));
  let peak=.08;
  for(let i=0;i<frames.length;i++){
    frames[i]=computeRmsAt(signal,buffer.sampleRate,i/fps);
    peak=Math.max(peak,frames[i]);
  }
  // Mark stressed syllables without mistaking room noise for narration.
  if(signal.length && buffer.duration<=120){
    const {events}=onsets({channels:[signal],sampleRate:buffer.sampleRate},
      {method:'energy',hopMs:10,minGapMs:160,threshold:.25});
    for(const event of events){
      const i=Math.round(event.t*fps);
      if(frames[i]>.015)frames[i]+=peak*.32*event.strength;
    }
  }
  let level=0;
  for(let i=0;i<frames.length;i++){
    const target=Math.min(1,frames[i]/peak);
    level+=(target-level)*(target>level?.58:.22);
    frames[i]=level;
  }
  return frames;
}
