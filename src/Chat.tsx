import { useEffect, useState, useRef, type ReactNode } from 'react';
import type { Turn, Ref, Snapshot } from '../electron/shared';
import './chat.css';

const labels:Record<string,string>={query_device_events:'设备日志',lookup_manual:'运维手册',search_transcript:'会议转写',draft_report:'复盘草稿',list_sources:'资料清单'};
type Props={s:Snapshot;select:(p:Ref)=>void};
const api=window.trace;
export function Workspace({s,select,children}:Props & {children:ReactNode}){
    const [chat,open]=useState(()=>sessionStorage.agent===s.id);
    useEffect(()=>{sessionStorage.agent=chat?s.id:''},[s.id,chat]);
    return <>
        <nav className="views" aria-label="复盘视图">
            <button aria-pressed={!chat} onClick={()=>open(false)}>复盘结果</button>
            <button aria-pressed={chat} id="agent-tab" onClick={()=>open(true)}>Agent 追问</button>
            <small>{chat?'仅使用本次复盘资料':'本地规则分析'}</small>
        </nav>
        {chat?<Chat s={s} select={select}/>:children}
    </>;
}

function Chat({s,select}:Props){
    const [turns,set]=useState<Turn[]>([]),[value,edit]=useState(''),[err,error]=useState('');
    const [state,model]=useState<Awaited<ReturnType<typeof api.model>>>(),[show,settings]=useState(false);
    const [busy,lock]=useState(false),[confirm,clear]=useState(false);
    const feed=useRef<HTMLDivElement>(null), stick=useRef(true), serial=useRef(0);
    const last=turns.at(-1), pending=last?.status==='running', id=s.id;
    const hasLogs=!!s.result?.devices.length;
    const prompts=hasLogs?['字幕中断了多久？','那段时间有录音写入吗？能证明录音完整吗？','只看刚才恢复以后，还有几次写入？有没有再次中断？','手册建议怎么核对录音完整性？']:['本次导入了哪些资料？','转写里提到了录音吗？','手册建议怎么核对录音完整性？'];
    const clean=(e:unknown)=>String(e).split('Error: ').at(-1)||'连接失败';
    async function detect(){
        model(undefined);
        try{model(await api.model())}catch(e){error(clean(e))}
    }
    useEffect(()=>{void detect()},[]);
    useEffect(()=>{
        if(busy) return;
        let timer:number, alive=true;
        async function refresh(){
            const seq=serial.current;
            try {
                const rows=await api.chat(id);
                if(!alive||seq!==serial.current) return;
                set(rows);
                if(rows.at(-1)?.status==='running') timer=window.setTimeout(refresh,260);
            }catch(e){if(alive){error(clean(e));timer=window.setTimeout(refresh,1600)}}
        }
        void refresh();
        return ()=>{alive=false;clearTimeout(timer)};
    },[id,busy]);
    useEffect(()=>{if(stick.current&&feed.current) feed.current.scrollTop=feed.current.scrollHeight},[turns]);
    async function run(kind:'ask'|'cancel'|'clear',q=value){
        if(busy) return;
        serial.current++;lock(true);error('');clear(false);stick.current=true;
        try {
            const rows=await (kind==='cancel'?api.stopChat(id,last!.key):kind==='clear'?api.clearChat(id):api.ask(id,crypto.randomUUID(),q.trim()));
            set(rows);
            if(kind==='ask') edit('');
        } catch(e){error(clean(e))}
        finally{lock(false)}
    }
    function cite(id:string){
        const [f,l]=id.slice(1).split(':L').map(Number);
        return <button key={id} className="ref" data-ref={id} title={s.files[f-1]?.name+' · 第 '+l+' 行'} onClick={()=>select({file:f-1,line:l})}>{'F'+f+' · L'+l} ↗</button>;
    }
    return <section className="agent">
        <div className="model">
            <button id="model" onClick={()=>settings(!show)} aria-expanded={show}><i className={state?.ready?'done':'idle'}/>{state?.model||'检测本机模型…'} <span>⌄</span></button>
            <small>{state?.ready?'本机运行':'连接设置'}</small>
            <div className="spacer"/>
            {!!turns.length && (confirm?<><button onClick={()=>void run('clear')}>确认清空</button><button onClick={()=>clear(false)}>取消</button></>:<button disabled={pending||busy} onClick={()=>clear(true)}>清空对话</button>)}
        </div>
        {(show||state?.ready===false)&&<div className="modelInfo">
            <b>Ollama · 127.0.0.1:11434</b>　{state?.detail}
            <button onClick={()=>void detect()}>重新检测</button>
            <small>只向本机模型发送问题、近期对话和工具结果。每条复盘的对话单独保存在本机，导出报告不包含追问。</small>
        </div>}
        <div className="feed" ref={feed} onScroll={e=>{const el=e.currentTarget;stick.current=el.scrollHeight-el.scrollTop-el.clientHeight<55}}>
            {!turns.length&&<div className="suggest"><h2>想核对哪些细节？</h2>
                <p>模型会选择本地工具查证。点击回答下方的编号，可以在右侧核对原文。</p>
                {[prompts[0],hasLogs?'转写中谁提到了字幕？':prompts[1],prompts.at(-1)!].map((q,i)=>
                    <button key={q} id={'example-'+i} disabled={busy||!state?.ready} onClick={()=>void run('ask',q)}>{q} <span>↗</span></button>)}</div>}
            {turns.map((t,i)=>{
                const refs=[...new Set(t.steps.flatMap(x=>x.refs))];
                const cited=[...t.answer.matchAll(/F\d+:L\d+/g)].map(x=>x[0]).filter(x=>refs.includes(x));
                const order=[...new Set([...cited,...refs])];
                return <article className="turn" data-status={t.status} key={t.key}>
                    <h3><span>{String(i+1).padStart(2,'0')}</span>{t.question}</h3>
                    {t.steps.map(step=><details key={step.id} className="tool">
                        <summary>{labels[step.name]} <code>{step.name}</code> · {step.ms} ms</summary>
                        <code>{step.id}　{step.args}</code><p>{step.result}</p>
                    </details>)}
                    {t.answer&&<p className="answer">{t.answer.replace(/\*\*/g,'')}</p>}
                    {t.status!=='done'&&<div className={'phase '+t.status} role="status">{busy&&pending?'正在确认停止…':t.phase}{t.status==='running'?'…':<button onClick={()=>edit(t.question)}>填回问题</button>}</div>}
                    {!!order.length&&<div className="proof"><small>工具证据</small>{order.map(cite)}</div>}
                </article>
            })}
        </div>
        {err&&<p role="alert">{err}</p>}
        {last?.status==='done' && !value&&hasLogs&&s.sample&&turns.length<4&&<div className="next">
            <button id="follow" onClick={()=>void run('ask',prompts[turns.length])} disabled={busy||!state?.ready}>继续问　{prompts[turns.length]} ↗</button></div>}
        <div className="compose">
            <textarea disabled={busy} id="question" rows={2} placeholder="输入问题，Enter 发送，Shift + Enter 换行" maxLength={600}
                value={value} onChange={e=>edit(e.target.value)} onKeyDown={e=>{
                    if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();if(!busy&&!pending&&value.trim()&&state?.ready)void run('ask')}
                }}/>
            {pending?<button id="stop-agent" disabled={busy} onClick={()=>void run('cancel')}>停止</button>:
                <button id="ask" className="primary" disabled={busy||!value.trim()||!state?.ready} onClick={()=>void run('ask')}>发送 ↑</button>}
        </div>
        <small className="disclaimer">模型回答供参考，请以工具记录和原文为准。</small>
    </section>;
}
