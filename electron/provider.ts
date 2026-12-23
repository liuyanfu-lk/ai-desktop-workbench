// Only this fixed loopback deployment is allowed. No credentials or renderer-supplied URLs.
export const model = 'qwen3.5:4b';
const origin = 'http://127.0.0.1:11434';
export type Call = {id:string; type:'function'; function:{name:string; arguments:string}};
export type Message = {role:'system'|'user'|'assistant'|'tool'; content:string; tool_calls?:Call[]; tool_call_id?:string};
export type Completion = {content:string; calls:Call[]};
export type Provider = (messages:Message[], tools:unknown[], signal:AbortSignal, progress:(text:string)=>void)=>Promise<Completion>;

export async function availability() {
    try {
        const r = await fetch(origin+'/api/tags',{signal:AbortSignal.timeout(3000),redirect:'error'});
        const {models} = await r.json() as {models:{name:string;size:number;remote_host?:string;remote_model?:string}[]};
        if (r.ok && models.some(m=>m.name===model && m.size>1e8 && !m.remote_host && !m.remote_model))
            return {model,ready:true,detail:'本机模型可用'};
        return {model,ready:false,detail:'未检测到本地权重 '+model+'，仍可使用离线复盘。'};
    } catch {
        return {model,ready:false,detail:'请先启动本机 Ollama，再点重新检测。离线复盘仍可用。'};
    }
}

// SSE transport fragmentation and concurrent tool argument fragmentation are independent.
export async function decode(stream:ReadableStream<Uint8Array>,progress:(s:string)=>void):Promise<Completion> {
    const slots = new Map<number,Call>();
    let content='', pending='', finish='', ended=false, bytes=0;
    const decoder=new TextDecoder('utf-8',{fatal:true});
    const fail=():never=>{throw Error('模型返回的工具协议不完整，请重试')};
    function accept(line:string){
        if(!line.trim() || line.startsWith(':')) return;
        if(ended || !line.startsWith('data:')) fail();
        const body=line.slice(5).trim();
        if(body==='[DONE]'){ended=true;return}
        const choice=JSON.parse(body).choices?.[0];
        if(!choice || finish || (choice.index??0)!==0) fail();
        const d=choice.delta??{};
        if(d.content!=null){
            if(typeof d.content!=='string' || content.length+d.content.length>5000) fail();
            content+=d.content;
            if(!slots.size) progress(content);
        }
        for(const bit of d.tool_calls??[]){
            const k=bit.index;
            if(!Number.isInteger(k)||k<0||k>=4 || (bit.type && bit.type!=='function')) fail();
            const item:Call=slots.get(k)??{id:'',type:'function',function:{name:'',arguments:''}};
            const f=bit.function??{};
            if([bit.id,f.name,f.arguments].some(x=>x!=null&&typeof x!=='string')) fail();
            if(bit.id && item.id && item.id!==bit.id) fail();
            item.id=bit.id||item.id;
            item.function.name+=f.name??'';
            item.function.arguments+=f.arguments??'';
            if(item.function.arguments.length>2048 || item.function.name.length>64) fail();
            slots.set(k,item);
        }
        if(choice.finish_reason) finish=choice.finish_reason;
    }
    for await (const chunk of stream){
        bytes+=chunk.length;
        if(bytes>512000) fail();
        pending+=decoder.decode(chunk,{stream:true});
        const parts=pending.split('\n');
        pending=parts.pop()!;
        for(const line of parts) accept(line);
    }
    accept(pending+decoder.decode());
    if(finish==='length') throw Error('模型回复达到长度限制，请缩小问题范围');
    if(!ended || finish!==(slots.size?'tool_calls':'stop')) fail();
    const calls:Call[]=[];
    for(let i=0;i<slots.size;i++){
        const c=slots.get(i);
        if(!c || !/^[\w-]{1,100}$/.test(c.id) || !c.function.name || calls.some(x=>x.id===c.id)) return fail();
        calls.push(c);
    }
    return {calls,content};
}
export const local:Provider=async(messages,tools,signal,progress)=>{
    const res=await fetch(origin+'/v1/chat/completions',{method:'POST',redirect:'error',signal,
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({model,stream:true,temperature:0,reasoning_effort:'none',max_tokens:380,messages,tools})});
    if(!res.ok||!res.body) throw Error('本机模型未接受工具请求，可切换至离线复盘');
    return decode(res.body as ReadableStream<Uint8Array>,progress);
};
