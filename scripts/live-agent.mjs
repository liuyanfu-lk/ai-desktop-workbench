import {service} from '../dist-electron/service.js';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import assert from 'node:assert/strict';
const token=randomUUID(), server=await service(':memory:',token,0);
async function call(route,body){
 const r=await fetch(server.url+'/api/'+route,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token},body:JSON.stringify(body)});
 const data=await r.json();assert.ok(r.ok,data.error);return data;
}
try{
 const state=await call('model');console.log(state);assert.ok(state.ready);
 const {ticket}=await call('stage',{paths:['events.jsonl','meeting.txt','guide.md'].map(f=>path.resolve('samples',f)),sample:true});
 const {id}=await call('tasks',{ticket,key:randomUUID()});
 const route='tasks/'+id;
 while((await call(route)).status==='running')await wait(100);
 const questions=['ROOM-07 的字幕中断了多久？','那段时间有录音写入吗？能证明录音完整吗？','只看刚才恢复以后，还有几次写入？有没有再次中断？','手册建议怎么核对录音完整性？'];
 for(const [index,q] of questions.entries()){
   const start=Date.now();
   let t=(await call(route+'/chat',{key:randomUUID(),question:q})).at(-1);
   while(t.status==='running'){await wait(350); t=(await call(route+'/chat')).at(-1)}
   console.log(JSON.stringify({elapsedMs:Date.now()-start,...t},null,2));
   assert.equal(t.status,'done');assert.ok(t.steps.some(x=>x.name===(index===3?'lookup_manual':'query_device_events')));
   assert.match(t.answer,[/12\s*秒/,/10:03:17|一[条次]|1\s*[次条]/,/2\s*次|两次/,/回听/][index]);
 }
 console.log('PASS • 4 local model turns, real calls and returned answers');
} finally {await server.close()}
