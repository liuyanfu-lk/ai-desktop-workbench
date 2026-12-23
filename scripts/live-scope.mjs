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
 const {ticket}=await call('stage',{paths:['mixed.jsonl'].map(f=>path.resolve('samples',f)),sample:true});
 const {id}=await call('tasks',{ticket,key:randomUUID()});
 const route='tasks/'+id;
 while((await call(route)).status==='running')await wait(100);
 const questions=['查一下 ROOM-09 这台设备的字幕断开时间。','那它中断了多久？能确定恢复时间吗？'];
 for(const [index,q] of questions.entries()){
   const start=Date.now();
   let t=(await call(route+'/chat',{key:randomUUID(),question:q})).at(-1);
   while(t.status==='running'){await wait(350); t=(await call(route+'/chat')).at(-1)}
   console.log(JSON.stringify({elapsedMs:Date.now()-start,...t},null,2));
   assert.equal(t.status,'done');assert.ok(t.steps.some(x=>x.name===(index===3?'lookup_manual':'query_device_events')));
   assert.equal(JSON.parse(t.steps[0].args).device,'ROOM-09');
   assert.match(t.answer,index===0?/10:03:12/:/未知|无法|不能|不明|没有|未提|未记/);
   assert.doesNotMatch(t.answer,/12\s*秒/);
 }
 console.log('PASS • multidevice follow-up preserved ROOM-09 and missing recovery, no borrowed duration');
} finally {await server.close()}
