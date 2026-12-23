import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fitCaptions,usableWords} from '../server/mediaTiming.ts';
import {buildDeterministicPlan} from '../src/shared/deterministicPlanner.ts';
import {ScenePlanSchema} from '../src/shared/sceneSchema.ts';

test('clamp the last word and reject invalid word timing without losing the transcript',()=>{
 const words=[{word:'नमस्ते',startMs:39400,endMs:40600}];
 assert.equal(usableWords(words,40000)?.[0].endMs,40000);
 assert.equal(usableWords(words,39000),undefined);
 assert.equal(usableWords(Array(201).fill(words[0]),40000),undefined);
});
test('rapid captions preserve the last word and fit the production cloud schema',()=>{
 const cues=Array.from({length:70},(_,i)=>({text:'शब्द'+i,startMs:i*500,endMs:i*500+400}));
 const plan=buildDeterministicPlan('एक नया दिन',40000,'bold');
 plan.captions=fitCaptions(cues,40000);
 assert.equal(plan.captions.length,40);
 assert.equal(plan.captions.map(c=>c.text).join(' '),cues.map(c=>c.text).join(' '));
 assert.equal(plan.captions.at(-1)?.endMs,34900);
 ScenePlanSchema.parse(plan);
});