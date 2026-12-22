import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildDeterministicPlan } from '../src/shared/deterministicPlanner.ts';
import { motionCues, cueAt, sceneIndex } from '../src/shared/motionCues.ts';
import { ScenePlanSchema } from '../src/shared/sceneSchema.ts';

test('events start on the spoken word and respect silence between accents', () => {
  const words = ['Bina','camera','edit','upload','फ्री'].map((word,i)=>({
    word, startMs:i*550, endMs:i*550+490
  }));
  const p = buildDeterministicPlan('Bina camera edit upload फ्री', 2750, 'bold', 'word', words);
  p.scenes = [{ ...p.scenes[0], endMs:2750, sfx:'pop' }];
  const cues = motionCues(p);
  assert.equal(cueAt(p,0,549)?.motif, undefined);
  assert.equal(cueAt(p,0,550)?.word, 'Bina camera');
  assert.equal(cueAt(p,0,1650)?.motif, 'upload');
  assert.equal(cueAt(p,0,2200)?.motif, 'offer');
  const hits = cues.filter(c=>c.sound!=='none');
  assert.ok(hits.every((c,i)=>!i || c.ms-hits[i-1].ms>=950));
  assert.ok(motionCues({...p, scenes:[{...p.scenes[0],sfx:'none'}]}).every(c=>c.sound==='none'));
});

test('long transcripts retain a short closing shot and continuous boundaries', () => {
  const words = Array.from({length:80}, (_,i)=>({
    word:i%4===3?'record.':'voice', startMs:i*400, endMs:i*400+350
  }));
  const p = buildDeterministicPlan(words.map(w=>w.word).join(' '),32000,'bold','word',words);
  ScenePlanSchema.parse(p);
  assert.ok(p.scenes.length>10);
  assert.ok(p.scenes.at(-1)!.startMs>=29000);
  p.scenes.forEach((s,i)=>{
    assert.equal(sceneIndex(p,s.startMs),i);
    assert.equal(s.endMs,p.scenes[i+1]?.startMs??32000);
    assert.ok(words.some(w=>w.startMs===s.startMs));
  });
  assert.equal(sceneIndex(p,32000),p.scenes.length-1);
});

test('script estimates, short clips and the existing clock demo still validate', () => {
  for (const ms of [1200,3800,9000,30000,40000]) {
    for (const script of ['Hello.', 'बोलो। वीडियो बनाओ। डाउनलोड करो।', '10 minute ek hafta 70 minute']) {
      const p=buildDeterministicPlan(script,ms);
      ScenePlanSchema.parse(p);
      assert.ok(motionCues(p).every(c=>c.ms>=0 && c.ms<ms));
    }
  }
});
