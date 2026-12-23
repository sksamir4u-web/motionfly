import {test} from 'node:test';
import assert from 'node:assert/strict';
import {timelineLabels} from '../src/shared/sceneRenderer.ts';

test('timeline uses only supplied labels and handles short Hindi scenes',()=>{
  for (const points of [['पहला'],['पहला','दूसरा'],['A','B','C']]) {
    assert.deepEqual(timelineLabels({points,value:7}),points);
  }
  assert.deepEqual(timelineLabels({points:['', 'हेलो','  ']}),['हेलो']);
  assert.deepEqual(timelineLabels({value:3.5}),['D1','D2','D3']);
  assert.equal(timelineLabels({points:[]}).length,5);
  assert.equal(timelineLabels({value:1000}).length,7);
});

import {prepareTimeline} from '../src/shared/sceneSchema.ts';
import {buildDeterministicPlan} from '../src/shared/deterministicPlanner.ts';
test('API prepares short timelines for deployed cloud and cached clients',()=>{
  const base=buildDeterministicPlan('पहला कदम',5000,'bold').scenes[0];
  for (const points of [['एक'],['एक','दो'],['A','B','C'],[],undefined]) {
    const input={...base,kind:'timeline' as const,points,value:3.5};
    const result=prepareTimeline(input);
    assert.equal(result.kind,points?.length && points.length<3?'connected_points':'timeline');
    if(points?.length) assert.deepEqual(result.points,points);
    else assert.equal(result.points?.length,3);
    assert.deepEqual(prepareTimeline(result),result);
  }
});
