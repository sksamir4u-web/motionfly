import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildDeterministicPlan} from '../src/shared/deterministicPlanner.ts';
import {directSpeech,speechPhrases,alignScript} from '../server/speechDirector.ts';
import {ScenePlanSchema} from '../src/shared/sceneSchema.ts';
import {motionCues} from '../src/shared/motionCues.ts';

function direct(text:string){
  const words=text.split(' ').map((word,i)=>({word,startMs:i*500,endMs:i*500+450}));
  const duration=words.length*500;
  const plan=buildDeterministicPlan(text,duration,'bold','word',words,{hasBrandLogo:true});
  plan.captions=speechPhrases(words,duration);
  return ScenePlanSchema.parse(directSpeech(plan,words,[{id:0,headline:'Wrong 97%',focus:'unknown',illustration:'chart',product:false}]));
}
test('different topics use source words, contiguous cuts and measured accents',()=>{
  for(const text of ['Try a workout. Cook food. Read a book. Plan your trip.', 'पहले रिकॉर्ड करो। अब वीडियो डाउनलोड करो। फिर मोबाइल पर देखो।','Apni script likho. Audio upload karo. Ab edit karo.']){
    const plan=direct(text);
    assert.ok(plan.scenes.every((s,i)=>s.startMs===(plan.scenes[i-1]?.endMs??0)&&text.includes(s.headline)));
    assert.equal(plan.scenes.at(-1)?.endMs,plan.durationMs);
    const cues=motionCues(plan).filter(c=>c.motif);
    assert.ok(cues.length>=2);
    for(const c of cues) assert.ok(plan.motionWords?.some(w=>w.startMs===c.ms&&w.word===c.word));
  }
});
test('preserves negation, does not turn idioms into product offers',()=>{
  const plan=direct('Enjoy free time. No camera needed. No watermark on export.');
  assert.ok(!motionCues(plan).some(c=>c.motif==='offer'));
  assert.ok(plan.scenes.every(s=>s.kind!=='closing'||s.endMs-s.startMs<=1900));
});
test('timing survives punctuation normalization',()=>{
  assert.deepEqual(alignScript('Hello!', [{word:'hello',startMs:301,endMs:632}]),[{word:'Hello!',startMs:301,endMs:632}]);
});