import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {installStyleWorker,normalizeSuggestion} from '../server/styleWorker.ts';
import {sample} from './blueprint.test.ts';
test('combine all language groups consistently',()=>{
 const b=normalizeSuggestion({...sample,hindi_keywords:['रकम','बचत'],hinglish_keywords:['rakam','bachat'],english_keywords:['money','budget']});
 assert.deepEqual(b.meta.suggested_trigger_words.slice(0,6),['रकम','बचत','rakam','bachat','money','budget']);
 assert.equal(b.director_legacy_map.entry,3);
});
test('simulated OpenAI quota failure returns an actionable error and no secrets',async()=>{
 const app=express();app.use(express.json());
 installStyleWorker(app,{verifyIdToken:async()=>({getPayload:()=>({email_verified:true,email:'motion-render@motionfly-render.iam.gserviceaccount.com'})})} as any);
 const original=globalThis.fetch,old=process.env.OPENAI_API_KEY;
 const server=app.listen(0,'127.0.0.1');
 try{
  await new Promise(resolve=>server.once('listening',()=>resolve(true)));
  const address=server.address();if(!address||typeof address==='string')throw Error('test server failed');
  process.env.OPENAI_API_KEY='local-secret';
  globalThis.fetch=async()=>new Response('local-secret',{status:429});
  const res=await original('http://127.0.0.1:'+address.port+'/api/director-worker',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'analyse',id:'a'.repeat(36),frames:['AAAA'],context:{}})});
  const data=await res.text();assert.equal(res.status,502);assert.match(data,/OpenAI 429/);assert.doesNotMatch(data,/local-secret/);
 }finally{server.close();globalThis.fetch=original;if(old===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=old}
});