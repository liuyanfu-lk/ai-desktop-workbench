import { lines, stamp, seconds } from './analysis';
import { setImmediate as breathe } from 'node:timers/promises';
import type { Ref, Snapshot, Point } from './shared';
import type { Call } from './provider';

const text={type:'string',minLength:1,maxLength:64};
const clock={type:'string',description:'北京时间 HH:mm:ss'};
const search={keyword:{...text,description:'单个原文关键词，如 录音'}};
function spec(name:string,description:string,properties:Record<string,unknown>,required:string[]){
    return {type:'function',function:{name,description,parameters:{type:'object',properties,required,additionalProperties:false}}};
}
export const tools=[
    spec('query_device_events','计算指定设备第几次字幕中断的起止、时长、中断期间录音写入和恢复后同场次的写入及再次中断次数。',{device:text,gap:{type:'integer',minimum:1,description:'中断序号，默认第1次'}},['device']),
    spec('search_transcript','检索参会人说过的话，可选同一天的起止时刻。',{...search,start:clock,end:clock},['keyword']),
    spec('lookup_manual','按关键词查手册的排查或核对建议。',search,['keyword']),
    spec('list_sources','列出本次导入的资料版本和设备时间范围。',{},[]),
    spec('draft_report','按已分析的事件生成复盘草稿预览，不保存文件。',{},[])
];
const validTime=(s:string)=>/^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(s);
export function validate(c:Call){
    const def=tools.find(t=>t.function.name===c.function.name)?.function;
    if(!def) throw Error('工具未获授权');
    const bad=():never=>{throw Error('工具参数不合法，请换一种问法')};
    let args:Record<string,any>;
    try {args=JSON.parse(c.function.arguments)} catch {return bad()}
    if(!args||typeof args!=='object'||Array.isArray(args)||def.parameters.required.some(k=>!Object.hasOwn(args,k))) return bad();
    for(const [k,v] of Object.entries(args)){
        if(!Object.hasOwn(def.parameters.properties,k)) return bad();
        if(k==='gap'){if(!Number.isSafeInteger(v)||v<1) return bad()}
        else if(typeof v!=='string'||!v.trim()||v.length>64||(/^(start|end)$/.test(k)&&!validTime(v))) return bad();
    }
    if(args.start && args.end && args.start>args.end) return bad();
    if(def.name==='query_device_events') args.gap??=1;
    return {name:def.name,args,signature:def.name+JSON.stringify(args,Object.keys(args).sort())};
}
export async function executeTool(s:Snapshot,task:ReturnType<typeof validate>,signal:AbortSignal){
    const {name,args:a}=task, r=s.result!, refs=new Set<string>(), facts:string[]=[];
    const ref=(p:Ref)=>{const id='F'+(p.file+1)+':L'+p.line; refs.add(id); return '['+id+']'};
    const at=(p:Point)=>stamp(p.utc)+' '+ref(p);
    signal.throwIfAborted();
    if(name==='query_device_events'){
        const d=r.devices.find(x=>x.device===a.device);
        if(!d) throw Error('当前复盘没有该设备，请指定已导入的设备');
        const g=d.gaps[a.gap-1];
        facts.push(d.device+' 共检测到 '+d.gaps.length+' 次字幕中断');
        if(!g) facts.push('未找到第 '+a.gap+' 次中断');
        else {
            facts.push('第 '+a.gap+' 次断开 '+at(g.start),g.end?'恢复 '+at(g.end)+'，中断 '+seconds(g.start.utc,g.end.utc)+' 秒':'恢复时间未知，不能计算时长');
            const writes=(prefix:string,points:Point[])=>facts.push(prefix+'录音写入 '+points.length+' 次 '+points.slice(0,3).map(at).join('、')+(points.length>3?'（仅列前三条）':''));
            writes(g.end?'中断期间':'断开后至记录边界可见',g.writes);
            if(g.end){
                const end=g.end;
                const rest=d.points.slice(d.points.findIndex(p=>p.file===end.file&&p.line===end.line)+1);
                // Results are deserialized from SQLite. Pair by source identity, not object identity.
                const tail=rest;
                const stop=tail.findIndex(p=>p.event==='session.start'||p.event==='session.end');
                const after=(stop<0?tail:tail.slice(0,stop)).filter(p=>p.utc>end.utc);
                writes('恢复后同场次',after.filter(p=>p.event==='recording.write'));
                const downs=after.filter(p=>p.event==='caption.down');
                facts.push('恢复后同场次再次断开 '+downs.length+' 次 '+downs.slice(0,2).map(at).join(' '));
            }
            facts.push('写入记录不能证明全程无丢音，不能据此确定故障原因。');
        }
    } else if(name==='list_sources'){
        s.files.forEach((f,i)=>facts.push('F'+(i+1)+' '+f.name.slice(0,80)+' '+f.kind+' '+f.lines+' 行，版本 '+f.version.slice(0,12)));
        for(const d of r.devices.slice(0,8)) facts.push(d.device+' '+at(d.points[0])+' 至 '+at(d.points.at(-1)!));
        if(r.devices.length>8) facts.push('仅列前 8 台设备');
    } else if(name==='draft_report'){
        facts.push(r.summary);
        for(const d of r.devices.filter(d=>d.gaps.length).slice(0,4)){
            const g=d.gaps[0];
            facts.push(d.device+' 首次断开 '+at(g.start)+(g.end?' 至 '+at(g.end)+'，中断 '+seconds(g.start.utc,g.end.utc)+' 秒':' 恢复时间未知')+'，观察到 '+g.writes.length+' 次录音写入');
        }
        facts.push('摘要仅列前四台异常设备的首次中断。根因及录音完整性待核对，建议回听原音。可从导出报告预览完整记录。');
    } else {
        const kind=name==='lookup_manual'?'manual':'transcript';
        outer:for(const [file,f] of s.files.entries()){
            if(f.kind!==kind) continue;
            for(const [i,row] of lines(f.text).entries()){
                if(i%512===0) await breathe(undefined,{signal});
                const t=row.match(/^\[?(\d\d:\d\d:\d\d)/)?.[1];
                if((a.start||a.end)&&(!t||!validTime(t)||t<(a.start||'00:00:00')||t>(a.end||'23:59:59'))) continue;
                const k=row.toLowerCase().indexOf(a.keyword.toLowerCase());
                if(k<0) continue;
                facts.push(ref({file,line:i+1})+' '+row.slice(Math.max(0,k-60),k+130));
                if(facts.length===5){facts.push('仅显示前五条命中'); break outer}
            }
        }
        if(!facts.length) facts.push('当前范围未检索到匹配原文');
    }
    return {result:facts.join('\n'),refs:[...refs]};
}
