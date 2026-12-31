import assert from 'node:assert/strict';
import test from 'node:test';
import {speechWords} from './timing.ts';
import {speechFrames} from './rhythm.ts';
import {tiltStage} from './perspective.ts';

test('Whisper words respect pauses, clip boundaries and Hindi spelling',()=>{
  const words=speechWords([{word:' घर ',start:0,end:.21},{word:'पर',start:.19,end:.39},
    {word:'service',start:1.35,end:1.8},{word:'late',start:2,end:3}],1500);
  assert.deepEqual(words,[{word:'घर',startMs:0,endMs:210},{word:'पर',startMs:210,endMs:390},{word:'service',startMs:1350,endMs:1500}]);
  assert.deepEqual(speechWords(undefined,500),[]);
});
test('HyperFrames RMS follows a voice burst and releases into silence',()=>{
  const data=new Float32Array(24000);data.fill(.6,8000,12000);
  const levels=speechFrames({duration:1,sampleRate:24000,getChannelData:()=>data});
  assert.equal(levels.length,30);assert.equal(levels[0],0);assert.ok(levels[13]>.8);assert.ok(levels[29]<.05);
});
test('Projected camera is stable when seeking and varies across frames',()=>{
  const frames=[];const ctx={transform:(...args)=>frames.push(args)};
  for(const time of [25,500,25])tiltStage(ctx,time,.4,1);
  assert.deepEqual(frames[0],frames[2]);assert.notDeepEqual(frames[0],frames[1]);assert.ok(frames.flat().every(Number.isFinite));
});

test('a voice on the right channel drives the camera',()=>{
  const silence=new Float32Array(24000),voice=silence.slice();
  voice.fill(.65,8000,14000);
  const levels=speechFrames({duration:1,sampleRate:24000,numberOfChannels:2,getChannelData:i=>i?voice:silence});
  assert.ok(levels[15]>.7);
  assert.equal(levels[0],0);
});
