import test from 'node:test';
import assert from 'node:assert/strict';
import {shot,chooseRule,references} from '../src/shared/director.ts';
import {DirectorSchema} from '../src/shared/sceneSchema.ts';
import {propAt} from '../src/shared/props.ts';
test('120 combinations are reachable and stable',()=>{
 const unique=new Set();
 for(let i=0;i<120;i++){const move=shot(11,i);unique.add(move.entry+':'+move.stage);assert.deepEqual(shot(11,i),move)}
 assert.equal(unique.size,120);assert.equal(references.length,20);
});
test('validated preferences and keyword priority',()=>{
 const base={topic:'all',pace:'slow',entry:1,stage:2,object:'auto'};
 const r=DirectorSchema.parse([{...base,keyword:'train',object:'rail'},base]);
 assert.equal(chooseRule(r,'travel','Catch the train')?.object,'rail');
 assert.equal(chooseRule(r,'health','hello')?.pace,'slow');
 assert.equal(DirectorSchema.safeParse([{...base,entry:90}]).success,false);
 assert.equal(DirectorSchema.safeParse([{...base,art:'https://example.com'}]).success,false);
});
test('train appears on the word only',()=>{
 const w=[{word:'ट्रेन',startMs:800}];
 assert.equal(propAt(w,799),undefined);assert.equal(propAt(w,800)?.kind,'rail');
});
import {interpret} from '../src/lib/reference.ts';
test('Hindi training instruction produces a bounded rule',()=>{
 const [base]=DirectorSchema.parse([{topic:'all',pace:'auto',object:'auto',entry:-1,stage:-1}]);
 const out=interpret('ट्रेन तेज slide',base);
 assert.equal(out.object,'rail');assert.equal(out.keyword,'ट्रेन');assert.equal(out.entry,2);assert.equal(out.pace,'fast');
});
