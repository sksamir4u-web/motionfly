import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildDeterministicPlan } from '../src/shared/deterministicPlanner.ts';
import { followSpeech, motifNames, motionCues, cueAt, sceneIndex } from '../src/shared/motionCues.ts';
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

test('unrelated numbers do not trigger the education example', () => {
  const p=buildDeterministicPlan('This week our store grew from 10 to 70 orders.',6500);
  assert.ok(!JSON.stringify(p).includes('Aaj se shuru'));
});
test('recognizes varied Hindi, English and Hinglish topics on unstaged scripts', () => {
  for (const [word,name] of Object.entries({घर:'house',खाना:'food',budget:'money',travel:'travel',जिम:'fitness',shopping:'shop',लक्ष्य:'goal',दुनिया:'planet',AI:'tech',idea:'idea'})) {
    const p=buildDeterministicPlan(word+' aur nayi kahani.',4200);
    assert.ok(motionCues(p).some(c=>c.motif===name),word);
  }
});
test('model-selected illustration is retained for synonyms and unknown options are rejected',()=>{
  const p=buildDeterministicPlan('Think about tomorrow',3100);
  for (const illustration of motifNames) {
    const plan=ScenePlanSchema.parse({...p,scenes:[{...p.scenes[0],illustration}]});
    assert.equal(motionCues(plan)[0].motif,illustration);
  }
  assert.throws(()=>ScenePlanSchema.parse({...p,scenes:[{...p.scenes[0],illustration:'unknown'}]}));
});
test('estimated timing avoids silent sections without moving measured timestamps',()=>{
  const p=buildDeterministicPlan('Go now. Come back.',4000);
  const env=new Float32Array(120).fill(1).fill(0,0,12).fill(0,45,66);
  const q=followSpeech(p,env,30);
  assert.equal(q.words![0].startMs,400);
  assert.ok(q.words!.every(w=>w.startMs<1500||w.startMs>=2200));
  assert.equal(q.scenes.at(-1)!.endMs,4000);
  const recorded={...p,timingSource:'word' as const};
  assert.equal(followSpeech(recorded,env,30),recorded);
  assert.equal(followSpeech(p,new Float32Array(120),30),p);
});

test('fast actions survive generic nouns and receive their own visual',()=>{
  const p=buildDeterministicPlan('Video editor test. Full HD download karo.',4000);
  const motifs=motionCues(p).map(c=>c.motif);
  assert.ok(motifs.includes('edit') && motifs.includes('download'));
});
