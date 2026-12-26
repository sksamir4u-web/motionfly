import {test} from 'node:test';
import assert from 'node:assert/strict';
import {propAt} from '../src/shared/props.ts';
test('props follow narration without anticipating or leaking across phrases',()=>{
  const w=['मोबाइल','बिल।','UPI','PDF','बीज','किताब','कसरत'].map((word,i)=>({word,startMs:100+i*500}));
  assert.equal(propAt(w,99),undefined);
  for(const [i,k] of ['phone','ledger','payment','share','growth','pages','workout'].entries())assert.equal(propAt(w,100+i*500)?.kind,k);
  assert.equal(propAt([],900),undefined);
});
