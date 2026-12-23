import {useEffect,useState} from 'react';
import type {Health} from '../electron/shared';
import './health.css';
const labels:Record<string,string>={boot:'启动工作台',online:'分析服务已就绪',worker_exit:'分析服务异常退出',worker_limit:'自动恢复次数已用完',manual_retry:'手动恢复服务',renderer_exit:'主窗口异常退出',load_failed:'资源加载失败',write_failed:'报告保存失败',fatal:'主进程发生异常',quit:'正常退出'};
export function Diagnostics({close}:{close:()=>void}){
 const [h,set]=useState<Health>(),[hint,notice]=useState(''),[busy,lock]=useState(false);
 async function run(action='check'){
    lock(true);notice('');
    try{
        if(action==='save'){if(await window.trace.saveHealth())notice('诊断报告已保存');return}
        if(action==='restart')await window.trace.recover();
        set(await window.trace.health());
    }catch(e){notice(String(e).split('Error: ').at(-1)||'检测失败')}finally{lock(false)}
 }
 useEffect(()=>{void run();const key=(e:KeyboardEvent)=>{if(e.key==='Escape')close()};window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key)},[]);
 return <div className="overlay"><section role="dialog" aria-label="运行诊断" className="modal health">
  <div className="split"><h2>运行诊断</h2><button id="close-health" onClick={close}>关闭</button></div>
  {h?<><p>声迹 v{h.version}　·　Windows {h.arch}　·　Electron {h.electron}　·　Node {h.node}</p>
  <div className="healthRows">{[
    ['分析服务与 SQLite',h.db?'快速检查通过':'检查失败',h.db],
    ['数据盘可用空间',h.space<0?'无法读取':(h.space/1024).toFixed(1)+' GB',h.space>=512],
    ['本地诊断日志',h.writable?'可用':'无法读写',h.writable]
  ].map(([k,v,ok])=><div key={String(k)}><span>{k}</span><b className={ok?'good':'bad'}>{v}</b></div>)}</div>
  {!h.db&&<p className="bad">请先尝试恢复服务。若仍失败，请保留本地数据库，检查磁盘和目录权限，避免删除历史。</p>}
  {h.space>=0&&h.space<512&&<p className="bad">可用空间不足 512 MB，请先释放空间再导入。</p>}
  <h3>最近运行记录 <span>本次自动重启 {h.retries} 次</span></h3>
  <div className="records">{h.events.map((row,i)=>{const [time,code]=row.split(' ');return <p key={i}><time>{new Date(time).toLocaleString('zh-CN',{hour12:false})}</time>{labels[code]}</p>})}</div>
  <small>报告只含运行版本、检查结果和状态记录，不含资料正文、文件路径、对话或密钥。</small></>:<p>正在检查本机服务…</p>}
  {hint&&<p role="status">{hint}</p>}
  <div className="actions"><button id="refresh-health" disabled={busy} onClick={()=>void run()}>重新检测</button>
   {h&&!h.db&&<button disabled={busy} id="recover" onClick={()=>void run('restart')}>恢复服务</button>}
   <button disabled={busy||!h} id="save-health" className="primary" onClick={()=>void run('save')}>导出诊断 JSON</button></div>
 </section></div>
}