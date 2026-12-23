import {test} from 'node:test';
import assert from 'node:assert/strict';
import {guardedExport} from '../src/engine/renderGuard.ts';

test('stalled clock aborts before restarting once', async t=>{
  let tick = ()=>{};
  let now = 0;
  t.mock.method(performance, 'now', ()=>now);
  t.mock.method(globalThis,'setInterval',(cb:()=>void)=>{tick=cb;return 1;});
  t.mock.method(globalThis,'clearInterval',()=>{});
  const attempts: boolean[]=[];
  const job=guardedExport(undefined,40000,undefined,async(signal,progress,retry)=>{
    attempts.push(retry);
    if(retry) return 'complete';
    progress(.28,'rendering');
    now=9000;
    progress(.28,'rendering');
    tick();
    assert.ok(signal.aborted);
    return new Promise<string>(()=>{});
  });
  assert.equal(await job,'complete');
  assert.deepEqual(attempts,[false,true]);
});

test('cancel interrupts pending work without retry',async()=>{
  const c=new AbortController();
  let count=0;
  const job=guardedExport(c.signal,5000,undefined,async()=>{
    count++;
    return new Promise<void>(()=>{});
  });
  c.abort();
  await assert.rejects(job,/cancelled/);
  assert.equal(count,1);
});

test('persistent renderer errors terminate after two attempts',async()=>{
  let count=0;
  await assert.rejects(guardedExport(undefined,5000,undefined,async()=>{
    count++;
    throw new Error('renderer unavailable');
  }),/renderer unavailable/);
  assert.equal(count,2);
});
