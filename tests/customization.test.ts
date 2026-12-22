import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildDeterministicPlan} from '../src/shared/deterministicPlanner.ts';
import {finalizeSubtitles, synthesizeSpeechWithOpenAI} from '../server/adapters/openai.ts';
import {VOICE_OPTIONS} from '../src/shared/sceneSchema.ts';

test('selected voice and gender survive a retry', async t => {
  const old = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'offline-test-only';
  t.after(()=>{ if (old) process.env.OPENAI_API_KEY=old; else delete process.env.OPENAI_API_KEY; });
  for (const option of VOICE_OPTIONS) {
    const ids: string[] = [];
    const mock = t.mock.method(globalThis,'fetch',async (_url: string, init: RequestInit)=>{
      ids.push(JSON.parse(String(init.body)).voice);
      return new Response('speed unsupported',{status:400});
    });
    await synthesizeSpeechWithOpenAI('Hello everyone',option.id,'en',1.1,option.gender);
    mock.mock.restore();
    assert.deepEqual(ids,[option.id,option.id]);
  }
});

test('translated captions retain vocal timing and reject malformed results', async t=>{
  const old = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'offline-test-only';
  t.after(()=>{ if (old) process.env.OPENAI_API_KEY=old; else delete process.env.OPENAI_API_KEY; });
  const words = [{word:'नमस्ते',startMs:330,endMs:1200}];
  let text = '';
  t.mock.method(globalThis,'fetch',async ()=>Response.json({choices:[{message:{content:JSON.stringify({lines:[text]})}}]}));
  const result = {plan:buildDeterministicPlan('नमस्ते',3000,'clean','word',words),usedFallback:true};
  assert.equal(await finalizeSubtitles(result,'नमस्ते','hi',words),true);
  assert.equal(result.plan.words,words);
  for (const lang of ['en','hinglish'] as const) {
    text = lang === 'en' ? 'Hello' : 'Namaste';
    assert.equal(await finalizeSubtitles(result,'नमस्ते',lang,words),true);
    assert.deepEqual(result.plan.captions,[{text,startMs:330,endMs:1200}]);
    assert.equal(result.plan.words,undefined);
    assert.equal(result.plan.motionWords,words);
  }
  text='नमस्ते';
  assert.equal(await finalizeSubtitles(result,'नमस्ते','en',words),false);
  text='';
  assert.equal(await finalizeSubtitles(result,'नमस्ते','en',words),false);
});
