import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {decode} from '../dist-electron/provider.js';
import {executeTool,validate} from '../dist-electron/tools.js';
import {analyze, openDocuments} from '../dist-electron/analysis.js';
import {drive,conversations,context,checked} from '../dist-electron/agent.js';

const signal=new AbortController().signal;
async function snapshot(...names){
    const files=await openDocuments(names.map(n=>path.resolve('samples',n)));
    return {files,status:'done',result:await analyze(files,signal,async()=>{})};
}
const snap=await snapshot('events.jsonl','meeting.txt','guide.md');
const call=(name='query_device_events',args={device:'ROOM-07'},id='c1')=>({id,type:'function',function:{name,arguments:JSON.stringify(args)}});
const invoke=(s,c)=>executeTool(s,validate(c),signal);
function stream(...parts){
    const bytes=new TextEncoder().encode(parts.map(x=>'data: '+(typeof x==='string'?x:JSON.stringify(x))+'\r\n\r\n').join(''));
    return new ReadableStream({start(c){for(let i=0;i<bytes.length;i+=3)c.enqueue(bytes.slice(i,i+3));c.close()}});
}
const delta=(d,finish_reason=null)=>({choices:[{delta:d,index:0,finish_reason}]});
const read=(...parts)=>decode(stream(...parts),()=>{});
test('split UTF-8 SSE, interleaved arguments and tool names',async()=>{
    const a=await read(delta({content:'核对',tool_calls:[
        {index:1,id:'b',function:{name:'lookup_',arguments:'{"key'}},
        {index:0,id:'a',function:{name:'list_sources',arguments:'{'}}]}),
        delta({tool_calls:[{index:0,function:{arguments:'}'}},{index:1,function:{name:'manual',arguments:'word":"录音"}'}}]}),
        delta({},'tool_calls'),'[DONE]');
    assert.equal(a.content,'核对');assert.deepEqual(a.calls.map(c=>c.id),['a','b']);
    assert.equal(validate(a.calls[1]).args.keyword,'录音');
});
test('truncated streams, unknown finish, missing index, duplicate call id rejected',async()=>{
    await assert.rejects(read(delta({content:'a'},'stop')));
    await assert.rejects(read(delta({},'length'),'[DONE]'));
    for(const seq of [[1],[0,1]]) await assert.rejects(read(delta({tool_calls:seq.map(index=>({...call(),index}))},'tool_calls'),'[DONE]'));
});
test('reject extra parameters, wrong types, malformed JSON, unknown tool, device outside snapshot',async()=>{
    for(const c of [call('shell',{}),call('list_sources',{path:'a'}),call('lookup_manual',{keyword:''}),
        call(undefined,{device:'a',gap:0}),call('search_transcript',{keyword:'a',start:'25:00:00'}),
        {function:{name:'lookup_manual',arguments:'{"key'}}])assert.throws(()=>validate(c));
    await assert.rejects(invoke(snap,call(undefined,{device:'another'})),/没有该设备/);
});
test('device computes actual duration, counts before and after recovery, unknown endpoint',async()=>{
    const x=await invoke(snap,call());
    assert.match(x.result,/12 秒/);assert.match(x.result,/期间录音写入 1 次/);assert.match(x.result,/恢复后同场次录音写入 2 次/);
    assert.deepEqual(x.refs,['F1:L4','F1:L7','F1:L5','F1:L8','F1:L9']);
    const y=await invoke(await snapshot('unknown.jsonl'),call());assert.match(y.result,/恢复时间未知/);assert.doesNotMatch(y.result,/12 秒|恢复后同场次/);
});
test('transcript time filter, manual lookup, source list, draft preview',async()=>{
    assert.deepEqual((await invoke(snap,call('search_transcript',{keyword:'字幕',start:'10:03:10',end:'10:03:20'}))).refs,['F2:L2']);
    assert.deepEqual((await invoke(snap,call('lookup_manual',{keyword:'回听'}))).refs,['F3:L5']);
    assert.match((await invoke(snap,call('list_sources',{}))).result,/events\.jsonl/);
    assert.match((await invoke(snap,call('draft_report',{}))).result,/12 秒/);
});
test('no unreturned evidence passed off as valid, including multi-digit source numbers',()=>{
    assert.equal(checked('F10:L1 F1 · L5 F1:L99',new Set(['F1:L5'])),'引用未核实 F1:L5 引用未核实');
});
const turn=()=>({status:'running',steps:[],answer:'',question:'多久'});
test('tool results go back to model via matching call IDs before final answer',async()=>{
    const t=turn();let n=0;
    await drive(snap,[],t,async messages=>{
        if(!n++)return {calls:[call(),call('lookup_manual',{keyword:'回听'},'c2')],content:''};
        assert.deepEqual(messages.slice(-2).map(x=>x.tool_call_id),['c1','c2']);
        assert.match(messages.at(-2).content,/12 秒/);
        return {calls:[],content:'12秒 [F1:L4] [F7:L9]'};
    },signal,()=>{});
    assert.equal(t.status,'done');assert.equal(t.steps.length,2);assert.match(t.answer,/引用未核实/);
});
test('invalid batch cannot partially execute; duplicate arguments cannot loop',async()=>{
    const t=turn();
    await assert.rejects(drive(snap,[],t,async()=>({calls:[call(),call('remove',{},'x')]}),signal,()=>{}));
    assert.equal(t.steps.length,0);
    await assert.rejects(drive(snap,[],t,async()=>({calls:[call()]}),signal,()=>{}),/重复/);
    assert.equal(t.steps.length,1);
});
test('missing tools fail closed after one retry, distinct calls capped',async()=>{
    let n=0;
    await assert.rejects(drive(snap,[],turn(),async()=>{n++;return {calls:[],content:'猜测'}},signal,()=>{}),/未调用/);
    assert.equal(n,2);
    await assert.rejects(drive(snap,[],turn(),async()=>({calls:[call('lookup_manual',{keyword:'x'+(++n)},'id'+n)]}),signal,()=>{}),/上限/);
});
test('only recent completed turns enter bounded context',()=>{
    const prior=Array.from({length:10},(_,i)=>({...turn(),question:'第'+i+'次',answer:'答',status:'done'}));
    const msgs=context(snap,[...prior,{...turn(),status:'cancelled',question:'丢弃'}],'然后呢');
    assert.equal(msgs.length,14);assert.match(msgs.at(-3).content,/第9次/);assert.doesNotMatch(JSON.stringify(msgs),/第0次|丢弃/);
});
function dbFor(t){
    const db=new DatabaseSync(':memory:');
    db.exec("PRAGMA foreign_keys=ON;CREATE TABLE runs(id TEXT PRIMARY KEY);INSERT INTO runs VALUES ('a'),('b')");
    t.after(()=>db.close());return db;
}
const hang=async(_m,_t,s)=>new Promise((resolve,reject)=>s.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));
test('idempotent send, isolation, stale stop, cancellation and clearing',async t=>{
    const c=conversations(dbFor(t),()=>snap,hang,2000);
    c.ask('a','one','hi'); c.ask('a','one','hi');
    assert.equal(c.list('a').length,1);assert.equal(c.list('b').length,0);
    assert.throws(()=>c.ask('a','two','hi'));assert.throws(()=>c.clear('a'));
    c.stop('a','older');assert.ok(c.busy('a'));
    c.stop('a','one'); await wait(2);
    assert.equal(c.list('a')[0].status,'cancelled');c.clear('a');assert.equal(c.list('a').length,0);
});
test('timeout aborts provider; late result cannot overwrite status',async t=>{
    const c=conversations(dbFor(t),()=>snap,async()=>{await wait(40);return {calls:[call()]}},10);
    c.ask('a','one','hi');await wait(70);
    assert.match(c.list('a')[0].phase,/超时/);assert.equal(c.list('a')[0].steps.length,0);
});
test('SQLite startup recovery, completed turn persistence, cascade deletion',async t=>{
    const db=dbFor(t),c=conversations(db,()=>snap,async m=>m.at(-1).role==='tool'?{calls:[],content:'ok'}:{calls:[call()]});
    c.ask('a','one','hi');await wait(10);assert.equal(c.list('a')[0].status,'done');c.close();
    db.prepare('INSERT INTO turns VALUES(?,?,?)').run('a','two',JSON.stringify({...turn(),key:'two'}));
    const next=conversations(db,()=>snap,hang);
    assert.deepEqual(next.list('a').map(x=>x.status),['done','interrupted']);
    db.exec("DELETE FROM runs WHERE id='a'");assert.equal(next.list('a').length,0);
});
