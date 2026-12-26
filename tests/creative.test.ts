import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readBrief,estimatedSpeech,finishDirection} from '../server/creative.ts';
import {directSpeech,speechPhrases} from '../server/speechDirector.ts';
import {motionCues,followSpeech} from '../src/shared/motionCues.ts';
import {buildDeterministicPlan} from '../src/shared/deterministicPlanner.ts';
import {generateScenePlanWithOpenAI} from '../server/adapters/openai.ts';

function make(text:string,seed=7){
 const words=estimatedSpeech(text,6000)!;
 const base=buildDeterministicPlan(text,6000,'bold','word',words);
 base.captions=speechPhrases(words,6000);
 return finishDirection(directSpeech(base,words),text,undefined,false,undefined,seed);
}
test('render variants persist and timing is independent of styling',()=>{
 const a=make('Business dashboard. UPI payment. Code an app. Join now.');
 const b=make('Business dashboard. UPI payment. Code an app. Join now.',12);
 assert.notDeepEqual(a.creative,b.creative);
 assert.deepEqual(a.captions,b.captions);
 assert.deepEqual(motionCues(a).map(c=>c.ms),motionCues(b).map(c=>c.ms));
 const timed=followSpeech(a,Array.from({length:180},(_,i)=>i%4===0?0:1),30);
 for(const c of motionCues(timed))assert.ok(timed.motionWords?.some(w=>w.startMs===c.ms));
});
test('reject invented claims, inappropriate pictures and invalid creative directions',()=>{
 const text='Free time is precious. Sales fell by 30%.';
 const base=make(text);
 for(const s of base.scenes)for(const b of s.beats??[]) b.label='90% off';
 const fixed=finishDirection(base,text);
 assert.ok(!JSON.stringify(fixed).includes('90% off'));
 assert.ok(!motionCues(fixed).some(c=>c.motif==='chart'||c.motif==='offer'));
 assert.equal(readBrief({topic:'banking',tone:'unknown'}),undefined);
});
test('Hindi and Hinglish coverage',()=>{
 for(const [text,motif] of [['सेहत पर ध्यान।','health'],['UPI se payment karo.','banking'],['Himmat mat haaro.','climb'],['स्कूल में विज्ञान।','education'],['Plan your journey.','route'],['Business dashboard.','dashboard'],['Code a website.','code'],['Join us today.','action']]){
   const plan=make(text);
   assert.ok(motionCues(plan).some(c=>c.motif===motif),text);
 }
});
test('typed planner brief survives a mocked response',async t=>{
 const old=process.env.OPENAI_API_KEY;
 process.env.OPENAI_API_KEY='offline-only';
 t.after(()=>{if(old)process.env.OPENAI_API_KEY=old;else delete process.env.OPENAI_API_KEY});
 const text='Start your business.',words=estimatedSpeech(text,3000)!;
 const brief={tone:'serious',intent:'teach',audience:'professionals',topic:'business'};
 t.mock.method(globalThis,'fetch',async (_:unknown,init:RequestInit)=>{
   const req=JSON.parse(String(init.body));
   assert.ok(req.response_format.json_schema.schema.required.includes('audience'));
   const shots=speechPhrases(words,3000).map((c,id)=>({id,headline:c.text,illustration:'dashboard',focus:'business.',product:false}));
   return Response.json({choices:[{message:{content:JSON.stringify({...brief,shots})}}]});
 });
 const result=await generateScenePlanWithOpenAI(text,3000,'auto','word',words);
 assert.deepEqual(result.brief,brief);
});

test('new, unrelated film and retail scripts get distinct art direction',()=>{
  for(const text of ['A new animated movie opens next week.', 'नई फिल्म का ट्रेलर आ गया।','Kal anime episode dekho.']){
    assert.equal(make(text).creative?.topic,'cinema');
  }
  const product=make('Discover our luxury fragrance today.');
  assert.equal(finishDirection({...product,showProductImage:true},'Discover our luxury fragrance today.').creative?.topic,'product');
  assert.notEqual(make('Enjoy your morning workout.').creative?.topic,'cinema');
});

test('all presenter poses can be saved and replayed with their original cue times',()=>{
  const words=estimatedSpeech('Why wait? Begin today.',6000)!;
  const base=buildDeterministicPlan('Why wait? Begin today.',6000,'bold','word',words);
  base.captions=speechPhrases(words,6000);
  for(const pose of ['present','think','type','celebrate','explain'] as const){
    const plan=directSpeech(base,words,[{id:0,focus:'Why',illustration:'none',product:false,headline:'Why wait?',pose}]);
    const out=finishDirection(plan,'Why wait? Begin today.');
    assert.equal(out.scenes[0].beats?.[0].pose,pose);
    assert.equal(out.scenes[0].beats?.[0].ms,words[0].startMs);
  }
});
