import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reserve,settle} from './limits.mjs';
test('quota reserves once per UID, guards data and count, resets next month',async()=>{
 const rows=new Map();
 const doc=id=>({id,collection:name=>({doc:key=>doc(id+'/'+name+'/'+key)})});
 const get=r=>({exists:rows.has(r.id),get:k=>rows.get(r.id)?.[k]});
 const set=(r,data)=>rows.set(r.id,{...rows.get(r.id),...data});
 const db={doc,runTransaction:fn=>fn({getAll:(...refs)=>refs.map(get),get,set,update:set,create:set})};
 const reserveAt=i=>reserve(db,String(i),new Date('2026-01-01'));
 for(let i=0;i<500;i++){
   const m=await reserveAt(i);
   assert.ok(m);
   await settle(db,m,1024);
   assert.equal(await reserveAt(i),null);
 }
 assert.equal(await reserveAt(501),null);
 for(let i=0;i<26;i++) assert.ok(await reserve(db,String(i),new Date('2026-02-01')));
 assert.equal(await reserve(db,'next',new Date('2026-02-01')),null);
});
