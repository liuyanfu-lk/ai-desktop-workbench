import {Diagnostics} from './Diagnostics';
import './desktop.css';
import { Workspace } from './Chat';
import { useEffect, useState, useMemo, useRef } from 'react';
import type { Desktop, Snapshot, Info, Draft, Ref, Point, Doc, Finding, Gap } from '../electron/shared';
declare global {
    interface Window {
        trace: Desktop;
    }
}
const api = window.trace;
const time = (n: number) => new Date(n + 28800000).toISOString().slice(11, 19);
const when = (n: number) => new Date(n + 28800000).toISOString().slice(5, 16).replace('T', ' ');
const status = { done: '已完成', failed: '失败', interrupted: '已中断', cancelled: '已取消', running: '分析中' };
const kind = { log: '设备日志', transcript: '会议转写', manual: '设备手册' };
const labels: Record<string, string> = { 'caption.down': '字幕连接中断', 'caption.up': '字幕连接恢复', 'recording.write': '录音写入', 'session.start': '会议开始', 'session.end': '会议结束', 'heartbeat': '设备心跳' };
const paths: Record<string, string> = {
    plus: 'M12 5v14M5 12h14', down: 'm6 9 6 6 6-6', right: 'm9 6 6 6-6 6',
    export: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5', add: 'M12 16V4M7 9l5-5 5 5M4 14v6h16v-6',
    file: 'M5 3h9l5 5v13H5z M14 3v6h5M9 13h6M9 17h4', wave: 'M3 12h4l3-8 4 16 3-8h4',
    clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18M12 7v5l3 2',
    search: 'M10 3a7 7 0 1 0 0 14 7 7 0 1 0 0-14M15 15l6 6',
    disk: 'M4 6Q12 0 20 6V18Q12 24 4 18ZM4 6Q12 12 20 6M4 12Q12 18 20 12',
    close: 'M6 6l12 12M6 18 18 6', reload: 'M20 11a8 8 0 1 0-2 7M20 4v7h-7',
    trash: 'M3 6h18M6 6l1 15h10l1-15M9 6V3h6v3M10 10v7m4-7v7',
    ok: 'm4 12 5 5L20 6', sample: 'M12 2 2 7l10 5 10-5zM2 12l10 5 10-5M2 17l10 5 10-5',
    note: 'M4 4h16v13H9l-5 4zM8 9h8m-8 4h5', book: 'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
    signal: 'M4 17v-3m5 3V7m6 10V4m5 13V9', folder: 'M3 6h7l2 2h9v12H3z',
    shield: 'M12 3q4 3 8 3v5q0 7-8 10Q4 18 4 11V6q4 0 8-3m-4 9 3 3 5-6'
};
export function I({ n, z = 17 }: {
    n: string;
    z?: number;
}) { return <svg width={z} height={z} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[n]}/></svg>; }
const icons = { log: 'signal', manual: 'book', transcript: 'note' };
const cite = (p: Ref) => 'F' + (p.file + 1) + ' · L' + p.line;
const at = (f: Doc) => f.text.split(/\r\n|\n|\r/);
const duration = (g?: Gap) => g?.end ? (g.end.utc - g.start.utc) / 1000 : null;
const clean = (e: any) => String(e?.message || e).split('Error: ').pop() || '操作未完成';
function Inspector({ files, focus, select }: {
    files: Doc[];
    focus: Ref;
    select: (p: Ref) => void;
}) {
    const [q, setQ] = useState(''), [offset, setOffset] = useState(0);
    const i = focus.file, doc = files[i];
    const rows = useMemo(() => doc ? at(doc) : [], [doc]);
    const found = useMemo(() => {
        const term = q.trim().toLowerCase();
        return rows.map((s, k) => ({ s, n: k + 1 })).filter(({ s }) => s.trim() && s.toLowerCase().includes(term));
    }, [rows, q]);
    const active = useRef<HTMLButtonElement>(null);
    const [jump,setJump]=useState('');
    useEffect(()=>{
        function key(e:KeyboardEvent){
            if(e.ctrlKey && ['f','g'].includes(e.key.toLowerCase())){
                e.preventDefault();document.querySelector<HTMLInputElement>(e.key.toLowerCase()==='f'?'.input input':'#jump')?.focus();
            }
        }
        window.addEventListener('keydown',key);
        return ()=>window.removeEventListener('keydown',key);
    },[]);

    useEffect(() => { setQ(''); setOffset(0); }, [focus]);
    const start = q ? offset : Math.max(0, Math.floor(Math.max(0, found.findIndex(x => x.n === focus.line)) / 80) * 80);
    useEffect(() => { if (!q)
        active.current?.scrollIntoView({ block: 'nearest' }); }, [focus, q, start]);
    if (!doc)
        return null;
    const page = (by: number) => { if (q)
        setOffset(start + by);
    else
        select({ file: i, line: found[start + by].n }); };
    return <aside className="inspector">
  <h3><I n="folder"/>原始资料 <span className="count">{files.length}</span></h3>
  <div className="sources">{files.map((f, k) => <button key={k} className={i === k ? 'chosen' : ''} title={f.name + ' · ' + f.version} onClick={() => select({ file: k, line: 1 })}>
    <span className={'kind ' + f.kind}><I n={icons[f.kind]} z={18}/></span><span className="grow"><b>{f.name}</b><small>{kind[f.kind]}　{f.lines} 行{f.issues.length ? ' · ' + f.issues.length + ' 无效' : ''}</small></span><I n="right" z={15}/></button>)}</div>
  <div className="split"><b>原文定位</b><span title={doc.version}>F{i + 1} · {doc.version.slice(0, 7)}</span></div>
  <label className="input"><I n="search"/><input placeholder="搜索当前文件" value={q} onChange={e => { setQ(e.target.value); setOffset(0); }}/>{q && <button onClick={() => setQ('')}><I n="close"/></button>}</label>
  <form className="jump" onSubmit={e=>{e.preventDefault();const n=Number(jump);if(Number.isInteger(n)&&n>=1&&n<=rows.length){select({file:i,line:n});setJump('')}}}>
  <small>{q?found.length+' 行匹配':'当前行 L'+focus.line}</small><input id="jump" type="number" min="1" max={rows.length} placeholder="行号" value={jump} onChange={e=>setJump(e.target.value)}/><button>跳转</button></form>
  <div className="lines">{!found.length && <p>未找到匹配内容</p>}
  {found.slice(start, start + 80).map(({ s, n }) => <button key={n} id={'row-' + n} ref={focus.line === n ? active : null} className={focus.line === n ? 'marked' : ''} onClick={() => select({ file: i, line: n })}><span>L{n}</span><code>{s.length > 4000 ? s.slice(0, 4000) + '…' : s}</code></button>)}</div>
  {found.length > 80 && <div className="pager"><button disabled={!start} onClick={() => page(-80)}>上一页</button>{start + 1} / {found.length}<button disabled={start + 80 >= found.length} onClick={() => page(80)}>下一页</button></div>}
 </aside>;
}
function Chart({ d, g, select }: {
    d: Finding;
    g: Gap;
    select: (p: Point) => void;
}) {
    const start = d.points[0].utc;
    const span = Math.max(d.points.at(-1)!.utc - start, 1);
    const pos = (n: number) => ((n - start) / span * 100) + '%';
    const end = g.end?.utc ?? g.boundary ?? start + span;
    const writes = d.points.filter(p => p.event === 'recording.write');
    return <div className="chart">
 <div className="chartTitle"><b>事件时间线</b><span>{new Date(start + 28800000).toISOString().slice(0, 10)} · UTC+8</span></div>
 <div className="plot">
 <div className="axis">{Array.from({ length: 5 }, (_, i) => <span key={i}>{time(start + span * i / 4)}</span>)}</div>
 <div className="track"><label>实时字幕</label><div className="base"></div>
 {d.gaps.map(x => <button title={time(x.start.utc) + ' 断开'} className="gap" key={cite(x.start)} style={{ left: pos(x.start.utc), width: pos((x.end?.utc ?? (x.boundary ?? start + span)) - x.start.utc + start) }} onClick={() => select(x.start)}/>)}
 <div className={g.end ? "band" : "band unknown"} style={{ left: pos(g.start.utc), width: pos(end - g.start.utc + start) }}><span>{g.end ? duration(g) + ' s' : '未知'}</span></div>
 </div>
 <div className="track"><label>录音写入</label><div className="rule"/>{writes.slice(0, 250).map(p => <button className="dot" key={cite(p)} style={{ left: pos(p.utc) }} onClick={() => select(p)} title={time(p.utc) + ' · ' + cite(p)}/>)}</div>
 </div>
 <small className="legend"><i />字幕中断区间 <i />写入事件{writes.length > 250 ? '（仅绘制前 250 项）' : ''}</small>
 </div>;
}
function Review({ s, focus, select }: {
    s: Snapshot;
    focus: Ref;
    select: (r: Ref) => void;
}) {
    const r = s.result!, [dev, setDev] = useState(Math.max(0, r.devices.findIndex(d => d.gaps.length))), [idx, setIdx] = useState(0);
    const d = r.devices[dev], g = d?.gaps[idx];
    const writes = g?.writes || [];
    function source(ref: Ref) { return <button className="ref" onClick={() => select({ ...ref })}>{cite(ref)} <I n="right" z={12}/></button>; }
    const evidence = g ? [g.start, ...writes.slice(0, 6), ...(g.end ? [g.end] : [])] : [];
    const warn = s.files.reduce((v, f) => v + f.issues.length, 0);
    return <>
 <div className="line controls"><h2>复盘结果</h2>
 {d && <select aria-label="选择设备" value={dev} onChange={e => { setDev(Number(e.target.value)); setIdx(0); }}>{r.devices.map((x, i) => <option value={i} key={i}>{x.device}</option>)}</select>}
 {d?.gaps.length > 1 && <select aria-label="选择中断" value={idx} onChange={e => setIdx(Number(e.target.value))}>{d.gaps.map((x, i) => <option key={i} value={i}>{time(x.start.utc)} · 第 {i + 1} 次</option>)}</select>}
 </div>
 {warn > 0 && <p className="warning">已跳过 {warn} 条无效记录，请核对源文件。{s.files.map(f => f.issues.length ? f.name + ' ' + f.issues.slice(0, 3).join(' ') : '').join(' ')}</p>}
 {d?.unpaired > 0 && <p className="warning">有 {d.unpaired} 条恢复记录缺少对应的断开事件。</p>}
 {g ? <><section className="panel">
 <div className="metrics"><div><small>字幕中断时长</small><strong id="duration">{g.end ? <>{duration(g)} <em>秒</em></> : '未知'}</strong></div>
 <div><small>中断时间</small><strong>{time(g.start.utc)}</strong></div>
 <div><small>恢复时间</small><strong>{g.end ? time(g.end.utc) : '未知'}</strong></div></div>
 <Chart d={d} g={g} select={p => { select({ ...p }); const j = d.gaps.findIndex(x => x.start.utc === p.utc); if (j >= 0)
            setIdx(j); }}/>
 </section>
 <section className="keypoints"><h3><I n="wave" z={19}/>关键证据 <span>点击查看原文</span></h3>
 {evidence.map(p => <div key={cite(p)} className={'event ' + (p.event === 'caption.down' ? 'bad' : p.event === 'caption.up' ? 'good' : '')}>
 <time>{time(p.utc)}</time><i /><b>{labels[p.event]}</b>{source(p)}</div>)}
 {writes.length > 6 && <small>共 {writes.length} 次写入，列表展示前 6 次。</small>}
 </section>
 <div className="note"><I n="shield" z={20}/><div><b>{writes.length ? (g.end ? '中断期间有录音写入' : '断开后检测到录音写入') : '暂未找到同期录音写入'}</b>
 <p>{!g.end ? '恢复时间未知，按断开后的可用日志核对。' : ''}{writes.length ? '单点写入无法证明录音全程完整，建议回听对应片段。' : '缺少写入记录无法判定录音是否停止。'}当前证据不足以确认中断原因。</p></div></div></> : <div className="panel info">{d ? '本设备未发现字幕断开事件。' : r.summary} 可在右侧检索原文。</div>}
 {(['notes', 'manual'] as const).map(k => r[k].length > 0 && <section className="links" key={k}><h3>{k === 'notes' ? '转写线索' : '手册参考'} <span>按关键词匹配</span></h3>
 {r[k].slice(0, 3).map(p => <div className="line" key={cite(p)}><span>{at(s.files[p.file])[p.line - 1].slice(0, 110)}</span>{source(p)}</div>)}</section>)}
 <details><summary>任务记录 · {s.lastSeq} 条事件</summary>{s.lastSeq>40&&<small>仅显示最近 40 条事件</small>}{s.events.slice(-40).map(e => <p key={e.seq}>{e.seq}　{e.tool}　{e.message}</p>)}<p>已去重 {r.duplicates} 条设备事件</p></details>
 </>;
}
export default function App() {
    const [history, setHistory] = useState<Info[]>([]), [ready, setReady] = useState(false), [busy, setBusy] = useState(false);
    const [s, setS] = useState<Snapshot | null>(null), [draft, setDraft] = useState<Draft | null>(null), [focus, select] = useState<Ref>({ file: 0, line: 1 });
    const [notice, setNotice] = useState(''), [hint, setHint] = useState(''), [report, setReport] = useState(''), [deleting, setDeleting] = useState(false);
    const [drag, setDrag] = useState(false);
    const active = useRef(''), loadId = useRef(0), request = useRef(''), draftRef = useRef(draft);
    const working = useRef(false), visible = useRef<Snapshot | null>(null);
    const [health,showHealth]=useState(false);
    const [detached,setDetached]=useState(false);
    useEffect(()=>{
        if(!s)return;
        sessionStorage.current=s.id;
        sessionStorage.locationRef=JSON.stringify([s.id,focus.file,focus.line]);
        let live=true;
        void api.position(s.id,focus).then(v=>{if(live)setDetached(v)}).catch(msg);
        return ()=>{live=false};
    },[s?.id,focus]);
    visible.current = s;
    function msg(e: unknown) { setNotice(clean(e)); }
    async function action(fn: () => Promise<void>) {
        if (working.current)
            return;
        working.current = true;
        setBusy(true);
        setNotice('');
        try {
            await fn();
        }
        catch (e) {
            msg(e);
        }
        finally {
            working.current = false;
            setBusy(false);
        }
    }
    async function refresh() { const list = await api.history(); setHistory(list); return list; }
    async function open(id: string) {
        const index = ++loadId.current;
        if (id !== active.current) {
            setReport('');
            setDeleting(false);
            setHint('');
            setNotice('');
        }
        active.current = id;
        const value = await api.inspect(id);
        if (index !== loadId.current)
            return;
        setS(value);
        const pt = value.result?.devices.find(d => d.gaps.length)?.gaps[0].start;
        const [previous,file,line]=JSON.parse(sessionStorage.locationRef||'[]');
        select(previous===id&&value.files[file]&&line>0&&line<=value.files[file].lines?{file,line}:pt??{file:0,line:1});
        await api.watch(value.status === 'running' ? id : '', value.lastSeq);
        await refresh();
    }
    useEffect(() => {
        let alive = true;
        let polling = false;
        async function init() {
            try {
                const rows = await api.history();
                if (!alive)
                    return;
                setReady(true);
                setHistory(rows);
                setHint('');
                const id = active.current || rows.find(t=>t.id===sessionStorage.current)?.id || rows[0]?.id;
                if (id)
                    await open(id);
            }
            catch (e) {
                if (alive)
                    setHint(clean(e));
            }
        }
        if (!api) {
            setHint('请使用 Windows 桌面程序打开工作台');
            return;
        }
        let scheduled=0;
        let queue:Snapshot['events']=[];
        function flush(){
            scheduled=0;
            const batch=queue;queue=[];
            setS(p=>{
                if(!p||p.status!=='running')return p;
                const extra=batch.filter(x=>x.runId===p.id&&x.seq>p.lastSeq);
                return extra.length?{...p,lastSeq:extra[extra.length-1].seq,events:p.events.concat(extra).slice(-160)}:p;
            });
        }
        const unsub = api.listen(e => {
            if(e.type==='pane'){
                if(e.runId===active.current){setDetached(e.open);select(e.focus)}
                return;
            }
            if (e.type === 'offline') {
                setReady(false);
                setHint(e.message);
                draftRef.current = null;
                setDraft(null);
                return;
            }
            if (e.type === 'ready') {
                void init();
                return;
            }
            if (e.runId !== active.current)
                return;
            if (e.type === 'reconnecting') {
                setHint(e.message);
                return;
            }
            setHint('');
            if ('seq' in e && (e.type === 'start' || e.type === 'tool')) {
                queue.push(e);
                if(!scheduled)scheduled=window.setTimeout(flush,65);
            }
            else if (e.runId)
                void open(e.runId).catch(msg);
        });
        void init();
        const poll = setInterval(async () => {
            if (polling || !alive)
                return;
            polling = true;
            try {
                const list = await api.history();
                if (alive) {
                    setHistory(list);
                    setReady(true);
                    const item = list.find(t => t.id === active.current);
                    if (item && item.status !== 'running') {
                        if (visible.current?.id === item.id && visible.current.status === 'running')
                            await open(item.id);
                    }
                }
            }
            catch { }
            finally {
                polling = false;
            }
        }, 3000);
        return () => { alive = false; clearTimeout(scheduled); unsub(); clearInterval(poll); };
    }, []);
    function stage(v: Draft | null) { setDraft(v); draftRef.current = v; request.current = crypto.randomUUID(); }
    async function clearStage() {
        if (draftRef.current)
            await api.forget(draftRef.current.ticket);
        stage(null);
    }
    async function reset() {
        ++loadId.current;
        active.current = '';sessionStorage.current='';sessionStorage.agent='';await api.dock();setDetached(false);
        await api.watch('', 0);
        setS(null);
        setHint('');
        setReport('');
        setDeleting(false);
    }
    function prepare(mode: 'sample' | 'pick' | File[]) {
        void action(async () => {
            const data = typeof mode === 'string' ? await api.prepare(mode, draft?.ticket) : await api.drop(mode, draft?.ticket);
            if (!data)
                return;
            await reset();
            stage(data);
        });
    }
    const running = s?.status === 'running';
    return <div id="desk" onDragOver={e => { e.preventDefault(); if (!busy && !report)
        setDrag(true); }} onDragLeave={e => { if (!e.relatedTarget)
        setDrag(false); }} onDrop={e => { e.preventDefault(); setDrag(false); if (!report && e.dataTransfer.files.length)
        prepare(Array.from(e.dataTransfer.files)); }}>
 <aside className="side">
 <div className="brand"><div className="logo">{[10, 20, 14, 24, 12].map((h, i) => <i key={i} style={{ height: h }}/>)}</div><div>声迹 <small>TraceDesk</small></div></div>
 <button className="primary new" disabled={busy || !ready} onClick={() => action(async () => { await clearStage(); await reset(); })}><I n="plus" z={20}/>新建复盘</button>
 <div className="navtitle"><I n="clock" z={16}/>历史记录</div>
 <div className="history">{!history.length && <small>暂无复盘记录</small>}
 {history.map(row => <button key={row.id} disabled={busy || !ready} className={s?.id === row.id ? 'active' : ''} onClick={() => action(async () => { await clearStage(); await open(row.id); })}>
 <b>{row.title}</b><small><i className={row.status}/>{status[row.status]}　{when(row.created)}</small></button>)}</div>
 <button id="health" onClick={()=>showHealth(true)}><I n="shield"/>运行诊断</button>
 <div className="local"><I n="disk" z={18}/><div>{ready ? '本地服务在线' : '正在连接'}<small>资料仅存于本机</small></div><i className={ready ? 'done' : ''}/></div>
 </aside>
 <div className="deskMain">
 <header><span>本地工作台</span><I n="right" z={14}/><b>会议复盘</b><label className="tag"><I n="shield" z={14}/> 本地处理</label>
 <div className="spacer"/>{s && <><button className="square" disabled={busy || running} title="删除记录" onClick={() => setDeleting(true)}><I n="trash"/></button>
 <button disabled={busy || running || !ready} id="retry" onClick={() => action(async () => open(await api.retry(s.id, crypto.randomUUID())))}><I n="reload"/>重新分析</button>
 <button className="primary" id="export" disabled={busy || !s.result} onClick={() => action(async () => setReport(await api.report(s.id)))}><I n="export"/>导出报告</button></>}</header>
 {hint && <div className="hint">{hint}</div>}
 {!s ? <main className="intro"><div className="welcome">
 <div className="eyebrow"><I n="wave" z={18}/> 音频与设备事件</div>
 <h1>复盘一次会议中断</h1>
 <p>对照设备日志、会议转写和手册，核实字幕中断与录音写入的时间。</p>
 <button id="pick" className="drop" disabled={busy || !ready} onClick={() => prepare('pick')}><span className="upload"><I n="add" z={26}/></span>
 <b>{draft ? '继续添加资料' : '选择文件或拖放到这里'}</b><small>UTF-8　·　单份最多 2 MB　·　合计最多 8 MB</small>
 <div className="pills"><span>JSONL  设备日志</span><span>TXT  会议转写</span><span>MD  设备手册</span></div></button>
 {draft ? <><div className="split"><b>待分析资料 · {draft.files.length}</b><small>仅使用下列文件的当前版本</small></div>
 {draft.files.map((f, i) => <div key={i} className="fileline"><span className={'kind ' + f.kind}><I n={icons[f.kind]}/></span><b>{f.name}</b><small>{f.lines} 行　{f.version.slice(0, 7)}</small>{!!f.issues.length && <span className="warn">无效行 {f.issues.slice(0, 3).join(', ')}</span>}<button title="移除文件" disabled={busy} onClick={() => action(async () => stage(await api.remove(draft.ticket, i)))}><I n="close"/></button></div>)}
 <div className="actions"><button disabled={busy} onClick={() => action(clearStage)}>清空</button><button className="primary" id="start" disabled={!draft.files.length || busy} onClick={() => action(async () => { const id = await api.run(draft.ticket, request.current); stage(null); await open(id); })}>开始分析<I n="right"/></button></div></> :
                <button className="example" id="sample" disabled={busy || !ready} onClick={() => prepare('sample')}><span className="kind"><I n="sample" z={22}/></span><div>试用会议室样例<small>合成资料 · 设备日志、转写与手册</small></div><span>载入样例 <I n="right"/></span></button>}
 <details><summary>资料格式及本地保存说明</summary><p>JSONL 每行一条事件，包含 ts（带时区的 ISO 时间）、device、event。断开与恢复使用 caption.down 和 caption.up，录音写入使用 recording.write。TXT 和 MD 支持关键词检索。仅分析授权文件，开始后保存本地快照，删除历史可移除对应快照。</p></details>
 </div></main> : <div className={detached?'work expanded':'work'}>
 <main key={s.id} className="result"><div className="headline"><h1>{s.title}</h1>{s.sample && <span>合成样例</span>}</div>
 <div className="meta"><i className={s.status}/>{status[s.status]} <span>·</span> {when(s.created)} <span>·</span> {s.files.length} 份资料 <span>·</span> {s.lastSeq} 条任务事件<button id="detach" onClick={()=>action(async()=>{await api.detach(s.id,focus)})}><I n="folder" z={15}/>{detached?'查看独立证据窗':'拆出证据窗口'} ↗</button></div>
 {s.result ? <Workspace s={s} select={select}><Review s={s} focus={focus} select={select}/></Workspace> : <section className="panel progress" data-running={running ? 'yes' : undefined}>
 <h2>{running ? '正在核对本地资料' : status[s.status]}</h2>{s.lastSeq>40&&<small>仅显示最近 40 条事件</small>}{s.events.slice(-40).map(e => <p key={e.seq}><I n="ok"/> {e.message}</p>)}
 {running ? <button id="stop" disabled={busy} onClick={() => action(async () => {
                        setHint('正在确认取消…');
                        try {
                            await api.cancel(s.id);
                        }
                        catch {
                            setNotice('取消未获确认，正在重新核对状态');
                        }
                        finally {
                            setHint('');
                            await open(s.id);
                        }
                    })}>停止任务</button> : <p>本次资料已保留，可点击“重新分析”创建独立任务。</p>}</section>}
 </main>{!detached&&<Inspector key={'inspector-' + s.id} files={s.files} focus={focus} select={select}/>}</div>}
 </div>
 {health&&<Diagnostics close={()=>showHealth(false)}/>}
 {drag && <div className="overlay dragging">放开以导入本次资料</div>}
 {(report || deleting) && <div className="overlay"><section role="dialog" className={'modal ' + (report ? '' : 'compact')}><div className="split"><h2>{report ? '报告预览' : '删除本次复盘？'}</h2><button onClick={() => { setReport(''); setDeleting(false); }}><I n="close"/></button></div>
 {report ? <><pre>{report}</pre><div className="actions"><button onClick={() => setReport('')}>返回</button><button className="primary" id="save" disabled={busy} onClick={() => action(async () => { const name = await api.save(s!.id); if (name) {
            setReport('');
            setNotice('已保存 ' + name);
        } })}><I n="export"/>另存为 Markdown</button></div></> : <><p>本次快照与任务记录将从历史移除。原始文件保持不变。</p><div className="actions"><button onClick={() => setDeleting(false)}>取消</button><button className="danger" onClick={() => action(async () => { await api.discard(s!.id); await reset(); await refresh(); })}>删除记录</button></div></>}
 </section></div>}
 {notice && <button className="notice" onClick={() => setNotice('')}>{notice}<I n="close"/></button>}
 </div>;
}

type PaneData={id:string;title:string;focus:Ref;files:Doc[];status:Snapshot['status'];seq:number};
declare global { interface Window {pane?:{
    listen:(fn:(data:PaneData)=>void)=>()=>void;
    select:(id:string,p:Ref)=>void;dock:(id:string)=>void;
}}}
export function Evidence(){
    const [data,set]=useState<PaneData>();
    useEffect(()=>window.pane!.listen(v=>set(old=>{
        if(!v.files&&old?.id!==v.id)return old;
        const same=old?.id===v.id&&old.focus.file===v.focus.file&&old.focus.line===v.focus.line;
        return {...v,files:v.files??old!.files,focus:same?old!.focus:v.focus};
    })),[]);
    if(!data)return <p>正在同步当前复盘…</p>;
    return <div className="proofWindow">
        <div className="paneTitle"><div><b>{data.title}</b><small>跟随主窗口　·　{status[data.status]}　·　{data.seq} 条事件</small></div>
        <button id="dock" onClick={()=>window.pane!.dock(data.id)}>收回主窗口</button></div>
        <Inspector key={data.id} files={data.files} focus={data.focus} select={p=>window.pane!.select(data.id,p)}/>
    </div>;
}
